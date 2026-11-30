import { describe, expect, it } from "vitest";
import { qorSeries } from "./price";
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
