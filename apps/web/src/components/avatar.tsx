// A cartoon face per address: background, face colour, eyes, mouth and accessory all come from
// the address hash, so the same trader has the same face on every page. No images, no network.

import { useId } from "react";

function fnv(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

const BACKS = [
  ["#9939ff", "#3bffd8"],
  ["#c084ff", "#ff5bd1"],
  ["#3bffd8", "#1e7cff"],
  ["#ff8a4c", "#9939ff"],
  ["#2a1550", "#9939ff"],
  ["#123a35", "#3bffd8"],
];
const FACES = ["#ffd36b", "#f4f4f5", "#3bffd8", "#ff9ad5", "#b8a1ff", "#8ef0a8", "#ffb27a"];

export function avatarSeed(addr: string) {
  const h = fnv(addr);
  const h2 = fnv(addr + "#face");
  return {
    hue: h % 360,
    back: BACKS[h % BACKS.length],
    face: FACES[(h >>> 4) % FACES.length],
    eyes: (h2 >>> 0) % 5,
    mouth: (h2 >>> 3) % 4,
    extra: (h2 >>> 6) % 5,
  };
}

const INK = "#141418";

function Eyes({ kind }: { kind: number }) {
  switch (kind) {
    case 0: // visor eyes, like the FOMO face
      return (
        <g>
          <rect x="18" y="26" width="12" height="9" rx="4.5" fill={INK} />
          <rect x="34" y="26" width="12" height="9" rx="4.5" fill={INK} />
          <circle cx="21" cy="28.5" r="1.6" fill="#fff" />
          <circle cx="37" cy="28.5" r="1.6" fill="#fff" />
        </g>
      );
    case 1: // dots
      return (
        <g fill={INK}>
          <circle cx="24" cy="30" r="3" />
          <circle cx="40" cy="30" r="3" />
        </g>
      );
    case 2: // sleepy
      return (
        <g stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none">
          <path d="M19 30 q5 4 10 0" />
          <path d="M35 30 q5 4 10 0" />
        </g>
      );
    case 3: // big round with pupils
      return (
        <g>
          <circle cx="24" cy="29" r="6" fill="#fff" />
          <circle cx="40" cy="29" r="6" fill="#fff" />
          <circle cx="25.5" cy="30" r="3" fill={INK} />
          <circle cx="41.5" cy="30" r="3" fill={INK} />
        </g>
      );
    default: // shades
      return (
        <g>
          <rect x="15" y="25" width="34" height="9" rx="4" fill={INK} />
          <rect x="18" y="26.5" width="8" height="2" rx="1" fill="#3bffd8" opacity="0.8" />
        </g>
      );
  }
}

function Mouth({ kind }: { kind: number }) {
  switch (kind) {
    case 0:
      return <path d="M25 41 q7 6 14 0" stroke={INK} strokeWidth="2.6" strokeLinecap="round" fill="none" />;
    case 1:
      return <path d="M27 42 h10" stroke={INK} strokeWidth="2.6" strokeLinecap="round" />;
    case 2:
      return <ellipse cx="32" cy="42" rx="3" ry="3.6" fill={INK} />;
    default:
      return (
        <g>
          <path d="M24 39 h16 q0 8 -8 8 q-8 0 -8 -8z" fill={INK} />
          <rect x="27" y="39" width="10" height="3" fill="#fff" />
        </g>
      );
  }
}

function Extra({ kind, color }: { kind: number; color: string }) {
  switch (kind) {
    case 1: // cap
      return (
        <g>
          <path d="M14 20 q18 -16 36 0 v2 h-36z" fill={color} />
          <rect x="34" y="19" width="20" height="4" rx="2" fill={color} />
        </g>
      );
    case 2: // antenna
      return (
        <g>
          <path d="M32 12 v-6" stroke={INK} strokeWidth="2" />
          <circle cx="32" cy="5" r="3" fill="#3bffd8" />
        </g>
      );
    case 3: // headphones
      return (
        <g fill="none" stroke={INK} strokeWidth="3">
          <path d="M12 32 q0 -22 20 -22 q20 0 20 22" />
          <rect x="8" y="28" width="7" height="12" rx="3" fill={color} stroke="none" />
          <rect x="49" y="28" width="7" height="12" rx="3" fill={color} stroke="none" />
        </g>
      );
    case 4: // crown
      return <path d="M20 16 l4 -9 l8 6 l8 -6 l4 9z" fill="#ffd36b" stroke={INK} strokeWidth="1.2" />;
    default:
      return null;
  }
}

export function Avatar({ addr, size = 32 }: { addr: string; size?: number }) {
  const s = avatarSeed(addr);
  const id = useId(); // unique per instance: the same face appears many times on a page
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" className="shrink-0 rounded-full">
      <defs>
        <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={s.back[0]} />
          <stop offset="1" stopColor={s.back[1]} />
        </linearGradient>
      </defs>
      <circle cx="32" cy="32" r="32" fill={`url(#${id})`} />
      <rect x="12" y="12" width="40" height="44" rx="18" fill={s.face} />
      <ellipse cx="24" cy="18" rx="7" ry="3" fill="#fff" opacity="0.35" />
      <g className="blink" style={{ "--b": fnv(addr) % 6 } as React.CSSProperties}>
        <Eyes kind={s.eyes} />
      </g>
      <Mouth kind={s.mouth} />
      <Extra kind={s.extra} color={s.back[0]} />
    </svg>
  );
}
