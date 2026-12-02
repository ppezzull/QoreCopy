import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { parseAmmSwap, swapsInTxs, type RpcTransaction } from "../src/index.ts";

interface Leader {
  addr: string;
  n: number;
}

// 1,500 real AMM transactions of 2026-11-29, as returned by tx_search.
const txs: RpcTransaction[] = JSON.parse(
  gunzipSync(readFileSync(new URL("../../../fixtures/amm-swaps-2026-11-29.json.gz", import.meta.url))).toString(),
);

describe("amm_swap events in the fixture", () => {
  const swaps = swapsInTxs(txs);

  it("counts 1,466 swaps in 1,500 transactions", () => {
    expect(txs).toHaveLength(1500);
    expect(swaps).toHaveLength(1466);
  });

  it("parses every field of a swap", () => {
    const s = swaps[0];
    expect(s).toMatchObject({
      txHash: txs.find((t) => t.tx_result.events?.some((e) => e.type === "amm_swap"))!.hash,
      poolId: 1,
      sender: "qor1a97tldp0xjef47kz36u6kgkex7sqdmxzxgc36y",
      denomIn: "uqor",
      denomOut: "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28",
      amountIn: 10000n,
      amountOut: 9871n,
      feeBps: 30,
      msgIndex: 0,
    });
  });

  it("gives the three followed traders the swap counts of the leaders fixture", () => {
    const leaders: Leader[] = JSON.parse(
      readFileSync(new URL("../../../fixtures/amm-leaders-2026-11-29.json", import.meta.url)).toString(),
    );
    const bySender = new Map<string, number>();
    for (const s of swaps) bySender.set(s.sender, (bySender.get(s.sender) ?? 0) + 1);
    for (const l of leaders.slice(0, 3)) expect(bySender.get(l.addr)).toBe(l.n);
  });
});

describe("a swap sent through authz", () => {
  // The amm_swap event of the production copy 54573080… (a MsgExec), as the chain reports it.
  const attrs = { pool_id: "2", sender: "qor1nysn99yq5v4edxa0uzc8w65mfpw676nqlaqllf", denom_in: "uqor", denom_out: "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA", amount_in: "500000", amount_out: "364759", fee_bps: "30", msg_index: "0" };
  const event = (extra: Record<string, string>) => ({ type: "amm_swap", attributes: Object.entries({ ...attrs, ...extra }).map(([key, value]) => ({ key, value })) });

  it("is flagged when the event carries authz_msg_index, and not otherwise", () => {
    expect(parseAmmSwap("H", 1n, event({ authz_msg_index: "0" }))?.viaAuthz).toBe(true);
    expect(parseAmmSwap("H", 1n, event({}))?.viaAuthz).toBeUndefined();
  });
});
