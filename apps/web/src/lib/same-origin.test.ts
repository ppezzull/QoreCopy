import { describe, expect, it } from "vitest";
import { fromThisSite } from "./same-origin";

describe("fromThisSite", () => {
  it("accepts a request from the page that serves it", () => {
    expect(fromThisSite(new Headers({ host: "localhost:3000", origin: "http://localhost:3000" }))).toBe(true);
  });

  it("accepts the public host a proxy forwards", () => {
    expect(fromThisSite(new Headers({ host: "10.0.0.2:3000", "x-forwarded-host": "qorecopy.example, proxy", origin: "https://qorecopy.example" }))).toBe(true);
  });

  it("refuses another site, a malformed origin and no origin", () => {
    expect(fromThisSite(new Headers({ host: "localhost:3000", origin: "https://evil.example" }))).toBe(false);
    expect(fromThisSite(new Headers({ host: "localhost:3000", origin: "localhost:3000" }))).toBe(false);
    expect(fromThisSite(new Headers({ host: "localhost:3000" }))).toBe(false);
  });
});
