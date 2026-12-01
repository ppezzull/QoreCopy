import { Cube, TONE } from "./iso";

// A 3D mark per address, in the same isometric style as the page heads: a 2x2 block of columns, each one
// to three cubes tall. Some columns are in the trader's shade of blue, the rest grey, and one column has a
// white cap. Heights, colours and the cap come from the address hash, so the same trader has the same mark
// on every page. No images, no network.

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  // A last stir, so addresses that differ in one character land far apart.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

// The blue scale from globals.css: brand, epic, lilac.
export const SHADE_RGB = { blue: "30,110,243", epic: "92,151,255", lilac: "141,180,255" } as const;
type Shade = keyof typeof SHADE_RGB;
const SHADES: Shade[] = ["blue", "epic", "lilac"];

type Col = { x: number; y: number; h: number; blue: boolean };

/** The four columns (back to front), the trader's shade, and which column wears the white cap. */
export function mark(addr: string): { cols: Col[]; shade: Shade; cap: number } {
  const h = fnv(addr);
  const h2 = fnv(addr + "#mark");
  const cols = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ].map(([x, y], i) => ({ x, y, h: 1 + ((h >>> (i * 3)) % 3), blue: ((h >>> (12 + i)) & 1) === 1 }));
  // Never an all-grey mark.
  if (!cols.some((c) => c.blue)) cols[(h >>> 16) % 4].blue = true;
  return { cols, shade: SHADES[h2 % SHADES.length], cap: (h2 >>> 4) % 4 };
}

export function Avatar({ addr, size = 32 }: { addr: string; size?: number }) {
  const m = mark(addr);
  return (
    <svg width={size} height={size} viewBox="-68 -107 136 136" aria-hidden="true" className="shrink-0 rounded-[4px]">
      <rect x="-68" y="-107" width="136" height="136" fill="#0d0e10" />
      <rect x="-68" y="-107" width="136" height="136" fill="none" stroke="#2f3237" strokeWidth="2" vectorEffect="non-scaling-stroke" />
      {m.cols.map((c, i) =>
        Array.from({ length: c.h }, (_, z) => (
          <Cube
            key={`${i}-${z}`}
            x={c.x - 1}
            y={c.y - 1}
            z={z}
            tone={i === m.cap && z === c.h - 1 ? TONE.white : c.blue ? TONE[m.shade] : TONE.grey}
          />
        )),
      )}
    </svg>
  );
}
