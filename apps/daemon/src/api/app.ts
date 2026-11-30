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
  /** The daily cap of each mirror account, in uqor: the policy's dailyCap. */
  dailyCap: bigint;
  /** The file scripts/lab.ts writes with the lab results: LabRun[], as JSON. */
  labFile: string;
  /** Saves the followed pairs, before the daemon keeps a change. Absent in tests and in the lab. */
  saveFollows?: (followers: Follower[]) => Promise<void>;
}

/** A trader to follow: an account address of the chain. */
const TRADER_ADDRESS = /^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;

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
  /** The mirror account's name, for example "follower-1"; `account` is its address. */
  mirror: string;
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

export const followerView = (f: Follower, state: DaemonState, dailyCap: bigint): FollowerView => {
  const mirror = state.mirrors.find((m) => m.id === f.mirror)!;
  return {
    id: f.id,
    trader: f.trader,
    mirror: f.mirror,
    account: mirror.account,
    level: f.level,
    stopped: f.stopped,
    budgetDailyUqor: dailyCap.toString(),
    spentTodayUqor: mirror.spentTodayUqor.toString(),
    remainingTodayUqor: (dailyCap - mirror.spentTodayUqor).toString(),
    copies: f.copies,
    skipped: f.skipped,
    lastCopyAt: isoOrNull(f.lastCopyAtSeconds),
  };
};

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
  const { state, token, tokenName, dailyCap } = ctx;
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

  app.get("/followers", (c) => c.json({ followers: state.followers.map((f) => followerView(f, state, dailyCap)) }));

  // Saved before the daemon keeps the change: an unsaved pair is not followed.
  const save = async (followers: Follower[]): Promise<boolean> => {
    if (!ctx.saveFollows) return true;
    try {
      await ctx.saveFollows(followers);
      return true;
    } catch {
      return false;
    }
  };

  app.post("/follows", requireToken, async (c) => {
    const { trader } = (await c.req.json().catch(() => ({}))) as { trader?: unknown };
    if (typeof trader !== "string" || !TRADER_ADDRESS.test(trader)) return c.json({ error: "bad-trader" }, 400);
    if (state.followers.some((f) => f.trader === trader)) return c.json({ error: "already-followed" }, 409);
    // A trader is followed once. The pair goes to the mirror account with the fewest traders.
    const load = (id: string) => state.followers.filter((f) => f.mirror === id).length;
    const mirror = state.mirrors.toSorted((a, b) => load(a.id) - load(b.id))[0];
    if (!mirror) return c.json({ error: "no-mirror-account" }, 503);
    const follower: Follower = { id: trader, mirror: mirror.id, trader, stopped: false, level: state.level, copies: 0, skipped: 0, lastCopyAtSeconds: null };
    if (!(await save([...state.followers, follower]))) return c.json({ error: "not-saved" }, 500);
    state.followers.push(follower);
    return c.json({ follower: followerView(follower, state, dailyCap) }, 201);
  });

  app.delete("/follows/:id", requireToken, async (c) => {
    const rest = state.followers.filter((f) => f.id !== c.req.param("id"));
    if (rest.length === state.followers.length) return c.json({ error: "not-found" }, 404);
    if (!(await save(rest))) return c.json({ error: "not-saved" }, 500);
    state.followers = rest;
    return c.json({ followers: rest.map((f) => followerView(f, state, dailyCap)) });
  });

  const setStopped = (stopped: boolean): MiddlewareHandler => async (c) => {
    const follower = state.followers.find((f) => f.id === c.req.param("id"));
    if (!follower) return c.json({ error: "not-found" }, 404);
    follower.stopped = stopped;
    return c.json({ follower: followerView(follower, state, dailyCap) });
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
                ? followerView(data as Follower, state, dailyCap)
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
