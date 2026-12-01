// The daemon's memory: the eye, the brain and the hand write, the API reads. No database.
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import type { AmmSwap, Leader } from "@qorecopy/core";

export type Level = "A" | "B";

/** A mirror account: an account whose key the daemon holds. */
export interface Mirror {
  /** The account name in the environment, for example "follower-1". */
  id: string;
  /** The account on chain, qor1... */
  account: string;
}

/** One account following one trader. The account pays for the copies and receives what they buy. */
export interface Follower {
  /** Names the pair: the trader for a mirror account, `account:trader` for a wallet user. */
  id: string;
  /** The mirror account, by name, when the daemon holds the key; null for a wallet user, whose swaps go through the relayer. */
  mirror: string | null;
  /** The paying account on chain, qor1...: the mirror account's address or the user's own wallet. */
  account: string;
  trader: string;
  /** Only swaps in a later block are copied: nothing from before the follow, nothing replayed at startup. */
  sinceHeight: bigint;
  /** The daily budget is per followed trader and restarts at each UTC day. */
  spentTodayUqor: bigint;
  budgetDay: number | null;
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
  /** The paying account and the trader copied, so a record still reads after the pair is gone. */
  account: string;
  trader: string;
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
  /** What each paying account spent in a UTC day: the daily cap is per account, whatever and however many traders it follows. */
  accountSpend: Map<string, { day: number; uqor: bigint }>;
  /** Newest first. */
  copies: CopyRecord[];
  listeners: Set<(type: string, data: unknown) => void>;
}

/** What is kept on disk about a pair. `account` is absent for a mirror account: its address comes from the key. */
export interface Pair {
  mirror: string | null;
  account?: string;
  trader: string;
}

/** A new pair. A wallet user may follow a trader a mirror account follows too, so its id carries the account. */
export function newFollower(pair: Required<Pair>, level: Level, sinceHeight: bigint): Follower {
  return {
    id: pair.mirror ? pair.trader : `${pair.account}:${pair.trader}`,
    ...pair,
    sinceHeight,
    spentTodayUqor: 0n,
    budgetDay: null,
    stopped: false,
    level,
    copies: 0,
    skipped: 0,
    lastCopyAtSeconds: null,
  };
}

export function createState(mirrors: Mirror[], followed: (Pair & { level: Level })[] = [], sinceHeight = 0n): DaemonState {
  const address = (f: Pair) => f.account ?? mirrors.find((m) => m.id === f.mirror)?.account ?? "";
  return {
    blockHeight: 0,
    watching: "down",
    level: "B",
    leaders: [],
    swapsByTrader: new Map(),
    mirrors,
    followers: followed.map((f) => newFollower({ mirror: f.mirror, account: address(f), trader: f.trader }, f.level, sinceHeight)),
    accountSpend: new Map(),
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

/** What a paying account has spent on UTC day `day`. The cap outlives the pair that spent it: an unfollow gives no budget back. */
export function spentToday(state: DaemonState, account: string, day: number): bigint {
  const spent = state.accountSpend.get(account);
  return spent?.day === day ? spent.uqor : 0n;
}

export function addSpend(state: DaemonState, account: string, day: number, uqor: bigint): void {
  state.accountSpend.set(account, { day, uqor: spentToday(state, account, day) + uqor });
}

const ADDRESS = /^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;

/**
 * The followed pairs on disk, so they survive a restart. Null when the file does not exist yet.
 * Entries the daemon cannot act on (a mirror account it has no key for, a malformed address, a
 * pair listed twice) are dropped and named, so one bad line does not take the API down.
 */
export async function readFollows(file: string, mirrors: string[] = []): Promise<Pair[] | null> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    // A damaged file must not be overwritten with the examples: the daemon stops instead.
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw new Error(`the follows file ${file} is not valid JSON`);
  }
  if (!Array.isArray(raw)) throw new Error(`the follows file ${file} is not a list`);
  const seen = new Set<string>();
  const pairs: Pair[] = [];
  for (const e of raw as Partial<Pair>[]) {
    const mirror = e?.mirror ?? null;
    const good =
      typeof e?.trader === "string" &&
      ADDRESS.test(e.trader) &&
      (mirror === null ? typeof e.account === "string" && ADDRESS.test(e.account) : mirrors.includes(mirror));
    // A trader is followed once across the mirror accounts, and once per wallet.
    const key = `${mirror === null ? e?.account : "mirror"}:${e?.trader}`;
    if (!good || seen.has(key)) {
      console.error(`follows file: dropped ${JSON.stringify(e).slice(0, 160)}`);
      continue;
    }
    seen.add(key);
    pairs.push(mirror === null ? { mirror, account: e.account, trader: e.trader! } : { mirror, trader: e.trader! });
  }
  return pairs;
}

/** Written whole to a second file, then renamed over the first: a crash never leaves half a file. */
export async function writeFollows(file: string, followers: Follower[]): Promise<void> {
  const pairs: Pair[] = followers.map(({ mirror, account, trader }) => (mirror === null ? { mirror, account, trader } : { mirror, trader }));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(pairs));
  await rename(`${file}.tmp`, file);
}
