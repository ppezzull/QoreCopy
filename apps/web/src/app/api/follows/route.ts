import { NextResponse } from "next/server";
import { writeToDaemon } from "@/lib/daemon-write";

// Proxy for "follow this trader". The daemon checks the address and the token.
export async function POST(req: Request) {
  const body = await req.text();
  if (!body) {
    return NextResponse.json({ error: "bad-trader" }, { status: 400 });
  }
  return writeToDaemon(req, "/follows", "POST", body);
}
