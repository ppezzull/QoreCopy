import { NextResponse } from "next/server";
import { apiBase } from "@/lib/api";
import { fromThisSite } from "@/lib/same-origin";
import { authHeader } from "@/lib/session";

/**
 * Forwards one request of the signed-in user to the daemon, from this app's own pages only.
 * The session token comes from the httpOnly cookie; the browser's scripts never see it.
 * The daemon decides: it knows the session and what that user may touch. Its answer is passed through.
 */
export async function forwardToDaemon(
  req: Request,
  path: string,
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  jsonBody?: string,
  opts: { signedIn?: boolean } = { signedIn: true },
): Promise<Response> {
  if (!fromThisSite(req.headers)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const auth = await authHeader();
  if (opts.signedIn && !auth.Authorization) {
    return NextResponse.json({ error: "signed-out" }, { status: 401 });
  }
  try {
    const res = await fetch(`${apiBase()}${path}`, {
      method,
      headers: { ...auth, ...(jsonBody === undefined ? {} : { "content-type": "application/json" }) },
      body: jsonBody,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    return new NextResponse(await res.text(), { status: res.status, headers: { "content-type": "application/json" } });
  } catch {
    return NextResponse.json({ error: "daemon-unreachable" }, { status: 502 });
  }
}
