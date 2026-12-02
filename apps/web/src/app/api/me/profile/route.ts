import { forwardToDaemon } from "@/lib/daemon-write";

// The signed-in wallet picks its picture and banner. The daemon checks the session and the numbers.
export async function PUT(req: Request) {
  return forwardToDaemon(req, "/me/profile", "PUT", await req.text());
}
