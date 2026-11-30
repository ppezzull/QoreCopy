"use client";

import { useLayoutEffect, useRef, useState } from "react";

// A number that rolls to its value: from zero on first paint, from the old value on every change.
// Screen readers get the final value only. Reduced motion shows the value at once.
export function CountUp({
  value,
  decimals = 0,
  sign = false,
  duration = 900,
  className,
}: {
  value: number;
  decimals?: number;
  sign?: boolean;
  duration?: number;
  className?: string;
}) {
  const [shown, setShown] = useState(value);
  const from = useRef<number | null>(null);

  useLayoutEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      from.current = value;
      setShown(value);
      return;
    }
    const start = from.current ?? 0;
    const t0 = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / duration);
      const v = start + (value - start) * (1 - Math.pow(1 - k, 3));
      from.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    setShown(start);
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  const fmt = (v: number) =>
    (sign && v > 0 ? "+" : "") +
    v.toLocaleString("en-US", { minimumFractionDigits: decimals, maximumFractionDigits: decimals });

  return (
    <span className={className}>
      <span aria-hidden="true" className="tabular-nums">
        {fmt(shown)}
      </span>
      <span className="sr-only">{fmt(value)}</span>
    </span>
  );
}
