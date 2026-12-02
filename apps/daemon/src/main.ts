// QoreCopy daemon: eye, brain, hand, index and API. Testnet. Deterministic.
//   node --env-file=.env.local apps/daemon/src/main.ts
import { buildLeaders, swapsInTxs, type RpcTransaction } from "@qorecopy/core";
import { verifyMessageWithChain } from "@qorechain/qoresign/network";
import { createApp } from "./api/app.ts";
import { serveApi } from "./api/server.ts";
import { createAuth, readSessions, writeSessions } from "./auth.ts";
import { appendBlocked, blockedFile, mergeBlocked, readBlocked } from "./blocked.ts";
import { createBrain } from "./brain.ts";
import { loadConfig } from "./config.ts";
import { SWAP_TYPE_URL, forWallet, grantMsg, grantsTo, revokeMsg } from "./delegate.ts";
import { MAX_FEE_UQOR, net, useNetwork } from "./hand.ts";
import { createRealHand } from "./real-hand.ts";
import { applyChainCopies, fetchRelayerExecs, rebuildSpend, restoredCopies } from "./restore.ts";
import { createState, emit, readFollows, readProfiles, rememberSwap, writeFollows, writeProfiles } from "./state.ts";
import { txSearchReader, watchSwaps } from "./watch.ts";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LAB_FILE = fileURLToPath(new URL("../../../evidence/lab.json", import.meta.url));
const FOLLOWS_FILE = process.env.QORECOPY_FOLLOWS ?? fileURLToPath(new URL("../../../data/follows.json", import.meta.url));
const BLOCKED_FILE = blockedFile(FOLLOWS_FILE);
const PROFILES_FILE = join(dirname(FOLLOWS_FILE), "profiles.json");
const SESSIONS_FILE = join(dirname(FOLLOWS_FILE), "sessions.json");

const INDEX_POLL_MS = 10_000;
const STOP_POLL_MS = 1_000;
const HISTORY_PAGES = 30;
/** How long a user's swap permission lasts when they give it from the dashboard. They can take it back sooner. */
const PERMISSION_DAYS = 30;
/** The only chains the any-signature sign-in may run on. */
const TESTNETS = ["qorechain-diana"];

async function getJson(url: string, body?: unknown): Promise<unknown> {
  const r = await fetch(url, body === undefined ? { signal: AbortSignal.timeout(10_000) } : {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(10_000),
  });
  if (!r.ok) throw new Error(`${url.split("/").pop()}: HTTP ${r.status}`);
  return r.json();
}

// A swap sent through authz (MsgExec, how every wallet copy is sent) is filed under the authz module, so
// `message.module='amm'` misses it. The second query finds those by the field only they carry.
const HISTORY_QUERIES = ["message.module='amm'", "amm_swap.authz_msg_index EXISTS"];

/** One `tx_search` page, newest first. Page 1 is the latest page. */
async function historyPage(rpc: string, page: number, query: string): Promise<RpcTransaction[]> {
  const j = (await getJson(rpc, {
    jsonrpc: "2.0",
    id: 1,
    method: "tx_search",
    params: { query, page: String(page), per_page: "100", order_by: "desc" },
  })) as { result?: { txs?: RpcTransaction[] } };
  return j.result?.txs ?? [];
}

