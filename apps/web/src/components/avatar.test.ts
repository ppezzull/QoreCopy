import { describe, expect, it } from "vitest";
import { mark } from "./avatar";

const addrs = Array.from({ length: 200 }, (_, i) => "qor1" + i.toString(36).padStart(38, "q"));

describe("mark", () => {
  it("is the same for the same address, with four columns 1 to 3 cubes tall and at least one blue", () => {
    expect(mark(addrs[3])).toEqual(mark(addrs[3]));
    for (const a of addrs) {
      const { cols, cap } = mark(a);
      expect(cols).toHaveLength(4);
      expect(cap).toBeLessThan(4);
      expect(cols.some((c) => c.blue)).toBe(true);
      for (const c of cols) expect([1, 2, 3]).toContain(c.h);
    }
  });

  it("spreads across addresses", () => {
    expect(new Set(addrs.map((a) => JSON.stringify(mark(a)))).size).toBeGreaterThan(150);
    expect(new Set(addrs.map((a) => mark(a).shade)).size).toBe(3);
    expect(new Set(addrs.flatMap((a) => mark(a).cols.map((c) => c.h))).size).toBe(3);
  });
});
