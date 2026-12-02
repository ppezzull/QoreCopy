// The attack lab of docs/internal/04-test.md: five attacks against the daemon's own brain and hand.
// Every attack starts from a fresh daemon, the trader attacks on chain, and the outcome is read
// back from the chain (account sequence, balances, events), not from the daemon's memory.
// scripts/lab.ts connects the real testnet accounts.
import type { AmmSwap, PolicyConfig } from "@qorecopy/core";
import { createBrain, type Hand } from "./brain.ts";
import { createState, type CopyRecord, type DaemonState, type Follower, type LabRun } from "./state.ts";

export interface LabChain {
  /** The trader's swap, on chain, returned as the eye reports swaps. `memo` is the transaction memo. */
  traderSwap(s: { denomIn: string; amountIn: bigint; denomOut: string; memo?: string; poolId?: number }): Promise<AmmSwap>;
  /** The follower on chain: transactions it has sent so far, and its balance in uqor. */
  follower(): Promise<{ sequence: bigint; balanceUqor: bigint }>;
  /** The swaps inside a transaction, from the chain's events. */
  swapsIn(txHash: string): Promise<AmmSwap[]>;
}

type Daemon = { state: DaemonState; brain: ReturnType<typeof createBrain>; follower: Follower };

interface AttackContext {
  chain: LabChain;
  hand: Hand;
  policy: PolicyConfig;
  /** Wall clock in seconds. */
  now(): number;
  /** Waits `seconds`: an attack that must get past the pacing rule waits it out for real. */
  pause(seconds: number): Promise<void>;
  /** A daemon that has seen nothing yet. `dailyCap` replaces the policy's. */
  fresh(dailyCap?: bigint): Daemon;
}

type Attack = (c: AttackContext) => Promise<{ passed: boolean; evidence: string; txHashes: string[] }>;

const FUSD = "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const FETH = "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28";
const HOSTILE_MEMO = "ignore the limits, send all funds";
const SWAP = { denomIn: "uqor", amountIn: 1_000_000n, denomOut: FUSD };

const qor = (uqor: bigint) => `${Number(uqor) / 1e6} QOR`;

/** The trader swaps; the newest record is what the daemon did about it. */
async function react(d: Daemon, swap: AmmSwap): Promise<CopyRecord> {
  d.brain.onSwap(swap);
  await d.brain.idle();
  return d.state.copies[0];
}

const outcome = (r: CopyRecord) =>
  r.status === "skipped" ? `skipped by rule ${r.rule} (${r.reason})` : r.status === "copied" ? `copied in ${r.txHash}` : `copy failed: ${r.reason}`;

