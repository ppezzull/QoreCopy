// The eye: it only reports swaps of the followed traders. It never decides and never signs.
// Live path: consensus websocket `tm.event='Tx'`, filtered here by sender. Fallback: tx_search polling.
import { createSubscriptionClient, subscribeNewBlocks, subscribeTx } from "@qorechain/sdk";
import type { SubscriptionClient, TxEventLike } from "@qorechain/sdk";
import { parseAmmSwap, swapsInTxs } from "@qorecopy/core";
import type { AmmSwap, RpcEvent, RpcTransaction } from "@qorecopy/core";

export type Watching = "live" | "polling" | "down";

/** One `tx_search` page as the fallback reader returns it. */
export interface TxsPage {
  txs: RpcTransaction[];
  total: number;
}

/** Reads one fresh page of AMM transactions. Injectable so tests need no network. */
export type PageReader = () => Promise<TxsPage>;

export interface WatchOptions {
  /** Consensus RPC endpoint, for example https://rpc-testnet.qore.host. */
  rpcUrl: string;
  /** The followed traders, read on every swap: the list changes while the daemon runs. */
  traders: () => readonly string[];
  onSwap: (swap: AmmSwap) => void;
  onStatus?: (status: Watching) => void;
  onBlock?: (height: number) => void;
  /** Fallback polling interval and backoff cap. Default 10000. */
  pollMs?: number;
  /** Injectable subscription client; default: createSubscriptionClient(rpcUrl). */
  client?: SubscriptionClient;
  /** Injectable tx_search page reader; default: one JSON-RPC POST per call on rpcUrl. */
  reader?: PageReader;
  /** Bound of the seen set. Default 5000. */
  maxSeen?: number;
}

export interface Watcher {
  close(): void;
  /** How many transaction keys are remembered, for tests and health checks. */
  seenCount(): number;
}

const TX_QUERY = "tm.event='Tx'";
const POLL_QUERY = "message.module='amm'";
const BACKOFF_START_MS = 1000;

/** The default page reader: one CometBFT `tx_search` JSON-RPC POST, latest page. */
export function txSearchReader(rpcUrl: string): PageReader {
  return async () => {
    const res = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tx_search",
        params: { query: POLL_QUERY, page: "1", per_page: "100", order_by: "desc" },
      }),
    });
    if (!res.ok) throw new Error(`tx_search ${res.status}`);
    const json = (await res.json()) as { result?: { txs?: RpcTransaction[]; total_count?: string | number } };
    return { txs: json.result?.txs ?? [], total: Number(json.result?.total_count ?? 0) };
  };
}

const decoder = new TextDecoder();

const asText = (v: unknown): string =>
  typeof v === "string" ? v : v instanceof Uint8Array ? decoder.decode(v) : "";

// The websocket event carries the raw sha256 bytes; tx_search carries the hex string.
const asHashHex = (hash: unknown): string =>
  typeof hash === "string" ? hash.toUpperCase() : Buffer.from(hash as Uint8Array).toString("hex").toUpperCase();

/** Swaps of one websocket tx event, reusing the core parser on the event attributes. */
function swapsFromTxEvent(ev: TxEventLike): AmmSwap[] {
  const result = ev.result as { events?: { type?: unknown; attributes?: unknown }[] } | undefined;
  const hash = asHashHex(ev.hash);
  const height = BigInt(ev.height);
  const swaps: AmmSwap[] = [];
  for (const raw of Array.isArray(result?.events) ? result.events : []) {
    const attributes = (Array.isArray(raw.attributes) ? raw.attributes : []).map((a) => ({
      key: asText((a as { key?: unknown }).key),
      value: asText((a as { value?: unknown }).value),
    }));
    const event: RpcEvent = { type: asText(raw.type), attributes };
    const swap = parseAmmSwap(hash, height, event);
    if (swap) swaps.push(swap);
  }
  return swaps;
}

