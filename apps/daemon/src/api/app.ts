// The daemon's HTTP API: pure Hono construction, no server attached. Tests use app.request.
import { Hono } from "hono";
import type { Context, MiddlewareHandler } from "hono";
import { streamSSE } from "hono/streaming";
import { bodyLimit } from "hono/body-limit";
import { readFile } from "node:fs/promises";
import type { AmmSwap, Leader } from "@qorecopy/core";
import type { Auth } from "../auth.ts";
import type { GrantView } from "../delegate.ts";
import {
  MIN_COOLDOWN_SECONDS,
  MIN_COPY_UQOR,
  applyPlan,
  newFollower,
  subscribe,
  takePlan,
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
  /** The daily cap of each followed trader, in uqor: the policy's dailyCap. */
  dailyCap: bigint;
  /** Wallet sign-in. Absent: nobody can sign in, and only the mirror accounts copy. */
  auth?: Auth;
  /** The chain the wallet must be on, for example "qorechain-diana". */
  chainId?: string;
  /** How many traders one account may follow at a time. Default 2. */
  tradersPerUser?: number;
  /** The chain's height right now, read fresh for each new pair. Absent: the daemon's last known height is used. */
  height?: () => Promise<bigint>;
  /** True when sign-in accepts any signature (local development). Pages show it. */
  insecureLogin?: boolean;
  /** How wallet users let the daemon swap for them. Absent: the daemon has no relayer, so they cannot follow. */
  delegation?: {
    /** The relayer's address: the only account a user gives the swap permission to. */
    relayer: string;
    /** The user's permission as the chain holds it now, or null. */
    grant(user: string): Promise<GrantView | null>;
    /** What the user signs in the wallet to give the permission, and to take it back. */
    messages(user: string): { grant: WalletMessage; revoke: WalletMessage };
  };
  /** The file scripts/lab.ts writes with the lab results: LabRun[], as JSON. */
  labFile: string;
  /** Saves the followed pairs, before the daemon keeps a change. Absent in tests and in the lab. */
  saveFollows?: (followers: Follower[]) => Promise<void>;
  /** The picture and banner each wallet picked, as loaded at start. */
  profiles?: Record<string, Profile>;
  /** Saves the picked pictures, before the daemon keeps a change. Absent in tests. */
  saveProfiles?: (profiles: Record<string, Profile>) => Promise<void>;
}

/** How many made-up pictures and banners the web app ships (public/traders). */
export const PICTURES = 10;

/** What a wallet picked for its page: one of the pictures and one of the banners, 1 to PICTURES each. */
export interface Profile {
  picture: number;
  banner: number;
}

const isPick = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= PICTURES;

/** A message as a wallet takes it from a page: its type and its protobuf bytes in base64. */
export interface WalletMessage {
  typeUrl: string;
  value: string;
}

/** A trader to follow: an account address of the chain. */
const TRADER_ADDRESS = /^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/;

export interface HealthView {
  blockHeight: number;
  watching: DaemonState["watching"];
  level: DaemonState["level"];
}

export interface LeaderView extends Leader {
  /** Followed by whoever asks: the signed-in user, or a mirror account when nobody is signed in. */
  followed: boolean;
  /** How many accounts copy this trader, all users together. */
  copiers: number;
}

/** The signed-in user: who they are, what they follow, and whether the daemon may swap for them. */
export interface MeView {
  address: string;
  chainId: string;
  /** How many traders this account may follow at a time. */
  limit: number;
  relayer: string | null;
  /** The swap permission on chain: null when there is none or it ran out. */
  permission: { expiresAt: string | null } | null;
  messages: { grant: WalletMessage; revoke: WalletMessage } | null;
  follows: FollowerView[];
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
  /** The mirror account's name, for example "follower-1", or null for a wallet user. */
  mirror: string | null;
  /** The paying account: the mirror account's address, or the user's own wallet. */
  account: string;
  level: Follower["level"];
  stopped: boolean;
  budgetDailyUqor: string;
  spentTodayUqor: string;
  remainingTodayUqor: string;
  /** Null when this trader still uses the daemon default. */
  copySizeUqor: string | null;
  cooldownSeconds: number | null;
  maxImpactBps: number | null;
  slippageToleranceBps: number | null;
  copies: number;
  skipped: number;
  lastCopyAt: string | null;
}

