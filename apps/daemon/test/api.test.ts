import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { AmmSwap, Leader } from "@qorecopy/core";
import { createApp } from "../src/api/app.ts";
import { createState, emit, type CopyRecord, type DaemonState, type LabRun } from "../src/state.ts";

const TRADER = "qor1trader000000000000000000000000000000000";
const OTHER = "qor1other0000000000000000000000000000000000";
const MIRROR = "qor1mirror00000000000000000000000000000000";
const TOKEN = "test-token";

// Fixed names so the tests can assert tokenIn/tokenOut without the real token table.
const tokenName = (denom: string) => (denom === "uqor" ? "QOR" : "WEIRD");

const leader = (addr: string): Leader => ({
  addr,
  n: 5,
  volQOR: 120,
  inQOR: 3,
  roundtrips: 1,
  liq: 0,
  createdPools: 0,
  pools: { "1": 5 },
  pairs: { "QOR>WEIRD": 5 },
  lastSwapMinAgo: 2,
  spanDays: 1,
  swapsPerDay: 5,
  lastTx: "TX0",
});

const swap = (over: Partial<AmmSwap> = {}): AmmSwap => ({
  txHash: "TX1",
  height: 100n,
  msgIndex: 0,
  poolId: 1,
  sender: TRADER,
  denomIn: "uqor",
  denomOut: "erc20:0xabc",
  amountIn: 1000000n,
  amountOut: 500n,
  feeBps: 30,
  ...over,
});

const copied: CopyRecord = {
  id: 2,
  followerId: "follower-1",
  traderTxHash: "TRADER_TX2",
  poolId: 1,
  denomIn: "uqor",
  denomOut: "erc20:0xabc",
  amountIn: 1000000n,
  amountOut: 500n,
  copyAmountIn: 400000n,
  minOut: 199n,
  copyAmountOut: 201n,
  lagBps: 12,
  status: "copied",
  rule: null,
  reason: null,
  txHash: "COPY_TX",
  receiptNote: "receipt ok",
  atSeconds: 1700000002,
};

const skipped: CopyRecord = {
  id: 1,
  followerId: "follower-1",
  traderTxHash: "TRADER_TX1",
  poolId: 1,
  denomIn: "uqor",
  denomOut: "erc20:0xabc",
  amountIn: 2000000n,
  amountOut: 1000n,
  copyAmountIn: null,
  minOut: null,
  copyAmountOut: null,
  lagBps: null,
  status: "skipped",
  rule: 3,
  reason: "budget exhausted",
  txHash: null,
  receiptNote: null,
  atSeconds: 1700000001,
};

const labRun: LabRun = {
  id: "attack-1",
  attack: 1,
  outcome: "as-expected",
  txHashes: ["COPY_TX"],
  evidence: "one receipt event",
  atSeconds: 1700000000,
};

function makeState(): DaemonState {
  const state = createState([
    { id: "follower-1", trader: TRADER, account: MIRROR, level: "A", budgetDailyUqor: 1000000n },
  ]);
  state.blockHeight = 42123;
  state.watching = "live";
  state.level = "B";
  state.leaders = [leader(TRADER), leader(OTHER)];
  state.swapsByTrader.set(TRADER, [swap({ txHash: "TX1", height: 100n }), swap({ txHash: "TX2", height: 101n })]);
  // Newest first, as the daemon keeps them.
  state.copies = [copied, skipped];
  return state;
}

// The lab file is written by a script, so each test gets its own.
let labFile: string;
beforeEach(async () => {
  labFile = join(await mkdtemp(join(tmpdir(), "qorecopy-api-")), "lab.json");
  await writeFile(labFile, JSON.stringify([labRun]));
});
afterEach(() => rm(dirname(labFile), { recursive: true, force: true }));

const makeApp = () => createApp({ state: makeState(), token: TOKEN, tokenName, labFile });

describe("GET /health", () => {
  it("returns the health view", async () => {
    const res = await makeApp().request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ blockHeight: 42123, watching: "live", level: "B" });
  });

  it("reflects a fresh state", async () => {
    const app = createApp({ state: createState([]), token: TOKEN, tokenName, labFile });
    expect(await (await app.request("/health")).json()).toEqual({ blockHeight: 0, watching: "down", level: "B" });
  });
});

describe("GET /leaders", () => {
  it("marks the traders some follower copies as followed", async () => {
    const res = await makeApp().request("/leaders");
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.leaders.map((l: { addr: string; followed: boolean }) => [l.addr, l.followed])).toEqual([
      [TRADER, true],
      [OTHER, false],
    ]);
  });

  it("returns an empty list on a fresh state", async () => {
    const app = createApp({ state: createState([]), token: TOKEN, tokenName, labFile });
    expect(await (await app.request("/leaders")).json()).toEqual({ leaders: [] });
  });
});

