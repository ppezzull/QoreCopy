// The Cervello wiring: a trader's swap in, a copy, a skip or a failure out. Deterministic:
// the policy is code, the chain has the last word. No model, no clock inside the decision.
import { decide, lagBps, receiptNote, type AmmSwap, type PolicyConfig } from "@qorecopy/core";
import { addSpend, emit, rememberSwap, type CopyRecord, type DaemonState, type Follower } from "./state.ts";

/**
 * Who pays for a copy, as the hand takes it: a mirror account's name ("follower-1") when the daemon
 * holds the key, or a wallet user's own address (qor1...) when the swap goes through the relayer.
 */
export type Payer = string;

/** What the brain needs from the hand. The real one talks to the chain; tests inject a fake. */
export interface Hand {
  quote(poolId: number, denomIn: string, amountIn: bigint): Promise<{ amountOut: bigint; impactBps: number }>;
  poolReserve(poolId: number, denom: string): Promise<bigint>;
  balance(payer: Payer, denom: string): Promise<bigint>;
  /** The most a replica transaction can cost in uqor. */
  maxFeeUqor(): bigint;
  /** May the daemon swap for this payer right now? Always for a mirror account; for a wallet user, only while its permission stands on chain. */
  allowed(payer: Payer): Promise<boolean>;
  /** Sends the swap, followed by the receipt on the journal. Returns our transaction hash. */
  copy(payer: Payer, swap: { poolId: number; denomIn: string; copyAmountIn: bigint; denomOut: string; minOut: bigint }, note: string): Promise<string>;
  /** What our transaction's swap paid out; null if it did not swap. */
  swappedOut(txHash: string): Promise<bigint | null>;
  /** Sends a receipt on its own, for example when the follower is stopped. */
  receipt(payer: Payer, note: string): Promise<string>;
}

/** The relayer signs for every wallet user, so their copies share one queue. */
const RELAYER_QUEUE = "relayer";
export const payerOf = (f: Follower): Payer => f.mirror ?? f.account;

/** This trader's plan, with the daemon policy filling anything they have not set. */
function rulesFor(policy: PolicyConfig, follower: Follower): PolicyConfig {
  return {
    ...policy,
    copySize: follower.copySize ?? policy.copySize,
    dailyCap: follower.dailyCap ?? policy.dailyCap,
    cooldownSeconds: follower.cooldownSeconds ?? policy.cooldownSeconds,
    maxImpactBps: follower.maxImpactBps ?? policy.maxImpactBps,
    slippageToleranceBps: follower.slippageToleranceBps ?? policy.slippageToleranceBps,
  };
}

export interface CopyRequest {
  poolId: number;
  denomIn: string;
  copyAmountIn: bigint;
  denomOut: string;
  minOut: bigint;
}

const MAX_RECORDS = 500;
/** The relayer pays for stop receipts: at most one per pair in this time, however often stop is pressed. */
export const STOP_RECEIPT_GAP_MS = 10 * 60_000;
const STOP_RETRY_MS = 60_000;

