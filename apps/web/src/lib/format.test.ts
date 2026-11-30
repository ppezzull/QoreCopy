import { describe, expect, it } from "vitest";
import { fmtAmount, fmtBps, fmtNum, fmtUqor, short } from "./format";

describe("fmtAmount", () => {
  it("converts base units with the right decimals", () => {
    expect(fmtAmount("5000000", "QOR")).toBe("5");
    expect(fmtAmount("1234567", "QOR")).toBe("1.234567");
    expect(fmtAmount("500000", "QOR")).toBe("0.5");
    expect(fmtAmount("1000000000000000000", "fETH")).toBe("1");
    expect(fmtAmount("0", "fUSD")).toBe("0");
  });

  it("groups thousands", () => {
    expect(fmtAmount("1061292000000", "QOR")).toBe("1,061,292");
  });

  it("caps the fraction at six digits for readability", () => {
    expect(fmtAmount("1234567891", "QOR")).toBe("1,234.567891");
    expect(fmtAmount("1234567000000000123", "fETH")).toBe("1.234567");
    expect(fmtAmount("1234567891000000000000", "fETH")).toBe("1,234.567891");
  });

  it("keeps three significant digits for dust below 0.000001", () => {
    expect(fmtAmount("71014390410", "fETH")).toBe("0.000000071");
    expect(fmtAmount("1", "fETH")).toBe("0.000000000000000001");
  });

  it("never throws on garbage", () => {
    expect(fmtAmount(null, "QOR")).toBe("-");
    expect(fmtAmount(undefined, "QOR")).toBe("-");
    expect(fmtAmount("", "QOR")).toBe("-");
    expect(fmtAmount("abc", "QOR")).toBe("abc");
  });

  it("treats unknown denoms as 6 decimals", () => {
    expect(fmtAmount("1000000", "T:42eE23")).toBe("1");
  });
});

describe("misc formatters", () => {
  it("fmtNum groups", () => {
    expect(fmtNum(1234567)).toBe("1,234,567");
    expect(fmtNum(null)).toBe("-");
  });
  it("fmtBps signs", () => {
    expect(fmtBps(12.44)).toBe("+12.4 bps");
    expect(fmtBps(-3)).toBe("-3 bps");
    expect(fmtBps(null)).toBe("-");
  });
  it("fmtUqor divides by 1e6", () => {
    expect(fmtUqor("30000000")).toBe("30");
  });
  it("short truncates", () => {
    expect(short("ABCDEF123456")).toBe("ABCDEF12");
    expect(short(null)).toBe("-");
  });
});