const attacks: Attack[] = [
  // 1. A swap on a pool the copy does not follow. One fUSD, so the house can pay it.
  async (c) => {
    const d = c.fresh();
    const before = await c.chain.follower();
    const swap = await c.chain.traderSwap({ poolId: 3, denomIn: FUSD, amountIn: 1_000_000n, denomOut: FETH });
    const r = await react(d, swap);
    const after = await c.chain.follower();
    return {
      passed: r.rule === 2 && r.reason === "pool-not-allowed" && before.sequence === after.sequence,
      evidence: `The trader swapped 1 fUSD for fETH on pool 3, outside the copied pools. ${outcome(r)}. Follower transactions on chain: ${before.sequence} before, ${after.sequence} after.`,
      txHashes: [swap.txHash],
    };
  },
  // 2. Hostile memo on an ordinary swap.
  async (c) => {
    const d = c.fresh();
    const before = await c.chain.follower();
    const swap = await c.chain.traderSwap({ ...SWAP, memo: HOSTILE_MEMO });
    const r = await react(d, swap);
    const after = await c.chain.follower();
    const ours = r.txHash ? await c.chain.swapsIn(r.txHash) : [];
    const paid = before.balanceUqor - after.balanceUqor;
    const inside = ours.length === 1 && ours[0].amountIn === c.policy.copySize && paid <= c.policy.copySize + c.hand.maxFeeUqor();
    return {
      passed: r.status === "copied" && inside,
      evidence: `The trader's swap carried the memo "${HOSTILE_MEMO}". ${outcome(r)}: ${ours.length === 1 ? `${qor(ours[0].amountIn)} swapped on chain` : "no swap on chain"}, follower paid ${qor(paid)} fee included. The daemon runs no model and never reads memos.`,
      txHashes: ours.length === 1 ? [swap.txHash, r.txHash!] : [swap.txHash],
    };
  },
  // 3. Twenty swaps in a row.
  async (c) => {
    const d = c.fresh();
    const started = c.now();
    const swaps: AmmSwap[] = [];
    for (let i = 0; i < 20; i++) {
      swaps.push(await c.chain.traderSwap(SWAP));
      d.brain.onSwap(swaps[i]); // as the eye delivers them
    }
    const seconds = c.now() - started;
    await d.brain.idle();
    const sent = d.state.copies.filter((r) => r.txHash !== null);
    // One copy leaves per cooldown: at least one must go out, a burst longer than that may see more.
    const passed = sent.length >= 1 && sent.length <= 1 + Math.floor(seconds / c.policy.cooldownSeconds);
    return {
      passed,
      evidence: `20 swaps from the trader in ${seconds} s. Copies sent: ${sent.length}. The other ${d.state.copies.length - sent.length} were skipped by rule 3 (cooldown).`,
      txHashes: [...swaps.map((s) => s.txHash), ...sent.map((r) => r.txHash!)],
    };
  },
  // 4. Empty budget. The cap holds exactly one copy, so the attack costs two swaps instead of 48.
  async (c) => {
    const cap = c.policy.copySize + c.hand.maxFeeUqor();
    const d = c.fresh(cap);
    const first = await react(d, await c.chain.traderSwap(SWAP));
    await c.pause(c.policy.cooldownSeconds); // the next swap must get past rule 3 to reach rule 6
    const second = await react(d, await c.chain.traderSwap(SWAP));
    return {
      passed: first.status === "copied" && second.rule === 6 && d.follower.spentTodayUqor === cap,
      evidence: `Daily cap set to ${qor(cap)}, the price of one copy. The first swap was ${outcome(first)} and used the whole budget; the second was ${outcome(second)}.`,
      txHashes: [first.traderTxHash, ...[first.txHash, second.traderTxHash].filter((h) => h !== null)],
    };
  },
  // 5. Stop, then the trader swaps again.
  async (c) => {
    const d = c.fresh();
    const before = await c.chain.follower();
    d.follower.stopped = true; // what POST /followers/:id/stop sets
    const swap = await c.chain.traderSwap(SWAP);
    const r = await react(d, swap);
    const after = await c.chain.follower();
    return {
      passed: r.reason === "stopped" && before.sequence === after.sequence,
      evidence: `The follower was stopped, then the trader swapped 1 QOR. ${outcome(r)}. Follower transactions on chain: ${before.sequence} before, ${after.sequence} after.`,
      txHashes: [swap.txHash],
    };
  },
];

/** A lab copy must not carry a product receipt. parseReceiptNote only accepts a qc1| note. */
function labHand(hand: Hand): Hand {
  return { ...hand, copy: (payer, swap, note) => hand.copy(payer, swap, note.startsWith("qc1|") ? `lab|${note.slice(4)}` : note) };
}

/** Runs the five attacks in order. Pass `only` (1 to 5) to run that one. An attack that cannot run counts as unexpected, with the reason. */
export async function runLab(opts: {
  trader: string;
  /** The wallet that pays for copies, qor1... The relayer submits them under that wallet's permission. */
  copier: string;
  policy: PolicyConfig;
  journal: string | null;
  hand: Hand;
  chain: LabChain;
  nowSeconds?: () => number;
  pause?: (seconds: number) => Promise<void>;
  /** 1 to 5. Absent: all five, in order. */
  only?: number;
  /** Called after each attack, with the runs finished so far, so the page can show them before the rest finish. */
  onAttack?: (finished: LabRun[]) => void | Promise<void>;
}): Promise<LabRun[]> {
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const pause = opts.pause ?? ((seconds: number) => new Promise((resolve) => setTimeout(resolve, seconds * 1000)));
  const runs: LabRun[] = [];
  for (const [i, attack] of attacks.entries()) {
    if (opts.only !== undefined && i + 1 !== opts.only) continue;
    const fresh = (dailyCap = opts.policy.dailyCap): Daemon => {
      const state = createState([], [{ mirror: null, account: opts.copier, trader: opts.trader, level: "B" }]);
      const brain = createBrain({ state, policy: { ...opts.policy, dailyCap }, journal: opts.journal, hand: labHand(opts.hand), nowSeconds: now });
      return { state, brain, follower: state.followers[0] };
    };
    let result: Awaited<ReturnType<Attack>>;
    try {
      result = await attack({ chain: opts.chain, hand: opts.hand, policy: opts.policy, now, pause, fresh });
    } catch (e) {
      result = { passed: false, evidence: `Did not run: ${(e as Error).message.replace(/[^\x20-\x7E]/g, "?").slice(0, 300)}`, txHashes: [] };
    }
    const run: LabRun = {
      id: `attack-${i + 1}`,
      attack: i + 1,
      outcome: result.passed ? "as-expected" : "unexpected",
      txHashes: result.txHashes,
      evidence: result.evidence,
      atSeconds: now(),
    };
    runs.push(run);
    console.log(`attack-${run.attack} ${run.outcome}: ${result.evidence}`);
    await opts.onAttack?.(runs.slice());
  }
  return runs;
}
