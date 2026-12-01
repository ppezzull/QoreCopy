// What makes one trader's profile its own. The nickname and the banner are drawn from the address,
// the same way the face is: the same address always gets the same ones. The badges are earned:
// each is a fact about that trader's swaps as the daemon indexed them. Nothing here is invented
// social proof: no followers, no bio, no join date the chain does not show.
import type { CSSProperties } from "react";
import type { Leader } from "./types";

function hash(s: string, salt: number): number {
  let h = (0x811c9dc5 ^ salt) >>> 0;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  // A last stir, so addresses that differ in one character land far apart.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

const FIRST = [
  "Amber", "Arctic", "Brisk", "Calm", "Cobalt", "Copper", "Crisp", "Dusty", "Early", "Echo", "Ember", "Faint", "Frost", "Gentle", "Hazel", "Indigo",
  "Ivory", "Jade", "Keen", "Late", "Lunar", "Mellow", "Mint", "Misty", "Neon", "Nimble", "Onyx", "Pale", "Quiet", "Rapid", "Rustic", "Sable",
  "Silent", "Slate", "Solar", "Steady", "Swift", "Tidal", "Velvet", "Wry",
];
const SECOND = [
  "Anchor", "Atlas", "Beacon", "Cipher", "Comet", "Compass", "Delta", "Drift", "Falcon", "Fjord", "Gecko", "Harbor", "Heron", "Ibis", "Kestrel", "Lantern",
  "Ledger", "Lynx", "Magpie", "Marlin", "Nomad", "Orbit", "Osprey", "Otter", "Pilot", "Pixel", "Prism", "Qubit", "Quill", "Raven", "Reef", "Relay",
  "Sparrow", "Tern", "Thistle", "Vector", "Walrus", "Willow", "Wren", "Zephyr",
];

/** A two-word name for an address, for example "Velvet Qubit". Two traders can share one: the address under it tells them apart. */
export function nickname(addr: string): string {
  return `${FIRST[hash(addr, 1) % FIRST.length]} ${SECOND[hash(addr, 2) % SECOND.length]}`;
}

/** The profile banner: a colour pair and one of five patterns, placed and angled by the address. */
export function banner(addr: string): { base: CSSProperties; pattern: CSSProperties; orbLeft: boolean } {
  const h = hash(addr, 3);
  const hue = h % 360;
  const hue2 = (hue + 40 + ((h >>> 9) % 140)) % 360;
  const angle = (h >>> 4) % 180;
  const x = 15 + ((h >>> 12) % 70);
  const y = (h >>> 18) % 100;
  const gap = 10 + ((h >>> 22) % 14);
  const line = "rgba(255,255,255,0.09)";
  const orbLeft = ((h >>> 27) & 1) === 1;
  const patterns: CSSProperties[] = [
    { backgroundImage: `repeating-linear-gradient(${angle}deg, ${line} 0 2px, transparent 2px ${gap}px)` },
    { backgroundImage: `radial-gradient(rgba(255,255,255,0.16) 1.5px, transparent 2px)`, backgroundSize: `${gap}px ${gap}px` },
    { backgroundImage: `repeating-radial-gradient(circle at ${x}% ${y}%, ${line} 0 2px, transparent 2px ${gap}px)` },
    { backgroundImage: `repeating-linear-gradient(0deg, ${line} 0 1px, transparent 1px ${gap + 6}px), repeating-linear-gradient(90deg, ${line} 0 1px, transparent 1px ${gap + 6}px)` },
    { backgroundImage: `repeating-conic-gradient(from ${angle}deg at ${x}% ${y}%, rgba(255,255,255,0.07) 0 6deg, transparent 6deg 14deg)` },
  ];
  return {
    base: {
      backgroundImage: `radial-gradient(120% 160% at ${orbLeft ? 15 : 85}% 0%, hsl(${hue2} 80% 52% / 0.85), hsl(${hue} 70% 35%) 45%, #123a35 78%, #0a0a0b)`,
    },
    pattern: patterns[(h >>> 7) % patterns.length],
    orbLeft,
  };
}

export type Badge = { glyph: string; label: string; why: string };

/** The index writes tokens it has no name for as "T:" plus the end of their address. */
const TOKEN: Record<string, string> = { "T:42eE23": "QWAKK", "T:698456": "QCAT" };
const token = (t: string) => TOKEN[t] ?? t;

/**
 * Up to four facts that set this trader apart, the rarest first. `all` is every indexed trader:
 * the volume rank is counted in it. A trader with one swap still gets a badge.
 */
export function badges(l: Leader, all: Leader[]): Badge[] {
  const out: Badge[] = [];
  const rank = 1 + all.filter((o) => o.volQOR > l.volQOR).length;
  if (l.volQOR > 0 && rank <= 3) out.push({ glyph: "▲", label: `#${rank} by volume`, why: `Rank ${rank} of ${all.length} indexed traders by QOR volume.` });
  if (l.createdPools > 0) out.push({ glyph: "◆", label: l.createdPools === 1 ? "Created a pool" : `Created ${l.createdPools} pools`, why: "Opened a pool on the native AMM." });
  if (l.liq > 0) out.push({ glyph: "≈", label: "Adds liquidity", why: `${l.liq} liquidity operations indexed.` });
  if (l.n >= 10 && (l.swapsPerDay ?? 0) >= 10) out.push({ glyph: "»", label: `${Math.round(l.swapsPerDay!)} swaps a day`, why: "Average over the days between the first and the last indexed swap." });
  if (l.roundtrips >= 5) out.push({ glyph: "↻", label: `${l.roundtrips} round trips`, why: "Bought a token with QOR and sold it back." });
  const top = Object.entries(l.pairs).sort((a, b) => b[1] - a[1])[0];
  if (top && l.n >= 3 && top[1] * 2 >= l.n) {
    const [from, to] = top[0].split(">").map(token);
    out.push({ glyph: "→", label: `Mostly ${from} to ${to}`, why: `${top[1]} of ${l.n} swaps.` });
  }
  if ((l.lastSwapMinAgo ?? Infinity) < 60) out.push({ glyph: "•", label: "Swapped this hour", why: "Last indexed swap less than 60 minutes ago." });
  if ((l.spanDays ?? 0) >= 14) out.push({ glyph: "∞", label: `Here ${Math.round(l.spanDays!)} days`, why: "Days between the first and the last indexed swap." });
  if (l.n < 5) out.push({ glyph: "+", label: l.n === 1 ? "One swap so far" : `${l.n} swaps so far`, why: "New in the index." });
  if (out.length === 0 && top) {
    const [from, to] = top[0].split(">").map(token);
    out.push({ glyph: "→", label: `Often ${from} to ${to}`, why: `${top[1]} of ${l.n} swaps.` });
  }
  return out.slice(0, 4);
}
