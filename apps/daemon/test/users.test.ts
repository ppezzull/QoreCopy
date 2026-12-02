// Wallet users: sign-in, what each one follows, the cap, and what the brain does for them.
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { defaultPolicyConfig, type AmmSwap } from "@qorecopy/core";
import { createApp } from "../src/api/app.ts";
import { createAuth, readSessions, writeSessions } from "../src/auth.ts";
import { createBrain, type Hand } from "../src/brain.ts";
import { SWAP_TYPE_URL, forWallet, genericAuthorization, grantMsg } from "../src/delegate.ts";
import { createState, newFollower, readFollows, takePlan, writeFollows, type DaemonState } from "../src/state.ts";

const addr = (c: string) => "qor1" + c.repeat(38);
const ALICE = addr("a");
const BOB = addr("c");
const T1 = addr("d");
const T2 = addr("e");
const T3 = addr("f");
const RELAYER = addr("g");
const FUSD = "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const SITE = "qorecopy.example";

const swap = (over: Partial<AmmSwap> = {}): AmmSwap => ({
  txHash: "TX",
  height: 200n,
  msgIndex: 0,
  poolId: 2,
  sender: T1,
  denomIn: "uqor",
  denomOut: FUSD,
  amountIn: 1_000_000n,
  amountOut: 4_376n,
  feeBps: 30,
  ...over,
});

function fakeHand(over: Partial<Hand> = {}) {
  const sent: string[] = [];
  const hand: Hand = {
    quote: async () => ({ amountOut: 2_188n, impactBps: 4 }),
    poolReserve: async () => 1_000_000_000_000n,
    balance: async () => 100_000_000n,
    maxFeeUqor: () => 120_000n,
    allowed: async () => true,
    copy: async (payer) => {
      sent.push(payer);
      return `TX${sent.length}`;
    },
    swappedOut: async () => 2_185n,
    receipt: async () => "STOP",
    ...over,
  };
  return { hand, sent };
}

/** An app with sign-in on. `good` is the only signature the fake wallet check accepts. */
function setup(
  state: DaemonState = createState([]),
  opts: { saveFollows?: Parameters<typeof createApp>[0]["saveFollows"]; saveProfiles?: Parameters<typeof createApp>[0]["saveProfiles"]; height?: () => Promise<bigint> } = {},
) {
  const auth = createAuth({ chainId: "qorechain-diana", verify: async ({ signature }) => signature === "good" });
  const app = createApp({
    state,
    token: "t",
    tokenName: (d) => d,
    dailyCap: 1_000_000n,
    labFile: "/nonexistent",
    auth,
    chainId: "qorechain-diana",
    saveFollows: opts.saveFollows,
    saveProfiles: opts.saveProfiles,
    height: opts.height,
    delegation: {
      relayer: RELAYER,
      grant: async (user) => (user === ALICE ? { msg: SWAP_TYPE_URL, expiration: "2099-01-01T00:00:00Z" } : null),
      messages: () => ({ grant: { typeUrl: "/g", value: "AA==" }, revoke: { typeUrl: "/r", value: "AA==" } }),
    },
  });
  const json = { "content-type": "application/json" };
  const signIn = async (address: string, signature = "good") => {
    const { id } = await (await app.request("/auth/challenge", { method: "POST", headers: json, body: JSON.stringify({ address, site: SITE }) })).json();
    const res = await app.request("/auth/session", { method: "POST", headers: json, body: JSON.stringify({ id, address, signature }) });
    return res.status === 201 ? ((await res.json()).token as string) : null;
  };
  const as = (token: string | null) => ({ ...json, ...(token ? { Authorization: `Bearer ${token}` } : {}) });
  const follow = (token: string | null, trader: string) => app.request("/me/follows", { method: "POST", headers: as(token), body: JSON.stringify({ trader }) });
  return { app, state, signIn, as, follow, json };
}

