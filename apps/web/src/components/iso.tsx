// Small isometric 3D pieces for the page heads, drawn in SVG like the reference's widgets: cubes with studs,
// coins in glass cylinders. The motion is CSS (`.iso-*` in globals.css). Under reduced motion, or with the
// motion switch off, each piece rests in its final place. Decorative only: the page text says the same.

const C = Math.cos(Math.PI / 6);
const U = 26; // one cube edge, in viewBox units

export type Tone = { top: string; left: string; right: string };
export const TONE: Record<string, Tone> = {
  blue: { top: "#5c97ff", left: "#1e6ef3", right: "#1650c0" },
  epic: { top: "#8db4ff", left: "#5c97ff", right: "#3a74d9" },
  lilac: { top: "#c3d6ff", left: "#8db4ff", right: "#6690e0" },
  white: { top: "#ffffff", left: "#d6d9de", right: "#a6abb3" },
  grey: { top: "#3d4046", left: "#2b2d32", right: "#1e2024" },
  ink: { top: "#232529", left: "#141518", right: "#0c0d0f" },
  rust: { top: "#ffb08f", left: "#ff8a5c", right: "#d0623a" },
};

// Isometric projection: x runs right and down, y left and down, z up.
const p = (x: number, y: number, z: number) => `${((x - y) * C * U).toFixed(2)},${((x + y) * 0.5 * U - z * U).toFixed(2)}`;

export function Cube({ x, y, z = 0, tone, stud = false }: { x: number; y: number; z?: number; tone: Tone; stud?: boolean }) {
  const r = 0.26; // stud radius, in cube edges
  const [sx, sy] = p(x + 0.5, y + 0.5, z + 1).split(",").map(Number);
  const rx = r * Math.SQRT2 * C * U;
  const ry = r * Math.SQRT2 * 0.5 * U;
  const sh = 0.16 * U;
  return (
    <g>
      <polygon points={`${p(x + 1, y, z)} ${p(x + 1, y + 1, z)} ${p(x + 1, y + 1, z + 1)} ${p(x + 1, y, z + 1)}`} fill={tone.right} />
      <polygon points={`${p(x, y + 1, z)} ${p(x + 1, y + 1, z)} ${p(x + 1, y + 1, z + 1)} ${p(x, y + 1, z + 1)}`} fill={tone.left} />
      <polygon points={`${p(x, y, z + 1)} ${p(x + 1, y, z + 1)} ${p(x + 1, y + 1, z + 1)} ${p(x, y + 1, z + 1)}`} fill={tone.top} />
      {stud && (
        <g>
          <ellipse cx={sx} cy={sy} rx={rx} ry={ry} fill={tone.left} />
          <rect x={sx - rx} y={sy - sh} width={rx * 2} height={sh} fill={tone.left} />
          <ellipse cx={sx} cy={sy - sh} rx={rx} ry={ry} fill={tone.top} />
        </g>
      )}
    </g>
  );
}

// A coin: a flat cylinder whose base centre is (cx, cy) on screen.
function Coin({ cx, cy, tone }: { cx: number; cy: number; tone: Tone }) {
  const rx = 24;
  const ry = 12;
  const h = 7;
  return (
    <g>
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} fill={tone.right} />
      <rect x={cx - rx} y={cy - h} width={rx * 2} height={h} fill={tone.left} />
      <ellipse cx={cx} cy={cy - h} rx={rx} ry={ry} fill={tone.top} />
      <ellipse cx={cx} cy={cy - h} rx={rx * 0.55} ry={ry * 0.55} fill="none" stroke={tone.left} strokeWidth="1.5" />
    </g>
  );
}

function Glass({ cx, base, height }: { cx: number; base: number; height: number }) {
  const rx = 30;
  const ry = 15;
  const top = base - height;
  return (
    <g fill="none" stroke="#5a5f68" strokeWidth="1" strokeDasharray="3 3">
      <ellipse cx={cx} cy={top} rx={rx} ry={ry} />
      <path d={`M${cx - rx} ${top} V${base} M${cx + rx} ${top} V${base}`} />
      <path d={`M${cx - rx} ${base} A${rx} ${ry} 0 0 0 ${cx + rx} ${base}`} />
    </g>
  );
}

/** Copies: a coin lands in the trader's cylinder, then the same coin lands in yours. */
export function IsoCopy() {
  const left = 66;
  const right = 154;
  const base = 130;
  return (
    <svg viewBox="0 0 220 160" className="h-auto w-[200px] md:w-[250px]" aria-hidden="true">
      <Glass cx={left} base={base} height={92} />
      <Glass cx={right} base={base} height={92} />
      <Coin cx={left} cy={base} tone={TONE.grey} />
      <Coin cx={left} cy={base - 8} tone={TONE.white} />
      <Coin cx={right} cy={base} tone={TONE.grey} />
      <Coin cx={right} cy={base - 8} tone={TONE.white} />
      <g className="iso-drop">
        <Coin cx={left} cy={base - 16} tone={TONE.blue} />
      </g>
      <g className="iso-drop iso-late">
        <Coin cx={right} cy={base - 16} tone={TONE.blue} />
      </g>
    </svg>
  );
}

/** Lab: an attack cube runs at the rules and bounces off them. */
export function IsoShield() {
  // A 5x3 floor: the attack starts at the far end and runs two cubes along it, into the blue one.
  const floor = [0, 1, 2, 3, 4].flatMap((x) => [0, 1, 2].map((y) => ({ x, y })));
  return (
    <svg viewBox="-124 -88 204 160" className="h-auto w-[220px] md:w-[290px]" aria-hidden="true">
      {floor.map((c) => (
        <Cube key={`${c.x}${c.y}`} x={c.x - 3.5} y={c.y - 1.5} z={-1} tone={TONE.grey} />
      ))}
      <g className="iso-bounce">
        <Cube x={-3.5} y={-0.5} z={0} tone={TONE.rust} />
      </g>
      <Cube x={-0.5} y={-0.5} z={0} tone={TONE.blue} stud />
    </svg>
  );
}

/** How: the four pieces (eye, brain, hand, index) slide in and snap into one block. */
export function IsoBuild() {
  const pieces = [
    { x: 0, y: 0, tone: TONE.blue, dx: -16, dy: -26 },
    { x: 1, y: 0, tone: TONE.white, dx: 26, dy: -14 },
    { x: 0, y: 1, tone: TONE.grey, dx: -26, dy: 14 },
    { x: 1, y: 1, tone: TONE.grey, dx: 16, dy: 26 },
  ];
  return (
    <svg viewBox="-80 -84 160 140" className="h-auto w-[200px] md:w-[260px]" aria-hidden="true">
      {pieces.map((s) => (
        <g key={`${s.x}${s.y}`} className="iso-snap" style={{ "--dx": `${s.dx}px`, "--dy": `${s.dy}px` } as React.CSSProperties}>
          <Cube x={s.x - 1} y={s.y - 1} tone={s.tone} stud />
        </g>
      ))}
    </svg>
  );
}
