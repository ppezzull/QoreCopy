// Stop and start only from this app's own pages: a page on another origin, or a request with
// no Origin at all, is refused. Behind a proxy the public host arrives in X-Forwarded-Host.
// This is a cross-site request shield only: the daemon's token stays the real check.
export function fromThisSite(headers: Headers): boolean {
  const host = (headers.get("x-forwarded-host") ?? headers.get("host"))?.split(",")[0].trim();
  const origin = headers.get("origin");
  if (!host || !origin) return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
