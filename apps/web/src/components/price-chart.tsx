// QOR price from real testnet swaps as an area chart, with buy and sell markers on the line.
// Plain SVG, no chart library.
import { useId } from "react";
import type { PricePoint } from "@/lib/price";

const W = 600;
const H = 200;
const PAD = 14;

export function PriceChart({ points, quote, label }: { points: PricePoint[]; quote: string; label: string }) {
  const id = useId();
  if (points.length < 2) {
    return <p className="text-sm text-fog">Not enough swaps on chain yet to draw a QOR/{quote} line.</p>;
  }
  const xs = points.map((p) => p.height);
  const ys = points.map((p) => p.price);
  const [x0, x1] = [Math.min(...xs), Math.max(...xs)];
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const span = hi - lo || hi || 1;
  // Evenly spaced by swap order: several swaps often share nearly the same block.
  const order = new Map(points.map((p, i) => [p, i]));
  const xi = (p: PricePoint) => PAD + ((order.get(p) ?? 0) / (points.length - 1)) * (W - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (H - 2 * PAD);
  const line = points.map((p, i) => `${i ? "L" : "M"}${xi(p).toFixed(1)},${y(p.price).toFixed(1)}`).join(" ");
  const area = `${line} L${(W - PAD).toFixed(1)},${H} L${PAD},${H} Z`;
  const first = ys[0];
  const last = ys[ys.length - 1];
  const change = ((last - first) / first) * 100;
  const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(3) : v.toPrecision(3));

  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm text-fog">{label}</span>
        <span className="font-display text-2xl font-bold">
          {fmt(last)} <span className="text-fog text-sm font-medium">{quote} per QOR</span>
        </span>
        <span className={`text-sm font-semibold ${change >= 0 ? "text-aqua" : "text-rust"}`}>
          {change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} className="mt-2 w-full h-auto" role="img" aria-label={`QOR price in ${quote} over ${points.length} swaps, now ${fmt(last)}`}>
        <defs>
          <linearGradient id={`${id}-line`} x1="0" x2="1">
            <stop offset="0" stopColor="#9939ff" />
            <stop offset="1" stopColor="#3bffd8" />
          </linearGradient>
          <linearGradient id={`${id}-fill`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#9939ff" stopOpacity="0.35" />
            <stop offset="1" stopColor="#9939ff" stopOpacity="0" />
          </linearGradient>
        </defs>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" />
        ))}
        <path d={area} fill={`url(#${id}-fill)`} className="fade" />
        <path d={line} pathLength={1} fill="none" stroke={`url(#${id}-line)`} strokeWidth="2.5" strokeLinejoin="round" className="draw" />
        {points.map((p, i) => (
          <g key={i} transform={`translate(${xi(p)},${y(p.price)})`}>
            <g className="pop" style={{ "--i": i } as React.CSSProperties}>
              <circle r="7" fill={p.side === "buy" ? "#3bffd8" : "#ff8a4c"} stroke="#0a0a0b" strokeWidth="2" />
              <text y="3.5" textAnchor="middle" fontSize="9" fontWeight="700" fill="#0a0a0b">
                {p.side === "buy" ? "B" : "S"}
              </text>
            </g>
          </g>
        ))}
      </svg>
      <p className="mt-1 text-xs text-fog">
        {points.length} swaps by one trader on QoreChain testnet, blocks {x0.toLocaleString("en-US")} to {x1.toLocaleString("en-US")}. B bought QOR, S sold QOR. Not a
        market price: swaps by other traders are not in this line.
      </p>
    </figure>
  );
}
