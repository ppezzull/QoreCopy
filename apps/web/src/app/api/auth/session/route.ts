import { NextResponse } from "next/server";
import { forwardToDaemon } from "@/lib/daemon-write";
import { SESSION_COOKIE } from "@/lib/session";

// Step two of sign-in: the daemon checks the wallet's signature and opens a session. Its token
// goes into an httpOnly cookie and is never returned to the page.
export async function POST(req: Request) {
  const res = await forwardToDaemon(req, "/auth/session", "POST", await req.text(), { signedIn: false });
  if (res.status !== 201) return res;
  const { token, address, expiresAt } = (await res.json()) as { token: string; address: string; expiresAt: string };
  const out = NextResponse.json({ address }, { status: 201 });
  out.cookies.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: "lax",
    secure: (req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol).startsWith("https"),
    path: "/",
    expires: new Date(expiresAt),
  });
  return out;
}

// Sign out: the daemon forgets the session, the browser forgets the cookie.
export async function DELETE(req: Request) {
  const res = await forwardToDaemon(req, "/auth/session", "DELETE", undefined, { signedIn: false });
  if (res.status === 403) return res;
  const out = NextResponse.json({ ok: true });
  out.cookies.delete(SESSION_COOKIE);
  return out;
}
