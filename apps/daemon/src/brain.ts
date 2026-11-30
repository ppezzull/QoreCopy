// The Cervello wiring: a trader's swap in, a copy, a skip or a failure out. Deterministic:
// the policy is code, the chain has the last word. No model, no clock inside the decision.
import { decide, lagBps, receiptNote, type AmmSwap, type PolicyConfig } from "@qorecopy/core";
import { emit, type CopyRecord, type DaemonState, type Follower } from "./state.ts";

/** What the brain needs from the hand. The real one talks to the chain; tests inject a fake. */
export interface Hand {
  quote(poolId: number, denomIn: string, amountIn: bigint): Promise<{ amountOut: bigint; impactBps: number }>;
  poolReserve(poolId: number, denom: string): Promise<bigint>;
  balance(mirror: string, denom: string): Promise<bigint>;
  /** The most a replica transaction can cost in uqor. */
  maxFeeUqor(): bigint;
  /** Sends the swap, followed by the receipt on the journal. Returns our transaction hash. */
  copy(mirror: string, swap: { poolId: number; denomIn: string; copyAmountIn: bigint; denomOut: string; minOut: bigint }, note: string): Promise<string>;
  /** What our transaction's swap paid out; null if it did not swap. */
  swappedOut(txHash: string): Promise<bigint | null>;
  /** Sends a receipt on its own, for example when the follower is stopped. */
  receipt(mirror: string, note: string): Promise<string>;
}

export interface CopyRequest {
  poolId: number;
  denomIn: string;
  copyAmountIn: bigint;
  denomOut: string;
  minOut: bigint;
}

const MAX_RECORDS = 500;

export function createBrain(opts: {
  state: DaemonState;
  policy: PolicyConfig;
  /** Journal address, or null: the copy is then a swap without receipt (declared limitation). */
  journal: string | null;
  hand: Hand;
  nowSeconds?: () => number;
}) {
  const { state, policy, hand } = opts;
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const queues = new Map<string, Promise<void>>(); // one transaction at a time per mirror account, keyed by its name
  const mirrors = new Map(state.mirrors.map((m) => [m.id, m]));
  const days = new Map<string, number>();
  const stopReceipts = new Map<string, string>();
  const name = (denom: string) => policy.tokens[denom]?.name ?? "T:" + denom.slice(-6);
  const tokenName = (denom: string) => name(denom);

  async function run(follower: Follower, swap: AmmSwap): Promise<void> {
    const at = now();
    const record: CopyRecord = {
      id: state.copies.length ? state.copies[0].id + 1 : 1,
      followerId: follower.id,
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
      emit(state, type, record);
    };
    const skip = (rule: number, reason: string) => {
      record.rule = rule;
      record.reason = reason;
      finish("skip");
    };

    // The daily budget is the mirror account's and restarts at each UTC day.
    const mirror = mirrors.get(follower.mirror)!;
    const day = Math.floor(at / 86_400);
    if (days.get(mirror.id) !== day) {
      mirror.spentTodayUqor = 0n;
      days.set(mirror.id, day);
    }

    // The copy is worth a fixed amount of QOR. When the trader spends another token, the copy is
    // sized in that token at the trader's own price on the same pool.
    // Before anything else the pool must be one of ours: the reason shown is then the true one.
    if (!policy.allowedPoolIds.includes(swap.poolId)) return skip(2, "pool-not-allowed");

    let copyAmountIn = policy.copySize;
    if (swap.denomIn !== "uqor") {
      if (swap.denomOut !== "uqor" || swap.amountOut === 0n) return skip(2, "no-qor-side");
      copyAmountIn = (policy.copySize * swap.amountIn) / swap.amountOut;
    }

    // The lag divides by the trader's output: an event that paid out nothing cannot be priced.
    if (swap.amountOut === 0n) return skip(7, "zero-output");

    const [q, reserve, balance] = await Promise.all([
      hand.quote(swap.poolId, swap.denomIn, copyAmountIn),
      hand.poolReserve(swap.poolId, swap.denomIn),
      hand.balance(follower.mirror, swap.denomIn),
    ]);
    const decision = decide({
      config: { ...policy, copySize: copyAmountIn },
      copyValue: policy.copySize,
      follower: {
        stopped: follower.stopped,
        trader: follower.trader,
        tokenInBalance: balance,
        spentToday: mirror.spentTodayUqor,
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
    mirror.spentTodayUqor += policy.copySize + hand.maxFeeUqor();

    const request: CopyRequest = { poolId: swap.poolId, denomIn: swap.denomIn, copyAmountIn, denomOut: swap.denomOut, minOut: decision.minOut };
    try {
      record.txHash = await hand.copy(follower.mirror, request, record.receiptNote);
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

  return {
    /** Records the swap in the index and, if a follower copies that trader, acts on it. */
    onSwap(swap: AmmSwap): void {
      const history = state.swapsByTrader.get(swap.sender) ?? [];
      history.push(swap);
      if (history.length > 50) history.shift();
      state.swapsByTrader.set(swap.sender, history);
      const follower = state.followers.find((f) => f.trader === swap.sender);
      if (!follower) return;
      queues.set(
        follower.mirror,
        (queues.get(follower.mirror) ?? Promise.resolve())
          .then(() => run(follower, swap))
          // A crash must leave a trace: its record was never written.
          .catch((e: unknown) => console.error(`copy of ${swap.txHash} for ${follower.id} crashed: ${String(e instanceof Error ? e.message : e).replace(/[^\x20-\x7E]/g, "?").slice(0, 300)}`)),
      );
    },
    /** Waits for the copies in flight, for tests and shutdown. */
    async idle(): Promise<void> {
      await Promise.all(queues.values());
    },
    /** One last receipt when the follower is stopped; nothing until it is started again. */
    async stopReceipt(follower: Follower): Promise<string | null> {
      if (!opts.journal || stopReceipts.has(follower.id)) return null;
      const txHash = await hand.receipt(follower.mirror, `qc|stop|${follower.trader}`);
      stopReceipts.set(follower.id, txHash);
      return txHash;
    },
    forgetStop(follower: Follower): void {
      stopReceipts.delete(follower.id);
    },
    tokenName,
  };
}
