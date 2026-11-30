import { NextResponse } from "next/server";
import { forwardToDaemon } from "@/lib/daemon-write";

// Pause and resume the copies of one trader, for the signed-in user.
export async function POST(req: Request, ctx: { params: Promise<{ trader: string; action: string }> }) {
  const { trader, action } = await ctx.params;
  if (action !== "stop" && action !== "start") {
    return NextResponse.json({ error: "bad-action" }, { status: 400 });
  }
  return forwardToDaemon(req, `/me/follows/${encodeURIComponent(trader)}/${action}`, "POST");
}