describe("wallet sign-in", () => {
  it("opens a session for a good signature over the one-time message, and only once", async () => {
    const { app, json } = setup();
    expect(await (await app.request("/auth/config")).json()).toEqual({ chainId: "qorechain-diana", signIn: true, relayer: RELAYER, limit: 2, insecure: false });
    const ask = (address: string) => app.request("/auth/challenge", { method: "POST", headers: json, body: JSON.stringify({ address, site: SITE }) });
    const { id, message, chainId } = await (await ask(ALICE)).json();
    expect(message).toContain(`Sign in to QoreCopy at ${SITE}`); // the wallet shows which site asks
    expect(message).toContain(`Address: ${ALICE}`);
    expect(message).toContain("Chain: qorechain-diana");
    expect(chainId).toBe("qorechain-diana");
    const open = (signature: string) => app.request("/auth/session", { method: "POST", headers: json, body: JSON.stringify({ id, address: ALICE, signature }) });
    const first = await open("good");
    expect(first.status).toBe(201);
    expect((await first.json()).token).toMatch(/^[0-9a-f]{64}$/);
    // The challenge is spent: the same signature cannot open a second session.
    expect((await open("good")).status).toBe(401);
  });

  it("refuses a bad signature, a missing challenge, another address's challenge, and malformed input", async () => {
    const { app, signIn, json } = setup();
    expect(await signIn(ALICE, "forged")).toBeNull();
    const post = (path: string, body: unknown) => app.request(path, { method: "POST", headers: json, body: JSON.stringify(body) });
    expect((await post("/auth/session", { id: "0".repeat(32), address: BOB, signature: "good" })).status).toBe(401);
    const { id } = await (await post("/auth/challenge", { address: ALICE, site: SITE })).json();
    expect((await post("/auth/session", { id, address: BOB, signature: "good" })).status).toBe(401); // Alice's challenge does not sign Bob in
    expect((await post("/auth/challenge", { address: "qor1nope", site: SITE })).status).toBe(400);
    expect((await post("/auth/challenge", { address: ALICE, site: "evil.example/\nAddress: x" })).status).toBe(400);
    expect((await post("/auth/challenge", { address: ALICE })).status).toBe(400);
  });

  it("cannot be blocked by someone asking for challenges in the user's name", async () => {
    const { app, json } = setup();
    const ask = async () => (await (await app.request("/auth/challenge", { method: "POST", headers: json, body: JSON.stringify({ address: ALICE, site: SITE }) })).json()).id as string;
    const mine = await ask();
    for (let i = 0; i < 5; i++) await ask(); // an attacker asks again and again
    const res = await app.request("/auth/session", { method: "POST", headers: json, body: JSON.stringify({ id: mine, address: ALICE, signature: "good" }) });
    expect(res.status).toBe(201);
  });

  it("forgets a session that is closed or has run out", async () => {
    let now = 1_000;
    const auth = createAuth({ chainId: "c", verify: async () => true, nowSeconds: () => now });
    const s = (await auth.open(auth.challenge(ALICE, SITE).id, ALICE, "x"))!;
    expect(auth.who(s.token)).toBe(ALICE);
    now += 24 * 3600 + 1;
    expect(auth.who(s.token)).toBeNull();
    const late = auth.challenge(BOB, SITE).id;
    now += 5 * 60 + 1; // the challenge is older than five minutes
    expect(await auth.open(late, BOB, "x")).toBeNull();
  });

  it("says who is signed in, with the permission the chain holds and the messages for the wallet", async () => {
    const { app, signIn, as } = setup();
    const alice = await signIn(ALICE);
    const bob = await signIn(BOB);
    expect(await (await app.request("/me", { headers: as(alice) })).json()).toMatchObject({
      address: ALICE,
      chainId: "qorechain-diana",
      limit: 2,
      relayer: RELAYER,
      permission: { expiresAt: "2099-01-01T00:00:00Z" },
      messages: { grant: { typeUrl: "/g" } },
      follows: [],
    });
    expect((await (await app.request("/me", { headers: as(bob) })).json()).permission).toBeNull();
    expect((await app.request("/me")).status).toBe(401);
    expect((await app.request("/me", { headers: as("f".repeat(64)) })).status).toBe(401);
  });
});

