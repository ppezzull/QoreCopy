import { describe, expect, it } from "vitest";
import { badges, banner, nickname } from "./traits";
import type { Leader } from "./types";

const leader = (over: Partial<Leader>): Leader => ({
  addr: "qor1" + "a".repeat(38), n: 1, volQOR: 0, inQOR: 0, roundtrips: 0, liq: 0, createdPools: 0, pools: {}, pairs: { "QOR>fUSD": 1 },
  lastSwapMinAgo: 5000, spanDays: 0, swapsPerDay: 0.1, lastTx: null, followed: false, copiers: 0, ...over,
});
const addrs = Array.from({ length: 200 }, (_, i) => "qor1" + i.toString(36).padStart(38, "q"));

describe("nickname and banner", () => {
  it("are the same for the same address, every time", () => {
    expect(nickname(addrs[7])).toBe(nickname(addrs[7]));
    expect(banner(addrs[7])).toEqual(banner(addrs[7]));
    expect(nickname(addrs[7])).toMatch(/^[A-Z][a-z]+ [A-Z][a-z]+$/);
  });

  it("spread across addresses: many names, every pattern, both orb sides", () => {
    expect(new Set(addrs.map(nickname)).size).toBeGreaterThan(170);
    expect(new Set(addrs.map((a) => JSON.stringify(banner(a).pattern))).size).toBeGreaterThan(100);
    expect(new Set(addrs.map((a) => String(banner(a).pattern.backgroundImage).split("(")[0])).size).toBe(4); // linear (stripes and grid), radial dots, radial rings, conic
    expect(new Set(addrs.map((a) => banner(a).orbLeft)).size).toBe(2);
  });
});

describe("badges", () => {
  const whale = leader({ addr: "w", n: 412, volQOR: 9_000_000, roundtrips: 76, liq: 43, swapsPerDay: 30.1, spanDays: 13.7, pairs: { "QOR>T:42eE23": 147, "QOR>T:698456": 105 } });
  const newcomer = leader({ addr: "n" });
  const all = [whale, newcomer, leader({ addr: "m", volQOR: 10, n: 8, pairs: { "QOR>T:42eE23": 6, "fUSD>QOR": 2 } })];

  it("come from the trader's own numbers, the rarest first, four at most", () => {
    expect(badges(whale, all).map((b) => b.label)).toEqual(["#1 by volume", "Adds liquidity", "30 swaps a day", "76 round trips"]);
  });

  it("give a trader with one swap a badge too, and name tokens the index has no name for", () => {
    expect(badges(newcomer, all).map((b) => b.label)).toEqual(["One swap so far"]);
    expect(badges(all[2], all).map((b) => b.label)).toEqual(["#2 by volume", "Mostly QOR to QWAKK"]);
  });

  it("does not call one swap in an hour a daily habit", () => {
    expect(badges(leader({ n: 1, swapsPerDay: 10, lastSwapMinAgo: 50 }), all).map((b) => b.label)).toEqual(["Swapped this hour", "One swap so far"]);
  });

  it("never rank a trader with no volume", () => {
    expect(badges(newcomer, [newcomer]).some((b) => b.label.includes("volume"))).toBe(false);
  });
});
