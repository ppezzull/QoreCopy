// Trading result of a list of swaps, in QOR, counted the conservative way: only what was closed.
// Per pool, buying a token with QOR opens a position at its QOR cost; selling it back for QOR
// closes part of it, and the realised result is proceeds minus the average cost of that part.
// Positions still open are reported at cost and never valued: on the testnet's thin pools a
// trader's own orders move the price, so a "current value" would mostly measure their own impact.
// Swaps with no QOR side cannot be counted in QOR, so they are left out and named.
import { decimalsOf } from "./format";
import type { Copy, Swap } from "./types";

export type Trade = { pool: string; tokenIn: string; amountIn: string; tokenOut: string; amountOut: string; seq: number };

const units = (amount: string, token: string) => Number(amount) / 10 ** decimalsOf(token);

export const swapTrades = (swaps: Swap[]): Trade[] =>
  swaps.map((s) => ({
    pool: String(s.poolId),
    tokenIn: s.tokenIn ?? "T:" + s.denomIn.slice(-6),
    amountIn: s.amountIn,
    tokenOut: s.tokenOut ?? "T:" + s.denomOut.slice(-6),
    amountOut: s.amountOut,
    seq: Number(s.height),
  }));

// Only copies that really went through count.
export const copyTrades = (copies: Copy[]): Trade[] =>
  copies
    .filter((c) => c.status === "copied" && c.copyAmountIn && c.copyAmountOut)
    .map((c) => ({
      pool: String(c.poolId),
      tokenIn: c.tokenIn,
      amountIn: c.copyAmountIn as string,
      tokenOut: c.tokenOut,
      amountOut: c.copyAmountOut as string,
      seq: Date.parse(c.at),
    }));

export type Pnl = {
  /** QOR made or lost on positions closed inside the list. */
  realised: number;
  /** Sells that closed a position opened inside the list. */
  closed: number;
  /** QOR spent on positions still open. */
  openCost: number;
  /** Sells of tokens bought before the list starts: their cost is unknown, so they are not counted. */
  unmatched: number;
  /** Swaps with a QOR side, out of `trades`. */
  counted: number;
  trades: number;
  /** Pairs with no QOR side. */
  leftOut: string[];
  /** The running realised result after each close, in order: the account's journey. */
  path: { seq: number; realised: number }[];
};

// Null when the list is empty or holds no swap with a QOR side.
export function pnlQor(trades: Trade[]): Pnl | null {
  const ordered = [...trades].sort((a, b) => a.seq - b.seq);
  const open: Record<string, { held: number; cost: number }> = {};
  const leftOut = new Set<string>();
  let realised = 0;
  let closed = 0;
  let unmatched = 0;
  let counted = 0;
  const path: Pnl["path"] = [];
  for (const t of ordered) {
    if (t.tokenIn !== "QOR" && t.tokenOut !== "QOR") {
      leftOut.add([t.tokenIn, t.tokenOut].sort().join("/"));
      continue;
    }
    counted++;
    const p = (open[t.pool] ??= { held: 0, cost: 0 });
    if (t.tokenIn === "QOR") {
      p.held += units(t.amountOut, t.tokenOut);
      p.cost += units(t.amountIn, "QOR");
      continue;
    }
    const sold = units(t.amountIn, t.tokenIn);
    const proceeds = units(t.amountOut, "QOR");
    if (p.held <= 0 || sold <= 0) {
      unmatched++;
      continue;
    }
    const part = Math.min(sold, p.held);
    const cost = (p.cost * part) / p.held;
    realised += (proceeds * part) / sold - cost;
    p.held -= part;
    p.cost -= cost;
    closed++;
    path.push({ seq: t.seq, realised });
  }
  if (counted === 0) return null;
  const openCost = Object.values(open).reduce((n, p) => n + p.cost, 0);
  if (!Number.isFinite(realised) || !Number.isFinite(openCost)) return null; // a malformed amount: say nothing rather than NaN
  return { realised, closed, openCost, unmatched, counted, trades: trades.length, leftOut: [...leftOut].sort(), path };
}
