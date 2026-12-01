import { NextResponse } from "next/server";
import { forwardToDaemon } from "@/lib/daemon-write";

// Step one of sign-in: the daemon writes the one-time message the wallet will sign. The message
// names this site. The name is taken here, from the request's own host, never from the page.
export async function POST(req: Request) {
  const { address } = (await req.json().catch(() => ({}))) as { address?: unknown };
  const site = (req.headers.get("x-forwarded-host") ?? req.headers.get("host") ?? "").split(",")[0].trim();
  if (typeof address !== "string" || !site) return NextResponse.json({ error: "bad-request" }, { status: 400 });
  return forwardToDaemon(req, "/auth/challenge", "POST", JSON.stringify({ address, site }), { signedIn: false });
}
