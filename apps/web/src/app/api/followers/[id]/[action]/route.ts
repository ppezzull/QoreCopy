import { NextResponse } from "next/server";
import { writeToDaemon } from "@/lib/daemon-write";

// Proxy for the daemon's stop/start. The token lives in QORECOPY_TOKEN
// on the server only; the browser never sees it.
export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string; action: string }> },
) {
  const { id, action } = await ctx.params;
  if (action !== "stop" && action !== "start") {
    return NextResponse.json({ error: "bad-action" }, { status: 400 });
  }
  return writeToDaemon(req, `/followers/${encodeURIComponent(id)}/${action}`, "POST");
}