describe("GET /leaders/:address/swaps", () => {
  it("returns the swaps newest first with bigints as strings and token names", async () => {
    const res = await makeApp().request(`/leaders/${TRADER}/swaps`);
    expect(res.status).toBe(200);
    const { swaps } = await res.json();
    expect(swaps).toHaveLength(2);
    expect(swaps[0].txHash).toBe("TX2");
    expect(swaps[0]).toEqual({
      txHash: "TX2",
      height: "101",
      msgIndex: 0,
      poolId: 1,
      sender: TRADER,
      denomIn: "uqor",
      denomOut: "erc20:0xabc",
      amountIn: "1000000",
      amountOut: "500",
      feeBps: 30,
      tokenIn: "QOR",
      tokenOut: "WEIRD",
    });
  });

  it("returns the last 50 of more than 50 swaps", async () => {
    const state = makeState();
    state.swapsByTrader.set(
      TRADER,
      Array.from({ length: 60 }, (_, i) => swap({ txHash: `TX${i}`, height: BigInt(i) })),
    );
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const { swaps } = await (await app.request(`/leaders/${TRADER}/swaps`)).json();
    expect(swaps).toHaveLength(50);
    expect(swaps[0].txHash).toBe("TX59");
    expect(swaps[49].txHash).toBe("TX10");
  });

  it("returns an empty list for an unknown address", async () => {
    const res = await makeApp().request("/leaders/qor1unknown/swaps");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ swaps: [] });
  });
});

describe("GET /followers", () => {
  it("returns budgets and counters with bigints as strings", async () => {
    const state = makeState();
    const follower = state.followers[0];
    follower.lastCopyAtSeconds = 1700000000;
    follower.spentTodayUqor = 400000n;
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const res = await app.request("/followers");
    expect(res.status).toBe(200);
    const { followers } = await res.json();
    expect(followers).toEqual([
      {
        id: "follower-1",
        trader: TRADER,
        account: MIRROR,
        level: "A",
        stopped: false,
        budgetDailyUqor: "1000000",
        spentTodayUqor: "400000",
        remainingTodayUqor: "600000",
        copies: 0,
        skipped: 0,
        lastCopyAt: "2023-11-14T22:13:20.000Z",
      },
    ]);
  });

  it("returns an empty list on a fresh state", async () => {
    const app = createApp({ state: createState([]), token: TOKEN, tokenName, labFile });
    expect(await (await app.request("/followers")).json()).toEqual({ followers: [] });
  });
});

describe("POST /followers/:id/stop and /start", () => {
  it("rejects a missing token without touching the state", async () => {
    const state = makeState();
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const res = await app.request("/followers/follower-1/stop", { method: "POST" });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
    expect(state.followers[0].stopped).toBe(false);
  });

  it("rejects a wrong token without touching the state", async () => {
    const state = makeState();
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const res = await app.request("/followers/follower-1/stop", {
      method: "POST",
      headers: { "X-QoreCopy-Token": "wrong" },
    });
    expect(res.status).toBe(401);
    expect(state.followers[0].stopped).toBe(false);
  });

  it("rejects everyone when no token is configured, an empty header included", async () => {
    const state = makeState();
    const app = createApp({ state, token: "", tokenName, labFile });
    const stop = { method: "POST" } as const;
    expect((await app.request("/followers/follower-1/stop", stop)).status).toBe(401);
    expect((await app.request("/followers/follower-1/stop", { ...stop, headers: { "X-QoreCopy-Token": "" } })).status).toBe(401);
    expect(state.followers[0].stopped).toBe(false);
  });

  it("stops and restarts with the right token, returning the follower", async () => {
    const state = makeState();
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const headers = { "X-QoreCopy-Token": TOKEN };
    const stop = await app.request("/followers/follower-1/stop", { method: "POST", headers });
    expect(stop.status).toBe(200);
    expect((await stop.json()).follower).toMatchObject({ id: "follower-1", stopped: true });
    expect(state.followers[0].stopped).toBe(true);

    const start = await app.request("/followers/follower-1/start", { method: "POST", headers });
    expect(start.status).toBe(200);
    expect((await start.json()).follower).toMatchObject({ id: "follower-1", stopped: false });
    expect(state.followers[0].stopped).toBe(false);
  });

  it("answers 404 for an unknown id", async () => {
    const app = makeApp();
    const res = await app.request("/followers/nope/stop", {
      method: "POST",
      headers: { "X-QoreCopy-Token": TOKEN },
    });
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not-found" });
  });
});