describe("what a user follows", () => {
  it("follows at most two traders at a time, and frees a place on unfollow", async () => {
    const { app, state, signIn, as, follow } = setup();
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    const second = await follow(alice, T2);
    expect((await second.json()).follower).toMatchObject({ id: `${ALICE}:${T2}`, trader: T2, mirror: null, account: ALICE, budgetDailyUqor: "1000000" });
    const third = await follow(alice, T3);
    expect(third.status).toBe(409);
    expect(await third.json()).toEqual({ error: "limit-reached", limit: 2 });
    expect((await app.request(`/me/follows/${T1}`, { method: "DELETE", headers: as(alice) })).status).toBe(200);
    expect((await follow(alice, T3)).status).toBe(201);
    expect(state.followers.map((f) => f.trader)).toEqual([T2, T3]);
  });

  it("keeps users apart: the same trader twice, each with its own list and its own stop", async () => {
    const { app, state, signIn, as, follow } = setup();
    state.leaders = [{ addr: T1 } as never, { addr: T2 } as never];
    const alice = await signIn(ALICE);
    const bob = await signIn(BOB);
    expect((await follow(alice, T1)).status).toBe(201);
    expect((await follow(bob, T1)).status).toBe(201);
    expect((await follow(alice, T1)).status).toBe(409);
    expect((await (await app.request("/me", { headers: as(bob) })).json()).follows).toMatchObject([{ trader: T1, account: BOB }]);
    // Bob stops his pair: Alice's keeps running. Bob cannot touch Alice's.
    expect((await app.request(`/me/follows/${T1}/stop`, { method: "POST", headers: as(bob) })).status).toBe(200);
    expect(state.followers.map((f) => [f.account, f.stopped])).toEqual([[ALICE, false], [BOB, true]]);
    expect((await app.request(`/me/follows/${T2}`, { method: "DELETE", headers: as(bob) })).status).toBe(404);
    // The leaderboard marks what the caller follows and counts everyone.
    await follow(bob, T2);
    expect((await (await app.request("/leaders", { headers: as(alice) })).json()).leaders).toMatchObject([
      { addr: T1, followed: true, copiers: 2 },
      { addr: T2, followed: false, copiers: 1 },
    ]);
  });

  it("refuses the signed-out, a bad trader, the user's own address, and a daemon with no relayer", async () => {
    const { signIn, follow } = setup();
    const alice = await signIn(ALICE);
    expect((await follow(null, T1)).status).toBe(401);
    expect((await follow(alice, "qor1short")).status).toBe(400);
    expect((await follow(alice, ALICE)).status).toBe(400);
    const auth = createAuth({ chainId: "c", verify: async () => true });
    const bare = createApp({ state: createState([]), token: "t", tokenName: (d) => d, dailyCap: 1n, labFile: "/nonexistent", auth });
    const { token } = (await auth.open(auth.challenge(ALICE, SITE).id, ALICE, "x"))!;
    const res = await bare.request("/me/follows", { method: "POST", headers: { "content-type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ trader: T1 }) });
    expect(res.status).toBe(503);
  });

  it("loses no pair when two follows arrive at once, and follows nobody twice", async () => {
    const saved: string[][] = [];
    const { state, signIn, follow } = setup(createState([]), {
      saveFollows: async (followers) => {
        await new Promise((r) => setTimeout(r, 5));
        saved.push(followers.map((f) => f.trader));
      },
    });
    const alice = await signIn(ALICE);
    const bob = await signIn(BOB);
    const statuses = (await Promise.all([follow(alice, T1), follow(bob, T2), follow(alice, T1)])).map((r) => r.status);
    expect(statuses).toEqual([201, 201, 409]);
    expect(state.followers).toHaveLength(2);
    expect(saved.at(-1)).toEqual([T1, T2]); // the file holds what the memory holds
  });
});

describe("what the public sees, and what an unfollow keeps", () => {
  it("lists only the daemon's own mirror pairs to everyone; a wallet's pairs are under /me", async () => {
    const state = createState([{ id: "follower-1", account: addr("m") }], [{ mirror: "follower-1", trader: T1, level: "B" }]);
    const { app, signIn, follow } = setup(state);
    await follow(await signIn(ALICE), T2);
    expect((await (await app.request("/followers")).json()).followers).toMatchObject([{ trader: T1, mirror: "follower-1" }]);
    expect(state.followers).toHaveLength(2);
  });

  it("starts a pair at the chain's height of that moment, and refuses when the chain cannot say", async () => {
    let chain: bigint | null = 900n;
    const state = createState([]);
    state.blockHeight = 100; // the daemon's own figure is stale, as during an outage
    const { signIn, follow } = setup(state, { height: async () => chain ?? Promise.reject(new Error("down")) });
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    expect(state.followers[0].sinceHeight).toBe(900n);
    // A swap from before the follow, replayed when the eye comes back, is not copied.
    const f = fakeHand();
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: null, hand: f.hand, nowSeconds: () => 1_000_000 });
    brain.onSwap(swap({ height: 500n }));
    await brain.idle();
    expect(f.sent).toEqual([]);
    chain = null;
    const res = await follow(alice, T2);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "chain-unreachable" });
    expect(state.followers).toHaveLength(1);
  });

  it("saves this trader's plan and keeps it in the follows file", async () => {
    const { app, state, signIn, as, follow } = setup(createState([]), { saveFollows: async () => undefined });
    const alice = await signIn(ALICE);
    await follow(alice, T1);
    const res = await app.request(`/me/follows/${T1}`, {
      method: "PATCH",
      headers: as(alice),
      body: JSON.stringify({ copySize: "250000", dailyCap: "5000000", cooldownSeconds: 120, maxImpactBps: 150, slippageToleranceBps: 50 }),
    });
    expect(res.status).toBe(200);
    expect(state.followers[0]).toMatchObject({ copySize: 250_000n, dailyCap: 5_000_000n, cooldownSeconds: 120, maxImpactBps: 150, slippageToleranceBps: 50 });
    expect((await res.json()).follower).toMatchObject({ copySizeUqor: "250000", budgetDailyUqor: "5000000", cooldownSeconds: 120, maxImpactBps: 150, slippageToleranceBps: 50 });
    const file = join(await mkdtemp(join(tmpdir(), "qorecopy-plan-")), "follows.json");
    await writeFollows(file, state.followers);
    expect(await readFollows(file)).toEqual([
      { mirror: null, account: ALICE, trader: T1, copySize: "250000", dailyCap: "5000000", cooldownSeconds: 120, maxImpactBps: 150, slippageToleranceBps: 50 },
    ]);
    expect((await app.request(`/me/follows/${T2}`, { method: "PATCH", headers: as(alice), body: JSON.stringify({ copySize: "1" }) })).status).toBe(404);
    expect((await app.request(`/me/follows/${T1}`, { method: "PATCH", headers: as(alice), body: JSON.stringify({ copySize: "9", dailyCap: "1" }) })).status).toBe(400);
  });

  it("keeps what a pair spent today, and its cooldown, across unfollow and follow again", async () => {
    const { app, state, signIn, as, follow } = setup();
    const alice = await signIn(ALICE);
    await follow(alice, T1);
    Object.assign(state.followers[0], { spentTodayUqor: 620_000n, budgetDay: 11, lastCopyAtSeconds: 999 });
    await app.request(`/me/follows/${T1}`, { method: "DELETE", headers: as(alice) });
    await follow(alice, T1);
    expect(state.followers[0]).toMatchObject({ trader: T1, spentTodayUqor: 620_000n, budgetDay: 11, lastCopyAtSeconds: 999 });
  });
});

