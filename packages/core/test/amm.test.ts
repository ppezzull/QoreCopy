import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { swapsInTxs, type RpcTransaction } from "../src/index.ts";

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
