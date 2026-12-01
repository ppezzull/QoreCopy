import { describe, expect, it } from "vitest";
import { sampleCurve, smoothPath, type Pt } from "./chart";

// Up, flat top, down: the shape where a plain smooth curve would bulge above the top.
const hill: Pt[] = [
  [0, 0],
  [10, 10],
  [20, 10],
  [30, 0],
];

const nums = (d: string) => (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);

describe("smoothPath", () => {
  it("starts and ends on the points, and no control point leaves its segment's range", () => {
    const v = nums(smoothPath(hill));
    expect(v.slice(0, 2)).toEqual([0, 0]);
    expect(v.slice(-2)).toEqual([30, 0]);
    // after the M pair, each C has 3 pairs: control 1, control 2, end
    for (let i = 0; i < hill.length - 1; i++) {
      const [c1y, c2y] = [v[2 + i * 6 + 1], v[2 + i * 6 + 3]];
      const lo = Math.min(hill[i][1], hill[i + 1][1]);
      const hi = Math.max(hill[i][1], hill[i + 1][1]);
      for (const c of [c1y, c2y]) expect(c >= lo && c <= hi).toBe(true);
    }
  });
});

describe("sampleCurve", () => {
  // Floating point: the Hermite sum can land 2e-15 off, so values are compared within EPS.
  const EPS = 1e-9;

  it("passes through every point and stays flat on a flat stretch", () => {
    sampleCurve(hill, [0, 10, 20, 30]).forEach((y, i) => expect(y).toBeCloseTo([0, 10, 10, 0][i], 9));
    for (const y of sampleCurve(hill, [12, 15, 18])) expect(y).toBeCloseTo(10, 9);
  });

  it("never overshoots between points and holds the ends outside them", () => {
    const xs = Array.from({ length: 61 }, (_, i) => i * 0.5);
    for (const y of sampleCurve(hill, xs)) expect(y >= -EPS && y <= 10 + EPS).toBe(true);
    expect(sampleCurve(hill, [-5, 40])).toEqual([0, 0]);
  });

  it("survives two points at the same x without NaN", () => {
    const ys = sampleCurve(
      [
        [0, 5],
        [10, 2],
        [10, 8],
        [20, 4],
      ],
      [0, 5, 10, 15, 20],
    );
    expect(ys.every(Number.isFinite)).toBe(true);
    expect(smoothPath([[0, 5], [10, 2], [10, 8], [20, 4]])).not.toContain("NaN");
  });
});