export function createBrain(opts: {
  state: DaemonState;
  policy: PolicyConfig;
  /** Journal address, or null: the copy is then a swap without receipt (declared limitation). */
  journal: string | null;
  hand: Hand;
  nowSeconds?: () => number;
  /** A blocked or failed copy. Successful copies are left to the chain. */
  onBlocked?: (record: CopyRecord) => void;
}) {
  const { state, policy, hand } = opts;
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const queues = new Map<string, Promise<void>>(); // one transaction at a time per signing account
  const decided = new Set<string>(); // one decision per follower and swap, even if the eye and the index both see it
  let nextId = (state.copies[0]?.id ?? 0) + 1;
  const stopReceipts = new Map<string, string>();
  // Stopped pairs whose current stop has its receipt (sent or on its way). A pair stopped before a
  // restart had its receipt then. A start clears it: the next stop owes a new one.
  const covered = new Set(state.followers.filter((f) => f.stopped).map((f) => f.id));
  // The earliest time, in ms, the next stop receipt of a pair may go: ten minutes after the last one,
  // a minute after a failed one. A stop that comes sooner waits for it; it is never dropped.
  const nextReceiptAt = new Map<string, number>();
  const name = (denom: string) => policy.tokens[denom]?.name ?? "T:" + denom.slice(-6);
  const tokenName = (denom: string) => name(denom);

  async function run(follower: Follower, swap: AmmSwap): Promise<void> {
    // Unfollowed while this swap waited its turn: nothing goes out.
    if (!state.followers.includes(follower)) return;
    const at = now();
    const payer = payerOf(follower);
    const record: CopyRecord = {
      id: nextId++, // taken here, before any wait: two accounts deciding at once never share a number
      followerId: follower.id,
      account: follower.account,
      trader: follower.trader,
      traderTxHash: swap.txHash,
      poolId: swap.poolId,
      denomIn: swap.denomIn,
      denomOut: swap.denomOut,
      amountIn: swap.amountIn,
      amountOut: swap.amountOut,
      copyAmountIn: null,
      minOut: null,
      copyAmountOut: null,
      lagBps: null,
      status: "skipped",
      rule: null,
      reason: null,
      txHash: null,
      receiptNote: null,
      atSeconds: at,
    };
    const finish = (type: string) => {
      follower[record.status === "copied" ? "copies" : "skipped"] += 1;
      state.copies.unshift(record);
      if (state.copies.length > MAX_RECORDS) state.copies.length = MAX_RECORDS;
      if (record.status !== "copied") opts.onBlocked?.(record);
      emit(state, type, record);
    };
    const skip = (rule: number, reason: string) => {
      record.rule = rule;
      record.reason = reason;
      finish("skip");
    };

    // Each followed trader has its own cap. It restarts at the UTC day.
    const day = Math.floor(at / 86_400);
    if (follower.budgetDay !== day) {
      follower.spentTodayUqor = 0n;
      follower.budgetDay = day;
    }

    // The copy is worth a fixed amount of QOR. When the trader spends another token, the copy is
    // sized in that token at the trader's own price on the same pool.
    // Before anything else the pool must be one of ours: the reason shown is then the true one.
    const rules = rulesFor(policy, follower);
    if (!rules.allowedPoolIds.includes(swap.poolId)) return skip(2, "pool-not-allowed");

    let copyAmountIn = rules.copySize;
    if (swap.denomIn !== "uqor") {
      if (swap.denomOut !== "uqor" || swap.amountOut === 0n) return skip(2, "no-qor-side");
      copyAmountIn = (rules.copySize * swap.amountIn) / swap.amountOut;
    }

    // The lag divides by the trader's output: an event that paid out nothing cannot be priced.
    if (swap.amountOut === 0n) return skip(7, "zero-output");

    // A wallet user took the permission back, or it ran out: the daemon may not touch that account.
    if (!follower.stopped && !(await hand.allowed(payer))) return skip(1, "no-permission");

    const [first, reserve, balance] = await Promise.all([
      hand.quote(swap.poolId, swap.denomIn, copyAmountIn),
      hand.poolReserve(swap.poolId, swap.denomIn),
      hand.balance(payer, swap.denomIn),
    ]);
    let q = first;
    // Sized at the trader's price, a copy of a trader who sold cheap would fetch more QOR than the copy size,
    // and the daily cap counts only the copy size. So it is cut down to the copy size at the pool's price.
    if (swap.denomIn !== "uqor" && q.amountOut > rules.copySize) {
      copyAmountIn = (copyAmountIn * rules.copySize) / q.amountOut;
      q = await hand.quote(swap.poolId, swap.denomIn, copyAmountIn);
    }
    const decision = decide({
      config: { ...rules, copySize: copyAmountIn },
      copyValue: rules.copySize,
      follower: {
        stopped: follower.stopped,
        trader: follower.trader,
        tokenInBalance: balance,
        spentToday: follower.spentTodayUqor,
        lastCopyAtSeconds: follower.lastCopyAtSeconds,
      },
      swap,
      quote: { amountOut: q.amountOut, impactBps: q.impactBps, fee: hand.maxFeeUqor(), poolReserveIn: reserve },
      nowSeconds: at,
    });
    if (decision.action === "skip") return skip(decision.rule, decision.reason);

    // Price paid per unit of output, trader and ours, scaled by 1e12 to stay in integers.
    const scale = 10n ** 12n;
    record.lagBps = lagBps((swap.amountIn * scale) / swap.amountOut, (copyAmountIn * scale) / q.amountOut);
    record.copyAmountIn = copyAmountIn;
    record.minOut = decision.minOut;
    record.receiptNote = receiptNote({
      trader: swap.sender,
      poolId: swap.poolId,
      tokenIn: name(swap.denomIn),
      amountIn: copyAmountIn,
      tokenOut: name(swap.denomOut),
      amountOut: q.amountOut,
      txHash: swap.txHash,
    });
    follower.lastCopyAtSeconds = at;
    const cost = rules.copySize + hand.maxFeeUqor();
    follower.spentTodayUqor += cost;
    addSpend(state, follower.account, day, cost);

    const request: CopyRequest = { poolId: swap.poolId, denomIn: swap.denomIn, copyAmountIn, denomOut: swap.denomOut, minOut: decision.minOut };
    // Unfollowed while the chain was being read: the decision is dropped, nothing was spent.
    if (!state.followers.includes(follower)) {
      follower.spentTodayUqor -= cost;
      addSpend(state, follower.account, day, -cost);
      return;
    }
    try {
      record.txHash = await hand.copy(payer, request, record.receiptNote);
      record.copyAmountOut = await hand.swappedOut(record.txHash);
      if (record.copyAmountOut === null) {
        record.status = "failed";
        record.reason = "our transaction did not swap";
      } else {
        record.status = "copied";
      }
    } catch (e) {
      record.status = "failed";
      record.reason = (e as Error).message.replace(/[^\x20-\x7E]/g, "?").slice(0, 300);
    }
    finish(record.status === "copied" ? "copy" : "failed");
  }

  async function stopReceipt(follower: Follower): Promise<string | null> {
    if (!opts.journal || stopReceipts.has(follower.id)) return null;
    // Through the same queue as the copies: one account never signs two transactions at once.
    const queue = follower.mirror ?? RELAYER_QUEUE;
    const sent = (queues.get(queue) ?? Promise.resolve()).then(() => hand.receipt(payerOf(follower), `qc|stop|${follower.trader}`));
    queues.set(queue, sent.then(() => undefined, () => undefined));
    const txHash = await sent;
    stopReceipts.set(follower.id, txHash);
    return txHash;
  }

  return {
    /** Records the swap in the index and, for every account that copies that trader, acts on it. */
    onSwap(swap: AmmSwap): void {
      rememberSwap(state, swap);
      // A swap sent through authz is a copy. Copying copies would let two wallets that follow each other
      // trade back and forth until their budgets run out, so only a trader's own swaps are copied.
      if (swap.viaAuthz) return;
      for (const follower of state.followers) {
        // Only what the trader does after the follow counts. The eye replays the latest page of
        // swaps when it starts and when it falls back to polling: those are history, not signals.
        if (follower.trader !== swap.sender || swap.height <= follower.sinceHeight) continue;
        const key = `${follower.id}:${swap.txHash}:${swap.msgIndex}`;
        if (decided.has(key)) continue;
        decided.add(key);
        // The eye and the index only replay recent swaps, so the oldest keys can go.
        if (decided.size > 20_000) decided.delete(decided.values().next().value!);
        const queue = follower.mirror ?? RELAYER_QUEUE;
        queues.set(
          queue,
          (queues.get(queue) ?? Promise.resolve())
            .then(() => run(follower, swap))
            // A crash must leave a trace: its record was never written.
            .catch((e: unknown) => console.error(`copy of ${swap.txHash} for ${follower.id} crashed: ${String(e instanceof Error ? e.message : e).replace(/[^\x20-\x7E]/g, "?").slice(0, 300)}`)),
        );
      }
    },
    /** Waits for the copies in flight, for tests and shutdown. */
    async idle(): Promise<void> {
      await Promise.all(queues.values());
    },
    /** One last receipt when the follower is stopped; nothing until it is started again. */
    stopReceipt,
    /**
     * Run every second: reads the stop flags the API writes. A pair that is stopped when its turn
     * comes gets one receipt per stop, at most one every ten minutes; a failed receipt is tried
     * again after a minute.
     */
    watchStops(): void {
      const t = now() * 1000;
      for (const f of state.followers) {
        if (!f.stopped) {
          covered.delete(f.id);
          stopReceipts.delete(f.id);
          continue;
        }
        if (covered.has(f.id) || t < (nextReceiptAt.get(f.id) ?? 0)) continue;
        covered.add(f.id);
        nextReceiptAt.set(f.id, t + STOP_RECEIPT_GAP_MS);
        stopReceipt(f).then(
          (txHash) => txHash && console.log(`stop receipt for ${f.id}: ${txHash}`),
          (e: Error) => {
            console.error(`stop receipt for ${f.id} failed: ${e.message}`);
            covered.delete(f.id);
            nextReceiptAt.set(f.id, now() * 1000 + STOP_RETRY_MS);
          },
        );
      }
    },
    tokenName,
  };
}
