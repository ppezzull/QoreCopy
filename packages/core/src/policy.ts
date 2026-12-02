// The Cervello: pure, deterministic decision on whether to copy a trader swap,
// and at what minimum output. Rules in the documented order
// (docs/internal/02-architettura.md, "Il Cervello"): the first that trips skips the copy.
// No clock, no randomness: time comes in as `nowSeconds`.

import type { AmmSwap } from "./amm.ts";

export interface TokenInfo {
  name: string;
  decimals: number;
}

export interface PolicyConfig {
  /** Fixed copy size, in base units of the token the follower spends (uqor). */
  copySize: bigint;
  /** Daily budget: copy sizes plus fee estimates, same units. */
  dailyCap: bigint;
  cooldownSeconds: number;
  /** Rule 4: max trader swap as a fraction of the pool reserve of the same token. */
  maxTraderFractionBps: number;
  /** Rule 7: max price impact reported by the quote endpoint. */
  maxImpactBps: number;
  slippageToleranceBps: number;
  allowedPoolIds: readonly number[];
  /** Names and decimals by denom, exactly as they appear in `amm_swap` events. */
  tokens: Record<string, TokenInfo>;
}

export const defaultPolicyConfig: PolicyConfig = {
  copySize: 500_000n, // 0.5 QOR
  dailyCap: 30_000_000n, // 30 QOR
  cooldownSeconds: 60,
  maxTraderFractionBps: 100, // 1%
  maxImpactBps: 200, // 2%, the chain itself cuts at 500
  slippageToleranceBps: 100, // 1%
  allowedPoolIds: [2, 4, 6, 7],
  tokens: {
    uqor: { name: "QOR", decimals: 6 },
    "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA": { name: "fUSD", decimals: 6 },
    "erc20:0x4604e7E45b2ecdbfbDc157103f5B2b62cb16451A": { name: "fBTC", decimals: 8 },
    "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28": { name: "fETH", decimals: 18 },
    "erc20:0xa5b3c3Fb92E2E89555F9909b9004C65F3542eE23": { name: "QWAKK", decimals: 6 },
    "erc20:0x36a4D630898e22dedD8eF5978FC8C527D1698456": { name: "QCAT", decimals: 6 },
  },
};

/** The mirror account for one trader, as the daemon keeps it in memory. */
export interface FollowerState {
  stopped: boolean;
  /** The one trader this follower copies; any other sender trips rule 1. */
  trader: string;
  /** Balance of the input token of the current swap, in base units. */
  tokenInBalance: bigint;
  /** Spent today, copy sizes plus fee estimates, same units as the config cap. */
  spentToday: bigint;
  /** Unix seconds of the last copy for this trader, null if none yet. */
  lastCopyAtSeconds: number | null;
}

export interface Quote {
  /** From the quote endpoint `GET /qorechain/amm/v1/quote/exact_in`. */
  amountOut: bigint;
  /** Same endpoint: price impact of OUR copy size, in basis points. */
  impactBps: number;
  /** Fee counted against the daily budget, in uqor. The daemon passes the most its transaction can cost. */
  fee: bigint;
  /** Reserve of the input token in the pool. The quote endpoint does not return
   *  reserves: the daemon fetches it from `GET /qorechain/amm/v1/pools/{id}`. */
  poolReserveIn: bigint;
}

export type Decision =
  | { action: "copy"; amountIn: bigint; minOut: bigint }
  | { action: "skip"; rule: number; reason: string };

export interface DecisionInput {
  config: PolicyConfig;
  follower: FollowerState;
  swap: AmmSwap;
  quote: Quote;
  /** Unix seconds, supplied by the caller: the pure function never reads the clock. */
  nowSeconds: number;
  /**
   * Value in uqor of the copy, counted against the daily budget. Defaults to `config.copySize`,
   * which is in uqor; the daemon sets it when the trader spends another token and the copy
   * is sized in that token (config.copySize overridden per call).
   */
  copyValue?: bigint;
}

const skip = (rule: number, reason: string): Decision => ({ action: "skip", rule, reason });