describe("the brain, for wallet users", () => {
  const wallet = (account: string, trader: string, sinceHeight = 100n) => newFollower({ mirror: null, account, trader }, "B", sinceHeight);
  const brainFor = (state: DaemonState, hand: Hand) => createBrain({ state, policy: defaultPolicyConfig, journal: null, hand, nowSeconds: () => 1_000_000 });

  it("copies one trader for every account that follows it, each on its own budget", async () => {
    const state = createState([]);
    state.followers.push(wallet(ALICE, T1), wallet(BOB, T1));
    const f = fakeHand();
    const brain = brainFor(state, f.hand);
    brain.onSwap(swap());
    await brain.idle();
    expect(f.sent).toEqual([ALICE, BOB]); // the hand is asked to pay from each user's own address
    expect(state.copies.map((c) => [c.account, c.trader, c.status])).toEqual([[BOB, T1, "copied"], [ALICE, T1, "copied"]]);
    expect(new Set(state.copies.map((c) => c.id)).size).toBe(2);
    expect(state.followers.map((x) => x.spentTodayUqor)).toEqual([620_000n, 620_000n]);
  });

  it("gives each trader of the same user a separate daily budget", async () => {
    const state = createState([]);
    state.followers.push(wallet(ALICE, T1), wallet(ALICE, T2));
    const f = fakeHand();
    const brain = createBrain({ state, policy: { ...defaultPolicyConfig, dailyCap: 620_000n }, journal: null, hand: f.hand, nowSeconds: () => 1_000_000 });
    brain.onSwap(swap());
    brain.onSwap(swap({ sender: T2, txHash: "OTHER" }));
    await brain.idle();
    // The cap holds exactly one copy, and each trader has one.
    expect(f.sent).toEqual([ALICE, ALICE]);
    expect(state.copies.map((c) => [c.trader, c.status, c.rule])).toEqual([
      [T2, "copied", null],
      [T1, "copied", null],
    ]);
  });

  it("does not copy what the trader did before the follow, or what is replayed at startup", async () => {
    const state = createState([]);
    state.followers.push(wallet(ALICE, T1, 200n));
    const f = fakeHand();
    const brain = brainFor(state, f.hand);
    brain.onSwap(swap({ height: 199n, txHash: "OLD" }));
    brain.onSwap(swap({ height: 200n, txHash: "SAME" }));
    await brain.idle();
    expect(state.copies).toHaveLength(0);
    expect(state.swapsByTrader.get(T1)).toHaveLength(2); // still history for the trader page
    brain.onSwap(swap({ height: 201n, txHash: "NEW" }));
    await brain.idle();
    expect(state.copies).toMatchObject([{ traderTxHash: "NEW", status: "copied" }]);
  });

  it("sends nothing for a pair unfollowed while its swap waited its turn", async () => {
    const state = createState([]);
    state.followers.push(wallet(ALICE, T1), wallet(BOB, T1));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = fakeHand();
    const hand: Hand = { ...f.hand, quote: async (...a) => (await gate, f.hand.quote(...a)) };
    const brain = brainFor(state, hand);
    brain.onSwap(swap());
    state.followers = state.followers.filter((x) => x.account !== BOB); // Bob unfollows while Alice's copy is in flight
    release();
    await brain.idle();
    expect(f.sent).toEqual([ALICE]);
    expect(state.copies).toHaveLength(1);
  });

  it("sends nothing for a pair unfollowed while the chain was being read, and gives the budget back", async () => {
    const state = createState([]);
    const alice = wallet(ALICE, T1);
    state.followers.push(alice);
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const f = fakeHand();
    const brain = brainFor(state, { ...f.hand, balance: async (...a) => (await gate, f.hand.balance(...a)) });
    brain.onSwap(swap());
    await new Promise((r) => setTimeout(r, 5)); // the copy is now waiting on the chain
    state.followers = [];
    release();
    await brain.idle();
    expect(f.sent).toEqual([]);
    expect(alice.spentTodayUqor).toBe(0n);
  });

  it("skips, by rule 1, a user whose permission is gone", async () => {
    const state = createState([]);
    state.followers.push(wallet(ALICE, T1));
    const f = fakeHand({ allowed: async () => false });
    const brain = brainFor(state, f.hand);
    brain.onSwap(swap());
    await brain.idle();
    expect(f.sent).toEqual([]);
    expect(state.copies[0]).toMatchObject({ status: "skipped", rule: 1, reason: "no-permission" });
  });
});

