// The "Indice": trader leaderboard rebuilt in memory from AMM transaction pages.
// Faithful port of scripts/amm-leaders.py; its committed output for the fixture is
// fixtures/amm-leaders-2026-11-29.json, which the test compares row by row.

import type { RpcTransaction } from "./amm.ts";

export interface Leader {
  addr: string;
  /** Swap count. */
  n: number;
  /** Total traded volume in QOR, from median prices read off the swaps themselves. */
  volQOR: number;
  /** Swaps that bought QOR. */
  inQOR: number;
  /** A -> B followed within the next 5 swaps by B -> A on the same pool. */
  roundtrips: number;
  /** Liquidity-added events. */
  liq: number;
  /** Pools created. */
  createdPools: number;
  /** Pool id -> swap count, most frequent first. */
  pools: Record<string, number>;
  /** Top 4 pairs, "in>out" -> swap count, most frequent first. */
  pairs: Record<string, number>;
  lastSwapMinAgo: number;
  spanDays: number;
  swapsPerDay: number;
  lastTx: string;
}

// Token table from docs/internal/07-riferimenti.md ("AMM nativo"); unknown denoms
// default to 18 decimals and a "T:" name built from the last 6 characters of the denom.
const TOKENS: Record<string, { decimals: number; name: string }> = {
  uqor: { decimals: 6, name: "QOR" },
  "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA": { decimals: 6, name: "fUSD" },
  "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28": { decimals: 18, name: "fETH" },
  "erc20:0x4604e7E45b2ecdbfbDc157103f5B2b62cb16451A": { decimals: 8, name: "fBTC" },
};

/** QoreChain block time in seconds, from docs/internal/07-riferimenti.md. */
export const BLOCK_SECONDS = 1.3;

interface Swap {
  height: number;
  /** Pool id kept as the string the events carry, so the pools keys match the reference. */
  pool: string;
  tokenIn: string;
  tokenOut: string;
  amountIn: number;
  amountOut: number;
  hash: string;
}

// Floating point is used here only because the Python reference uses it for prices and
// rounded display numbers; raw event amounts go through Number only at that conversion.
function pyRound(x: number, digits = 0): number {
  const f = 10 ** digits;
  const y = x * f;
  const floor = Math.floor(y);
  const frac = y - floor;
  const r = frac > 0.5 || (frac === 0.5 && floor % 2 !== 0) ? floor + 1 : floor;
  return r / f;
}

const divisor = (denom: string) => 10 ** (TOKENS[denom] ?? { decimals: 18 }).decimals;
const tokenName = (denom: string) => TOKENS[denom]?.name ?? `T:${denom.slice(-6)}`;

function countTop(values: string[], atMost: number): Record<string, number> {
  const c = new Map<string, number>();
  for (const v of values) c.set(v, (c.get(v) ?? 0) + 1);
  // Counter.most_common: stable sort by count, ties keep first-seen order.
  return Object.fromEntries([...c.entries()].sort((a, b) => b[1] - a[1]).slice(0, atMost));
}

/** Rebuilds the leaderboard from `tx_search` pages; pure, no state. A sender with no swaps gets no row. */
export function buildLeaders(txs: RpcTransaction[], nowHeight: number): Leader[] {
  // Per-trader state in first-appearance order, like the Python defaultdict.
  const traders = new Map<string, { swaps: Swap[]; liq: number; created: number }>();
  const traderOf = (addr: string) => {
    let s = traders.get(addr);
    if (!s) {
      s = { swaps: [], liq: 0, created: 0 };
      traders.set(addr, s);
    }
    return s;
  };

  for (const tx of txs) {
    const height = Number(tx.height);
    for (const e of tx.tx_result.events ?? []) {
      const a: Record<string, string> = {};
      for (const { key, value } of e.attributes) a[key] = value;
      if (e.type === "amm_swap") {
        traderOf(a.sender).swaps.push({
          height,
          pool: a.pool_id,
          tokenIn: tokenName(a.denom_in),
          tokenOut: tokenName(a.denom_out),
          amountIn: Number(a.amount_in) / divisor(a.denom_in),
          amountOut: Number(a.amount_out) / divisor(a.denom_out),
          hash: tx.hash,
        });
      } else if (e.type === "amm_liquidity_added") {
        traderOf(a.sender).liq += 1;
      } else if (e.type === "amm_pool_created") {
        traderOf(a.sender).created += 1;
      }
    }
  }

  // Median price in QOR of each (pool, token), read from the swaps themselves.
  // The Python reference appends amountIn/amountOut on the sell side too, where the true
  // price would be amountOut/amountIn: kept as-is so the numbers match the reference.
  const px = new Map<string, number[]>();
  const pushPx = (key: string, price: number) => {
    const list = px.get(key);
    if (list) list.push(price);
    else px.set(key, [price]);
  };
  for (const s of traders.values())
    for (const z of s.swaps) {
      if (z.tokenIn === "QOR" && z.amountOut > 0) pushPx(`${z.pool}|${z.tokenOut}`, z.amountIn / z.amountOut);
      else if (z.tokenOut === "QOR" && z.amountIn > 0) pushPx(`${z.pool}|${z.tokenIn}`, z.amountIn / z.amountOut);
    }
  const med = new Map<string, number>();
  for (const [key, v] of px) {
    const sorted = [...v].sort((a, b) => a - b);
    med.set(key, sorted[Math.floor(sorted.length / 2)]);
  }
  const qor = (token: string, pool: string, amount: number) =>
    token === "QOR" ? amount : amount * (med.get(`${pool}|${token}`) ?? 0);

  const rows: Leader[] = [];
  for (const [addr, s] of traders) {
    // Oldest first, whatever order the pages came in: tx_search pages can arrive newest first, and the
    // span, the last-swap age and lastTx below read sw[0] as the first swap and the end as the last.
    const sw = [...s.swaps].sort((a, b) => a.height - b.height);
    if (sw.length === 0) continue;
    let vol = 0;
    for (const z of sw) vol += qor(z.tokenIn, z.pool, z.amountIn) + qor(z.tokenOut, z.pool, z.amountOut);
    let roundtrips = 0;
    for (let i = 0; i < sw.length; i++)
      for (const w of sw.slice(i + 1, i + 6))
        if (w.pool === sw[i].pool && w.tokenIn === sw[i].tokenOut && w.tokenOut === sw[i].tokenIn) roundtrips += 1;
    const days = Math.max(((nowHeight - sw[0].height) * BLOCK_SECONDS) / 86400, 0.1);
    rows.push({
      addr,
      n: sw.length,
      volQOR: pyRound(vol),
      inQOR: sw.filter((z) => z.tokenIn === "QOR").length,
      roundtrips,
      liq: s.liq,
      createdPools: s.created,
      pools: countTop(sw.map((z) => z.pool), sw.length),
      pairs: countTop(sw.map((z) => `${z.tokenIn}>${z.tokenOut}`), 4),
      lastSwapMinAgo: pyRound(((nowHeight - sw[sw.length - 1].height) * BLOCK_SECONDS) / 60),
      spanDays: pyRound(days, 1),
      swapsPerDay: pyRound(sw.length / days, 1),
      lastTx: sw[sw.length - 1].hash,
    });
  }
  // Stable sort: ties keep first-appearance order, like Python's sort on -n.
  return rows.sort((a, b) => b.n - a.n);
}
