import { describe, expect, it } from "vitest";
import { bucketize, inWindow, qorSeries, type PricePoint } from "./price";
import type { Swap } from "./types";

const swap = (height: number, tokenIn: string, amountIn: string, tokenOut: string, amountOut: string): Swap => ({
  txHash: "H" + height,
  height: String(height),
  msgIndex: 0,
  poolId: (tokenIn === "fETH" || tokenOut === "fETH" ? "1" : "2") as unknown as Swap["poolId"],
  sender: "qor1x",
  denomIn: tokenIn,
  denomOut: tokenOut,
  amountIn,
  amountOut,
  feeBps: 30,
  tokenIn,
  tokenOut,
});

describe("qorSeries", () => {
  it("prices QOR in the most traded quote token, oldest first", () => {
    const s = qorSeries([
      swap(30, "QOR", "2000000", "fUSD", "8000000"), // sold 2 QOR for 8 fUSD: 4
      swap(10, "fUSD", "3000000", "QOR", "1000000"), // bought 1 QOR for 3 fUSD: 3
      swap(20, "QOR", "1000000", "fETH", "1"), // other pair, fewer swaps
      swap(25, "fUSD", "1000000", "fETH", "1"), // no QOR side
    ]);
    expect(s?.quote).toBe("fUSD");
    expect(s?.pool).toBe("2");
    expect(s?.points.map((p) => [p.height, p.price, p.side])).toEqual([
      [10, 3, "buy"],
      [30, 4, "sell"],
    ]);
  });

  it("prefers fUSD over a pair with more swaps", () => {
    const s = qorSeries([
      swap(1, "QOR", "1000000", "fETH", "1"),
      swap(2, "QOR", "1000000", "fETH", "1"),
      swap(3, "QOR", "1000000", "fUSD", "4000000"),
    ]);
    expect(s?.quote).toBe("fUSD");
  });

  it("returns null when no swap has QOR on one side", () => {
    expect(qorSeries([swap(1, "fUSD", "1", "fETH", "1")])).toBeNull();
  });
});

const pt = (height: number, price: number, side: PricePoint["side"] = "buy"): PricePoint => ({ height, price, side, txHash: "H" + height });
const series = [pt(100, 1), pt(180, 2, "sell"), pt(1_050, 3), pt(2_010, 5), pt(2_020, 4, "sell")];

describe("inWindow", () => {
  it("keeps the last N blocks counted back from the newest swap", () => {
    // newest swap is block 2020, so N blocks cover (2020 - N) exclusive up to 2020 inclusive
    expect(inWindow(series, 970).map((p) => p.height)).toEqual([2_010, 2_020]); // 1050 sits exactly on the edge: out
    expect(inWindow(series, 971).map((p) => p.height)).toEqual([1_050, 2_010, 2_020]); // one block wider: in
  });

  it("returns everything for null and survives an empty series", () => {
    expect(inWindow(series, null)).toBe(series);
    expect(inWindow([], 1_000)).toEqual([]);
  });
});

describe("bucketize", () => {
  it("size 0 is one bucket per swap, even at the same block", () => {
    const b = bucketize([pt(5, 1), pt(5, 2)], 0);
    expect(b.map((x) => [x.from, x.to, x.price, x.swaps.length])).toEqual([
      [5, 5, 1, 1],
      [5, 5, 2, 1],
    ]);
  });

  it("groups swaps by block range, priced at the last swap, with low and high", () => {
    const b = bucketize(series, 1_000);
    expect(b.map((x) => [x.from, x.to, x.price, x.low, x.high, x.swaps.length])).toEqual([
      [100, 180, 2, 1, 2, 2], // blocks 0 to 999
      [1_050, 1_050, 3, 3, 3, 1], // 1000 to 1999
      [2_010, 2_020, 4, 4, 5, 2], // 2000 to 2999: close is 4, the last one, not the high 5
    ]);
  });

  it("splits swaps that straddle a bucket edge", () => {
    expect(bucketize([pt(999, 1), pt(1_000, 2)], 1_000).map((x) => x.swaps.length)).toEqual([1, 1]);
  });
});
