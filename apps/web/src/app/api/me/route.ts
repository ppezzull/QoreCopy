import { forwardToDaemon } from "@/lib/daemon-write";

// The signed-in user, read again by the page after the wallet sent a transaction.
export async function GET(req: Request) {
  // A same-origin GET carries no Origin header in every browser, so the page sends one custom
  // header instead; another site cannot add it without a preflight this route never answers.
  if (req.headers.get("x-qorecopy") !== "1") return Response.json({ error: "forbidden" }, { status: 403 });
  const headers = new Headers(req.headers);
  if (!headers.get("origin")) headers.set("origin", `${new URL(req.url).protocol}//${headers.get("x-forwarded-host") ?? headers.get("host")}`);
  return forwardToDaemon(new Request(req.url, { headers }), "/me", "GET");
}