describe("the follows file", () => {
  it("round-trips mirror pairs and wallet pairs, through a file that is replaced whole", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "qc-")), "data", "follows.json");
    const state = createState([{ id: "follower-1", account: addr("m") }], [{ mirror: "follower-1", trader: T1, level: "B" }]);
    state.followers.push(newFollower({ mirror: null, account: ALICE, trader: T2 }, "B", 0n));
    await writeFollows(file, state.followers);
    expect(JSON.parse(await readFile(file, "utf8"))).toEqual([{ mirror: "follower-1", trader: T1 }, { mirror: null, account: ALICE, trader: T2 }]);
    expect(await readFollows(file, ["follower-1"])).toEqual([{ mirror: "follower-1", trader: T1 }, { mirror: null, account: ALICE, trader: T2 }]);
  });

  it("drops what it cannot act on instead of taking the daemon down, and refuses a file that is not a list", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qc-"));
    const file = join(dir, "follows.json");
    await writeFile(file, JSON.stringify([
      { mirror: "follower-9", trader: T1 }, // a mirror account the daemon has no key for
      { mirror: "follower-1", trader: "qor1bad" },
      { mirror: null, trader: T1 }, // a wallet pair with no account
      { mirror: "follower-1", trader: T1 },
      { mirror: "follower-1", trader: T1 }, // twice
      { mirror: "follower-2", trader: T1 }, // the same trader on a second mirror account
      null,
    ]));
    expect(await readFollows(file, ["follower-1", "follower-2"])).toEqual([{ mirror: "follower-1", trader: T1 }]);
    expect(await readFollows(join(dir, "absent.json"), [])).toBeNull();
    await writeFile(file, "{}");
    await expect(readFollows(file, [])).rejects.toThrow("not a list");
  });
});