async function main(): Promise<void> {
  const config = await loadConfig();
  useNetwork(config.network);
  const tokenName = (denom: string) => config.policy.tokens[denom]?.name ?? "T:" + denom.slice(-6);
  // A copy is paid by the wallet that signed in. The daemon holds no follower key and does not
  // follow anyone on its own. Pairs saved with a mirror account are dropped and not written back.
  const hand = await createRealHand([], config.journal);
  // The height the daemon starts at: only later swaps are copied, never the ones it finds already on chain.
  const latest = (await getJson(`${net.rest}/cosmos/base/tendermint/v1beta1/blocks/latest`)) as { block?: { header?: { height?: string } } };
  const startHeight = BigInt(latest.block?.header?.height ?? 0);
  if (startHeight === 0n) throw new Error("the chain did not give its height: not starting, an unknown height would let old swaps be copied");
  const saved = (await readFollows(FOLLOWS_FILE, [])) ?? [];
  const walletFollows = saved.filter((f) => f.mirror === null && typeof f.account === "string");
  if (walletFollows.length !== saved.length) {
    console.error(`ignored ${saved.length - walletFollows.length} mirror follow(s): a copy is paid by the signed-in wallet`);
  }
  const state = createState(
    [],
    walletFollows.map((f) => ({ ...f, level: "B" as const })),
    startHeight,
  );
  if (walletFollows.length !== saved.length) await writeFollows(FOLLOWS_FILE, state.followers);
  state.blockHeight = Number(startHeight);

  // Wallet sign-in: the signature is checked against the keys the chain holds for that address.
  const insecure = process.env.QORECOPY_INSECURE_LOGIN === "1";
  if (insecure) {
    // With it on, anyone can sign in as any address and have the daemon trade for whoever gave the permission.
    if (!TESTNETS.includes(config.network.chainId) || process.env.NODE_ENV === "production") {
      throw new Error("QORECOPY_INSECURE_LOGIN=1 is refused: only on a testnet, and never with NODE_ENV=production");
    }
    console.error("QORECOPY_INSECURE_LOGIN=1: sign-in accepts ANY signature. For local development only, never where other people can reach it.");
  }
  const auth = createAuth({
    chainId: config.network.chainId,
    verify: async ({ address, message, signature }) => {
      if (insecure) return true;
      await verifyMessageWithChain({ rest: net.rest, chainId: config.network.chainId, signer: address, data: message, signature: signature as never });
      return true;
    },
    // A redeploy keeps everyone signed in: the sessions are on the data volume, as token hashes.
    // Sessions opened with the any-signature dev flag are never kept: they must not outlive it.
    saved: insecure ? [] : await readSessions(SESSIONS_FILE),
    save: insecure ? undefined : (sessions) => writeSessions(SESSIONS_FILE, sessions),
  });
  const rates = { copySize: config.policy.copySize, fee: MAX_FEE_UQOR };
  const relayer = await hand.relayer();
  if (!relayer) console.error("no RELAYER_MNEMONIC: a signed-in wallet cannot be copied");
  else {
    // Before the eye starts: the feed and today's budget come from the relayer's transactions.
    // A failure here leaves both empty, and copying still starts. sinceHeight stays the current block.
    try {
      const found = restoredCopies(await fetchRelayerExecs(net.rest, relayer), relayer, state.followers);
      applyChainCopies(state, found, rates, Math.floor(Date.now() / 1000));
      console.log(`restored ${found.length} copies from the chain`);
    } catch (e) {
      console.error(`copy history failed: ${(e as Error).message}`);
    }
  }
  try {
    const blocked = await readBlocked(BLOCKED_FILE);
    mergeBlocked(state, blocked);
    // Failed copies were charged too, and they only come back from this file.
    rebuildSpend(state, rates, Math.floor(Date.now() / 1000));
    if (blocked.length) console.log(`loaded ${blocked.length} blocked copies`);
  } catch (e) {
    console.error(`blocked copies failed: ${(e as Error).message}`);
  }
  const bind = process.env.QORECOPY_BIND || "127.0.0.1";
  serveApi(
    createApp({
      state,
      token: process.env.QORECOPY_TOKEN ?? "",
      tokenName,
      dailyCap: config.policy.dailyCap,
      labFile: LAB_FILE,
      saveFollows: (followers) => writeFollows(FOLLOWS_FILE, followers),
      profiles: await readProfiles(PROFILES_FILE),
      saveProfiles: (profiles) => writeProfiles(PROFILES_FILE, profiles),
      auth,
      insecureLogin: insecure,
      height: async () => {
        const b = (await getJson(`${net.rest}/cosmos/base/tendermint/v1beta1/blocks/latest`)) as { block?: { header?: { height?: string } } };
        const h = BigInt(b.block?.header?.height ?? 0);
        if (h === 0n) throw new Error("no height");
        return h;
      },
      chainId: config.network.chainId,
      tradersPerUser: config.tradersPerUser,
      delegation: relayer
        ? {
            relayer,
            grant: async (user) =>
              (await grantsTo(net.rest, user, relayer)).find((g) => g.msg === SWAP_TYPE_URL && (g.expiration === null || Date.parse(g.expiration) > Date.now())) ?? null,
            messages: (user) => ({
              grant: forWallet(grantMsg(user, relayer, Math.floor(Date.now() / 1000) + PERMISSION_DAYS * 86_400)),
              revoke: forWallet(revokeMsg(user, relayer)),
            }),
          }
        : undefined,
    }),
    config.api.port,
    bind,
  );
  for (const line of await hand.registerKeys()) console.log(`registered ML-DSA-87 key: ${line}`);
  const brain = createBrain({
    state,
    policy: config.policy,
    journal: config.journal,
    hand,
    onBlocked: (record) => {
      void appendBlocked(BLOCKED_FILE, record).catch((e: Error) => console.error(`blocked copy was not saved: ${e.message}`));
    },
  });

  // The index: the AMM history at startup, then the latest page every ten seconds. A rebuild costs a few ms.
  const history: RpcTransaction[] = [];
  const known = new Set<string>();
  let refreshing = false;
  const refreshIndex = async (): Promise<void> => {
    if (refreshing) return;
    refreshing = true;
    try {
      if (!history.length) {
        for (const query of HISTORY_QUERIES) {
          for (let page = 1; page <= HISTORY_PAGES; page++) {
            const page_ = await historyPage(net.rpc, page, query);
            const txs = page_.filter((t) => !known.has(t.hash));
            history.push(...txs);
            for (const t of txs) known.add(t.hash);
            // History only: these swaps are shown on the trader pages, they are never copied.
            for (const s of swapsInTxs(txs)) rememberSwap(state, s);
            if (page_.length < 100) break;
          }
        }
      } else {
        const latest = [...(await txSearchReader(net.rpc)()).txs, ...(await historyPage(net.rpc, 1, HISTORY_QUERIES[1]))];
        const fresh = latest.filter((t, i) => !known.has(t.hash) && latest.findIndex((u) => u.hash === t.hash) === i);
        for (const t of fresh) known.add(t.hash);
        history.unshift(...fresh);
        // The eye can miss a transaction while it is live. This page is the catch-up: a followed
        // trader's new swap is decided here too, once. Older history above is display only.
        for (const s of swapsInTxs(fresh)) brain.onSwap(s);
      }
      // The REST answer carries the height as a decimal string. Kept as a number, or the last one known.
      const block = (await getJson(`${net.rest}/cosmos/base/tendermint/v1beta1/blocks/latest`)) as { block?: { header?: { height?: string } } };
      const height = Number(block.block?.header?.height);
      if (Number.isSafeInteger(height) && height > 0) state.blockHeight = height;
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

  const timers = [setInterval(() => void refreshIndex(), INDEX_POLL_MS), setInterval(() => brain.watchStops(), STOP_POLL_MS)];
  const shutdown = () => {
    for (const t of timers) clearInterval(t);
    eye.close();
    process.exit(0);
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
  await refreshIndex();
  console.log(`QoreCopy daemon on ${bind}:${config.api.port}, following ${state.followers.length} traders, ${state.leaders.length} in the leaderboard`);
}

main().catch((e: Error) => {
  console.error(e.message);
  process.exitCode = 1;
});
