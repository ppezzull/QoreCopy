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
  /** This trader's plan. Absent fields use the daemon policy. */
  copySize?: bigint;
  dailyCap?: bigint;
  cooldownSeconds?: number;
  maxImpactBps?: number;
  slippageToleranceBps?: number;
}

/** The editable part of a follow, as it is stored in the follows file. Amounts are decimal uqor. */
export interface FollowPlan {
  copySize?: string;
  dailyCap?: string;
  cooldownSeconds?: number;
  maxImpactBps?: number;
  slippageToleranceBps?: number;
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
  /** The wallet that started the run. Absent on rows written before runs were kept per wallet. */
  account?: string;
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
  /** What each paying account spent in a UTC day. The cap is the follower's own counter, not this total. */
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
  /** Written only when true: a pair the user stopped stays stopped after a restart. */
  stopped?: boolean;
}

/** A new pair. A wallet user may follow a trader a mirror account follows too, so its id carries the account. */
export function newFollower(pair: Required<Omit<Pair, "stopped">>, level: Level, sinceHeight: bigint): Follower {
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

export function createState(mirrors: Mirror[], followed: (Pair & FollowPlan & { level: Level })[] = [], sinceHeight = 0n): DaemonState {
  const address = (f: Pair) => f.account ?? mirrors.find((m) => m.id === f.mirror)?.account ?? "";
  return {
    blockHeight: 0,
    watching: "down",
    level: "B",
    leaders: [],
    swapsByTrader: new Map(),
    mirrors,
    followers: followed.map((f) => {
      const follower = newFollower({ mirror: f.mirror, account: address(f), trader: f.trader }, f.level, sinceHeight);
      applyPlan(follower, f);
      follower.stopped = f.stopped === true;
      return follower;
    }),
    accountSpend: new Map(),
    copies: [],
    listeners: new Set(),
  };
}

/** Swaps kept per trader: the whole testnet history fits (a few thousand swaps in all), for the account journey. */
export const HISTORY_PER_TRADER = 2000;

/**
 * Adds a swap to its trader's history: oldest first, at most HISTORY_PER_TRADER, no duplicates. Both the eye (live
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
const UQOR = /^\d{1,15}$/;
/**
 * The smallest copy and the shortest cooldown a plan may be changed to (PATCH). Every wallet copy is
 * one relayer transaction in one shared queue: dust copies every block would let one person slow
 * everyone down. A plan saved before this floor is read back as it was: a user's own lower cap is
 * never replaced by the larger default.
 */
export const MIN_COPY_UQOR = 100_000n;
export const MIN_COOLDOWN_SECONDS = 30;

function boundedInt(value: unknown, max: number): number | undefined {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= max ? value : undefined;
}

/** Keeps a plan from the follows file. A bad field is left out; the pair itself stays. */
export function takePlan(e: Partial<FollowPlan> | null | undefined): FollowPlan {
  const plan: FollowPlan = {};
  if (e && typeof e.copySize === "string" && UQOR.test(e.copySize) && e.copySize !== "0") plan.copySize = e.copySize;
  if (e && typeof e.dailyCap === "string" && UQOR.test(e.dailyCap) && e.dailyCap !== "0") plan.dailyCap = e.dailyCap;
  const cooldown = boundedInt(e?.cooldownSeconds, 86_400);
  const impact = boundedInt(e?.maxImpactBps, 500);
  const slippage = boundedInt(e?.slippageToleranceBps, 1_000);
  if (cooldown !== undefined) plan.cooldownSeconds = cooldown;
  if (impact !== undefined) plan.maxImpactBps = impact;
  if (slippage !== undefined) plan.slippageToleranceBps = slippage;
  return plan;
}

export function applyPlan(follower: Follower, plan: FollowPlan): void {
  if (plan.copySize !== undefined) follower.copySize = BigInt(plan.copySize);
  if (plan.dailyCap !== undefined) follower.dailyCap = BigInt(plan.dailyCap);
  if (plan.cooldownSeconds !== undefined) follower.cooldownSeconds = plan.cooldownSeconds;
  if (plan.maxImpactBps !== undefined) follower.maxImpactBps = plan.maxImpactBps;
  if (plan.slippageToleranceBps !== undefined) follower.slippageToleranceBps = plan.slippageToleranceBps;
}

function planToJson(f: Follower): FollowPlan {
  const plan: FollowPlan = {};
  if (f.copySize !== undefined) plan.copySize = f.copySize.toString();
  if (f.dailyCap !== undefined) plan.dailyCap = f.dailyCap.toString();
  if (f.cooldownSeconds !== undefined) plan.cooldownSeconds = f.cooldownSeconds;
  if (f.maxImpactBps !== undefined) plan.maxImpactBps = f.maxImpactBps;
  if (f.slippageToleranceBps !== undefined) plan.slippageToleranceBps = f.slippageToleranceBps;
  return plan;
}

/**
 * The followed pairs on disk, so they survive a restart. Null when the file does not exist yet.
 * Entries the daemon cannot act on (a mirror account it has no key for, a malformed address, a
 * pair listed twice) are dropped and named, so one bad line does not take the API down.
 */
export async function readFollows(file: string, mirrors: string[] = []): Promise<(Pair & FollowPlan)[] | null> {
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
  const pairs: (Pair & FollowPlan)[] = [];
  for (const e of raw as Partial<Pair & FollowPlan>[]) {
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
    const plan = { ...takePlan(e), ...(e.stopped === true ? { stopped: true } : {}) };
    pairs.push(mirror === null ? { mirror, account: e.account, trader: e.trader!, ...plan } : { mirror, trader: e.trader!, ...plan });
  }
  return pairs;
}

/** Written whole to a second file, then renamed over the first: a crash never leaves half a file. */
export async function writeFollows(file: string, followers: Follower[]): Promise<void> {
  const pairs: (Pair & FollowPlan)[] = followers.map((f) => ({
    ...(f.mirror === null ? { mirror: f.mirror, account: f.account, trader: f.trader } : { mirror: f.mirror, trader: f.trader }),
    ...planToJson(f),
    ...(f.stopped ? { stopped: true } : {}),
  }));
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(pairs));
  await rename(`${file}.tmp`, file);
}

/** The pictures wallets picked, as the daemon saved them. A missing or damaged file is none: pictures are not worth a stopped daemon. */
export async function readProfiles(file: string): Promise<Record<string, { picture: number; banner: number }>> {
  let raw: unknown;
  try {
    raw = JSON.parse(await readFile(file, "utf8"));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error(`the profiles file ${file} is not valid JSON: starting with no picked pictures`);
    return {};
  }
  const out: Record<string, { picture: number; banner: number }> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  const pick = (n: unknown) => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 10;
  for (const [addr, v] of Object.entries(raw as Record<string, { picture?: unknown; banner?: unknown }>)) {
    if (/^qor1[0-9a-z]{38}$/.test(addr) && v && pick(v.picture) && pick(v.banner)) out[addr] = { picture: v.picture as number, banner: v.banner as number };
  }
  return out;
}

export async function writeProfiles(file: string, profiles: Record<string, { picture: number; banner: number }>): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(profiles));
  await rename(`${file}.tmp`, file);
}
