import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { swapsInTxs } from "@qorecopy/core";
import type { AmmSwap, RpcTransaction } from "@qorecopy/core";
import { watchSwaps, type PageReader, type TxsPage, type Watcher } from "../src/watch.ts";
import type { EventStream, NewBlockEventLike, SubscriptionClient, TxEventLike } from "@qorechain/sdk";

const TRADERS = [
  "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
  "qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt",
  "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft",
];

// 1,500 real AMM transactions of 2026-11-29, as returned by tx_search.
const txs: RpcTransaction[] = JSON.parse(
  gunzipSync(readFileSync(new URL("../../../fixtures/amm-swaps-2026-11-29.json.gz", import.meta.url))).toString(),
);

const traderTx = txs.find((t) => swapsInTxs([t]).some((s) => TRADERS.includes(s.sender)))!;
const otherTx = txs.find((t) => {
  const swaps = swapsInTxs([t]);
  return swaps.length > 0 && swaps.every((s) => !TRADERS.includes(s.sender));
})!;
const nonAmmTx = txs.find((t) => (t.tx_result.events ?? []).length > 0 && swapsInTxs([t]).length === 0)!;

/** A websocket tx event built from a real tx_search entry (hash hex, string attributes). */
function txEvent(tx: RpcTransaction): TxEventLike {
  return {
    hash: Buffer.from(tx.hash, "hex"),
    height: Number(tx.height),
    result: { events: tx.tx_result.events ?? [] },
    tx: new Uint8Array(0),
  };
}

interface FakeClient {
  client: SubscriptionClient;
  emitTx: (ev: TxEventLike) => void;
  failTx: (err: unknown) => void;
  emitBlock: (block: NewBlockEventLike) => void;
  unsubs: number;
}

function fakeClient(): FakeClient {
  const state = { unsubs: 0 };
  const txHandlers: { next?: (v: TxEventLike) => void; error?: (e: unknown) => void } = {};
  const blockHandlers: { next?: (v: NewBlockEventLike) => void; error?: (e: unknown) => void } = {};

  function stream<T>(handlers: { next?: (v: T) => void; error?: (e: unknown) => void }): EventStream<T> {
    return {
      subscribe(observer) {
        handlers.next = observer.next;
        handlers.error = observer.error;
        return { unsubscribe: () => void state.unsubs++ };
      },
    };
  }

  return {
    client: {
      subscribeTx: () => stream<TxEventLike>(txHandlers),
      subscribeNewBlock: () => stream<NewBlockEventLike>(blockHandlers),
    },
    emitTx: (ev) => txHandlers.next?.(ev),
    failTx: (err) => txHandlers.error?.(err),
    emitBlock: (block) => blockHandlers.next?.(block),
    get unsubs() {
      return state.unsubs;
    },
  };
}

const page = (txList: RpcTransaction[]): PageReader => async (): Promise<TxsPage> => ({ txs: txList, total: txList.length });
const emptyReader = page([]);

interface Recorder {
  swaps: AmmSwap[];
  statuses: string[];
  blocks: number[];
  watch: Watcher;
}

function recorder(opts: { client: SubscriptionClient; reader: PageReader; maxSeen?: number; traders?: () => readonly string[] }): Recorder {
  const swaps: AmmSwap[] = [];
  const statuses: string[] = [];
  const blocks: number[] = [];
  const watch = watchSwaps({
    rpcUrl: "https://rpc-testnet.qore.host",
    traders: () => TRADERS,
    onSwap: (s) => swaps.push(s),
    onStatus: (s) => statuses.push(s),
    onBlock: (h) => blocks.push(h),
    pollMs: 10_000,
    ...opts,
  });
  return { swaps, statuses, blocks, watch };
}

