import { describe, expect, it } from "vitest";
import { mark } from "./avatar";

const addrs = Array.from({ length: 200 }, (_, i) => "qor1" + i.toString(36).padStart(38, "q"));

describe("mark", () => {
  it("is the same for the same address, mirrored, and never near empty", () => {
    expect(mark(addrs[3])).toEqual(mark(addrs[3]));
    for (const a of addrs) {
      const { cells, white } = mark(a);
      expect(cells.length).toBeGreaterThanOrEqual(5);
      expect(white).toBeLessThan(cells.length);
      for (const [r, c] of cells) expect(cells.some(([r2, c2]) => r2 === r && c2 === 4 - c)).toBe(true);
    }
  });

  it("spreads across addresses", () => {
    expect(new Set(addrs.map((a) => JSON.stringify(mark(a).cells))).size).toBeGreaterThan(150);
    expect(new Set(addrs.map((a) => mark(a).shade)).size).toBe(3);
  });
});
