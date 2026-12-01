"use client";

import { useEffect, useRef } from "react";
import { useHealthStream } from "@/components/live";

// The hero background: short dashes laid along the meridians of a large sphere that turns slowly, seen
// in perspective, so the columns curve into rings like the reference. It is live: every new block from the
// daemon's stream sends one blue ripple across the field.
// It always plays (no pause control, by Manuel's call); reduced motion draws one still frame. It redraws at
// 30 fps and stops while off screen or in a hidden tab, so it costs nothing when nobody sees it.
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
  const { health } = useHealthStream(api);
  const block = health ? Number(health.blockHeight) : null;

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
    // Sines and cosines that never change, computed once: each row's latitude (and the dash end's), each
    // meridian's starting longitude, the tilt. A frame then turns them with angle sums instead of calling
    // Math.sin/cos for every dash (3,840 dashes, two ends each).
    const step = Math.PI / (ROWS + 2);
    const sLat = new Float64Array(ROWS), cLat = new Float64Array(ROWS), sEnd = new Float64Array(ROWS), cEnd = new Float64Array(ROWS);
    for (let r = 0; r < ROWS; r++) {
      const lat = -Math.PI / 2 + step * (r + 1.5);
      sLat[r] = Math.sin(lat);
      cLat[r] = Math.cos(lat);
      sEnd[r] = Math.sin(lat + step * 0.45);
      cEnd[r] = Math.cos(lat + step * 0.45);
    }
    const sLon0 = new Float64Array(MERIDIANS), cLon0 = new Float64Array(MERIDIANS);
    for (let m = 0; m < MERIDIANS; m++) {
      sLon0[m] = Math.sin((m / MERIDIANS) * Math.PI * 2);
      cLon0[m] = Math.cos((m / MERIDIANS) * Math.PI * 2);
    }
    const sT = Math.sin(TILT), cT = Math.cos(TILT);
    const draw = (t: number) => {
      ctx.clearRect(0, 0, w, h);
      // Full bleed: the rim stays on screen, where the columns curve most. Whole: the rim sits 8% inside the box.
      const k = whole ? 0.42 * Math.min(w, h) * Math.sqrt(CAM * CAM - 1) : 0.46 * Math.max(w, h * 1.3) * CAM;
      const cx = w / 2;
      const cy = h * 0.5;
      ctx.lineCap = "butt";
      // Dashes are grouped into a few depth bands (grey) and blue levels, one stroke per group per frame.
      const grey: number[][] = Array.from({ length: BANDS }, () => []);
      const blues: number[][] = Array.from({ length: BANDS }, () => []);
      const live = ripples.current.filter((rp) => t - rp.t0 >= 0 && t - rp.t0 <= RIPPLE_S);
      const sA = Math.sin(t * 0.06), cA = Math.cos(t * 0.06);
      for (let m = 0; m < MERIDIANS; m++) {
        // longitude = start + t * 0.06; latitude wobble = 0.04 * sin(t * 0.8 + m * 0.7), the same down a meridian
        const sLon = sLon0[m] * cA + cLon0[m] * sA;
        const cLon = cLon0[m] * cA - sLon0[m] * sA;
        const wob = 0.04 * Math.sin(t * 0.8 + m * 0.7);
        const sW = Math.sin(wob), cW = Math.cos(wob);
        for (let r = 0; r < ROWS; r++) {
          // dash start, projected; z > 0 faces the viewer
          const sl = sLat[r] * cW + cLat[r] * sW, cl = cLat[r] * cW - sLat[r] * sW;
          const az = sl * sT + cl * cLon * cT;
          if (az < -0.15) continue; // the back of the sphere stays hidden
          const ad = k / (CAM - az);
          const a = { x: cx + cl * sLon * ad, y: cy - (sl * cT - cl * cLon * sT) * ad, z: az };
          // dash end, a little further along the meridian
          const se = sEnd[r] * cW + cEnd[r] * sW, ce = cEnd[r] * cW - sEnd[r] * sW;
          const bd = k / (CAM - (se * sT + ce * cLon * cT));
          const b = { x: cx + ce * sLon * bd, y: cy - (se * cT - ce * cLon * sT) * bd };
          const depth = (a.z + 0.15) / 1.15; // 0 at the rim, 1 facing us
          let blue = (m * 7 + r * 13) % 97 === 0 ? 0.6 : 0;
          for (const rp of live) {
            const age = t - rp.t0;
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
    // 30 fps, and only while the box is on screen and the tab is visible.
    let seen = true;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      if (now - last < 30) return;
      clock.current += Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(clock.current);
    };
    const run = () => {
      const go = seen && !document.hidden && !still;
      if (go && !raf) {
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!go && raf) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };
    const io = new IntersectionObserver(([e]) => {
      seen = e.isIntersecting;
      run();
    });

    size();
    draw(clock.current);
    io.observe(cv);
    run();
    const onResize = () => {
      size();
      if (!raf) draw(clock.current);
    };
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", run);
    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", run);
    };
  }, [whole]);

  return (
    <>
      <canvas
        ref={ref}
        aria-hidden="true"
        className={`pointer-events-none absolute inset-0 h-full w-full ${whole ? "" : "[mask-image:linear-gradient(to_bottom,black_62%,transparent_98%)]"}`}
      />
    </>
  );
}
