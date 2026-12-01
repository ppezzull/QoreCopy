// The game layer over real chain data: a trader's level comes from their swap count, their rarity from their
// QOR volume, their badges from on-chain milestones. Nothing is made up: each value is a fixed rule applied
// to numbers the daemon indexed, and the UI spells each rule out in its tooltip.
import type { Leader } from "./types";

export type Tier = "common" | "rare" | "epic" | "legendary";

// Level L needs 2^(L-1) swaps: 1 swap is level 1, 2 is level 2, 4 is level 3, 256 is level 9.
export function level(swaps: number): { level: number; from: number; to: number; progress: number } {
  if (!(swaps >= 1)) return { level: 0, from: 0, to: 1, progress: 0 };
  let lv = Math.floor(Math.log2(swaps)) + 1;
  if (2 ** lv <= swaps) lv++; // log2 rounding on huge counts
  if (2 ** (lv - 1) > swaps) lv--;
  const from = 2 ** (lv - 1);
  const to = 2 ** lv;
  return { level: lv, from, to, progress: (swaps - from) / (to - from) };
}

// Rarity by QOR volume, highest tier first.
export const TIERS: { tier: Tier; min: number; label: string }[] = [
  { tier: "legendary", min: 1_000_000, label: "Legendary" },
  { tier: "epic", min: 100_000, label: "Epic" },
  { tier: "rare", min: 10_000, label: "Rare" },
  { tier: "common", min: 0, label: "Common" },
];

export function tier(volQOR: number): (typeof TIERS)[number] {
  return TIERS.find((t) => volQOR >= t.min) ?? TIERS[TIERS.length - 1];
}

export type Badge = { id: string; label: string; why: string };

// Milestones read straight off the indexed trader, most current first.
export function badges(l: Pick<Leader, "pools" | "roundtrips" | "createdPools" | "lastSwapMinAgo" | "swapsPerDay">): Badge[] {
  const out: Badge[] = [];
  const pools = Object.keys(l.pools ?? {}).length;
  if (l.lastSwapMinAgo !== null && l.lastSwapMinAgo <= 60) out.push({ id: "fire", label: "On fire", why: "Swapped in the last hour" });
  if (l.swapsPerDay !== null && l.swapsPerDay >= 50) out.push({ id: "grind", label: "Grinder", why: `${Math.round(l.swapsPerDay)} swaps a day on average` });
  if (pools >= 4) out.push({ id: "hopper", label: "Pool hopper", why: `Traded in ${pools} pools` });
  if (l.roundtrips >= 10) out.push({ id: "round", label: "Round-tripper", why: `${l.roundtrips} round trips` });
  if (l.createdPools >= 1) out.push({ id: "maker", label: "Pool maker", why: `Created ${l.createdPools} pool${l.createdPools > 1 ? "s" : ""}` });
  return out;
}
