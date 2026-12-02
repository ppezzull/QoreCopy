"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { CountUp } from "@/components/count-up";
import { smoothPath, type Pt } from "@/lib/chart";
import { pnlQor, swapTrades, type Pnl } from "@/lib/pnl";
import type { Swap } from "@/lib/types";

const POLL_MS = 8000;
const compactNum = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

// Realised result with its arrow, or the open amount when nothing was closed.
export function PnlFigure({ pnl, small = false, className = "" }: { pnl: Pnl; small?: boolean; className?: string }) {
  const unit = <span className={small ? "text-xs font-medium" : "text-[0.5em] font-medium"}> QOR</span>;
  if (pnl.closed === 0) {
    return (
      <span className={`inline-block font-display font-bold text-chalk ${className}`}>
        <CountUp value={Math.round(pnl.openCost)} />
        {unit}
      </span>
    );
  }
  const decimals = Math.abs(pnl.realised) >= 1000 ? 0 : 2;
  const shown = Number(pnl.realised.toFixed(decimals)) || 0; // rounded first, so the arrow matches the digits; no -0
  const up = shown >= 0;
  return (
    <span className={`inline-block font-display font-bold ${up ? "text-aqua" : "text-rust"} ${className}`}>
      <span aria-hidden="true">{up ? "▲" : "▼"} </span>
      <span className="sr-only">{up ? "up" : "down"} </span>
      <CountUp value={shown} decimals={decimals} sign />
      {unit}
    </span>
  );
}

