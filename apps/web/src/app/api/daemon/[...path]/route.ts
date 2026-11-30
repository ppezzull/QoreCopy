import { apiBase } from "@/lib/api";

// The browser's window on the daemon: public reads only, passed through as they are. The daemon
// listens on this machine alone, so a hosted dashboard reaches it here. The live feed is a stream
// and is piped, not buffered.
export const dynamic = "force-dynamic";

/** What a page may read: the same GET endpoints the daemon gives anyone. Nothing that needs a session. */
const READS = [/^health$/, /^leaders$/, /^leaders\/qor1[a-z0-9]{38}\/swaps$/, /^followers$/, /^copies$/, /^copies\/stream$/, /^lab\/runs\/attack-[1-5]$/, /^auth\/config$/];

export async function GET(req: Request, ctx: { params: Promise<{ path: string[] }> }) {
  const path = (await ctx.params).path.join("/");
  if (!READS.some((r) => r.test(path))) return Response.json({ error: "not-found" }, { status: 404 });
  try {
    // Ends with the browser's request: a closed tab closes the stream to the daemon too.
    const res = await fetch(`${apiBase()}/${path}`, { cache: "no-store", signal: req.signal });
    return new Response(res.body, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") ?? "application/json", "cache-control": "no-store", "x-accel-buffering": "no" },
    });
  } catch {
    return Response.json({ error: "daemon-unreachable" }, { status: 502 });
  }
}