describe("reading the permission from the chain", () => {
  const withGrants = async (grants: unknown, ok = true) => {
    const { maySwapFor } = await import("../src/delegate.ts");
    const real = globalThis.fetch;
    globalThis.fetch = (async () => ({ ok, json: async () => ({ grants }) })) as never;
    try {
      return await maySwapFor("http://rest", ALICE, RELAYER, Date.parse("2026-12-01T00:00:00Z"));
    } finally {
      globalThis.fetch = real;
    }
  };

  it("allows a live grant of the swap message, and nothing else", async () => {
    expect(await withGrants([{ authorization: { msg: SWAP_TYPE_URL }, expiration: "2026-12-31T00:00:00Z" }])).toBe(true);
    expect(await withGrants([{ authorization: { msg: SWAP_TYPE_URL }, expiration: null }])).toBe(true);
    expect(await withGrants([{ authorization: { msg: SWAP_TYPE_URL }, expiration: "2026-11-30T00:00:00Z" }])).toBe(false); // ran out
    expect(await withGrants([{ authorization: { msg: "/cosmos.bank.v1beta1.MsgSend" }, expiration: null }])).toBe(false);
    expect(await withGrants([])).toBe(false);
    expect(await withGrants([{ authorization: { msg: SWAP_TYPE_URL } }], false)).toBe(false); // the chain did not answer: no copy
  });

  it("wraps a swap whose sender is the user, signed for by the relayer", async () => {
    const { delegatedSwapMsg } = await import("../src/delegate.ts");
    const { swapMsg } = await import("../src/hand.ts");
    const { qorechainRegistry } = await import("@qorechain/sdk");
    const exec = delegatedSwapMsg(RELAYER, swapMsg({ cosmos: ALICE }, 2, "uqor", 500_000n, FUSD, 2_167n));
    expect(exec.typeUrl).toBe("/cosmos.authz.v1beta1.MsgExec");
    expect(exec.value.grantee).toBe(RELAYER);
    const inner = qorechainRegistry().decode(exec.value.msgs[0]);
    expect(exec.value.msgs[0].typeUrl).toBe(SWAP_TYPE_URL);
    expect(inner).toMatchObject({ sender: ALICE, minOut: "2167" });
  });
});

describe("the permission a user signs", () => {
  it("names one message, the swap, the relayer and an end date", async () => {
    expect(Buffer.from(genericAuthorization(SWAP_TYPE_URL).value).subarray(2).toString()).toBe("/qorechain.amm.v1.MsgSwapExactIn");
    const { qorechainRegistry } = await import("@qorechain/sdk");
    const wire = forWallet(grantMsg(ALICE, RELAYER, 1_800_000_000));
    const back = qorechainRegistry().decode({ typeUrl: wire.typeUrl, value: Buffer.from(wire.value, "base64") });
    expect(wire.typeUrl).toBe("/cosmos.authz.v1beta1.MsgGrant");
    expect(back).toMatchObject({ granter: ALICE, grantee: RELAYER, grant: { authorization: { typeUrl: "/cosmos.authz.v1beta1.GenericAuthorization" }, expiration: { seconds: 1_800_000_000n } } });
  });
});

