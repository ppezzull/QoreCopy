// The daemon's HTTP API: pure Hono construction, no server attached. Tests use app.request.
import { Hono } from "hono";
import type { MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import { readFile } from "node:fs/promises";
import type { AmmSwap, Leader } from "@qorecopy/core";
import {
  subscribe,
  type CopyRecord,
  type DaemonState,
  type Follower,
  type LabRun,
} from "../state.ts";

export interface ApiContext {
  state: DaemonState;
  /** Exact token required in X-QoreCopy-Token for the POST endpoints. */
  token: string;
  tokenName: (denom: string) => string;
  /** The file scripts/lab.ts writes with the lab results: LabRun[], as JSON. */
  labFile: string;
}

export interface HealthView {
  blockHeight: number;
  watching: DaemonState["watching"];
  level: DaemonState["level"];
}

export interface LeaderView extends Leader {
  followed: boolean;
}

export interface SwapView {
  txHash: string;
  height: string;
  msgIndex: number;
  poolId: number;
  sender: string;
  denomIn: string;
  denomOut: string;
  amountIn: string;
  amountOut: string;
  feeBps: number;
  tokenIn: string;
  tokenOut: string;
}

export interface FollowerView {
  id: string;
  trader: string;
  account: string;
  level: Follower["level"];
  stopped: boolean;
  budgetDailyUqor: string;
  spentTodayUqor: string;
  remainingTodayUqor: string;
  copies: number;
  skipped: number;
  lastCopyAt: string | null;
}

export interface CopyView {
  id: number;
  followerId: string;
  traderTxHash: string;
  poolId: number;
  tokenIn: string;
  tokenOut: string;
  amountIn: string;
  amountOut: string;
  copyAmountIn: string | null;
  minOut: string | null;
  copyAmountOut: string | null;
  lagBps: number | null;
  status: CopyRecord["status"];
  rule: number | null;
  reason: string | null;
  txHash: string | null;
  receiptNote: string | null;
  at: string;
}

export interface LabRunView {
  id: string;
  attack: number;
  outcome: LabRun["outcome"];
  txHashes: string[];
  evidence: string;
  at: string;
}

const isoOrNull = (seconds: number | null): string | null => (seconds === null ? null : new Date(seconds * 1000).toISOString());
const strOrNull = (v: bigint | null): string | null => (v === null ? null : v.toString());

export const swapView = (s: AmmSwap, tokenName: (denom: string) => string): SwapView => ({
  txHash: s.txHash,
  height: s.height.toString(),
  msgIndex: s.msgIndex,
  poolId: s.poolId,
  sender: s.sender,
  denomIn: s.denomIn,
  denomOut: s.denomOut,
  amountIn: s.amountIn.toString(),
  amountOut: s.amountOut.toString(),
  feeBps: s.feeBps,
  tokenIn: tokenName(s.denomIn),
  tokenOut: tokenName(s.denomOut),
});

export const followerView = (f: Follower): FollowerView => ({
  id: f.id,
  trader: f.trader,
  account: f.account,
  level: f.level,
  stopped: f.stopped,
  budgetDailyUqor: f.budgetDailyUqor.toString(),
  spentTodayUqor: f.spentTodayUqor.toString(),
  remainingTodayUqor: (f.budgetDailyUqor - f.spentTodayUqor).toString(),
  copies: f.copies,
  skipped: f.skipped,
  lastCopyAt: isoOrNull(f.lastCopyAtSeconds),
});

export const copyView = (c: CopyRecord, tokenName: (denom: string) => string): CopyView => ({
  id: c.id,
  followerId: c.followerId,
  traderTxHash: c.traderTxHash,
  poolId: c.poolId,
  tokenIn: tokenName(c.denomIn),
  tokenOut: tokenName(c.denomOut),
  amountIn: c.amountIn.toString(),
  amountOut: c.amountOut.toString(),
  copyAmountIn: strOrNull(c.copyAmountIn),
  minOut: strOrNull(c.minOut),
  copyAmountOut: strOrNull(c.copyAmountOut),
  lagBps: c.lagBps,
  status: c.status,
  rule: c.rule,
  reason: c.reason,
  txHash: c.txHash,
  receiptNote: c.receiptNote,
  at: isoOrNull(c.atSeconds)!,
});

export const labRunView = (r: LabRun): LabRunView => ({
  id: r.id,
  attack: r.attack,
  outcome: r.outcome,
  txHashes: r.txHashes,
  evidence: r.evidence,
  at: isoOrNull(r.atSeconds)!,
});

// Browsers on either loopback host may call the GET endpoints cross-origin; nothing else.
const localOrigin = (origin: string) => /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);

