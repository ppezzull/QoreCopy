import { forwardToDaemon } from "@/lib/daemon-write";

// "Stop following this trader", for the signed-in user.
export async function DELETE(req: Request, ctx: { params: Promise<{ trader: string }> }) {
  const { trader } = await ctx.params;
  return forwardToDaemon(req, `/me/follows/${encodeURIComponent(trader)}`, "DELETE");
}

export async function PATCH(req: Request, ctx: { params: Promise<{ trader: string }> }) {
  const { trader } = await ctx.params;
  return forwardToDaemon(req, `/me/follows/${encodeURIComponent(trader)}`, "PATCH", await req.text());
}
