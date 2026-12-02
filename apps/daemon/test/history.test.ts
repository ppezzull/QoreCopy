import { afterEach, describe, expect, it, vi } from "vitest";
import type { AmmSwap } from "@qorecopy/core";
import { poolReserves } from "../src/hand.ts";
import { HISTORY_PER_TRADER, createState, rememberSwap } from "../src/state.ts";

const swap = (height: bigint, msgIndex = 0, txHash = "H" + height): AmmSwap => ({
  txHash,
  height,
  msgIndex,
  poolId: 2,
  sender: "qor1trader",
  denomIn: "uqor",
  denomOut: "erc20:0xabc",
  amountIn: 1n,
  amountOut: 1n,
  feeBps: 30,
});

describe("rememberSwap", () => {
  it("keeps a trader's swaps oldest first, whatever order they arrive in", () => {
    const state = createState([]);
    for (const h of [30n, 10n, 20n]) rememberSwap(state, swap(h));
    expect(state.swapsByTrader.get("qor1trader")!.map((s) => s.height)).toEqual([10n, 20n, 30n]);
  });

  it("ignores a swap it already has", () => {
    const state = createState([]);
    rememberSwap(state, swap(10n));
    rememberSwap(state, swap(10n));
    rememberSwap(state, swap(10n, 1)); // same transaction, another message: a different swap
    expect(state.swapsByTrader.get("qor1trader")).toHaveLength(2);
  });

  it("keeps the latest HISTORY_PER_TRADER", () => {
    const state = createState([]);
    const n = BigInt(HISTORY_PER_TRADER);
    for (let h = 1n; h <= n + 10n; h++) rememberSwap(state, swap(h));
    const kept = state.swapsByTrader.get("qor1trader")!;
    expect(kept).toHaveLength(HISTORY_PER_TRADER);
    expect(kept[0].height).toBe(11n);
    expect(kept[HISTORY_PER_TRADER - 1].height).toBe(n + 10n);
  });
});

describe("poolReserves", () => {
  afterEach(() => vi.unstubAllGlobals());
  const answer = (body: unknown) => vi.stubGlobal("fetch", async () => new Response(JSON.stringify(body)));

  it("reads the pool as the chain wraps it", async () => {
    answer({ pool: { token_a: "erc20:0xabc", token_b: "uqor", reserve_a: "199963365", reserve_b: "57187234783" } });
    expect(await poolReserves(2)).toEqual({ "erc20:0xabc": 199963365n, uqor: 57187234783n });
  });

  it("still reads an unwrapped pool", async () => {
    answer({ token_a: "a", token_b: "uqor", reserve_a: "1", reserve_b: "2" });
    expect(await poolReserves(2)).toEqual({ a: 1n, uqor: 2n });
  });

  it("says so when the answer has no reserves, instead of a BigInt error", async () => {
    answer({ code: 5, message: "not found" });
    await expect(poolReserves(9)).rejects.toThrow("pool 9: no reserves in the answer");
  });
});