export function watchSwaps(opts: WatchOptions): Watcher {
  const { traders, onSwap, pollMs = 10_000, maxSeen = 5_000 } = opts;
  const reader = opts.reader ?? txSearchReader(opts.rpcUrl);
  const seen = new Set<string>();

  let closed = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pollInFlight = false;
  let healthy = true;
  let pollFailed = false;
  let backoffMs = BACKOFF_START_MS;
  let status: Watching | null = null;
  let unsubs: (() => void)[] = [];

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const safe = (fn: ((...args: any[]) => void) | undefined, ...args: any[]): void => {
    try {
      fn?.(...args);
    } catch {
      // one failing callback must not stop the watcher
    }
  };

  const refresh = (): void => {
    const next: Watching = healthy ? "live" : pollFailed ? "down" : "polling";
    if (next !== status) {
      status = next;
      safe(opts.onStatus, next);
    }
  };

  const stopTimer = (): void => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  };

  const schedule = (delayMs: number): void => {
    if (closed || timer) return;
    timer = setTimeout(() => {
      timer = null;
      void pollOnce();
    }, delayMs);
  };

  const deliver = (swaps: AmmSwap[]): void => {
    for (const swap of swaps) {
      const key = `${swap.txHash}:${swap.msgIndex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      while (seen.size > maxSeen) seen.delete(seen.keys().next().value!);
      safe(onSwap, swap);
    }
  };

  const isTrader = (swap: AmmSwap): boolean => traders().includes(swap.sender);

  async function pollOnce(): Promise<void> {
    if (closed || pollInFlight) return;
    pollInFlight = true;
    try {
      const page = await reader();
      pollFailed = false;
      deliver(swapsInTxs(page.txs).filter(isTrader));
      backoffMs = BACKOFF_START_MS;
      if (!healthy) {
        refresh(); // recovered to polling
        schedule(pollMs);
      }
      // healthy again (or catch-up with a working subscription): no more polling
    } catch {
      pollFailed = true;
      refresh();
      schedule(Math.min((backoffMs *= 2), pollMs));
    } finally {
      pollInFlight = false;
    }
  }

  const toLive = (): void => {
    if (healthy || closed) return;
    healthy = true;
    refresh();
    stopTimer();
  };

  function attach(client: SubscriptionClient): void {
    try {
      attachStreams(client);
    } catch {
      // the socket could not subscribe: fall back to polling instead of crashing
      healthy = false;
      refresh();
      void pollOnce();
    }
  }

  function attachStreams(client: SubscriptionClient): void {
    unsubs.push(
      subscribeTx(
        client,
        TX_QUERY,
        (ev) => {
          if (closed) return;
          const swaps = swapsFromTxEvent(ev);
          toLive(); // any tx delivered proves the subscription is healthy again
          if (swaps.length) deliver(swaps.filter(isTrader));
        },
        () => {
          healthy = false;
          refresh();
          void pollOnce();
        },
      ),
    );
    if (opts.onBlock) {
      unsubs.push(
        subscribeNewBlocks(
          client,
          (block) => {
            const height = block.header?.height;
            if (typeof height === "number") safe(opts.onBlock!, height);
          },
          () => {
            // block-stream errors alone do not drop us: the tx stream is what we need
          },
        ),
      );
    }
  }

  if (opts.client) {
    attach(opts.client);
  } else {
    // CosmJS only subscribes over ws(s): an http rpcUrl is upgraded in scheme here
    // (the websocket client itself appends the /websocket path).
    const wsUrl = opts.rpcUrl.replace(/^http:\/\//, "ws://").replace(/^https:\/\//, "wss://");
    void createSubscriptionClient(wsUrl).then(
      (client) => {
        if (closed) {
          client.disconnect?.();
          return;
        }
        attach(client);
        refresh();
      },
      () => {
        healthy = false;
        refresh();
        void pollOnce();
      },
    );
  }

  refresh(); // startup state: live as soon as we listen, one catch-up poll right away
  void pollOnce();

  return {
    close(): void {
      closed = true;
      stopTimer();
      for (const unsub of unsubs.splice(0)) {
        try {
          unsub();
        } catch {
          // already torn down
        }
      }
    },
    seenCount(): number {
      return seen.size;
    },
  };
}