// A trader's result over their recent swaps, in QOR, recomputed in the browser every few seconds
// from the daemon's swap list. `compact` is the one-line version for tiles.
export function LivePnl({ api, addr, initial, compact = false }: { api: string; addr: string; initial: Swap[]; compact?: boolean }) {
  const [swaps, setSwaps] = useState(initial);
  const [stale, setStale] = useState(false); // the last refresh failed: the figure is the last known one

  useEffect(() => {
    let alive = true;
    const tick = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`${api}/leaders/${encodeURIComponent(addr)}/swaps`, { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as { swaps: Swap[] };
        if (alive) {
          setSwaps(body.swaps);
          setStale(false);
        }
      } catch {
        if (alive) setStale(true); // keep the last figure, but stop calling it live
      }
    };
    const id = setInterval(tick, POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [api, addr]);

  const pnl = useMemo(() => pnlQor(swapTrades(swaps)), [swaps]);
  // Two identical animations, swapped on every change, so the flash replays without remounting the counter.
  const [beat, setBeat] = useState(0);
  const key = pnl ? `${pnl.realised.toFixed(4)}|${pnl.openCost.toFixed(2)}` : "";
  useEffect(() => setBeat((b) => b + 1), [key]);
  const flash = beat % 2 ? "flash" : "flash2";

  if (!pnl) {
    return compact ? (
      <span className="text-xs text-fog">PnL: no recent QOR swaps</span>
    ) : (
      <p className="text-sm text-fog">PnL not measured yet: the daemon has no recent QOR swaps for this trader.</p>
    );
  }

  if (compact) {
    return (
      <span className="text-sm">
        <PnlFigure pnl={pnl} small className={flash} />
        <span className="text-xs text-fog"> {pnl.closed ? "realised" : "open, at cost"}</span>
      </span>
    );
  }

  return (
    <div>
      <p className="flex items-center gap-2 text-sm text-fog">
        {stale ? (
          "Last known figure (the daemon did not answer)"
        ) : (
          <>
            <span className="pulse text-aqua" aria-hidden="true" /> {pnl.closed ? "Live realised PnL" : "Live open positions, at cost"}
          </>
        )}
      </p>
      <p className="text-4xl">
        <PnlFigure pnl={pnl} className={flash} />
      </p>
      <p className="mt-1 text-xs text-fog">
        {pnl.closed
          ? `Proceeds minus average cost on ${pnl.closed} sells back to QOR. Another ${compactNum.format(pnl.openCost)} QOR sits in positions still open, counted at cost.`
          : "QOR spent on tokens this trader still holds. Nothing was sold back, so there is no realised result yet."}{" "}
        From {pnl.counted} of the last {pnl.trades} swaps on chain. Open positions are not valued: on these pools a
        trader's own orders move the price.
        {pnl.unmatched > 0 && ` Not counted: ${pnl.unmatched} sells of tokens bought before these swaps.`}
        {pnl.leftOut.length > 0 && ` Left out, no QOR side: ${pnl.leftOut.join(", ")}.`}
      </p>
    </div>
  );
}

const qor = (v: number) => (Math.abs(v) >= 10_000 ? compactNum.format(v) : v.toFixed(Math.abs(v) >= 100 ? 0 : 2));
const signed = (v: number) => (v > 0 ? "+" : v < 0 ? "-" : "") + qor(Math.abs(v));
const JW = 600;
const JH = 220;
const JP = 12;

// FOMO's account chart for a trader: the running realised result after every closed trade, from zero at the
// first swap the index holds. The figure follows the pointer; the high and the low are marked with the block
// they happened at. Realised only, as everywhere else: open positions are never valued.
export function JourneyChart({ swaps }: { swaps: Swap[] }) {
  const id = useId();
  const [active, setActive] = useState<number | null>(null);
  const pnl = useMemo(() => pnlQor(swapTrades(swaps)), [swaps]);
  const firstSeq = swaps.reduce((m, s) => (Number.isFinite(Number(s.height)) ? Math.min(m, Number(s.height)) : m), Infinity);
  const pts = pnl && pnl.path.length > 0 && Number.isFinite(firstSeq) ? [{ seq: firstSeq, realised: 0 }, ...pnl.path] : [];
  if (pts.length < 3) {
    return (
      <p className="py-10 text-center text-sm text-fog">
        Not enough closed trades yet to draw a journey{pnl ? `: ${pnl.closed} sell${pnl.closed === 1 ? "" : "s"} back to QOR so far` : ""}.
      </p>
    );
  }
  const n = pts.length;
  const vs = pts.map((p) => p.realised);
  const lo = Math.min(...vs);
  const hi = Math.max(...vs);
  const span = hi - lo || 1;
  const x = (i: number) => JP + (i / (n - 1)) * (JW - 2 * JP);
  const y = (v: number) => JP + (1 - (v - lo) / span) * (JH - 2 * JP);
  const line = smoothPath(pts.map((p, i): Pt => [x(i), y(p.realised)]));
  const iHi = vs.indexOf(hi);
  const iLo = vs.indexOf(lo);
  const now = vs[n - 1];
  const tone = now >= 0 ? "var(--color-up)" : "var(--color-down)";
  const a = active;
  const shown = a === null ? now : vs[a];
  const cut = a === null ? JW : x(a);
  const n0 = (v: number) => v.toLocaleString("en-US");
  const pick = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * JW;
    setActive(Math.max(0, Math.min(n - 1, Math.round(((px - JP) / (JW - 2 * JP)) * (n - 1)))));
  };
  const mark = (i: number, text: string, below: boolean) => (
    <span
      aria-hidden="true"
      className="pointer-events-none absolute whitespace-nowrap rounded bg-black/70 px-1.5 py-0.5 text-[11px] font-semibold leading-none text-chalk"
      style={{ left: `${(x(i) / JW) * 100}%`, top: `${(y(vs[i]) / JH) * 100}%`, transform: `translate(${x(i) > JW * 0.8 ? "-100%" : x(i) < JW * 0.2 ? "0" : "-50%"}, ${below ? "10px" : "calc(-100% - 10px)"})` }}
    >
      {text}
    </span>
  );

  return (
    <figure>
      <figcaption>
        <p className="text-[28px] font-semibold leading-none tabular-nums">
          <span className={shown >= 0 ? "up" : "down"}>{signed(shown)}</span>
          <span className="ml-1.5 text-sm font-medium text-fog">QOR realised</span>
        </p>
        <p className="mt-1.5 min-h-5 text-sm text-fog">
          {a === null
            ? `over ${pnl!.closed} closed trades in ${swaps.length} swaps, blocks ${n0(pts[0].seq)} to ${n0(pts[n - 1].seq)}`
            : a === 0
              ? `start, block ${n0(pts[0].seq)}`
              : `after trade ${a} of ${n - 1}, block ${n0(pts[a].seq)}`}
        </p>
      </figcaption>
      <div className="relative mt-3">
        <svg
          viewBox={`0 0 ${JW} ${JH}`}
          className="h-auto w-full select-none"
          style={{ touchAction: "pan-y" }}
          role="img"
          aria-label={`Realised result over ${n - 1} closed trades: now ${signed(now)} QOR, high ${signed(hi)} at block ${n0(pts[iHi].seq)}, low ${signed(lo)} at block ${n0(pts[iLo].seq)}.`}
          onPointerDown={pick}
          onPointerMove={pick}
          onPointerLeave={(e) => e.pointerType === "mouse" && setActive(null)}
        >
          <defs>
            <linearGradient id={`${id}-f`} gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2={JH}>
              <stop offset="0" style={{ stopColor: tone, stopOpacity: 0.18 }} />
              <stop offset="1" style={{ stopColor: tone, stopOpacity: 0 }} />
            </linearGradient>
            <clipPath id={`${id}-on`}>
              <rect x="0" y="0" width={cut} height={JH} />
            </clipPath>
            <clipPath id={`${id}-off`}>
              <rect x={cut} y="0" width={JW - cut} height={JH} />
            </clipPath>
          </defs>
          {lo < 0 && hi > 0 && <line x1="0" x2={JW} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,0.12)" strokeDasharray="2 4" />}
          <path d={`${line} L${x(n - 1)},${JH} L${x(0)},${JH} Z`} fill={`url(#${id}-f)`} clipPath={`url(#${id}-on)`} />
          <path d={line} fill="none" style={{ stroke: tone }} strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${id}-on)`} />
          <path d={line} fill="none" style={{ stroke: "var(--color-fog)" }} strokeOpacity="0.35" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" clipPath={`url(#${id}-off)`} />
          {a !== null && <line x1={x(a)} x2={x(a)} y1="0" y2={JH} stroke="rgba(255,255,255,0.3)" strokeDasharray="2 4" />}
          {[iHi, iLo].map((i) => (
            <circle key={i} cx={x(i)} cy={y(vs[i])} r="3.5" style={{ fill: "var(--color-chalk)" }} />
          ))}
          {a !== null && <circle cx={x(a)} cy={y(vs[a])} r="5" style={{ fill: tone, stroke: "var(--color-ink)" }} strokeWidth="2" />}
        </svg>
        {mark(iHi, `High ${signed(hi)}`, false)}
        {iLo !== iHi && mark(iLo, `Low ${signed(lo)}`, true)}
      </div>
      <dl className="mt-3 grid grid-cols-3 gap-3 text-xs">
        <div>
          <dt className="text-fog">High</dt>
          <dd className="data font-semibold up">{signed(hi)} QOR</dd>
          <dd className="text-fog">block {n0(pts[iHi].seq)}</dd>
        </div>
        <div>
          <dt className="text-fog">Low</dt>
          <dd className={`data font-semibold ${lo < 0 ? "down" : ""}`}>{signed(lo)} QOR</dd>
          <dd className="text-fog">block {n0(pts[iLo].seq)}</dd>
        </div>
        <div>
          <dt className="text-fog">Open at cost</dt>
          <dd className="data font-semibold">{qor(pnl!.openCost)} QOR</dd>
          <dd className="text-fog">not valued</dd>
        </div>
      </dl>
    </figure>
  );
}
