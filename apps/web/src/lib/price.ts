// QOR price series from real swaps in ONE pool: every swap there is one price point, "how much of
// the other token one QOR bought or cost". Pools are never mixed: their prices disagree on testnet.
import { decimalsOf } from "./format";
import type { Swap } from "./types";

export type PricePoint = { height: number; price: number; side: "buy" | "sell"; txHash: string };

const units = (amount: string, token: string) => Number(amount) / 10 ** decimalsOf(token);
const otherSide = (s: Swap) => (s.tokenIn === "QOR" ? s.tokenOut : s.tokenOut === "QOR" ? s.tokenIn : null);

// The pool to chart (an fUSD pool if traded, since a stable quote reads as a price; else the pool
// with the most swaps) and its series, oldest first.
export function qorSeries(swaps: Swap[]): { quote: string; pool: string; points: PricePoint[] } | null {
  const pools = new Map<string, { quote: string; n: number }>();
  for (const s of swaps) {
    const quote = otherSide(s);
    if (!quote) continue;
    const key = String(s.poolId);
    pools.set(key, { quote, n: (pools.get(key)?.n ?? 0) + 1 });
  }
  const ranked = [...pools.entries()].sort((a, b) => Number(b[1].quote === "fUSD") - Number(a[1].quote === "fUSD") || b[1].n - a[1].n);
  if (!ranked.length) return null;
  const [pool, { quote }] = ranked[0];
  const rows: { p: PricePoint; idx: number }[] = [];
  for (const s of swaps) {
    if (String(s.poolId) !== pool || otherSide(s) !== quote) continue;
    const sell = s.tokenIn === "QOR"; // gave QOR, got quote
    const qor = units(sell ? s.amountIn : s.amountOut, "QOR");
    const q = units(sell ? s.amountOut : s.amountIn, quote);
    if (qor > 0 && q > 0) rows.push({ p: { height: Number(s.height), price: q / qor, side: sell ? "sell" : "buy", txHash: s.txHash }, idx: s.msgIndex });
  }
  rows.sort((a, b) => a.p.height - b.p.height || a.idx - b.idx);
  return rows.length ? { quote, pool, points: rows.map((r) => r.p) } : null;
}
