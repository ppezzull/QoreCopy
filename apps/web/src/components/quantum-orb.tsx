"use client";

import { useEffect, useRef } from "react";

// A turning quantum lattice in raw WebGL: points on a sphere, links between neighbours, an orbit ring.
// Each time `pulse` changes (a new block), a ripple runs across the sphere.
// It leans toward the pointer. No library. Reduced motion draws one still frame. Without WebGL
// the canvas stays empty. Off screen it stops drawing, so a scrolled-away orb costs nothing.

const vert = (zoom: number) => `
attribute vec3 a_pos;
attribute float a_kind;          // 0 lattice point, 1 ring point
uniform float u_time, u_aspect, u_since, u_size;
uniform vec2 u_tilt;             // the pointer leans the sphere a little
varying float v_depth, v_glow, v_kind, v_y;
void main() {
  float a = u_time * 0.18 + u_tilt.x, b = 0.42 + u_tilt.y;
  vec3 p = a_pos;
  if (a_kind > 0.5) { float r = u_time * 0.5; p = vec3(p.x * cos(r) - p.z * sin(r), p.y, p.x * sin(r) + p.z * cos(r)); }
  p = vec3(p.x * cos(a) + p.z * sin(a), p.y, -p.x * sin(a) + p.z * cos(a));
  p = vec3(p.x, p.y * cos(b) - p.z * sin(b), p.y * sin(b) + p.z * cos(b));
  // ripple from the top pole, travelling down after each block
  float front = u_since * 1.6 - 1.0;
  v_glow = exp(-pow((-a_pos.y - front) * 5.0, 2.0)) * exp(-u_since * 0.9);
  float z = p.z + 3.2;
  gl_Position = vec4(p.x / z * ${zoom.toFixed(2)} / u_aspect, p.y / z * ${zoom.toFixed(2)}, 0.0, 1.0);
  v_depth = clamp((1.6 - p.z) / 3.2, 0.0, 1.0);
  v_kind = a_kind;
  v_y = a_pos.y;
  gl_PointSize = u_size * (0.6 + 1.4 * (1.0 - v_depth)) * (1.0 + v_glow * 1.5);
}`;

const FRAG = `
precision mediump float;
uniform float u_lines;
varying float v_depth, v_glow, v_kind, v_y;
void main() {
  vec3 purple = vec3(0.6, 0.224, 1.0), aqua = vec3(0.231, 1.0, 0.847);
  vec3 c = mix(purple, aqua, clamp(v_y * 0.5 + 0.5, 0.0, 1.0));
  if (v_kind > 0.5) c = aqua;
  c += v_glow * vec3(0.7);
  float alpha = (1.0 - v_depth * 0.75);
  if (u_lines > 0.5) { alpha *= 0.22 + v_glow * 0.6; }
  else {
    vec2 d = gl_PointCoord - 0.5;
    float r = dot(d, d);
    if (r > 0.25) discard;
    alpha *= smoothstep(0.25, 0.0, r);
  }
  gl_FragColor = vec4(c * alpha, alpha);
}`;

function build() {
  const pts: number[] = [];
  const N = 420;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i / (N - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const t = i * Math.PI * (3 - Math.sqrt(5));
    pts.push(Math.cos(t) * r, y, Math.sin(t) * r, 0);
  }
  const lines: number[] = [];
  for (let i = 0; i < N; i++)
    for (let j = i + 1; j < N; j++) {
      const dx = pts[i * 4] - pts[j * 4], dy = pts[i * 4 + 1] - pts[j * 4 + 1], dz = pts[i * 4 + 2] - pts[j * 4 + 2];
      if (dx * dx + dy * dy + dz * dz < 0.028) lines.push(...pts.slice(i * 4, i * 4 + 4), ...pts.slice(j * 4, j * 4 + 4));
    }
  const ring: number[] = [];
  for (let i = 0; i < 160; i++) {
    const t = (i / 160) * Math.PI * 2;
    ring.push(Math.cos(t) * 1.55, Math.sin(t) * 0.18, Math.sin(t) * 1.55, 1);
  }
  return { points: new Float32Array([...pts, ...ring]), lines: new Float32Array(lines) };
}

