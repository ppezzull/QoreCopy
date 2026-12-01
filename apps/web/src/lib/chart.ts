// Geometry for the price line: a monotone cubic curve through the points, and the same curve sampled at
// any x. Monotone means no bump above a peak or below a dip, so the curve never shows a price that did not
// trade. Points are [x, y] sorted by x; two points may share an x (several swaps at nearly one block).
export type Pt = [number, number];

// Tangent at each point (Fritsch-Carlson): zero at a peak or a dip, then limited so every segment stays
// between its two end points.
function tangents(p: Pt[]): number[] {
  const n = p.length;
  const s: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = p[i + 1][0] - p[i][0];
    s.push(dx > 0 ? (p[i + 1][1] - p[i][1]) / dx : 0);
  }
  const m = p.map((_, i) => (i === 0 ? s[0] : i === n - 1 ? s[n - 2] : s[i - 1] * s[i] <= 0 ? 0 : (s[i - 1] + s[i]) / 2));
  for (let i = 0; i < n - 1; i++) {
    if (s[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
      continue;
    }
    const a = m[i] / s[i];
    const b = m[i + 1] / s[i];
    const h = a * a + b * b;
    if (h > 9) {
      const t = 3 / Math.sqrt(h);
      m[i] = t * a * s[i];
      m[i + 1] = t * b * s[i];
    }
  }
  return m;
}

const f = (v: number) => v.toFixed(1);

// SVG path of the curve. Control points sit at a third of each segment, so x grows linearly inside a
// segment and sampleCurve below lands exactly on the drawn line.
export function smoothPath(p: Pt[]): string {
  if (p.length < 2) return p.length ? `M${f(p[0][0])},${f(p[0][1])}` : "";
  const m = tangents(p);
  let d = `M${f(p[0][0])},${f(p[0][1])}`;
  for (let i = 0; i < p.length - 1; i++) {
    const h = (p[i + 1][0] - p[i][0]) / 3;
    d += ` C${f(p[i][0] + h)},${f(p[i][1] + m[i] * h)} ${f(p[i + 1][0] - h)},${f(p[i + 1][1] - m[i + 1] * h)} ${f(p[i + 1][0])},${f(p[i + 1][1])}`;
  }
  return d;
}

// The curve's y at each x in `xs` (ascending). Outside the points it holds the first or last y.
export function sampleCurve(p: Pt[], xs: number[]): number[] {
  if (p.length < 2) return xs.map(() => (p.length ? p[0][1] : 0));
  const m = tangents(p);
  let i = 0;
  return xs.map((x) => {
    if (x <= p[0][0]) return p[0][1];
    if (x >= p[p.length - 1][0]) return p[p.length - 1][1];
    while (i < p.length - 2 && x > p[i + 1][0]) i++;
    const [x0, y0] = p[i];
    const [x1, y1] = p[i + 1];
    const h = x1 - x0;
    if (h <= 0) return y1;
    const t = (x - x0) / h;
    const t2 = t * t;
    const t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * y0 + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * y1 + (t3 - t2) * h * m[i + 1];
  });
}