export interface CopyView {
  id: number;
  followerId: string;
  /** The paying account and the trader copied. */
  account: string;
  trader: string;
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

export const followerView = (f: Follower, _state: DaemonState, dailyCap: bigint, nowSeconds = Math.floor(Date.now() / 1000)): FollowerView => {
  // Each followed trader has its own cap, and it restarts with the UTC day.
  const spent = f.budgetDay === Math.floor(nowSeconds / 86_400) ? f.spentTodayUqor : 0n;
  const cap = f.dailyCap ?? dailyCap;
  return {
    id: f.id,
    trader: f.trader,
    mirror: f.mirror,
    account: f.account,
    level: f.level,
    stopped: f.stopped,
    budgetDailyUqor: cap.toString(),
    spentTodayUqor: spent.toString(),
    remainingTodayUqor: (spent > cap ? 0n : cap - spent).toString(),
    copySizeUqor: f.copySize?.toString() ?? null,
    cooldownSeconds: f.cooldownSeconds ?? null,
    maxImpactBps: f.maxImpactBps ?? null,
    slippageToleranceBps: f.slippageToleranceBps ?? null,
    copies: f.copies,
    skipped: f.skipped,
    lastCopyAt: isoOrNull(f.lastCopyAtSeconds),
  };
};

export const copyView = (c: CopyRecord, tokenName: (denom: string) => string): CopyView => ({
  id: c.id,
  followerId: c.followerId,
  account: c.account,
  trader: c.trader,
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

/** Open live streams the daemon serves at once. Each one is written on every event. */
const MAX_STREAMS = 200;

export function createApp(ctx: ApiContext): Hono {
  const { state, token, tokenName, dailyCap } = ctx;
  const limit = ctx.tradersPerUser ?? 2;
  const app = new Hono();
  // Every body the daemon takes is a few hundred bytes: anything larger is refused before it is parsed.
  app.use("*", bodyLimit({ maxSize: 8 * 1024, onError: (c) => c.json({ error: "too-large" }, 413) }));

  /** The signed-in wallet behind this request, or null. */
  const who = (c: Context): string | null => ctx.auth?.who(c.req.header("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1]) ?? null;
  const mine = (address: string) => state.followers.filter((f) => f.mirror === null && f.account === address);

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
    const me = who(c);
    const followed = new Set((me ? mine(me) : state.followers.filter((f) => f.mirror !== null)).map((f) => f.trader));
    const copiers = new Map<string, number>();
    for (const f of state.followers) copiers.set(f.trader, (copiers.get(f.trader) ?? 0) + 1);
    return c.json({ leaders: state.leaders.map((l): LeaderView => ({ ...l, followed: followed.has(l.addr), copiers: copiers.get(l.addr) ?? 0 })) });
  });

  app.get("/leaders/:address/swaps", (c) => {
    const swaps = state.swapsByTrader.get(c.req.param("address")) ?? [];
    // Stored oldest first: take the last `limit` (50 unless asked, at most 2000), then newest first.
    const asked = Math.floor(Number(c.req.query("limit")));
    const limit = Number.isFinite(asked) && asked > 0 ? Math.min(asked, 2000) : 50;
    return c.json({ swaps: swaps.slice(-limit).reverse().map((s) => swapView(s, tokenName)) });
  });

  // Public: the daemon's own mirror pairs. What a wallet user follows is theirs to see, under /me.
  app.get("/followers", (c) => c.json({ followers: state.followers.filter((f) => f.mirror !== null).map((f) => followerView(f, state, dailyCap)) }));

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
  // One change to the followed list at a time: each one checks, saves and applies on the list
  // the one before it left, so two requests at once cannot lose a pair or follow a trader twice.
  let changing: Promise<unknown> = Promise.resolve();
  const oneAtATime = <T>(change: () => Promise<T>): Promise<T> => {
    const next = changing.then(change, change);
    changing = next.catch(() => undefined);
    return next;
  };
  // What a pair had spent and when it last copied, kept when it is unfollowed: following the same
  // trader again the same day does not hand out a second budget or skip the cooldown.
  const left = new Map<string, Pick<Follower, "spentTodayUqor" | "budgetDay" | "lastCopyAtSeconds">>();
  /** "no-height" when the chain cannot say where it is: a pair with a stale start would copy old swaps. */
  const add = async (pair: { mirror: string | null; account: string; trader: string }): Promise<Follower | "no-height" | null> => {
    let height: bigint;
    try {
      height = ctx.height ? await ctx.height() : BigInt(state.blockHeight);
    } catch {
      return "no-height";
    }
    const follower = Object.assign(newFollower(pair, state.level, height), left.get(`${pair.account}:${pair.trader}`));
    if (!(await save([...state.followers, follower]))) return null;
    state.followers.push(follower);
    return follower;
  };
  const remove = async (follower: Follower): Promise<boolean> => {
    const rest = state.followers.filter((f) => f !== follower);
    if (!(await save(rest))) return false;
    state.followers = rest;
    const { spentTodayUqor, budgetDay, lastCopyAtSeconds } = follower;
    left.set(`${follower.account}:${follower.trader}`, { spentTodayUqor, budgetDay, lastCopyAtSeconds });
    while (left.size > 10_000) left.delete(left.keys().next().value!);
    return true;
  };

  // The mirror accounts, for whoever runs the daemon: behind the token.
  app.post("/follows", requireToken, async (c) => {
    const { trader } = (await c.req.json().catch(() => ({}))) as { trader?: unknown };
    if (typeof trader !== "string" || !TRADER_ADDRESS.test(trader)) return c.json({ error: "bad-trader" }, 400);
    return oneAtATime(async () => {
      if (state.followers.some((f) => f.mirror !== null && f.trader === trader)) return c.json({ error: "already-followed" }, 409);
      // A trader is followed once per mirror set. The pair goes to the mirror account with the fewest traders.
      const load = (id: string) => state.followers.filter((f) => f.mirror === id).length;
      const mirror = state.mirrors.toSorted((a, b) => load(a.id) - load(b.id))[0];
      if (!mirror) return c.json({ error: "no-mirror-account" }, 503);
      if (load(mirror.id) >= limit) return c.json({ error: "limit-reached", limit }, 409);
      const follower = await add({ mirror: mirror.id, account: mirror.account, trader });
      if (follower === "no-height") return c.json({ error: "chain-unreachable" }, 503);
      if (!follower) return c.json({ error: "not-saved" }, 500);
      return c.json({ follower: followerView(follower, state, dailyCap) }, 201);
    });
  });

  app.delete("/follows/:id", requireToken, (c) =>
    oneAtATime(async () => {
      const follower = state.followers.find((f) => f.id === c.req.param("id"));
      if (!follower) return c.json({ error: "not-found" }, 404);
      if (!(await remove(follower))) return c.json({ error: "not-saved" }, 500);
      return c.json({ followers: state.followers.map((f) => followerView(f, state, dailyCap)) });
    }),
  );

  // What a page needs before anyone signs in: which chain the wallet must be on, and whether sign-in is on.
  app.get("/auth/config", (c) =>
    c.json({ chainId: ctx.chainId ?? "", signIn: Boolean(ctx.auth), relayer: ctx.delegation?.relayer ?? null, limit, insecure: ctx.insecureLogin === true }),
  );

  // Sign-in with a wallet: a one-time message, signed in the wallet, checked here.
  app.post("/auth/challenge", async (c) => {
    if (!ctx.auth) return c.json({ error: "sign-in-off" }, 503);
    const { address, site } = (await c.req.json().catch(() => ({}))) as { address?: unknown; site?: unknown };
    if (typeof address !== "string" || !TRADER_ADDRESS.test(address)) return c.json({ error: "bad-address" }, 400);
    // The site is the dashboard's own host, set by its server. It is shown in the wallet, so only a plain host passes.
    if (typeof site !== "string" || !/^[a-z0-9.-]{1,253}(:\d{1,5})?$/i.test(site)) return c.json({ error: "bad-site" }, 400);
    return c.json({ ...ctx.auth.challenge(address, site), chainId: ctx.chainId ?? "" });
  });

  app.post("/auth/session", async (c) => {
    if (!ctx.auth) return c.json({ error: "sign-in-off" }, 503);
    const { id, address, signature } = (await c.req.json().catch(() => ({}))) as { id?: unknown; address?: unknown; signature?: unknown };
    if (typeof id !== "string" || id.length > 2048 || typeof address !== "string" || !TRADER_ADDRESS.test(address) || signature === undefined) return c.json({ error: "bad-request" }, 400);
    const session = await ctx.auth.open(id, address, signature);
    if (!session) return c.json({ error: "bad-signature" }, 401);
    return c.json({ token: session.token, address, expiresAt: isoOrNull(session.expiresAtSeconds) }, 201);
  });

  app.delete("/auth/session", (c) => {
    const token = c.req.header("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
    if (token) ctx.auth?.close(token);
    return c.json({ ok: true });
  });

  const meView = async (address: string): Promise<MeView> => {
    const grant = (await ctx.delegation?.grant(address).catch(() => null)) ?? null;
    return {
      address,
      chainId: ctx.chainId ?? "",
      limit,
      relayer: ctx.delegation?.relayer ?? null,
      permission: grant ? { expiresAt: grant.expiration } : null,
      messages: ctx.delegation?.messages(address) ?? null,
      follows: mine(address).map((f) => followerView(f, state, dailyCap)),
    };
  };

  app.get("/me", async (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    return c.json(await meView(me));
  });

  // Public: the pictures wallets picked. A wallet with no entry keeps the one drawn from its address.
  const profiles: Record<string, Profile> = { ...(ctx.profiles ?? {}) };
  let profileSaves: Promise<unknown> = Promise.resolve();
  app.get("/profiles", (c) => c.json({ profiles }));

  // The signed-in wallet picks its picture and banner from the ones the app ships. Nothing is uploaded.
  app.put("/me/profile", async (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    const body = (await c.req.json().catch(() => null)) as { picture?: unknown; banner?: unknown } | null;
    if (!body || !isPick(body.picture) || !isPick(body.banner)) return c.json({ error: `picture and banner must be whole numbers from 1 to ${PICTURES}` }, 400);
    const pick = { picture: body.picture, banner: body.banner };
    // One save at a time, each built on the list the one before it left: two wallets saving at once both stay.
    const saved = profileSaves.then(async () => {
      const next = { ...profiles, [me]: pick };
      if (ctx.saveProfiles) await ctx.saveProfiles(next);
      profiles[me] = pick;
    });
    profileSaves = saved.catch(() => undefined);
    try {
      await saved;
    } catch {
      return c.json({ error: "not saved" }, 500);
    }
    return c.json({ profile: pick });
  });

  // What the signed-in user follows. The account that pays is the user's own wallet.
  app.post("/me/follows", async (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    if (!ctx.delegation) return c.json({ error: "no-relayer" }, 503);
    const { trader } = (await c.req.json().catch(() => ({}))) as { trader?: unknown };
    if (typeof trader !== "string" || !TRADER_ADDRESS.test(trader)) return c.json({ error: "bad-trader" }, 400);
    if (trader === me) return c.json({ error: "own-address" }, 400);
    return oneAtATime(async () => {
      const follows = mine(me);
      if (follows.some((f) => f.trader === trader)) return c.json({ error: "already-followed" }, 409);
      if (follows.length >= limit) return c.json({ error: "limit-reached", limit }, 409);
      const follower = await add({ mirror: null, account: me, trader });
      if (follower === "no-height") return c.json({ error: "chain-unreachable" }, 503);
      if (!follower) return c.json({ error: "not-saved" }, 500);
      return c.json({ follower: followerView(follower, state, dailyCap) }, 201);
    });
  });

  app.patch("/me/follows/:trader", (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    return oneAtATime(async () => {
      const follower = mine(me).find((f) => f.trader === c.req.param("trader"));
      if (!follower) return c.json({ error: "not-found" }, 404);
      const plan = takePlan((await c.req.json().catch(() => null)) as Parameters<typeof takePlan>[0]);
      if (!plan.copySize || !plan.dailyCap || plan.cooldownSeconds === undefined || plan.maxImpactBps === undefined || plan.slippageToleranceBps === undefined) {
        return c.json({ error: "bad-plan" }, 400);
      }
      if (BigInt(plan.copySize) > BigInt(plan.dailyCap)) return c.json({ error: "bad-plan" }, 400);
      if (BigInt(plan.copySize) < MIN_COPY_UQOR || plan.cooldownSeconds < MIN_COOLDOWN_SECONDS) {
        return c.json({ error: "below-floor", minCopySizeUqor: MIN_COPY_UQOR.toString(), minCooldownSeconds: MIN_COOLDOWN_SECONDS }, 400);
      }
      const previous = {
        copySize: follower.copySize,
        dailyCap: follower.dailyCap,
        cooldownSeconds: follower.cooldownSeconds,
        maxImpactBps: follower.maxImpactBps,
        slippageToleranceBps: follower.slippageToleranceBps,
      };
      applyPlan(follower, plan);
      if (!(await save(state.followers))) {
        Object.assign(follower, previous);
        return c.json({ error: "not-saved" }, 500);
      }
      return c.json({ follower: followerView(follower, state, dailyCap) });
    });
  });

  app.delete("/me/follows/:trader", (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    return oneAtATime(async () => {
      const follower = mine(me).find((f) => f.trader === c.req.param("trader"));
      if (!follower) return c.json({ error: "not-found" }, 404);
      if (!(await remove(follower))) return c.json({ error: "not-saved" }, 500);
      return c.json({ follows: mine(me).map((f) => followerView(f, state, dailyCap)) });
    });
  });

  /** Stop and start are saved like any other change: a stopped pair stays stopped after a restart. */
  const setStop = (find: () => Follower | undefined, stopped: boolean) =>
    oneAtATime(async () => {
      const follower = find();
      if (!follower) return { status: 404 as const, body: { error: "not-found" } };
      const before = follower.stopped;
      // A stop takes effect at once, before the disk: no copy slips through while it saves. A start
      // takes effect only once saved: a failed save never leaves a window where copies resume.
      if (stopped) follower.stopped = true;
      const saved = await save(state.followers.map((f) => (f === follower ? { ...f, stopped } : f)));
      if (!saved) {
        follower.stopped = before;
        return { status: 500 as const, body: { error: "not-saved" } };
      }
      follower.stopped = stopped;
      return { status: 200 as const, body: { follower: followerView(follower, state, dailyCap) } };
    });

  const setMine = (stopped: boolean): MiddlewareHandler => async (c) => {
    const me = who(c);
    if (!me) return c.json({ error: "signed-out" }, 401);
    const r = await setStop(() => mine(me).find((f) => f.trader === c.req.param("trader")), stopped);
    return c.json(r.body, r.status);
  };
  app.post("/me/follows/:trader/stop", setMine(true));
  app.post("/me/follows/:trader/start", setMine(false));

  const setStopped = (stopped: boolean): MiddlewareHandler => async (c) => {
    const r = await setStop(() => state.followers.find((f) => f.id === c.req.param("id")), stopped);
    return c.json(r.body, r.status);
  };

  app.post("/followers/:id/stop", requireToken, setStopped(true));
  app.post("/followers/:id/start", requireToken, setStopped(false));

  app.get("/copies", (c) => c.json({ copies: state.copies.map((r) => copyView(r, tokenName)) }));

  // shortcut: one global cap, not per client; a per-IP limit belongs to the proxy in front.
  app.get("/copies/stream", (c) =>
    state.listeners.size >= MAX_STREAMS ? c.json({ error: "busy" }, 503) : streamSSE(c, async (stream) => {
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
    const id = c.req.param("id");
    // A signed-in wallet sees only the runs it started. No session still reads the file, for the tests.
    const me = who(c);
    const run = runs.find((r) => r.id === id && (!me || r.account === me));
    return c.json({ run: run ? labRunView(run) : null });
  });

  return app;
}
