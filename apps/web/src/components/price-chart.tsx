"use client";

// QOR price from real testnet swaps: a smooth area line that draws itself in while the header price counts
// along its head. Hover, tap or the arrow keys read a point: the line after it dims and a tag follows it.
// Drag with the mouse to zoom into a block range. Chips pick the range, the step and the x axis, and the
// line morphs from one view to the next. Plain SVG, no chart library; colours come from the palette tokens.
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { sampleCurve, smoothPath, type Pt } from "@/lib/chart";
import { short } from "@/lib/format";
import { bucketize, inWindow, type PricePoint } from "@/lib/price";

const W = 600;
const H = 260;
const PAD = 14;
const N = 72; // samples drawn while the line morphs between two views
const XS = Array.from({ length: N }, (_, i) => PAD + (i / (N - 1)) * (W - 2 * PAD));
const DRAW_MS = 1400;
const MORPH_MS = 450;
const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const calm = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Swaps carry a block height and no timestamp, so every preset is in blocks (see lib/price.ts).
const RANGES: { text: string; blocks: number | null }[] = [
  { text: "All", blocks: null },
  { text: "20k", blocks: 20_000 },
  { text: "5k", blocks: 5_000 },
  { text: "1k", blocks: 1_000 },
];
const STEPS = [
  { text: "Swap", size: 0 },
  { text: "100", size: 100 },
  { text: "1k", size: 1_000 },
  { text: "5k", size: 5_000 },
];

const n0 = (v: number) => v.toLocaleString("en-US");
const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(3) : v.toPrecision(3));
// Axis labels need one more digit than the headline price: a tight range would repeat the same label.
const lab = (v: number) => (v >= 100 ? v.toFixed(1) : v >= 1 ? v.toFixed(4) : v.toPrecision(4));

type Opt<T> = { v: T; text: string; title: string; disabled?: boolean };

// A row of chips with a highlight that slides to the chosen one.
function Seg<T extends string | number | null>({ label, opts, value, onPick }: { label: string; opts: Opt<T>[]; value: T; onPick: (v: T) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [pill, setPill] = useState<[number, number] | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on) setPill((p) => (p && p[0] === on.offsetLeft && p[1] === on.offsetWidth ? p : [on.offsetLeft, on.offsetWidth]));
    };
    measure();
    const ro = new ResizeObserver(measure); // fonts arriving late change the chip widths
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, opts.length]);
  return (
    <div className="flex items-center gap-1.5">
      <span className="text-xs uppercase tracking-wide text-fog">{label}</span>
      <div ref={box} role="group" aria-label={label} className="relative flex rounded-md border border-edge bg-ink p-0.5">
        {pill && (
          <span aria-hidden="true" className="absolute top-0.5 bottom-0.5 rounded-[3px] bg-aqua transition-[left,width] duration-300 ease-out" style={{ left: pill[0], width: pill[1] }} />
        )}
        {opts.map((o) => {
          const on = o.v === value;
          return (
            <button
              key={String(o.v)}
              type="button"
              aria-pressed={on}
              disabled={o.disabled}
              title={o.disabled ? "Not enough swaps for this setting" : o.title}
              onClick={() => onPick(o.v)}
              className={`relative rounded-[3px] px-2.5 py-1 text-xs font-semibold leading-4 transition-colors [@media(pointer:coarse)]:px-3 [@media(pointer:coarse)]:py-2 disabled:cursor-not-allowed disabled:opacity-35 ${
                on ? `text-ink ${pill ? "" : "bg-aqua"}` : "text-fog enabled:hover:text-chalk"
              }`}
            >
              {o.text}
            </button>
          );
        })}
      </div>
    </div>
  );
}

type Props = { points: PricePoint[]; quote: string; label: string };

export function PriceChart(props: Props) {
  if (props.points.length < 2) {
    return <p className="text-sm text-fog">Not enough swaps on chain yet to draw a QOR/{props.quote} line.</p>;
  }
  return <Chart {...props} />;
}