/** Eight rules in the documented order; the first that trips skips the copy. */
export function decide(input: DecisionInput): Decision {
  const { config, follower, swap, quote } = input;

  if (follower.stopped) return skip(1, "stopped");
  if (swap.sender !== follower.trader) return skip(1, "trader-not-followed");
  if (!config.allowedPoolIds.includes(swap.poolId)) return skip(2, "pool-not-allowed");
  if (
    follower.lastCopyAtSeconds !== null &&
    input.nowSeconds - follower.lastCopyAtSeconds < config.cooldownSeconds
  ) {
    return skip(3, "cooldown");
  }
  // Fraction of the pool reserve of the same token the trader is spending.
  if (swap.amountIn * 10_000n > quote.poolReserveIn * BigInt(config.maxTraderFractionBps)) {
    return skip(4, "trader-swap-too-big");
  }
  // The copy is all or nothing: too little balance means skip, never a partial copy.
  if (follower.tokenInBalance < config.copySize) return skip(5, "insufficient-balance");
  if (follower.spentToday + (input.copyValue ?? config.copySize) + quote.fee > config.dailyCap) {
    return skip(6, "daily-cap");
  }
  if (quote.amountOut <= 0n) return skip(7, "zero-output");
  if (quote.impactBps >= config.maxImpactBps) return skip(7, "impact-too-high");

  // Rule 8: the limit for MsgSwapExactIn, quote minus tolerance, rounded down.
  const minOut = quote.amountOut - (quote.amountOut * BigInt(config.slippageToleranceBps)) / 10_000n;
  return { action: "copy", amountIn: config.copySize, minOut };
}

/**
 * Cost of the lag in basis points: our price / trader price - 1.
 * Both arguments are the same price, the input token paid per unit of the OUTPUT
 * token (for example uqor per whole fBTC), in the same scale, ours and the
 * trader's. A positive lag means we paid more than the trader.
 * Integer division truncates toward zero.
 */
export function lagBps(traderPrice: bigint, ourPrice: bigint): number {
  return Number(((ourPrice - traderPrice) * 10_000n) / traderPrice);
}

export interface ReceiptInput {
  trader: string;
  poolId: number;
  tokenIn: string;
  amountIn: bigint;
  tokenOut: string;
  amountOut: bigint;
  /** Hash of the trader transaction, uppercase as returned by tx_search. */
  txHash: string;
}

const printableAscii = /^[\x20-\x7E]+$/;

/**
 * Receipt note for the on-chain journal, format from docs/internal/02-architettura.md.
 * The journal accepts 1 to 140 printable ASCII characters, no `"` and no `\`:
 * throws on anything else instead of emitting a note the chain would reject.
 */
export function receiptNote(r: ReceiptInput): string {
  const fields = [r.trader, r.tokenIn, r.tokenOut, r.txHash];
  for (const f of fields) {
    if (!printableAscii.test(f) || f.includes('"') || f.includes("\\")) {
      throw new Error(`receipt field not printable ASCII without " or \\: ${JSON.stringify(f)}`);
    }
  }
  const note =
    `qc1|t:${r.trader.slice(0, 10)}|p:${r.poolId}` +
    `|a:${r.tokenIn}:${r.amountIn}:${r.tokenOut}:${r.amountOut}` +
    `|h:${r.txHash.slice(0, 8)}`;
  if (note.length > 140) throw new Error(`receipt too long: ${note.length}`);
  return note;
}

export interface ParsedReceipt {
  /** First characters of the trader address, as `receiptNote` stores them. */
  traderPrefix: string;
  poolId: number;
  tokenIn: string;
  /** The copy size written into the note, in base units of `tokenIn`. */
  amountIn: bigint;
  tokenOut: string;
  /** The quoted output written into the note. */
  amountOut: bigint;
  /** First characters of the trader's transaction hash. */
  txHashPrefix: string;
}

const RECEIPT = /^qc1\|t:([^|]+)\|p:(\d+)\|a:([^:]+):(\d+):(.+):(\d+)\|h:([0-9A-Fa-f]+)$/;

/** The receipt note read back. Null when it is not one of ours. */
export function parseReceiptNote(note: string): ParsedReceipt | null {
  const m = RECEIPT.exec(note);
  if (!m) return null;
  return {
    traderPrefix: m[1],
    poolId: Number(m[2]),
    tokenIn: m[3],
    amountIn: BigInt(m[4]),
    tokenOut: m[5],
    amountOut: BigInt(m[6]),
    txHashPrefix: m[7].toUpperCase(),
  };
}
