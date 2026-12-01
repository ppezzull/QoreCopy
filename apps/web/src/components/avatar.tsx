// A mark per address: a 5x5 grid of squares, mirrored left to right, in one shade of the site's blue
// with one white square. The cells, the shade and the white square come from the address hash, so the
// same trader has the same mark on every page. No images, no network.

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  // A last stir, so addresses that differ in one character land far apart.
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  return (h ^ (h >>> 13)) >>> 0;
}

// The blue scale from globals.css: brand, epic, lilac.
const SHADES = ["#1e6ef3", "#5c97ff", "#8db4ff"];
const N = 5;
const CELL = 10;
const GAP = 2;
const OFF = (64 - (N * CELL + (N - 1) * GAP)) / 2;

/** The lit cells (row, col) of the mirrored grid, the shade, and which lit cell is white. */
export function mark(addr: string): { cells: [number, number][]; shade: string; white: number } {
  const h = fnv(addr);
  const h2 = fnv(addr + "#mark");
  const cells: [number, number][] = [];
  // 15 bits fill the left three columns; the right two mirror them.
  for (let r = 0; r < N; r++)
    for (let c = 0; c < 3; c++) {
      if (!((h >>> (r * 3 + c)) & 1)) continue;
      cells.push([r, c]);
      if (c < 2) cells.push([r, N - 1 - c]);
    }
  // Never an empty or near-empty mark: light the middle column when the hash left it bare.
  if (cells.length < 6) for (let r = 0; r < N; r++) if (!cells.some(([a, b]) => a === r && b === 2)) cells.push([r, 2]);
  return { cells, shade: SHADES[h2 % SHADES.length], white: (h2 >>> 4) % cells.length };
}

export function Avatar({ addr, size = 32 }: { addr: string; size?: number }) {
  const m = mark(addr);
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0 rounded-[4px]">
      <rect width="64" height="64" fill="#0d0e10" />
      <rect x="0.5" y="0.5" width="63" height="63" fill="none" stroke="#2f3237" />
      {m.cells.map(([r, c], i) => (
        <rect
          key={`${r}-${c}`}
          x={OFF + c * (CELL + GAP)}
          y={OFF + r * (CELL + GAP)}
          width={CELL}
          height={CELL}
          fill={i === m.white ? "#ffffff" : m.shade}
        />
      ))}
    </svg>
  );
}
