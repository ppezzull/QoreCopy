// Step D of the spike: measure how fast the eye sees a real trader swap on the public testnet. Read-only.
//   node scripts/spike-watch.ts                live measurement, stops after 10 fresh swaps or 10 minutes
//   node scripts/spike-watch.ts --poll-only    one direct tx_search poll, proves the fallback path
// Block time source: CometBFT "block" JSON-RPC on the consensus endpoint, block header time
// (`block.header.time`, parsed with Date.parse to milliseconds). Swaps found by the one startup
// catch-up poll are printed but not measured: they are old by definition. Both measures per swap:
//   from block: arrival minus the block header time
//   from sight: arrival minus when our new-block subscription first reported that height
import { watchSwaps } from "../apps/daemon/src/watch.ts";
import { swapsInTxs } from "../packages/core/src/amm.ts";
import type { AmmSwap, RpcTransaction } from "../packages/core/src/amm.ts";

const RPC = "https://rpc-testnet.qore.host";
const TRADERS = [
  "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
  "qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt",
  "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft",
];
const MAX_SWAPS = 10;
const MAX_MS = 10 * 60_000;
const UNDER_MS = 5_000;

interface Row {
  swap: AmmSwap;
  arrivedAt: number;
  fromBlockMs: number | null;
  fromSightMs: number | null;
}

async function rpc(method: string, params: unknown): Promise<any> {
  const res = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json", "user-agent": "Mozilla/5.0" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const json: any = await res.json();
  if (json.error) throw new Error(`${method}: ${json.error.message ?? "rpc error"}`);
  return json.result;
}

const blockTimes = new Map<number, Promise<number | null>>();
function blockTimeMs(height: number): Promise<number | null> {
  if (!blockTimes.has(height)) {
    blockTimes.set(
      height,
      rpc("block", { height: String(height) })
        .then((block) => {
          const time: string | undefined = block?.block?.header?.time;
          return time ? Date.parse(time) : null;
        })
        .catch(() => null),
    );
  }
  return blockTimes.get(height)!;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : Math.round((sorted[mid - 1] + sorted[mid]) / 2);
}

function rowLine(row: Row, measured: boolean): string {
  const block = row.fromBlockMs === null ? "n/a" : `${row.fromBlockMs} ms`;
  const sight = row.fromSightMs === null ? "n/a" : `${row.fromSightMs} ms`;
  return `height ${row.swap.height}  sender ${row.swap.sender.slice(0, 12)}...  pool ${row.swap.poolId}  from block: ${block}  from first sight: ${sight}${measured ? "" : "  (catch-up, old swap)"}`;
}

// One direct tx_search poll: the fallback path against the real chain.
async function pollOnce(): Promise<boolean> {
  const status = await rpc("status", {});
  const latest = status?.sync_info?.latest_block_height ?? "?";
  const page = await rpc("tx_search", {
    query: "message.module='amm'",
    page: "1",
    per_page: "100",
    order_by: "desc",
  });
  const txs: RpcTransaction[] = page?.txs ?? [];
  const swaps = swapsInTxs(txs).filter((s) => TRADERS.includes(s.sender));
  console.log(`poll: chain height ${latest}, ${txs.length} amm txs on page 1 of ${page?.total_count ?? "?"} total`);
  const latestTrader = swaps[0];
  if (latestTrader) {
    const time = await blockTimeMs(Number(latestTrader.height));
    const ageMin = time ? Math.round((Date.now() - time) / 60_000) : null;
    console.log(`poll: latest trader swap  height ${latestTrader.height}  sender ${latestTrader.sender.slice(0, 12)}...  pool ${latestTrader.poolId}  (${ageMin === null ? "block time unavailable" : `${ageMin} min ago`})`);
  } else {
    console.log("poll: no swap by a followed trader on this page");
  }
  return swaps.length > 0;
}

if (process.argv.includes("--poll-only")) {
  const sawTrader = await pollOnce();
  process.exit(sawTrader ? 0 : 1);
}

const firstSight = new Map<number, number>();
const pendingFetches = new Set<Promise<unknown>>();
const rows: Row[] = [];
let catchups = 0;
let firstLiveHeight: number | null = null;
let done = false;

async function finish(): Promise<void> {
  if (done) return;
  done = true;
  watcher.close();
  await Promise.allSettled(pendingFetches); // let the block times land before the summary
  console.log(`\nsummary after ${Math.round((Date.now() - startedAt) / 1000)} s: ${rows.length} swap(s) measured, ${catchups} old swap(s) from the catch-up poll`);
  const bySender = new Map<string, number>();
  for (const row of rows) bySender.set(row.swap.sender, (bySender.get(row.swap.sender) ?? 0) + 1);
  for (const trader of TRADERS) console.log(`  ${trader.slice(0, 12)}...: ${bySender.get(trader) ?? 0} swap(s)`);
  const blockStats = rows.map((r) => r.fromBlockMs).filter((v): v is number => v !== null);
  const sightStats = rows.map((r) => r.fromSightMs).filter((v): v is number => v !== null);
  console.log(`  from block time:                median ${median(blockStats) ?? "n/a"} ms, max ${blockStats.length ? Math.max(...blockStats) : "n/a"} ms`);
  console.log(`  from first sight of the block:  median ${median(sightStats) ?? "n/a"} ms, max ${sightStats.length ? Math.max(...sightStats) : "n/a"} ms`);
  const ok = rows.some((r) => (r.fromSightMs ?? r.fromBlockMs ?? Infinity) < UNDER_MS);
  console.log(`exit ${ok ? 0 : 1}: ${ok ? "at least one swap arrived in under 5 s" : rows.length === 0 ? "no swap seen, nothing to measure" : "no swap arrived in under 5 s"}`);
  process.exit(ok ? 0 : 1);
}

const watcher = watchSwaps({
  rpcUrl: RPC,
  traders: () => TRADERS,
  onSwap: (swap) => {
    if (done) return;
    const arrivedAt = Date.now();
    const sight = firstSight.get(Number(swap.height));
    const row: Row = { swap, arrivedAt, fromBlockMs: null, fromSightMs: sight === undefined ? null : arrivedAt - sight };
    if (firstLiveHeight === null || swap.height < BigInt(firstLiveHeight)) {
      // older than the first block we saw live: the catch-up poll found it, not the eye
      catchups++;
      console.log(rowLine(row, false));
      return;
    }
    rows.push(row);
    console.log(rowLine(row, true));
    const fetch = blockTimeMs(Number(swap.height)).then((time) => {
      if (time !== null) {
        row.fromBlockMs = Math.max(0, arrivedAt - time);
        console.log(rowLine(row, true));
      }
    });
    pendingFetches.add(fetch);
    if (rows.length >= MAX_SWAPS) void finish();
  },
  onStatus: (s) => console.log(`status: ${s}`),
  onBlock: (height) => {
    if (firstLiveHeight === null) {
      firstLiveHeight = height;
      console.log(`first live block: ${height}`);
    }
    if (!firstSight.has(height)) firstSight.set(height, Date.now());
  },
});

const startedAt = Date.now();
setTimeout(() => void finish(), MAX_MS);
console.log(`watching ${TRADERS.length} traders on ${RPC} for up to 10 minutes...`);

// One direct poll right away: the fallback evidence, whatever the live run brings.
void pollOnce().then(() => {
  if (rows.length === 0) console.log("(quiet chain is normal: the traders swap in bursts with hours of silence)");
});
