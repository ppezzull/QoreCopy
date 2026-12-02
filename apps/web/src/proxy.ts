import { NextResponse, type NextRequest } from "next/server";

// Per-IP limit on every API call, the only place that sees the visitor: the daemon only sees this server.
// shortcut: counts live in this one server process; with several web replicas each counts on its own.
const WINDOW_MS = 60_000;
const READS = 300; // the pages poll every 2 s at most: 30 a minute per open tab
const WRITES = 30; // a sign-in is two, a follow one
const hits = new Map<string, { n: number; reset: number }>();

/**
 * The visitor's address. Production sits behind Cloudflare, which overwrites cf-connecting-ip with it (a request
 * that skips Cloudflare could set its own, which only evades the limit). Otherwise the last hop of
 * x-forwarded-for, the one our own reverse proxy added.
 */
function clientIp(req: NextRequest): string {
  const cf = req.headers.get("cf-connecting-ip");
  if (cf) return cf;
  const chain = req.headers.get("x-forwarded-for")?.split(",").map((s) => s.trim()).filter(Boolean) ?? [];
  return chain.at(-1) ?? req.headers.get("x-real-ip") ?? "unknown";
}

export function proxy(req: NextRequest) {
  const write = req.method !== "GET" && req.method !== "HEAD";
  const key = `${write ? "w" : "r"}:${clientIp(req)}`;
  const now = Date.now();
  let h = hits.get(key);
  if (!h || h.reset <= now) {
    h = { n: 0, reset: now + WINDOW_MS };
    hits.set(key, h);
  }
  h.n += 1;
  if (hits.size > 10_000) for (const [k, v] of hits) if (v.reset <= now) hits.delete(k);
  if (h.n > (write ? WRITES : READS)) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: { "retry-after": String(Math.ceil((h.reset - now) / 1000)) } });
  }
  return NextResponse.next();
}

export const config = { matcher: "/api/:path*" };
