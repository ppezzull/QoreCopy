// Successful copies, read back from the chain after a restart. Skips send no transaction, so they are not here.
// The chain indexes the relayer's MsgExec, not the memo: we fetch those transactions and then read the memo.
import { parseReceiptNote } from "@qorecopy/core";
import { addSpend, type CopyRecord, type DaemonState, type Follower } from "./state.ts";

/** One relayer MsgExec, already decoded. The signer is `feePayer`. */
export interface ExecTx {
  hash: string;
  height: bigint;
  timeSeconds: number;
  code: number;
  memo: string;
  feePayer: string;
  grantee: string;
  minOut: bigint | null;
  swap: { sender: string; poolId: number; denomIn: string; denomOut: string; amountIn: bigint; amountOut: bigint } | null;
}

const PAGE = 100;
/** Enough for this testnet relayer. A full page twenty times is two thousand transactions. */
const MAX_PAGES = 20;

/** The relayer's MsgExec transactions, newest page first. A short or repeated page ends the scan. */
export async function fetchRelayerExecs(rest: string, relayer: string): Promise<ExecTx[]> {
  const out: ExecTx[] = [];
  const seen = new Set<string>();
  const query = `message.sender='${relayer}' AND message.action='/cosmos.authz.v1beta1.MsgExec'`;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${rest}/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(query)}&pagination.limit=${PAGE}&pagination.offset=${page * PAGE}&order_by=ORDER_BY_DESC`;
    const r = await fetch(url, { headers: { "user-agent": "qorecopy" } });
    if (!r.ok) throw new Error(`copy history HTTP ${r.status}`);
    const batch = execsFromResponse(await r.json());
    let fresh = 0;
    for (const tx of batch) {
      if (seen.has(tx.hash)) continue;
      seen.add(tx.hash);
      out.push(tx);
      fresh += 1;
    }
    if (batch.length < PAGE || fresh === 0) break;
  }
  return out;
}

/** Decodes one txs-by-query answer. Transactions the answer cannot describe are left out. */
export function execsFromResponse(json: unknown): ExecTx[] {
  const body = json as { txs?: RawTx[]; tx_responses?: RawResponse[] };
  const txs = body.txs ?? [];
  const responses = body.tx_responses ?? [];
  const out: ExecTx[] = [];
  for (let i = 0; i < responses.length; i++) {
    const response = responses[i];
    const tx = response.tx ?? txs[i];
    if (!tx || !response.txhash) continue;
    const message = (tx.body?.messages ?? []).find((m) => m["@type"] === "/cosmos.authz.v1beta1.MsgExec");
    const inner = message?.msgs?.find((m) => m["@type"] === "/qorechain.amm.v1.MsgSwapExactIn");
    const swapEvent = (response.events ?? []).find((e) => e.type === "amm_swap");
    const attr = (name: string) => swapEvent?.attributes?.find((a) => a.key === name)?.value;
    const amountIn = attr("amount_in");
    const amountOut = attr("amount_out");
    const poolId = attr("pool_id");
    const sender = attr("sender");
    const denomIn = attr("denom_in");
    const denomOut = attr("denom_out");
    const swap =
      amountIn !== undefined && amountOut !== undefined && poolId !== undefined && sender && denomIn && denomOut
        ? { sender, poolId: Number(poolId), denomIn, denomOut, amountIn: BigInt(amountIn), amountOut: BigInt(amountOut) }
        : null;
    const time = Date.parse(response.timestamp ?? "");
    out.push({
      hash: response.txhash.toUpperCase(),
      height: BigInt(response.height ?? 0),
      timeSeconds: Number.isNaN(time) ? 0 : Math.floor(time / 1000),
      code: Number(response.code ?? 0),
      memo: tx.body?.memo ?? "",
      feePayer: (response.events ?? []).find((e) => e.type === "tx")?.attributes?.find((a) => a.key === "fee_payer")?.value ?? "",
      grantee: message?.grantee ?? "",
      minOut: inner?.min_out !== undefined ? BigInt(inner.min_out) : null,
      swap,
    });
  }
  return out;
}

/**
 * Copied rows from relayer executions whose memo is one of our notes.
 * The signer has to be the relayer: anyone can write the same memo on their own transaction.
 * Newest first. The trader's own size is not in this transaction, so the amounts are the copy that landed.
 */
export function restoredCopies(txs: readonly ExecTx[], relayer: string, followers: readonly Pick<Follower, "id" | "account" | "trader">[]): CopyRecord[] {
  const rows: CopyRecord[] = [];
  for (const tx of txs) {
    if (tx.code !== 0 || tx.feePayer !== relayer || tx.grantee !== relayer || !tx.memo.startsWith("qc1|") || !tx.swap) continue;
    const note = parseReceiptNote(tx.memo);
    if (!note || note.poolId !== tx.swap.poolId) continue;
    const account = tx.swap.sender;
    const match = followers.find((f) => f.account === account && f.trader.startsWith(note.traderPrefix));
    const trader = match?.trader ?? note.traderPrefix;
    rows.push({
      id: 0,
      followerId: match?.id ?? `${account}:${trader}`,
      account,
      trader,
      traderTxHash: note.txHashPrefix,
      poolId: tx.swap.poolId,
      denomIn: tx.swap.denomIn,
      denomOut: tx.swap.denomOut,
      amountIn: tx.swap.amountIn,
      amountOut: tx.swap.amountOut,
      copyAmountIn: tx.swap.amountIn,
      minOut: tx.minOut,
      copyAmountOut: tx.swap.amountOut,
      lagBps: null,
      status: "copied",
      rule: null,
      reason: null,
      txHash: tx.hash,
      receiptNote: tx.memo,
      atSeconds: tx.timeSeconds,
    });
  }
  rows.sort((a, b) => b.atSeconds - a.atSeconds || (a.txHash! < b.txHash! ? 1 : -1));
  const n = rows.length;
  rows.forEach((row, i) => (row.id = n - i));
  return rows;
}

/** What one copy costs against the budget: the daemon's default copy size, and the most a transaction can cost. */
export interface CopyRates {
  copySize: bigint;
  fee: bigint;
}

/**
 * Puts the chain rows into an empty feed, rebuilds each pair's copy count and last copy time,
 * then today's spend (rebuildSpend). Does not move `sinceHeight`: swaps at or before the start
 * height are still not copied again.
 */
export function applyChainCopies(state: DaemonState, records: readonly CopyRecord[], rates: CopyRates, nowSeconds: number): void {
  state.copies = [...records];
  for (const follower of state.followers) {
    const mine = records.filter((r) => r.followerId === follower.id);
    if (!mine.length) continue;
    follower.copies = mine.length;
    follower.lastCopyAtSeconds = Math.max(...mine.map((r) => r.atSeconds));
  }
  rebuildSpend(state, rates, nowSeconds);
}

/**
 * Today's spend, from scratch, from the feed: what the brain counted, copy by copy. A copy or a
 * failed copy counts (the brain charges before it sends); a skip does not. The size is what the
 * copy really spent when it paid in QOR, otherwise the pair's own plan, otherwise the default.
 * Safe to call again after more rows join the feed (blocked.jsonl): it never counts twice.
 */
export function rebuildSpend(state: DaemonState, rates: CopyRates, nowSeconds: number): void {
  const today = Math.floor(nowSeconds / 86_400);
  state.accountSpend = new Map();
  for (const follower of state.followers) {
    follower.spentTodayUqor = 0n;
    follower.budgetDay = today;
  }
  for (const record of state.copies) {
    if (record.status === "skipped" || Math.floor(record.atSeconds / 86_400) !== today) continue;
    const follower = state.followers.find((f) => f.id === record.followerId);
    const size = record.denomIn === "uqor" && record.copyAmountIn !== null ? record.copyAmountIn : (follower?.copySize ?? rates.copySize);
    const cost = size + rates.fee;
    addSpend(state, record.account, today, cost);
    if (follower) follower.spentTodayUqor += cost;
  }
}

interface RawAttr {
  key?: string;
  value?: string;
}
interface RawEvent {
  type?: string;
  attributes?: RawAttr[];
}
interface RawInner {
  "@type"?: string;
  sender?: string;
  min_out?: string;
}
interface RawMessage {
  "@type"?: string;
  grantee?: string;
  msgs?: RawInner[];
}
interface RawTx {
  body?: { memo?: string; messages?: RawMessage[] };
}
interface RawResponse {
  txhash?: string;
  height?: string;
  code?: number | string;
  timestamp?: string;
  tx?: RawTx;
  events?: RawEvent[];
}
