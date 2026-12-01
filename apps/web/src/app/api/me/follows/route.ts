import { forwardToDaemon } from "@/lib/daemon-write";

// "Follow this trader", for the signed-in user. The daemon checks the address and the two-trader limit.
export async function POST(req: Request) {
  return forwardToDaemon(req, "/me/follows", "POST", await req.text());
}