function Chart({ points, quote, label }: Props) {
  const id = useId();
  const [range, setRange] = useState<number | null>(null);
  const [stepSize, setStepSize] = useState(0);
  const [axis, setAxis] = useState<"even" | "block">("even");
  const [zoom, setZoom] = useState<[number, number] | null>(null);
  const [active, setActive] = useState<number | null>(null);
  const [reveal, setReveal] = useState(0); // draw-in progress, 0 to 1
  const [morph, setMorph] = useState<number[] | null>(null); // samples on screen while morphing
  const [brush, setBrush] = useState<[number, number] | null>(null);
  const [hoverable, setHoverable] = useState(true);
  const shown = useRef<number[] | null>(null); // samples on screen now: where the next morph starts
  const dragFrom = useRef<number | null>(null);

  // An option is useful only if it leaves 2+ points and changes the view: otherwise it repeats another one.
  // A saved choice that stopped being useful (fresh data, a zoom, a range picked after a step) falls back to
  // the widest view instead of drawing nothing, and comes back by itself once it is useful again.
  const rangeUseful = (blocks: number | null) => {
    const k = inWindow(points, blocks).length;
    return blocks === null || (k >= 2 && k < points.length);
  };
  const zoomed = zoom ? points.filter((p) => p.height >= zoom[0] && p.height <= zoom[1]) : [];
  const zoomOk = zoomed.length >= 2;
  const rangeOk = rangeUseful(range);
  const pts = zoomOk ? zoomed : rangeOk ? inWindow(points, range) : points;
  const stepUseful = (size: number) => {
    const k = bucketize(pts, size).length;
    return size === 0 || (k >= 2 && k < pts.length);
  };
  const stepOk = stepUseful(stepSize);
  const buckets = bucketize(pts, stepOk ? stepSize : 0);
  const n = buckets.length;

  const ys = buckets.map((b) => b.price);
  const [lo, hi] = [Math.min(...ys), Math.max(...ys)];
  const span = hi - lo || hi || 1;
  const [x0, x1] = [buckets[0].to, buckets[n - 1].to];
  const byBlock = axis === "block" && x1 > x0;
  // "Even" spaces points by order: several swaps often share nearly the same block, so they would overlap.
  const x = (i: number) => PAD + (byBlock ? (buckets[i].to - x0) / (x1 - x0) : i / (n - 1)) * (W - 2 * PAD);
  const y = (v: number) => PAD + (1 - (v - lo + span * 0.1) / (span * 1.2)) * (H - 2 * PAD);
  const priceAt = (yy: number) => lo - span * 0.1 + (1 - (yy - PAD) / (H - 2 * PAD)) * span * 1.2; // inverse of y
  const sp: Pt[] = buckets.map((b, i) => [x(i), y(b.price)]);
  const target = sampleCurve(sp, XS);
  const targetKey = target.map((v) => v.toFixed(1)).join(",");

  // Draw-in, once on first paint. Reduced motion shows the finished line at once.
  useEffect(() => {
    setHoverable(window.matchMedia("(hover: hover)").matches);
    if (calm()) return setReveal(1);
    let raf = 0;
    const t0 = performance.now() + 150;
    const tick = (now: number) => {
      const k = Math.min(1, Math.max(0, (now - t0) / DRAW_MS));
      setReveal(ease(k));
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);

  // A new view morphs from whatever is on screen, even halfway through an earlier morph.
  useEffect(() => {
    const from = shown.current;
    shown.current = target;
    if (!from || calm() || from.every((v, i) => Math.abs(v - target[i]) < 0.05)) return;
    let raf = 0;
    const t0 = performance.now();
    const tick = (now: number) => {
      const k = Math.min(1, (now - t0) / MORPH_MS);
      if (k >= 1) {
        shown.current = target;
        return setMorph(null);
      }
      const e = ease(k);
      const frame = target.map((v, i) => from[i] + (v - from[i]) * e);
      shown.current = frame;
      setMorph(frame);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
    // target is rebuilt every render; its rounded samples are what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey]);

  const line = morph ? XS.map((xx, i) => `${i ? "L" : "M"}${xx.toFixed(1)},${morph[i].toFixed(1)}`).join(" ") : smoothPath(sp);
  const area = `${line} L${(W - PAD).toFixed(1)},${H} L${PAD},${H} Z`;
  const drawing = reveal < 1;
  const xr = PAD + reveal * (W - 2 * PAD); // how far the draw-in has come
  const yr = sampleCurve(sp, [xr])[0];
  const revealW = drawing ? xr + 1 : W;
  const a = active !== null && active < n && !morph ? active : null;
  const onW = a === null ? revealW : Math.min(revealW, x(a));
  const first = ys[0];
  const last = ys[n - 1];
  const b = a === null ? null : buckets[a];
  // The header follows the pointer, or the head of the line while it draws, against the first point in view.
  const price = b ? b.price : drawing ? priceAt(yr) : last;
  const change = ((price - first) / first) * 100;
  const buys = b ? b.swaps.filter((p) => p.side === "buy").length : 0;
  const lastSwap = buckets[n - 1].swaps[buckets[n - 1].swaps.length - 1];

  // What a screen reader says for the focused chart. It reads aria-valuetext only when the focused value
  // changes, so scrubbing with the mouse (no focus) stays silent instead of announcing every point.
  const spoken = !b
    ? `Latest ${fmt(last)} ${quote} per QOR`
    : b.swaps.length === 1
      ? `${fmt(b.price)} ${quote} per QOR, ${b.swaps[0].side === "buy" ? "bought" : "sold"} QOR at block ${n0(b.to)}`
      : `${fmt(b.price)} ${quote} per QOR, ${b.swaps.length} swaps, blocks ${n0(b.from)} to ${n0(b.to)}`;

  const svgX = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return Math.min(W - PAD, Math.max(PAD, ((e.clientX - r.left) / r.width) * W));
  };
  const nearest = (px: number) => {
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return best;
  };
  const inBrush = (br: [number, number]) => buckets.filter((_, i) => x(i) >= br[0] && x(i) <= br[1]).flatMap((k) => k.swaps);
  const picked = brush ? inBrush(brush) : [];

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      setBrush(null);
      return setActive(null);
    }
    const next =
      e.key === "ArrowRight" ? Math.min(n - 1, (a ?? -1) + 1) : e.key === "ArrowLeft" ? Math.max(0, (a ?? n) - 1) : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : null;
    if (next === null) return;
    e.preventDefault();
    setActive(next);
  };
  const reset = () => setActive(null); // a reading would point at another bucket once the view changes

  // The tag: on the point being read, or resting on the last point once the line is drawn.
  const ti = a ?? n - 1;
  const [tx, ty] = [x(ti), y(buckets[ti].price)];
  const showTag = a !== null || (!drawing && !morph);
  const tagX = a === null ? "calc(-100% - 12px)" : tx < W * 0.18 ? "-12%" : tx > W * 0.82 ? "-88%" : "-50%";
  const tagY = a === null ? "-50%" : ty > H * 0.32 ? "calc(-100% - 14px)" : "14px";

  return (
    <figure>
      <figcaption className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-sm text-fog">{label}</span>
        <span className="font-display text-2xl font-bold tabular-nums">
          {fmt(price)} <span className="text-fog text-sm font-medium">{quote} per QOR</span>
        </span>
        <span className={`text-sm font-semibold tabular-nums ${change >= 0 ? "up" : "down"}`}>
          {change >= 0 ? "▲" : "▼"} {Math.abs(change).toFixed(2)}%
          <span className="text-xs font-normal text-fog"> since the first point shown</span>
        </span>
      </figcaption>
      <div className="mt-2">
        <Seg
          label="Range"
          value={zoomOk ? "zoom" : rangeOk ? range : null}
          onPick={(v) => {
            reset();
            setZoom(null);
            if (v !== "zoom") setRange(v);
          }}
          opts={[
            ...RANGES.map((r): Opt<number | null | "zoom"> => ({
              v: r.blocks,
              text: r.text,
              title: r.blocks === null ? "Every swap" : `The last ${n0(r.blocks)} blocks up to the newest swap`,
              disabled: !rangeUseful(r.blocks),
            })),
            ...(zoomOk ? [{ v: "zoom" as const, text: "Zoom ×", title: "Zoomed by dragging on the chart: press to go back" }] : []),
          ]}
        />
      </div>
      {/* Two lines reserved so the plot never jumps while the pointer moves. */}
      <p className="mt-2 min-h-8 text-xs leading-4 text-fog">
        {brush ? (
          picked.length >= 2 ? (
            `Release to zoom into ${picked.length} swaps, blocks ${n0(picked[0].height)} to ${n0(picked[picked.length - 1].height)}`
          ) : (
            "Select at least two points to zoom"
          )
        ) : b ? (
          b.swaps.length === 1 ? (
            <>
              <span className={b.swaps[0].side === "buy" ? "font-semibold text-aqua" : "font-semibold text-lilac"}>{b.swaps[0].side === "buy" ? "Bought" : "Sold"} QOR</span> · block{" "}
              {n0(b.to)} · tx <span className="font-mono">{short(b.swaps[0].txHash, 8)}</span>
            </>
          ) : (
            `${b.swaps.length} swaps (${buys} bought, ${b.swaps.length - buys} sold) · blocks ${n0(b.from)} to ${n0(b.to)} · ${fmt(b.low)} to ${fmt(b.high)} ${quote}`
          )
        ) : zoomOk && zoom ? (
          `Zoomed to blocks ${n0(zoom[0])} to ${n0(zoom[1])}. Double-click the chart or press Zoom × to go back.`
        ) : hoverable ? (
          "Hover to read a point. Drag across the chart to zoom into those blocks."
        ) : (
          "Tap the chart to read a point."
        )}
      </p>
      <div className="relative">
        <svg
          viewBox={`0 0 ${W} ${H}`}
          className="w-full h-auto select-none rounded-lg"
          style={{ touchAction: "pan-y", cursor: hoverable ? (brush ? "ew-resize" : "crosshair") : undefined }}
          role="slider"
          aria-label={`QOR price in ${quote} over ${pts.length} swaps, now ${fmt(last)}. Left and right arrow keys read each point.`}
          aria-valuemin={0}
          aria-valuemax={n - 1}
          aria-valuenow={a ?? n - 1}
          aria-valuetext={spoken}
          tabIndex={0}
          onPointerDown={(e) => {
            const px = svgX(e);
            if (e.pointerType === "mouse" && e.button === 0) {
              dragFrom.current = px;
              e.currentTarget.setPointerCapture(e.pointerId);
            }
            setActive(nearest(px));
          }}
          onPointerMove={(e) => {
            const px = svgX(e);
            if (dragFrom.current !== null && Math.abs(px - dragFrom.current) > 6) {
              setBrush([Math.min(px, dragFrom.current), Math.max(px, dragFrom.current)]);
              return setActive(null);
            }
            if (!brush) setActive(nearest(px));
          }}
          onPointerUp={(e) => {
            // From the press and release points, not the brush state: a fast drag can release before
            // React has rendered the brush.
            const from = dragFrom.current;
            const px = svgX(e);
            dragFrom.current = null;
            setBrush(null);
            const sel = from !== null && Math.abs(px - from) > 6 ? inBrush([Math.min(px, from), Math.max(px, from)]) : [];
            if (sel.length < 2) return;
            reset();
            setZoom([sel[0].height, sel[sel.length - 1].height]);
          }}
          onPointerCancel={() => {
            dragFrom.current = null;
            setBrush(null);
          }}
          onPointerLeave={(e) => {
            if (e.pointerType === "mouse" && dragFrom.current === null) setActive(null); // on touch the reading stays until the next tap
          }}
          onDoubleClick={() => {
            reset();
            setZoom(null);
          }}
          onFocus={() => setActive((v) => v ?? n - 1)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
        >
          <defs>
            <linearGradient id={`${id}-line`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2={W} y2="0">
              <stop offset="0" style={{ stopColor: "var(--color-brand)" }} />
              <stop offset="1" style={{ stopColor: "var(--color-aqua)" }} />
            </linearGradient>
            <linearGradient id={`${id}-fill`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={H}>
              <stop offset="0" style={{ stopColor: "var(--color-brand)", stopOpacity: 0.4 }} />
              <stop offset="1" style={{ stopColor: "var(--color-brand)", stopOpacity: 0 }} />
            </linearGradient>
            <filter id={`${id}-glow`} filterUnits="userSpaceOnUse" x="0" y="0" width={W} height={H}>
              <feGaussianBlur stdDeviation="5" />
            </filter>
            <clipPath id={`${id}-all`}>
              <rect x="0" y="0" width={revealW} height={H} />
            </clipPath>
            <clipPath id={`${id}-on`}>
              <rect x="0" y="0" width={onW} height={H} />
            </clipPath>
            <clipPath id={`${id}-off`}>
              <rect x={onW} y="0" width={Math.max(0, revealW - onW)} height={H} />
            </clipPath>
          </defs>
          {[0.25, 0.5, 0.75].map((f) => (
            <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} stroke="rgba(255,255,255,0.06)" strokeDasharray="4 6" />
          ))}
          <path d={area} fill={`url(#${id}-fill)`} clipPath={`url(#${id}-all)`} />
          <path d={line} fill="none" stroke={`url(#${id}-line)`} strokeWidth="7" opacity="0.45" filter={`url(#${id}-glow)`} clipPath={`url(#${id}-on)`} />
          <path d={line} fill="none" stroke={`url(#${id}-line)`} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${id}-on)`} />
          <path d={line} fill="none" style={{ stroke: "var(--color-fog)" }} strokeOpacity="0.45" strokeWidth="2" clipPath={`url(#${id}-off)`} />
          {a !== null && <line x1={x(a)} x2={x(a)} y1="0" y2={H} stroke="rgba(255,255,255,0.3)" strokeDasharray="3 4" />}
          {brush && (
            <rect
              x={brush[0]}
              y="0"
              width={brush[1] - brush[0]}
              height={H}
              style={{ fill: "var(--color-brand)", stroke: "var(--color-lilac)" }}
              fillOpacity="0.16"
              strokeOpacity="0.6"
              strokeDasharray="4 4"
            />
          )}
          {buckets.map((k, i) => {
            const one = k.swaps.length === 1;
            const fill = one ? (k.swaps[0].side === "buy" ? "var(--color-aqua)" : "var(--color-brand)") : "var(--color-lilac)";
            const r = (one ? 4.5 : 4.5 + Math.min(4, Math.sqrt(k.swaps.length - 1) * 1.6)) + (i === a ? 2 : 0);
            const seen = !morph && x(i) <= revealW;
            return (
              <g key={i} transform={`translate(${x(i).toFixed(1)},${y(k.price).toFixed(1)})`} style={{ opacity: seen ? 1 : 0, transition: "opacity 200ms" }}>
                {i === a && <circle r={r + 5} fill="none" style={{ stroke: fill }} strokeOpacity="0.45" strokeWidth="2" />}
                <circle r={r} style={{ fill, stroke: "var(--color-ink)", transition: "r 150ms" }} strokeWidth="2" />
              </g>
            );
          })}
          {drawing && (
            <g transform={`translate(${xr.toFixed(1)},${yr.toFixed(1)})`}>
              <circle r="11" style={{ fill: "var(--color-aqua)" }} fillOpacity="0.22" />
              <circle r="4.5" style={{ fill: "var(--color-chalk)" }} />
            </g>
          )}
          {/* The newest point pulses three times (under 5 s, so no pause control is needed), again on each new swap. */}
          {!drawing && !morph && a === null && (
            <circle
              key={lastSwap.txHash}
              className="qc-ping"
              cx={x(n - 1)}
              cy={y(last)}
              r="6"
              fill="none"
              style={{ stroke: "var(--color-aqua)" }}
              strokeWidth="2"
            />
          )}
        </svg>
        {/* Price labels on the grid lines: HTML, so the size stays readable however far the SVG scales down. */}
        {[0.25, 0.5, 0.75].map((f) => (
          <span
            key={f}
            aria-hidden="true"
            className="pointer-events-none absolute left-1 -translate-y-full rounded bg-black/60 px-1 py-0.5 text-[11px] leading-none text-white/60 tabular-nums"
            style={{ top: `${f * 100}%` }}
          >
            {lab(priceAt(H * f))}
          </span>
        ))}
        {showTag && (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute z-10 whitespace-nowrap rounded-md border border-white/15 bg-black/85 px-2.5 py-1 text-xs font-semibold leading-none shadow-lg backdrop-blur transition-[left,top] duration-150 ease-out"
            style={{ left: `${(tx / W) * 100}%`, top: `${(ty / H) * 100}%`, transform: `translate(${tagX}, ${tagY})` }}
          >
            <span className="font-mono tabular-nums">{fmt(buckets[ti].price)}</span>
            {b && (
              <span className={b.swaps.length > 1 ? "text-lilac" : b.swaps[0].side === "buy" ? "text-aqua" : "text-lilac"}>
                {" "}
                {b.swaps.length > 1 ? `${b.swaps.length} swaps` : b.swaps[0].side === "buy" ? "bought" : "sold"}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
        <Seg
          label="Step"
          value={stepOk ? stepSize : 0}
          onPick={(v) => {
            reset();
            setStepSize(v);
          }}
          opts={STEPS.map((s) => ({
            v: s.size,
            text: s.text,
            title: s.size === 0 ? "One point per swap" : `One point per ${n0(s.size)} blocks, priced at its last swap`,
            disabled: !stepUseful(s.size),
          }))}
        />
        <Seg
          label="Axis"
          value={axis}
          onPick={(v) => {
            reset();
            setAxis(v);
          }}
          opts={[
            { v: "even" as const, text: "Even", title: "Points evenly spaced, in swap order" },
            { v: "block" as const, text: "Blocks", title: "Points placed at their real block height" },
          ]}
        />
      </div>
      <p className="mt-2 text-xs text-fog">
        {pts.length === points.length ? `${pts.length} swaps` : `${pts.length} of ${points.length} swaps`} by one trader on QoreChain testnet, blocks {n0(pts[0].height)} to{" "}
        {n0(pts[pts.length - 1].height)}. <span className="inline-block size-2 rounded-full bg-aqua align-middle" aria-hidden="true" /> bought QOR,{" "}
        <span className="inline-block size-2 rounded-full bg-brand align-middle" aria-hidden="true" /> sold QOR
        {n < pts.length ? (
          <>
            , <span className="inline-block size-2 rounded-full bg-lilac align-middle" aria-hidden="true" /> several swaps in one step
          </>
        ) : null}
        . Not a market price: swaps by other traders are not in this line.
      </p>
    </figure>
  );
}
