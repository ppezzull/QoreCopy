// Server-side access to the daemon API. Never throws, never caches:
// every call returns null when the daemon is down or slow.

const DEFAULT_API = "http://127.0.0.1:8787";
const TIMEOUT_MS = 2000;

export function apiBase(): string {
  return process.env.QORECOPY_API || DEFAULT_API;
}

export async function getJson<T>(path: string): Promise<T | null> {
  try {
    const res = await fetch(apiBase() + path, {
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}
