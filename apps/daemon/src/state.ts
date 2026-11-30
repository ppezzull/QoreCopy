// The daemon's memory: the eye, the brain and the hand write, the API reads. No database.
import type { AmmSwap, Leader } from "@qorecopy/core";

export type Level = "A" | "B";

/** One mirror account and the trader it copies. */
export interface Follower {
  /** The account name in config, for example "follower-1". */
  id: string;
  trader: string;
  /** The mirror account, qor1... */
  account: string;
  stopped: boolean;
  level: Level;
  budgetDailyUqor: bigint;
  spentTodayUqor: bigint;
  copies: number;
  skipped: number;
  lastCopyAtSeconds: number | null;
}

export type CopyStatus = "copied" | "skipped" | "failed";

/** What the daemon did about one swap of a trader. */
export interface CopyRecord {
  id: number;
  followerId: string;
  traderTxHash: string;
  poolId: number;
  denomIn: string;
  denomOut: string;
  /** The trader's amounts. */
  amountIn: bigint;
  amountOut: bigint;
  /** What the copy spent and had to receive at least; null when skipped. */
  copyAmountIn: bigint | null;
  minOut: bigint | null;
  /** What the copy received; null until the receipt is read. */
  copyAmountOut: bigint | null;
  /** Our price over the trader's price, minus one, in basis points. Positive: we paid more. */
  lagBps: number | null;
  status: CopyStatus;
  /** The rule that tripped, 1 to 8, when skipped. */
  rule: number | null;
  reason: string | null;
  /** Our transaction: the swap and the receipt, or null when skipped or not yet sent. */
  txHash: string | null;
  receiptNote: string | null;
  atSeconds: number;
}

/** One attack of the lab (docs/internal/04-test.md). scripts/lab.ts writes the five to evidence/lab.json. */
export interface LabRun {
  /** "attack-1" to "attack-5". */
  id: string;
  attack: number;
  outcome: "pending" | "as-expected" | "unexpected";
  txHashes: string[];
  /** How the chain shows it: balances, events, counters. */
  evidence: string;
  atSeconds: number;
}

export type Watching = "live" | "polling" | "down";

export interface DaemonState {
  blockHeight: number;
  watching: Watching;
  level: Level;
  leaders: Leader[];
  /** Last 50 swaps per trader address, oldest first. */
  swapsByTrader: Map<string, AmmSwap[]>;
  followers: Follower[];
  /** Newest first. */
  copies: CopyRecord[];
  listeners: Set<(type: string, data: unknown) => void>;
}

export function createState(followers: Omit<Follower, "stopped" | "spentTodayUqor" | "copies" | "skipped" | "lastCopyAtSeconds">[]): DaemonState {
  return {
    blockHeight: 0,
    watching: "down",
    level: "B",
    leaders: [],
    swapsByTrader: new Map(),
    followers: followers.map((f) => ({ ...f, stopped: false, spentTodayUqor: 0n, copies: 0, skipped: 0, lastCopyAtSeconds: null })),
    copies: [],
    listeners: new Set(),
  };
}

const HISTORY_PER_TRADER = 50;

/**
 * Adds a swap to its trader's history: oldest first, at most 50, no duplicates. Both the eye (live
 * swaps of followed traders) and the index (history of everyone) write here, in any order.
 */
export function rememberSwap(state: DaemonState, swap: AmmSwap): void {
  const history = state.swapsByTrader.get(swap.sender) ?? [];
  if (history.some((s) => s.txHash === swap.txHash && s.msgIndex === swap.msgIndex)) return;
  history.push(swap);
  history.sort((a, b) => (a.height < b.height ? -1 : a.height > b.height ? 1 : a.msgIndex - b.msgIndex));
  if (history.length > HISTORY_PER_TRADER) history.splice(0, history.length - HISTORY_PER_TRADER);
  state.swapsByTrader.set(swap.sender, history);
}

/** Push to the stream subscribers. Returns an unsubscribe function. */
export function subscribe(state: DaemonState, listener: (type: string, data: unknown) => void): () => void {
  state.listeners.add(listener);
  return () => state.listeners.delete(listener);
}

export function emit(state: DaemonState, type: string, data: unknown): void {
  for (const listener of state.listeners) listener(type, data);
}
