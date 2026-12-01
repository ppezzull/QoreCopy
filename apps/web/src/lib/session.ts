// The signed-in wallet, server side. The session token the daemon hands out lives in an httpOnly
// cookie: page scripts cannot read it, and it only ever travels from this server to the daemon.
import { cookies } from "next/headers";
import { apiBase } from "@/lib/api";
import type { Me } from "@/lib/types";

export const SESSION_COOKIE = "qc_session";
const TOKEN = /^[0-9a-f]{64}$/;

/** The session token of this request, or null. */
export async function sessionToken(): Promise<string | null> {
  const value = (await cookies()).get(SESSION_COOKIE)?.value;
  return value && TOKEN.test(value) ? value : null;
}

/** The header that tells the daemon who is asking; empty when nobody is signed in. */
export async function authHeader(): Promise<Record<string, string>> {
  const token = await sessionToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

/** Who is signed in, what they follow and whether the daemon may swap for them. Null when signed out or the daemon is down. */
export async function getMe(): Promise<Me | null> {
  const headers = await authHeader();
  if (!headers.Authorization) return null;
  try {
    const res = await fetch(`${apiBase()}/me`, { headers, cache: "no-store", signal: AbortSignal.timeout(4000) });
    return res.ok ? ((await res.json()) as Me) : null;
  } catch {
    return null;
  }
}
