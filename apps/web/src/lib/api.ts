// Server-side access to the daemon API. Never throws, never caches:
// every call returns null when the daemon is down or slow.

const DEFAULT_API = "http://127.0.0.1:8787";
const TIMEOUT_MS = 2000;

/** Where this server finds the daemon. Server side only. */
export function apiBase(): string {
  return process.env.QORECOPY_API || DEFAULT_API;
}

/** Where the browser reads the daemon: through this app, so the daemon can stay on its own machine. */
export function browserApi(): string {
  return "/api/daemon";
}

/** Reads as the signed-in user when there is one, so the daemon can say what that user follows. */
export async function getJson<T>(path: string): Promise<T | null> {
  try {
    const { authHeader } = await import("@/lib/session");
    const res = await fetch(apiBase() + path, {
      headers: await authHeader(),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
