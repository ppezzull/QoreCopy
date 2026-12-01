"use client";

import { useEffect, useRef, useState } from "react";
import { useHealthStream } from "@/components/live";

// The hero background: short dashes laid along the meridians of a large sphere that turns slowly, seen
// in perspective, so the columns curve into rings like the reference. It is live: every new block from the
// daemon's stream sends one blue ripple across the field.
// Reduced motion draws one still frame; the button pauses it (the choice is kept in localStorage).
const MERIDIANS = 96;
const ROWS = 40; // dashes per meridian, pole to pole
const TILT = 0.18; // radians the sphere leans toward the viewer
const CAM = 3.4; // camera distance, in sphere radii
const RIPPLE_S = 3; // seconds a block ripple lives
const BANDS = 6; // depth bands for drawing

// whole: the sphere fits inside its box with no fade, for a box of its own beside text.
export function HeroField({ api, whole = false }: { api: string; whole?: boolean }) {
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
    // A point on the turning, tilted sphere, projected to the screen. z > 0 faces the viewer.
    const project = (lat: number, lon: number, k: number, cx: number, cy: number) => {
      const x0 = Math.cos(lat) * Math.sin(lon);
      const y0 = Math.sin(lat);
      const z0 = Math.cos(lat) * Math.cos(lon);
      const y = y0 * Math.cos(TILT) - z0 * Math.sin(TILT);
      const z = y0 * Math.sin(TILT) + z0 * Math.cos(TILT);
      const d = k / (CAM - z);
      return { x: cx + x0 * d, y: cy - y * d, z };
    };
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      // Full bleed: the rim stays on screen, where the columns curve most. Whole: the rim sits 8% inside the box, clear of the corner button.
      const k = whole ? 0.42 * Math.min(w, h) * Math.sqrt(CAM * CAM - 1) : 0.46 * Math.max(w, h * 1.3) * CAM;
      const cx = w / 2;
      const cy = h * 0.5;
      const step = Math.PI / (ROWS + 2);
      ctx.lineCap = "butt";
      // Dashes are grouped into a few depth bands (grey) and blue levels, one stroke per group per frame.
      const grey: number[][] = Array.from({ length: BANDS }, () => []);
      const blues: number[][] = Array.from({ length: BANDS }, () => []);
      for (let m = 0; m < MERIDIANS; m++) {
        const lon = (m / MERIDIANS) * Math.PI * 2 + t * 0.06;
        for (let r = 0; r < ROWS; r++) {
          const lat = -Math.PI / 2 + step * (r + 1.5) + 0.04 * Math.sin(t * 0.8 + m * 0.7);
          const a = project(lat, lon, k, cx, cy);
          if (a.z < -0.15) continue; // the back of the sphere stays hidden
          const b = project(lat + step * 0.45, lon, k, cx, cy);
          const depth = (a.z + 0.15) / 1.15; // 0 at the rim, 1 facing us
          let blue = (m * 7 + r * 13) % 97 === 0 ? 0.6 : 0;
          for (const rp of ripples.current) {
            const age = t - rp.t0;
            if (age < 0 || age > RIPPLE_S) continue;
            const band = Math.abs(Math.hypot(a.x - rp.x * w, a.y - rp.y * h) - age * 320);
            if (band < 46) blue = Math.max(blue, (1 - band / 46) * (1 - age / RIPPLE_S));
          }
          const list = blue > 0.05 ? blues[Math.min(BANDS - 1, Math.floor(blue * BANDS))] : grey[Math.min(BANDS - 1, Math.floor(depth * BANDS))];
          list.push(a.x, a.y, b.x, b.y);
        }
      }
      const stroke = (pts: number[], style: string, width: number) => {
        if (!pts.length) return;
        ctx.strokeStyle = style;
        ctx.lineWidth = width;
        ctx.beginPath();
        for (let i = 0; i < pts.length; i += 4) {
          ctx.moveTo(pts[i], pts[i + 1]);
          ctx.lineTo(pts[i + 2], pts[i + 3]);
        }
        ctx.stroke();
      };
      for (let i = 0; i < BANDS; i++) {
        const d = (i + 0.5) / BANDS;
        stroke(grey[i], `rgba(132,146,170,${0.18 + 0.55 * d})`, 1 + 1.2 * d);
        stroke(blues[i], `rgba(30,110,243,${Math.min(1, 0.35 + d)})`, 2);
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
  }, [on, whole]);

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
        className={`pointer-events-none absolute inset-0 h-full w-full ${whole ? "" : "[mask-image:linear-gradient(to_bottom,black_62%,transparent_98%)]"}`}
      />
      <button
        type="button"
        onClick={flip}
        aria-label={on ? "Pause background motion" : "Play background motion"}
        title={on ? "Pause background motion" : "Play background motion"}
        className={`absolute ${whole ? "right-0 bottom-0 size-7" : "right-4 bottom-4 size-9"} z-10 grid place-items-center rounded-md border border-edge bg-ink text-fog transition-colors hover:text-chalk motion-reduce:hidden`}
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
