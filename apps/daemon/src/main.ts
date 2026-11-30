// QoreCopy daemon: eye, brain, hand, index and API. Testnet. Deterministic.
//   node --env-file=.env.local apps/daemon/src/main.ts
import { buildLeaders, swapsInTxs, type RpcTransaction } from "@qorecopy/core";
import { createApp } from "./api/app.ts";
import { serveApi } from "./api/server.ts";
import { createBrain } from "./brain.ts";
import { loadConfig } from "./config.ts";
import { net, useNetwork } from "./hand.ts";
import { createRealHand } from "./real-hand.ts";
import { createState, emit, readFollows, rememberSwap, writeFollows } from "./state.ts";
import { txSearchReader, watchSwaps } from "./watch.ts";
import { fileURLToPath } from "node:url";

const LAB_FILE = fileURLToPath(new URL("../../../evidence/lab.json", import.meta.url));
const FOLLOWS_FILE = process.env.QORECOPY_FOLLOWS ?? fileURLToPath(new URL("../../../data/follows.json", import.meta.url));

const INDEX_POLL_MS = 10_000;
const STOP_POLL_MS = 1_000;
const STOP_RETRY_MS = 60_000;
const HISTORY_PAGES = 30;

async function getJson(url: string, body?: unknown): Promise<unknown> {
  const r = await fetch(url, body === undefined ? undefined : {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${url.split("/").pop()}: HTTP ${r.status}`);
  return r.json();
}

/** One `tx_search` page of AMM transactions, oldest first. */
async function historyPage(rpc: string, page: number): Promise<RpcTransaction[]> {
  const j = (await getJson(rpc, {
    jsonrpc: "2.0",
    id: 1,
    method: "tx_search",
    params: { query: "message.module='amm'", page: String(page), per_page: "100", order_by: "asc" },
  })) as { result?: { txs?: RpcTransaction[] } };
  return j.result?.txs ?? [];
}

async function main(): Promise<void> {
  const config = await loadConfig();
  useNetwork(config.network);
  const tokenName = (denom: string) => config.policy.tokens[denom]?.name ?? "T:" + denom.slice(-6);
  const hand = await createRealHand(config.mirrors, config.journal);
  const state = createState(
    await Promise.all(config.mirrors.map(async (id) => ({ id, account: await hand.address(id) }))),
    ((await readFollows(FOLLOWS_FILE)) ?? config.examples).map((f) => ({ ...f, level: "B" as const })),
  );
  serveApi(
    createApp({
      state,
      token: process.env.QORECOPY_TOKEN ?? "",
      tokenName,
      dailyCap: config.policy.dailyCap,
      labFile: LAB_FILE,
      saveFollows: (followers) => writeFollows(FOLLOWS_FILE, followers),
    }),
    config.api.port,
  );
  for (const line of await hand.registerKeys()) console.log(`registered ML-DSA-87 key: ${line}`);
  const brain = createBrain({ state, policy: config.policy, journal: config.journal, hand });

  // The index: the AMM history at startup, then the latest page every ten seconds. A rebuild costs a few ms.
  const history: RpcTransaction[] = [];
  const known = new Set<string>();
  let refreshing = false;
  const refreshIndex = async (): Promise<void> => {
    if (refreshing) return;
    refreshing = true;
    try {
      if (!history.length) {
        for (let page = 1; page <= HISTORY_PAGES; page++) {
          const txs = await historyPage(net.rpc, page);
          history.push(...txs);
          for (const t of txs) known.add(t.hash);
          // History only: these swaps are shown on the trader pages, they are never copied.
          for (const s of swapsInTxs(txs)) rememberSwap(state, s);
          if (txs.length < 100) break;
        }
      } else {
        const fresh = (await txSearchReader(net.rpc)()).txs.filter((t) => !known.has(t.hash));
        for (const t of fresh) known.add(t.hash);
        history.unshift(...fresh);
        for (const s of swapsInTxs(fresh)) rememberSwap(state, s);
      }
      const block = (await getJson(`${net.rest}/cosmos/base/tendermint/v1beta1/blocks/latest`)) as { block?: { header?: { height: number } } };
      state.blockHeight = block.block?.header?.height ?? state.blockHeight;
      state.leaders = buildLeaders(history, state.blockHeight);
      emit(state, "health", null);
    } catch (e) {
      console.error(`index refresh failed: ${(e as Error).message}`);
    } finally {
      refreshing = false;
    }
  };

  // The eye: live subscription for the followed traders, polling when the socket drops.
  const eye = watchSwaps({
    rpcUrl: net.rpc,
    traders: () => state.followers.map((f) => f.trader),
    onSwap: brain.onSwap,
    onStatus: (status) => {
      state.watching = status;
      emit(state, "health", null);
    },
    onBlock: (height) => (state.blockHeight = height),
  });

  // Stop and start are read from the state the API writes: one last receipt when a follower stops.
  const stopping = new Set<string>();
  const watchStops = () => {
    for (const f of state.followers) {
      if (!f.stopped) brain.forgetStop(f);
      else if (!stopping.has(f.id)) {
        stopping.add(f.id);
        brain.stopReceipt(f).then(
          (txHash) => txHash && console.log(`stop receipt for ${f.id}: ${txHash}`),
          (e: Error) => {
            console.error(`stop receipt for ${f.id} failed: ${e.message}`);
            setTimeout(() => stopping.delete(f.id), STOP_RETRY_MS);
          },
        );
      }
    }
  };

  const timers = [setInterval(() => void refreshIndex(), INDEX_POLL_MS), setInterval(watchStops, STOP_POLL_MS)];
  const shutdown = () => {
    for (const t of timers) clearInterval(t);
    eye.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  await refreshIndex();
  console.log(`QoreCopy daemon on 127.0.0.1:${config.api.port}, following ${state.followers.length} traders, ${state.leaders.length} in the leaderboard`);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
