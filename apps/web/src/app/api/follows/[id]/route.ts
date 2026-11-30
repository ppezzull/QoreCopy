import { writeToDaemon } from "@/lib/daemon-write";

// Proxy for "stop following this trader". The id is the trader's address.
export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  return writeToDaemon(req, `/follows/${encodeURIComponent(id)}`, "DELETE");
}
