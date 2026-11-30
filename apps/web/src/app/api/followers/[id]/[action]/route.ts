import { NextResponse } from "next/server";
import { apiBase } from "@/lib/api";
import { fromThisSite } from "@/lib/same-origin";

// Proxy for the daemon's stop/start. The token lives in QORECOPY_TOKEN
// on the server only; the browser never sees it.
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string; action: string }> },
) {
  if (!fromThisSite(req.headers)) {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  const { id, action } = await ctx.params;
  if (action !== "stop" && action !== "start") {
    return NextResponse.json({ error: "bad-action" }, { status: 400 });
  }
  const token = process.env.QORECOPY_TOKEN;
  if (!token) {
    return NextResponse.json({ error: "server has no daemon token" }, { status: 500 });
  }
  try {
    const res = await fetch(`${apiBase()}/followers/${encodeURIComponent(id)}/${action}`, {
      method: "POST",
      headers: { "X-QoreCopy-Token": token },
      signal: AbortSignal.timeout(5000),
    });
    const body = await res.text();
    return new NextResponse(body, {
      status: res.status,
      headers: { "content-type": "application/json" },
    });
  } catch {
    return NextResponse.json({ error: "daemon-unreachable" }, { status: 502 });
  }
}