describe("hardening after the 2026-12-02 pen test", () => {
  it("keeps a stopped pair stopped after a restart", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "qc-")), "follows.json");
    const { signIn, as, follow, app, state } = setup(createState([]), { saveFollows: (f) => writeFollows(file, f), height: async () => 100n });
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    expect((await app.request(`/me/follows/${T1}/stop`, { method: "POST", headers: as(alice) })).status).toBe(200);
    expect(state.followers[0].stopped).toBe(true);
    // What main.ts does at startup.
    const saved = (await readFollows(file, []))!;
    const restarted = createState([], saved.map((f) => ({ ...f, level: "B" as const })), 200n);
    expect(restarted.followers[0]).toMatchObject({ account: ALICE, trader: T1, stopped: true });
    expect((await app.request(`/me/follows/${T1}/start`, { method: "POST", headers: as(alice) })).status).toBe(200);
    expect(createState([], (await readFollows(file, []))!.map((f) => ({ ...f, level: "B" as const }))).followers[0].stopped).toBe(false);
  });

  it("does not stop a pair when the stop cannot be saved", async () => {
    let failing = false;
    const { signIn, as, follow, app, state } = setup(createState([]), {
      saveFollows: async () => {
        if (failing) throw new Error("disk full");
      },
      height: async () => 100n,
    });
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    failing = true;
    expect((await app.request(`/me/follows/${T1}/stop`, { method: "POST", headers: as(alice) })).status).toBe(500);
    expect(state.followers[0].stopped).toBe(false);
  });

  it("cannot be pushed out by a flood of challenges", async () => {
    const auth = createAuth({ chainId: "c", verify: async () => true });
    const mine = auth.challenge(ALICE, SITE).id;
    for (let i = 0; i < 11_000; i++) auth.challenge(BOB, SITE); // the old store dropped the oldest past 10,000
    expect(await auth.open(mine, ALICE, "x")).not.toBeNull();
  });

  it("opens one session per challenge, however its id is spelled, and refuses forged ids", async () => {
    const auth = createAuth({ chainId: "c", verify: async () => true });
    const { id } = auth.challenge(ALICE, SITE);
    const [payload, tag] = id.split(".");
    // A 32-byte HMAC in base64url ends in a character with two unused bits: another letter decodes the same.
    const last = tag.at(-1)!;
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const twin = alphabet[(alphabet.indexOf(last) & ~3) | ((alphabet.indexOf(last) + 1) & 3)];
    const respelled = `${payload}.${tag.slice(0, -1)}${twin}`;
    expect(Buffer.from(respelled.split(".")[1], "base64url").equals(Buffer.from(tag, "base64url"))).toBe(true);
    expect(await auth.open(id, ALICE, "x")).not.toBeNull();
    expect(await auth.open(respelled, ALICE, "x")).toBeNull();
    // An id this daemon did not sign: changed address inside, same tag.
    const forged = Buffer.from(JSON.stringify({ address: BOB, message: "m", expires: 9e12 })).toString("base64url");
    expect(await auth.open(`${forged}.${tag}`, BOB, "x")).toBeNull();
    // Another daemon's key does not sign this one in.
    const other = createAuth({ chainId: "c", verify: async () => true });
    expect(await auth.open(other.challenge(BOB, SITE).id, BOB, "x")).toBeNull();
  });

  it("refuses a plan changed to dust copies or back-to-back cooldowns", async () => {
    const { signIn, as, follow, app } = setup(createState([]), { height: async () => 100n });
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    const patch = (copySize: string, cooldownSeconds: number) =>
      app.request(`/me/follows/${T1}`, { method: "PATCH", headers: as(alice), body: JSON.stringify({ copySize, dailyCap: "1000000", cooldownSeconds, maxImpactBps: 200, slippageToleranceBps: 100 }) });
    expect((await patch("99999", 60)).status).toBe(400);
    expect((await patch("100000", 29)).status).toBe(400);
    expect((await patch("100000", 30)).status).toBe(200);
  });

  it("reads back a plan saved before the floor as it was, so nobody's cap goes up", () => {
    expect(takePlan({ copySize: "50000", dailyCap: "50000", cooldownSeconds: 0 })).toEqual({ copySize: "50000", dailyCap: "50000", cooldownSeconds: 0 });
  });

  it("does not resume copying when a start cannot be saved", async () => {
    let failing = false;
    const { signIn, as, follow, app, state } = setup(createState([]), {
      saveFollows: async (followers) => {
        if (!failing) return;
        // The disk is asked to keep the start, but memory does not have it yet.
        expect(followers[0].stopped).toBe(false);
        expect(state.followers[0].stopped).toBe(true);
        throw new Error("disk full");
      },
      height: async () => 100n,
    });
    const alice = await signIn(ALICE);
    expect((await follow(alice, T1)).status).toBe(201);
    expect((await app.request(`/me/follows/${T1}/stop`, { method: "POST", headers: as(alice) })).status).toBe(200);
    failing = true;
    expect((await app.request(`/me/follows/${T1}/start`, { method: "POST", headers: as(alice) })).status).toBe(500);
    expect(state.followers[0].stopped).toBe(true);
  });
});

