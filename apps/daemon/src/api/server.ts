// Binds the API to loopback only: the daemon is a local process, never exposed.
import { serve } from "@hono/node-server";
import type { Hono } from "hono";

export function serveApi(app: Hono, port = 8787): void {
  serve({ fetch: app.fetch, port, hostname: "127.0.0.1" }, (info) => {
    console.log(`QoreCopy API on http://127.0.0.1:${info.port}`);
  });
}
