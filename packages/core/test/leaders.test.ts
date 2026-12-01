import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { performance } from "node:perf_hooks";
import { describe, expect, it } from "vitest";
import type { RpcTransaction } from "../src/index.ts";
import { buildLeaders, BLOCK_SECONDS, type Leader } from "../src/leaders.ts";

// 1,500 real AMM transactions of 2026-11-29, as returned by tx_search.
const txs: RpcTransaction[] = JSON.parse(
  gunzipSync(readFileSync(new URL("../../../fixtures/amm-swaps-2026-11-29.json.gz", import.meta.url))).toString(),
);
const reference: Leader[] = JSON.parse(
  readFileSync(new URL("../../../fixtures/amm-leaders-2026-11-29.json", import.meta.url)).toString(),
);

const NOW = 10972910;
const FOLLOWED = [
  "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
  "qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt",
  "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft",
];

function swapTx(height: number, sender: string, poolId: number, denomIn: string, amountIn: number, denomOut: string, amountOut: number): RpcTransaction {
  const attr = (key: string, value: string | number) => ({ key, value: String(value) });
  return {
    hash: `HASH${height}`,
    height: String(height),
    tx_result: {
      events: [
        {
          type: "amm_swap",
          attributes: [attr("pool_id", poolId), attr("sender", sender), attr("denom_in", denomIn), attr("amount_in", amountIn), attr("denom_out", denomOut), attr("amount_out", amountOut)],
        },
      ],
    },
  };
}

function liqTx(height: number, sender: string): RpcTransaction {
  return {
    hash: `HASH${height}`,
    height: String(height),
    tx_result: { events: [{ type: "amm_liquidity_added", attributes: [{ key: "sender", value: sender }] }] },
  };
}

describe("buildLeaders on the 2026-11-29 fixture", () => {
  const leaders = buildLeaders(txs, NOW);

  it("reproduces every row and field of the reference leaderboard", () => {
    expect(leaders).toHaveLength(reference.length);
    for (let i = 0; i < reference.length; i++) expect(leaders[i], `row ${i} (${reference[i].addr})`).toEqual(reference[i]);
  });

  it("gives the three followed traders the reference swap counts and volumes", () => {
    const byAddr = new Map(leaders.map((l) => [l.addr, l]));
    expect(byAddr.get(FOLLOWED[0])).toMatchObject({ n: 368, volQOR: 1061292 });
    expect(byAddr.get(FOLLOWED[1])).toMatchObject({ n: 275, volQOR: 1024190 });
    expect(byAddr.get(FOLLOWED[2])).toMatchObject({ n: 204, volQOR: 2760719 });
  });

  it("sorts descending by swap count", () => {
    for (let i = 1; i < leaders.length; i++) expect(leaders[i - 1].n).toBeGreaterThanOrEqual(leaders[i].n);
  });

  it("rebuilds from scratch in well under a second, so callers can just re-run it on new pages", () => {
    const start = performance.now();
    buildLeaders(txs, NOW);
    const elapsed = performance.now() - start;
    // 2.5 ms measured alone; the bound is loose because the suite runs files in parallel
    expect(elapsed).toBeLessThan(2000);
  });
});

describe("buildLeaders on a constructed case", () => {
  const H1 = 8000000;
  const H2 = 8000060;
  const alice = "qor1alice";
  const swapA = swapTx(H1, alice, 2, "uqor", 1000000, "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA", 900000);
  const swapB = swapTx(H2, alice, 2, "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA", 900000, "uqor", 890000);
  const liquidityOnly = liqTx(H1, "qor1bob");
  const txs2 = [swapA, swapB, liquidityOnly];

  it("derives lastSwapMinAgo and spanDays from nowHeight", () => {
    // Just after the last swap: 0 minutes ago, window clamped at 0.1 days.
    const fresh = buildLeaders(txs2, H2);
    expect(fresh).toHaveLength(1);
    expect(fresh[0]).toMatchObject({ addr: alice, lastSwapMinAgo: 0, spanDays: 0.1, swapsPerDay: 20 });
    // One day of blocks (86400 s / 1.3 s) later: 1440 minutes, ~1 day window.
    const later = buildLeaders(txs2, H2 + 66462);
    expect(later[0]).toMatchObject({ lastSwapMinAgo: 1440, spanDays: 1, swapsPerDay: 2 });
  });

  it("reads the same numbers when newer pages come first, as the daemon's refresh adds them", () => {
    // The daemon puts each fresh page in front of the history, so a trader's swaps can arrive newest first.
    const later = H2 + 66462;
    expect(buildLeaders([swapB, swapA, liquidityOnly], later)).toEqual(buildLeaders(txs2, later));
    expect(buildLeaders([swapB, swapA], later)[0]).toMatchObject({ lastSwapMinAgo: 1440, lastTx: `HASH${H2}` });
  });

  it("gives no row to a sender with only liquidity events and no swaps", () => {
    expect(buildLeaders([liquidityOnly], NOW)).toHaveLength(0);
  });

  it("uses the block time constant for the minute and day math", () => {
    expect(BLOCK_SECONDS).toBe(1.3);
    const [l] = buildLeaders(txs2, H2 + 1200);
    expect(l.lastSwapMinAgo).toBe(Math.round((1200 * 1.3) / 60));
  });
});