export function createApp(ctx: ApiContext): Hono {
  const { state, token, tokenName } = ctx;
  const app = new Hono();

  const health = (): HealthView => ({ blockHeight: state.blockHeight, watching: state.watching, level: state.level });

  app.use("*", async (c, next) => {
    const origin = c.req.header("Origin");
    if (c.req.method === "GET" && origin && localOrigin(origin)) c.header("Access-Control-Allow-Origin", origin);
    await next();
  });

  const requireToken: MiddlewareHandler = async (c, next) => {
    // No token configured: nobody may write. An empty string would match an empty header.
    if (!token || c.req.header("X-QoreCopy-Token") !== token) return c.json({ error: "unauthorized" }, 401);
    await next();
  };

  app.get("/health", (c) => c.json(health()));

  app.get("/leaders", (c) => {
    const followed = new Set(state.followers.map((f) => f.trader));
    return c.json({ leaders: state.leaders.map((l): LeaderView => ({ ...l, followed: followed.has(l.addr) })) });
  });

  app.get("/leaders/:address/swaps", (c) => {
    const swaps = state.swapsByTrader.get(c.req.param("address")) ?? [];
    // Stored oldest first: take the last 50, then newest first.
    return c.json({ swaps: swaps.slice(-50).reverse().map((s) => swapView(s, tokenName)) });
  });

  app.get("/followers", (c) => c.json({ followers: state.followers.map(followerView) }));

  const setStopped = (stopped: boolean): MiddlewareHandler => async (c) => {
    const follower = state.followers.find((f) => f.id === c.req.param("id"));
    if (!follower) return c.json({ error: "not-found" }, 404);
    follower.stopped = stopped;
    return c.json({ follower: followerView(follower) });
  };

  app.post("/followers/:id/stop", requireToken, setStopped(true));
  app.post("/followers/:id/start", requireToken, setStopped(false));

  app.get("/copies", (c) => c.json({ copies: state.copies.map((r) => copyView(r, tokenName)) }));

  app.get("/copies/stream", (c) =>
    streamSSE(c, async (stream) => {
      let unsubscribe: (() => void) | undefined;
      const send = async (event: string, data: unknown) => {
        await stream.writeSSE({ event, data: JSON.stringify(data) });
      };
      try {
        // Subscribed before the first frame: an emit racing the initial health write is not lost.
        unsubscribe = subscribe(state, (type, data) => {
          // One broken subscriber must not break the others, so errors stay local here.
          // The daemon emits raw records: the stream speaks the same views as the endpoints.
          const view =
            type === "copy" || type === "skip" || type === "failed"
              ? copyView(data as CopyRecord, tokenName)
              : type === "follower"
                ? followerView(data as Follower)
                : type === "health"
                  ? health()
                  : data;
          void send(type, view).catch(() => unsubscribe?.());
        });
        stream.onAbort(() => unsubscribe?.());
        await send("health", health());
        while (!stream.aborted) {
          await stream.write(": ping\n\n");
          await stream.sleep(15000);
        }
      } catch {
        unsubscribe?.();
      }
    }),
  );

  app.get("/lab/runs/:id", async (c) => {
    // Read on each call: the lab runs while the daemon is up. Absent or damaged file, no attack run yet.
    const runs = (await readFile(ctx.labFile, "utf8").then(JSON.parse, () => []).catch(() => [])) as LabRun[];
    const run = runs.find((r) => r.id === c.req.param("id"));
    return c.json({ run: run ? labRunView(run) : null });
  });

  return app;
}
