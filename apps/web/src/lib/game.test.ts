import { describe, expect, it } from "vitest";
import { badges, level, tier } from "./game";

describe("level", () => {
  it("doubles the swaps needed for each level", () => {
    expect(level(0).level).toBe(0);
    expect([1, 2, 3, 4, 7, 8].map((n) => level(n).level)).toEqual([1, 2, 2, 3, 3, 4]);
  });

  it("reports the span and progress to the next level", () => {
    const l = level(412);
    expect([l.level, l.from, l.to]).toEqual([9, 256, 512]);
    expect(l.progress).toBeCloseTo((412 - 256) / 256, 9);
    expect(level(256).progress).toBe(0);
  });
});

describe("tier", () => {
  it("cuts at 10k, 100k and 1M QOR", () => {
    expect([9_999, 10_000, 99_999, 100_000, 999_999, 1_000_000].map((v) => tier(v).tier)).toEqual([
      "common",
      "rare",
      "rare",
      "epic",
      "epic",
      "legendary",
    ]);
  });
});

describe("badges", () => {
  const base = { pools: {}, roundtrips: 0, createdPools: 0, lastSwapMinAgo: null, swapsPerDay: null };

  it("gives none to a quiet trader", () => {
    expect(badges(base)).toEqual([]);
  });

  it("reads every milestone from the indexed numbers", () => {
    const b = badges({ pools: { 1: 3, 2: 1, 4: 2, 7: 9 }, roundtrips: 12, createdPools: 2, lastSwapMinAgo: 5, swapsPerDay: 60.4 });
    expect(b.map((x) => x.id)).toEqual(["fire", "grind", "hopper", "round", "maker"]);
    expect(b.find((x) => x.id === "maker")?.why).toBe("Created 2 pools");
  });
});
