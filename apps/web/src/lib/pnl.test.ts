import { describe, expect, it } from "vitest";
import { copyTrades, pnlQor, type Trade } from "./pnl";
import type { Copy } from "./types";

const t = (seq: number, pool: string, tokenIn: string, amountIn: string, tokenOut: string, amountOut: string): Trade => ({
  seq,
  pool,
  tokenIn,
  amountIn,
  tokenOut,
  amountOut,
});

describe("pnlQor", () => {
  it("counts only what was closed, at average cost, and reports the rest at cost", () => {
    const p = pnlQor([
      t(1, "2", "QOR", "10000000", "fUSD", "40000000"), // 10 QOR buys 40 fUSD: 0.25 QOR each
      t(2, "2", "fUSD", "20000000", "QOR", "6000000"), // sells 20 fUSD for 6 QOR: cost 5, result +1
    ]);
    expect(p?.realised).toBeCloseTo(1);
    expect(p?.closed).toBe(1);
    expect(p?.openCost).toBeCloseTo(5); // 20 fUSD still held, bought for 5 QOR
    expect(p?.leftOut).toEqual([]);
  });

  it("records the running result after each close, in order: the journey", () => {
    const p = pnlQor([
      t(3, "2", "fUSD", "20000000", "QOR", "4000000"), // second half sold for 4: cost 5, result -1, running 0
      t(1, "2", "QOR", "10000000", "fUSD", "40000000"),
      t(2, "2", "fUSD", "20000000", "QOR", "6000000"), // +1
    ]);
    expect(p?.path.map((x) => x.seq)).toEqual([2, 3]);
    expect(p?.path[0].realised).toBeCloseTo(1);
    expect(p?.path[1].realised).toBeCloseTo(0);
  });

  it("does not turn a price the trader pushed up into profit", () => {
    // Three buys in a thin pool, each at a worse price. Nothing sold: nothing realised.
    const p = pnlQor([
      t(1, "6", "QOR", "1000000", "QWAKK", "25000000"),
      t(2, "6", "QOR", "1000000", "QWAKK", "10000000"),
      t(3, "6", "QOR", "1000000", "QWAKK", "3000000"),
    ]);
    expect(p?.realised).toBe(0);
    expect(p?.closed).toBe(0);
    expect(p?.openCost).toBeCloseTo(3);
  });

  it("orders by sequence, whatever the order of the list", () => {
    const p = pnlQor([t(2, "2", "fUSD", "40000000", "QOR", "12000000"), t(1, "2", "QOR", "10000000", "fUSD", "40000000")]);
    expect(p?.realised).toBeCloseTo(2);
    expect(p?.openCost).toBeCloseTo(0);
  });

  it("keeps pools apart and does not count a sell whose buy is outside the list", () => {
    const p = pnlQor([
      t(1, "2", "QOR", "10000000", "fUSD", "40000000"),
      t(2, "4", "fBTC", "100000000", "QOR", "9000000"), // sold 1 fBTC bought earlier: cost unknown
      t(3, "3", "fUSD", "1000000", "fETH", "1"), // no QOR side
    ]);
    expect(p?.realised).toBe(0);
    expect(p?.unmatched).toBe(1);
    expect(p?.counted).toBe(2);
    expect(p?.leftOut).toEqual(["fETH/fUSD"]);
  });

  it("returns null with no trades, or when nothing has a QOR side", () => {
    expect(pnlQor([])).toBeNull();
    expect(pnlQor([t(1, "3", "fUSD", "1000000", "fETH", "1")])).toBeNull();
  });
});

describe("copyTrades", () => {
  it("keeps only copies that went through", () => {
    const base = { followerId: "f", account: "qor1me", trader: "qor1t", traderTxHash: "H", poolId: 2, tokenIn: "QOR", tokenOut: "fUSD", amountIn: "1", amountOut: "1", minOut: null, lagBps: null, rule: null, reason: null, txHash: null, receiptNote: null, at: "2026-11-30T10:00:00.000Z" };
    const copies: Copy[] = [
      { ...base, id: 1, status: "copied", copyAmountIn: "5000000", copyAmountOut: "20000000" },
      { ...base, id: 2, status: "skipped", copyAmountIn: null, copyAmountOut: null },
    ];
    expect(copyTrades(copies)).toHaveLength(1);
    expect(copyTrades(copies)[0].amountIn).toBe("5000000");
  });
});
