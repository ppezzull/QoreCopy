// The daemon's memory: the eye, the brain and the hand write, the API reads. No database.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AmmSwap, Leader } from "@qorecopy/core";

export type Level = "A" | "B";

/** A mirror account: its address and what it spent today. The daily cap is per account, shared by every trader it follows. */
export interface Mirror {
  /** The account name in the environment, for example "follower-1". */
  id: string;
  /** The account on chain, qor1... */
  account: string;
  spentTodayUqor: bigint;
}

/** One mirror account following one trader. */
export interface Follower {
  /** The trader's address: a trader is followed at most once, so it names the pair. */
  id: string;
  /** The mirror account, by name. */
  mirror: string;
  trader: string;
  stopped: boolean;
  level: Level;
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
  mirrors: Mirror[];
  /** The followed traders, changed at runtime by the API. */
  followers: Follower[];
  /** Newest first. */
  copies: CopyRecord[];
  listeners: Set<(type: string, data: unknown) => void>;
}

export function createState(
  mirrors: Omit<Mirror, "spentTodayUqor">[],
  followed: { mirror: string; trader: string; level: Level }[] = [],
): DaemonState {
  return {
    blockHeight: 0,
    watching: "down",
    level: "B",
    leaders: [],
    swapsByTrader: new Map(),
    mirrors: mirrors.map((m) => ({ ...m, spentTodayUqor: 0n })),
    followers: followed.map((f) => ({ ...f, id: f.trader, stopped: false, copies: 0, skipped: 0, lastCopyAtSeconds: null })),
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

/** The followed pairs on disk, so they survive a restart. Null when the file does not exist yet. */
export async function readFollows(file: string): Promise<{ mirror: string; trader: string }[] | null> {
  try {
    return JSON.parse(await readFile(file, "utf8")) as { mirror: string; trader: string }[];
  } catch (e) {
    // A damaged file must not be overwritten with the examples: the daemon stops instead.
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`the follows file ${file} is not valid JSON`);
  }
}

export async function writeFollows(file: string, followers: Follower[]): Promise<void> {
  const pairs = followers.map(({ mirror, trader }) => ({ mirror, trader }));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file, JSON.stringify(pairs));
}
