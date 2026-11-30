"use client";

import { useEffect, useMemo, useState } from "react";
import { CountUp } from "@/components/count-up";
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
