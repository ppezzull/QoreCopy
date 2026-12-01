"use client";

import { useEffect, useRef, useState } from "react";
import { useHealthStream } from "@/components/live";

// The hero background: a field of short vertical dashes riding two slow waves, so rings seem to move
// through it. It is live: every new block from the daemon's stream sends one blue ripple across the field.
// Reduced motion draws one still frame; the button pauses it (the choice is kept in localStorage).
const GX = 38; // column step, px
const GY = 44; // row step, px
const DASH = 26; // dash height, px
const RIPPLE_S = 3; // seconds a block ripple lives

export function HeroField({ api }: { api: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const clock = useRef(0);
  const ripples = useRef<{ t0: number; x: number; y: number }[]>([]);
  const [on, setOn] = useState(true);
  const { health } = useHealthStream(api);
  const block = health ? Number(health.blockHeight) : null;

  useEffect(() => {
    try {
      if (localStorage.getItem("qorecopy:motion") === "off") setOn(false);
    } catch {
      // storage blocked: motion stays on
    }
  }, []);

  // A new block: one ripple. Its origin is derived from the height, so nothing here is random.
  useEffect(() => {
    if (block === null) return;
    ripples.current.push({ t0: clock.current, x: 0.18 + 0.16 * (block % 5), y: 0.3 + 0.12 * (block % 3) });
    if (ripples.current.length > 4) ripples.current.shift();
  }, [block]);

  useEffect(() => {
    const cv = ref.current;
    const ctx = cv?.getContext("2d");
    if (!cv || !ctx) return;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let w = 0;
    let h = 0;
    let raf = 0;
    let last = 0;

    const size = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      w = cv.clientWidth;
      h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      const [ax, ay, bx, by] = [w * 0.3, h * 0.4, w * 0.7, h * 0.52];
      for (let r = -1; r * GY < h + GY; r++) {
        for (let c = 0; c * GX < w + GX; c++) {
          const x = c * GX + (r & 1 ? GX / 2 : 0);
          const y0 = r * GY;
          const wave = Math.sin(Math.hypot(x - ax, y0 - ay) * 0.03 - t * 0.7) + Math.sin(Math.hypot(x - bx, y0 - by) * 0.026 - t * 0.55);
          let blue = (c * 7 + (r + 2) * 13) % 41 === 0 ? 0.6 : 0;
          for (const rp of ripples.current) {
            const age = t - rp.t0;
            if (age < 0 || age > RIPPLE_S) continue;
            const band = Math.abs(Math.hypot(x - rp.x * w, y0 - rp.y * h) - age * 320);
            if (band < 46) blue = Math.max(blue, (1 - band / 46) * (1 - age / RIPPLE_S));
          }
          ctx.fillStyle = blue > 0.05 ? `rgba(30,110,243,${Math.min(1, 0.35 + blue)})` : `rgba(132,146,170,${0.3 + 0.12 * (wave + 2)})`;
          ctx.fillRect(x, y0 + wave * 12, 2, DASH);
        }
      }
    };
    const frame = (now: number) => {
      clock.current += Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(clock.current);
      raf = requestAnimationFrame(frame);
    };

    size();
    if (on && !still) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    } else draw(clock.current);
    const onResize = () => {
      size();
      if (!raf) draw(clock.current);
    };
    window.addEventListener("resize", onResize);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", onResize);
    };
  }, [on]);

  const flip = () => {
    const next = !on;
    setOn(next);
    // One switch for every loop on the page: the CSS loops read html[data-motion].
    if (next) delete document.documentElement.dataset.motion;
    else document.documentElement.dataset.motion = "off";
    try {
      localStorage.setItem("qorecopy:motion", next ? "on" : "off");
    } catch {
      // private mode: the choice lasts for this page only
    }
  };

  return (
    <>
      <canvas
        ref={ref}
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 h-full w-full [mask-image:linear-gradient(to_bottom,black_62%,transparent_98%)]"
      />
      <button
        type="button"
        onClick={flip}
        aria-label={on ? "Pause background motion" : "Play background motion"}
        title={on ? "Pause background motion" : "Play background motion"}
        className="absolute right-4 bottom-4 z-10 grid size-9 place-items-center rounded-md border border-edge bg-ink text-fog transition-colors hover:text-chalk motion-reduce:hidden"
      >
        <svg viewBox="0 0 16 16" className="size-3.5" aria-hidden="true">
          {on ? (
            <path d="M3 2h3.5v12H3zM9.5 2H13v12H9.5z" fill="currentColor" />
          ) : (
            <path d="M4 2.5v11a.5.5 0 0 0 .77.42l8.5-5.5a.5.5 0 0 0 0-.84l-8.5-5.5A.5.5 0 0 0 4 2.5Z" fill="currentColor" />
          )}
        </svg>
      </button>
    </>
  );
}