// zoom 2.6 fills the canvas and crops the ring; about 2.1 in a canvas 1.5 times wider than tall shows it whole.
export function QuantumOrb({ pulse, className = "", zoom = 2.6 }: { pulse: number | null; className?: string; zoom?: number }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const pulseAt = useRef(0);
  const clock = useRef(0);

  useEffect(() => {
    pulseAt.current = clock.current;
  }, [pulse]);

  useEffect(() => {
    const el = canvas.current;
    const gl = el?.getContext("webgl", { premultipliedAlpha: true, antialias: true, alpha: true });
    if (!el || !gl) return;
    const sh = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, vert(zoom)));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    gl.useProgram(prog);
    const { points, lines } = build();
    const buf = (data: Float32Array) => {
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      return b;
    };
    const pBuf = buf(points);
    const lBuf = buf(lines);
    const aPos = gl.getAttribLocation(prog, "a_pos");
    const aKind = gl.getAttribLocation(prog, "a_kind");
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const [uTime, uAspect, uSince, uSize, uLines, uTilt] = ["u_time", "u_aspect", "u_since", "u_size", "u_lines", "u_tilt"].map(u);
    // The pointer sets a target lean; each frame eases toward it.
    const want = { x: 0, y: 0 };
    const lean = { x: 0, y: 0 };
    const onMove = (e: PointerEvent) => {
      want.x = (e.clientX / window.innerWidth - 0.5) * 0.9;
      want.y = (e.clientY / window.innerHeight - 0.5) * 0.5;
    };
    const bind = (b: WebGLBuffer | null) => {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 16, 0);
      gl.enableVertexAttribArray(aKind);
      gl.vertexAttribPointer(aKind, 1, gl.FLOAT, false, 16, 12);
    };
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const redraw = () => requestAnimationFrame(frame); // the still frame follows a resize
    if (still) window.addEventListener("resize", redraw);
    else window.addEventListener("pointermove", onMove, { passive: true });
    let raf = 0;
    const start = performance.now();
    let drawn = -1e9;
    const frame = (now: number) => {
      // 30 fps is enough for a slow turn and halves the work; the first frame always draws.
      if (!still && now - drawn < 33) {
        raf = visible ? requestAnimationFrame(frame) : 0;
        return;
      }
      drawn = now;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const w = Math.round(el.clientWidth * dpr), h = Math.round(el.clientHeight * dpr);
      if (el.width !== w || el.height !== h) {
        el.width = w;
        el.height = h;
      }
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      const t = still ? 4 : (now - start) / 1000;
      clock.current = t;
      gl.uniform1f(uTime, t);
      gl.uniform1f(uAspect, w / Math.max(h, 1));
      gl.uniform1f(uSince, still ? 10 : t - pulseAt.current);
      gl.uniform1f(uSize, 3.2 * dpr);
      lean.x += (want.x - lean.x) * 0.1;
      lean.y += (want.y - lean.y) * 0.1;
      gl.uniform2f(uTilt, lean.x, lean.y);
      bind(lBuf);
      gl.uniform1f(uLines, 1);
      gl.drawArrays(gl.LINES, 0, lines.length / 4);
      bind(pBuf);
      gl.uniform1f(uLines, 0);
      gl.drawArrays(gl.POINTS, 0, points.length / 4);
      raf = !still && visible ? requestAnimationFrame(frame) : 0;
    };
    // Draw only while some of it is on screen; the first frame always runs.
    let visible = true;
    const io = new IntersectionObserver(([e]) => {
      visible = e.isIntersecting;
      if (visible && !raf && !still) raf = requestAnimationFrame(frame);
    });
    io.observe(el);
    raf = requestAnimationFrame(frame);
    return () => {
      io.disconnect();
      cancelAnimationFrame(raf);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("resize", redraw);
      // No loseContext() here: React remounts effects in dev, and a lost context cannot be reused on the same canvas.
    };
  }, []);

  return <canvas ref={canvas} aria-hidden="true" className={`pointer-events-none ${className}`} />;
}
