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

/**
 * The profile banner: black, a blue glow from one side, and the home page's field of vertical dashes.
 * The glow side and strength, the dash spacing, length and shade are placed by the address.
 */
export function banner(addr: string): { base: CSSProperties; pattern: CSSProperties; orbLeft: boolean } {
  const h = hash(addr, 3);
  const orbLeft = ((h >>> 27) & 1) === 1;
  const glow = 0.35 + ((h >>> 2) % 30) / 100; // 0.35 to 0.64
  const gap = 10 + ((h >>> 6) % 15); // px between dash columns
  const dash = 8 + ((h >>> 11) % 21); // px of each dash
  const space = 6 + ((h >>> 16) % 15); // px between dashes in a column
  const shade = ["141,180,255", "92,151,255", "255,255,255"][(h >>> 21) % 3];
  const alpha = shade === "255,255,255" ? 0.12 : 0.28;
  const shift = (h >>> 23) % gap;
  return {
    base: {
      backgroundColor: "#000",
      backgroundImage: `radial-gradient(90% 150% at ${orbLeft ? 12 : 88}% 0%, rgba(30,110,243,${glow}), rgba(30,110,243,0.08) 55%, transparent 75%)`,
    },
    pattern: {
      backgroundImage: `linear-gradient(90deg, rgba(${shade},${alpha}) 0 1.5px, transparent 1.5px)`,
      backgroundSize: `${gap}px 100%`,
      backgroundPosition: `${shift}px 0`,
      maskImage: `linear-gradient(180deg, #000 0 ${dash}px, transparent ${dash}px)`,
      maskSize: `100% ${dash + space}px`,
      WebkitMaskImage: `linear-gradient(180deg, #000 0 ${dash}px, transparent ${dash}px)`,
      WebkitMaskSize: `100% ${dash + space}px`,
    },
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
