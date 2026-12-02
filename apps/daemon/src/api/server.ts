// Loopback by default: a local daemon is not reachable from other machines.
// Compose sets QORECOPY_BIND=0.0.0.0 so the web container can call it, and does not publish the port.
import { serve } from "@hono/node-server";
import type { Hono } from "hono";

export function serveApi(app: Hono, port = 8787, hostname = "127.0.0.1"): void {
  serve({ fetch: app.fetch, port, hostname }, (info) => {
    console.log(`QoreCopy API on http://${hostname}:${info.port}`);
  });
}