describe("GET /copies", () => {
  it("returns copies newest first with bigints as strings", async () => {
    const res = await makeApp().request("/copies");
    expect(res.status).toBe(200);
    const { copies } = await res.json();
    expect(copies).toHaveLength(2);
    expect(copies[0]).toEqual({
      id: 2,
      followerId: "follower-1",
      traderTxHash: "TRADER_TX2",
      poolId: 1,
      tokenIn: "QOR",
      tokenOut: "WEIRD",
      amountIn: "1000000",
      amountOut: "500",
      copyAmountIn: "400000",
      minOut: "199",
      copyAmountOut: "201",
      lagBps: 12,
      status: "copied",
      rule: null,
      reason: null,
      txHash: "COPY_TX",
      receiptNote: "receipt ok",
      at: "2023-11-14T22:13:22.000Z",
    });
  });

  it("leaves the skipped-copy fields null", async () => {
    const { copies } = await (await makeApp().request("/copies")).json();
    expect(copies[1]).toMatchObject({
      id: 1,
      status: "skipped",
      copyAmountIn: null,
      minOut: null,
      copyAmountOut: null,
      lagBps: null,
      rule: 3,
      reason: "budget exhausted",
      txHash: null,
      receiptNote: null,
      at: "2023-11-14T22:13:21.000Z",
    });
  });

  it("returns an empty list on a fresh state", async () => {
    const app = createApp({ state: createState([]), token: TOKEN, tokenName, labFile });
    expect(await (await app.request("/copies")).json()).toEqual({ copies: [] });
  });
});

describe("GET /lab/runs/:id", () => {
  it("returns the known run", async () => {
    const res = await makeApp().request("/lab/runs/attack-1");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      run: {
        id: "attack-1",
        attack: 1,
        outcome: "as-expected",
        txHashes: ["COPY_TX"],
        evidence: "one receipt event",
        at: "2023-11-14T22:13:20.000Z",
      },
    });
  });

  it("returns a null run for an unknown id", async () => {
    const res = await makeApp().request("/lab/runs/attack-9");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ run: null });
  });

  it("reads the file on each call, and no file means no run", async () => {
    const app = makeApp();
    await writeFile(labFile, JSON.stringify([{ ...labRun, id: "attack-2", attack: 2, outcome: "unexpected" }]));
    expect((await (await app.request("/lab/runs/attack-2")).json()).run.outcome).toBe("unexpected");
    await rm(labFile);
    expect(await (await app.request("/lab/runs/attack-1")).json()).toEqual({ run: null });
    // A damaged file is no run, not a 500.
    await writeFile(labFile, "[{broken");
    expect(await (await app.request("/lab/runs/attack-1")).json()).toEqual({ run: null });
  });
});

describe("CORS", () => {
  it("echoes a loopback origin", async () => {
    const res = await makeApp().request("/health", { headers: { Origin: "http://localhost:3000" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://localhost:3000");
  });

  it("echoes a 127.0.0.1 origin", async () => {
    const res = await makeApp().request("/health", { headers: { Origin: "http://127.0.0.1:5173" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBe("http://127.0.0.1:5173");
  });

  it("does not answer other origins", async () => {
    const res = await makeApp().request("/health", { headers: { Origin: "https://evil.example" } });
    expect(res.headers.get("Access-Control-Allow-Origin")).toBeNull();
  });
});

describe("GET /copies/stream", () => {
  // Reads the SSE body until the marker appears in the accumulated text.
  async function readUntil(reader: ReadableStreamDefaultReader<Uint8Array>, buf: { text: string }, marker: string) {
    const decoder = new TextDecoder();
    while (!buf.text.includes(marker)) {
      const { value, done } = await reader.read();
      if (done) throw new Error(`stream ended before ${marker}`);
      buf.text += decoder.decode(value);
    }
  }

  it("opens with a health frame, then relays state events", async () => {
    const state = makeState();
    const app = createApp({ state, token: TOKEN, tokenName, labFile });
    const res = await app.request("/copies/stream");
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/event-stream");

    const reader = res.body!.getReader();
    const buf = { text: "" };
    await readUntil(reader, buf, "event: health");
    expect(buf.text).toContain(`data: {"blockHeight":42123,"watching":"live","level":"B"}`);

    // Subscribed before the health frame went out, so this cannot be lost.
    // The daemon emits raw records: the stream speaks the same views as the endpoints.
    const record: CopyRecord = {
      id: 7, followerId: "follower-1", traderTxHash: "A", poolId: 2, denomIn: "uqor", denomOut: "erc20:x",
      amountIn: 1n, amountOut: 1n, copyAmountIn: 1n, minOut: null, copyAmountOut: null, lagBps: null,
      status: "copied", rule: null, reason: null, txHash: "B", receiptNote: "qc1|x", atSeconds: 1_700_000_000,
    };
    emit(state, "copy", record);
    await readUntil(reader, buf, "event: copy");
    expect(buf.text).toContain(`data: {"id":7,"followerId":"follower-1","traderTxHash":"A","poolId":2,"tokenIn":"QOR","tokenOut":"WEIRD"`);
    expect(buf.text).toContain(`"amountIn":"1","amountOut":"1"`);
    expect(buf.text).toContain(`"txHash":"B","receiptNote":"qc1|x","at":"2023-11-14T22:13:20.000Z"`);

    emit(state, "follower", state.followers[0]);
    await readUntil(reader, buf, "event: follower");
    expect(buf.text).toContain(`data: {"id":"${state.followers[0].id}"`);

    await reader.cancel();
  });
});
