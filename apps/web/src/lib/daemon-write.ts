import { NextResponse } from "next/server";
import { apiBase } from "@/lib/api";
import { fromThisSite } from "@/lib/same-origin";

/**
 * Forwards one write to the daemon, from this app's own pages only. The token lives in QORECOPY_TOKEN
 * on the server; the browser never sees it. The daemon's answer is passed through as it is.
 */
export async function writeToDaemon(req: Request, path: string, method: "POST" | "DELETE", jsonBody?: string): Promise<Response> {
  if (!fromThisSite(req.headers)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const token = process.env.QORECOPY_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "server has no daemon token" }, { status: 500 });
  }
  try {
    const res = await fetch(`${apiBase()}${path}`, {
      method,
      headers: { "X-QoreCopy-Token": token, ...(jsonBody === undefined ? {} : { "content-type": "application/json" }) },
      body: jsonBody,
      signal: AbortSignal.timeout(5000),
    });
    return new NextResponse(await res.text(), {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return NextResponse.json({ error: "daemon-unreachable" }, { status: 502 });
  }
}