describe("profile picture and banner", () => {
  it("lets a signed-in wallet pick one of the shipped pictures, shows it to everyone, and refuses anything else", async () => {
    const { app, signIn, as } = setup();
    const put = (token: string | null, body: unknown) => app.request("/me/profile", { method: "PUT", headers: as(token), body: JSON.stringify(body) });
    expect((await put(null, { picture: 2, banner: 3 })).status).toBe(401);
    const token = await signIn(ALICE);
    for (const bad of [{ picture: 0, banner: 1 }, { picture: 11, banner: 1 }, { picture: 2.5, banner: 1 }, { picture: "2", banner: 1 }, { picture: 2 }]) {
      expect((await put(token, bad)).status).toBe(400);
    }
    expect((await (await app.request("/profiles")).json()).profiles).toEqual({});
    const ok = await put(token, { picture: 2, banner: 7 });
    expect(ok.status).toBe(200);
    expect((await (await app.request("/profiles")).json()).profiles).toEqual({ [ALICE]: { picture: 2, banner: 7 } });
  });

  it("keeps both picks on disk when two wallets save at the same moment", async () => {
    const written: Record<string, unknown>[] = [];
    const { app, signIn, as } = setup(createState([]), {
      saveProfiles: async (p) => {
        await new Promise((r) => setTimeout(r, 5));
        written.push(p);
      },
    });
    const [a, b] = [await signIn(ALICE), await signIn(BOB)];
    const put = (token: string | null, picture: number) => app.request("/me/profile", { method: "PUT", headers: as(token), body: JSON.stringify({ picture, banner: picture }) });
    const [ra, rb] = await Promise.all([put(a, 3), put(b, 4)]);
    expect([ra.status, rb.status]).toEqual([200, 200]);
    expect(Object.keys(written.at(-1) ?? {}).sort()).toEqual([ALICE, BOB].sort());
  });
});

describe("sessions across a restart", () => {
  it("keeps a session through a restart, with only the token's hash on disk", async () => {
    const file = join(await mkdtemp(join(tmpdir(), "qc-")), "sessions.json");
    let now = 1_000;
    const first = createAuth({ chainId: "c", verify: async () => true, nowSeconds: () => now, save: (s) => writeSessions(file, s) });
    const { token } = (await first.open(first.challenge(ALICE, SITE).id, ALICE, "x"))!;
    await first.saved();
    const text = await readFile(file, "utf8");
    expect(text).not.toContain(token);
    expect(text).toContain(ALICE);
    // The daemon restarts: a new auth, reading the file.
    const second = createAuth({ chainId: "c", verify: async () => true, nowSeconds: () => now, saved: await readSessions(file), save: (s) => writeSessions(file, s) });
    expect(second.who(token)).toBe(ALICE);
    // Sign-out reaches the file: a later restart does not bring the session back.
    second.close(token);
    await second.saved();
    expect(createAuth({ chainId: "c", verify: async () => true, nowSeconds: () => now, saved: await readSessions(file) }).who(token)).toBeNull();
    // An expired session is not restored.
    const { token: late } = (await second.open(second.challenge(BOB, SITE).id, BOB, "x"))!;
    await second.saved();
    now += 24 * 3600 + 1;
    expect(createAuth({ chainId: "c", verify: async () => true, nowSeconds: () => now, saved: await readSessions(file) }).who(late)).toBeNull();
  });

  it("ignores a damaged or hand-edited sessions file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qc-"));
    const file = join(dir, "sessions.json");
    expect(await readSessions(join(dir, "absent.json"))).toEqual([]);
    await writeFile(file, "{not json");
    expect(await readSessions(file)).toEqual([]);
    // A raw token pasted in place of its hash does not sign anyone in.
    const raw = "a".repeat(64);
    const auth = createAuth({ chainId: "c", verify: async () => true, saved: [{ hash: raw, address: ALICE, expires: 9e12 }, { hash: "nothex", address: BOB, expires: 9e12 } as never] });
    expect(auth.who(raw)).toBeNull();
  });
});