/** Runs pending timers and microtasks without waiting real time. */
async function flush(ms = 0): Promise<void> {
  await vi.advanceTimersByTimeAsync(ms);
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("watchSwaps", () => {
  it("delivers every field of a real trader swap from the fixture and ignores other senders and other events", async () => {
    const fake = fakeClient();
    const rec = recorder({ client: fake.client, reader: emptyReader });
    await flush();

    fake.emitTx(txEvent(traderTx));
    fake.emitTx(txEvent(otherTx));
    fake.emitTx(txEvent(nonAmmTx));
    fake.emitTx(txEvent(traderTx)); // same tx twice: delivered once

    expect(rec.swaps).toEqual(swapsInTxs([traderTx]).filter((s) => TRADERS.includes(s.sender)));
    expect(rec.swaps[0]).toMatchObject({
      txHash: traderTx.hash,
      height: BigInt(traderTx.height),
      sender: expect.stringMatching(/^qor1/),
      denomIn: expect.any(String),
      denomOut: expect.any(String),
      amountIn: expect.any(BigInt),
      amountOut: expect.any(BigInt),
      feeBps: 30,
    });
  });

  it("reads the followed list on every swap: a trader followed while the daemon runs is delivered", async () => {
    const fake = fakeClient();
    let followed: string[] = [];
    const rec = recorder({ client: fake.client, reader: emptyReader, traders: () => followed });
    await flush();

    fake.emitTx(txEvent(traderTx));
    expect(rec.swaps).toHaveLength(0);

    followed = TRADERS;
    fake.emitTx(txEvent({ ...traderTx, hash: "ABCD" }));
    expect(rec.swaps.map((s) => s.txHash)).toEqual(["ABCD"]);
  });

  it("delivers a swap seen by both the catch-up poll and the subscription exactly once", async () => {
    const fake = fakeClient();
    const rec = recorder({ client: fake.client, reader: page([traderTx]) });
    await flush();

    fake.emitTx(txEvent(traderTx));

    const expected = swapsInTxs([traderTx]).filter((s) => TRADERS.includes(s.sender));
    expect(rec.swaps).toEqual(expected);
    expect(rec.swaps).toHaveLength([...new Set(rec.swaps.map((s) => `${s.txHash}:${s.msgIndex}`))].length);
  });

  it("falls to polling when the subscription errors and returns to live when it delivers again", async () => {
    const fake = fakeClient();
    const rec = recorder({ client: fake.client, reader: page([traderTx]) });
    await flush();

    fake.failTx(new Error("socket closed"));
    await flush();
    expect(rec.statuses).toEqual(["live", "polling"]);
    expect(rec.swaps.length).toBeGreaterThan(0); // the fallback saw the trader swap

    fake.emitTx(txEvent(traderTx));
    expect(rec.statuses).toEqual(["live", "polling", "live"]);
  });

  it("reports down when both the subscription and the poll fail, then retries with backoff", async () => {
    const fake = fakeClient();
    let calls = 0;
    const rec = recorder({
      client: fake.client,
      reader: () => {
        calls++;
        return Promise.reject(new Error("rpc down"));
      },
    });
    await flush();

    fake.failTx(new Error("socket closed"));
    await flush();
    expect(rec.statuses).toEqual(["live", "down"]);
    expect(calls).toBe(2); // the catch-up poll plus the immediate fallback poll on error

    await flush(2000); // the backoff retry after ~2s
    expect(calls).toBe(3);
    expect(rec.statuses).toEqual(["live", "down"]);
  });

  it("close() unsubscribes and leaves no timer behind", async () => {
    const fake = fakeClient();
    const rec = recorder({ client: fake.client, reader: page([traderTx]) });
    await flush();

    fake.emitBlock({ header: { height: 12345 } });
    expect(rec.blocks).toEqual([12345]);

    fake.failTx(new Error("socket closed"));
    await flush();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    rec.watch.close();
    expect(fake.unsubs).toBe(2); // the tx and the block subscriptions
    expect(vi.getTimerCount()).toBe(0);

    const before = rec.swaps.length;
    await flush(60_000);
    fake.emitTx(txEvent(traderTx));
    expect(rec.swaps.length).toBe(before);
  });

  it("keeps the seen set bounded", async () => {
    const fake = fakeClient();
    const rec = recorder({ client: fake.client, reader: emptyReader, maxSeen: 3 });
    await flush();

    const hash = (i: number) => i.toString(16).padStart(64, "0");
    for (let i = 0; i < 6; i++) fake.emitTx(txEvent({ ...traderTx, hash: hash(i) }));

    expect(rec.watch.seenCount()).toBe(3);
  });
});
