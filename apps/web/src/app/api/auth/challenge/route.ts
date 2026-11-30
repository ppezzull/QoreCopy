import { forwardToDaemon } from "@/lib/daemon-write";

// Step one of sign-in: the daemon writes the one-time message the wallet will sign.
export async function POST(req: Request) {
  return forwardToDaemon(req, "/auth/challenge", "POST", await req.text(), { signedIn: false });
}
