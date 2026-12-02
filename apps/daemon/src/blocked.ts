// Blocked and failed copies never land on the chain, so the restart that rebuilds successful
// copies would drop them. One JSON line per decision, next to the follows file. Newest 500.
import { appendFile, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { CopyRecord, DaemonState } from "./state.ts";

const KEEP = 500;

export function blockedFile(followsFile: string): string {
  return join(dirname(followsFile), "blocked.jsonl");
}

type Line = {
  followerId: string;
  account: string;
  trader: string;
  traderTxHash: string;
  poolId: number;
  denomIn: string;
  denomOut: string;
  amountIn: string;
  amountOut: string;
  copyAmountIn: string | null;
  minOut: string | null;
  status: "skipped" | "failed";
  rule: number | null;
  reason: string | null;
  txHash: string | null;
  atSeconds: number;
};

function digits(value: bigint | null): string | null {
  return value === null ? null : value.toString();
}

function toLine(record: CopyRecord): Line {
  return {
    followerId: record.followerId,
    account: record.account,
    trader: record.trader,
    traderTxHash: record.traderTxHash,
    poolId: record.poolId,
    denomIn: record.denomIn,
    denomOut: record.denomOut,
    amountIn: record.amountIn.toString(),
    amountOut: record.amountOut.toString(),
    copyAmountIn: digits(record.copyAmountIn),
    minOut: digits(record.minOut),
    status: record.status === "failed" ? "failed" : "skipped",
    rule: record.rule,
    reason: record.reason,
    txHash: record.txHash,
    atSeconds: record.atSeconds,
  };
}

function asBigint(value: unknown): bigint | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;
  return BigInt(value);
}

function fromLine(line: Line): CopyRecord | null {
  const amountIn = asBigint(line.amountIn);
  const amountOut = asBigint(line.amountOut);
  if (amountIn === null || amountOut === null) return null;
  if (line.status !== "skipped" && line.status !== "failed") return null;
  if (typeof line.account !== "string" || typeof line.trader !== "string" || typeof line.followerId !== "string") return null;
  if (typeof line.traderTxHash !== "string" || typeof line.atSeconds !== "number") return null;
  return {
    id: 0,
    followerId: line.followerId,
    account: line.account,
    trader: line.trader,
    traderTxHash: line.traderTxHash,
    poolId: line.poolId,
    denomIn: line.denomIn,
    denomOut: line.denomOut,
    amountIn,
    amountOut,
    copyAmountIn: asBigint(line.copyAmountIn),
    minOut: asBigint(line.minOut),
    copyAmountOut: null,
    lagBps: null,
    status: line.status,
    rule: typeof line.rule === "number" ? line.rule : null,
    reason: typeof line.reason === "string" ? line.reason : null,
    txHash: typeof line.txHash === "string" ? line.txHash : null,
    receiptNote: null,
    atSeconds: line.atSeconds,
  };
}

/** Appends one blocked or failed copy. A copy that landed is not written: the chain already has it. */
export async function appendBlocked(file: string, record: CopyRecord): Promise<void> {
  if (record.status === "copied") return;
  await mkdir(dirname(file), { recursive: true });
  await appendFile(file, `${JSON.stringify(toLine(record))}\n`);
}

/** The blocked copies in the file, oldest first. A broken line is skipped. The last 500 are kept, on disk too. */
export async function readBlocked(file: string): Promise<CopyRecord[]> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw e;
  }
  const rows: CopyRecord[] = [];
  const lines = text.split("\n");
  for (const raw of lines) {
    if (!raw.trim()) continue;
    try {
      const row = fromLine(JSON.parse(raw) as Line);
      if (!row) continue;
      const key = `${row.followerId}:${row.traderTxHash}`;
      const previous = rows.findIndex((r) => `${r.followerId}:${r.traderTxHash}` === key);
      if (previous >= 0) rows.splice(previous, 1);
      rows.push(row);
    } catch {
      // one bad line does not drop the rest
    }
  }
  const kept = rows.slice(-KEEP);
  // Read once at startup, before any copy is decided: the file is cut to what is kept, whole then renamed.
  if (lines.filter((l) => l.trim()).length > kept.length) {
    await writeFile(`${file}.tmp`, kept.map((r) => `${JSON.stringify(toLine(r))}\n`).join(""));
    await rename(`${file}.tmp`, file);
  }
  return kept;
}

/**
 * Puts the blocked rows into the feed beside the copies restored from the chain.
 * Newest first, 500 at most. Each follower's skipped count becomes the blocked rows still shown.
 */
export function mergeBlocked(state: DaemonState, blocked: readonly CopyRecord[]): void {
  if (!blocked.length) return;
  const seen = new Set(state.copies.map((c) => `${c.followerId}:${c.traderTxHash}`));
  const extra = blocked.filter((r) => !seen.has(`${r.followerId}:${r.traderTxHash}`));
  const kept = [...state.copies, ...extra].sort((a, b) => b.atSeconds - a.atSeconds).slice(0, KEEP);
  const n = kept.length;
  kept.forEach((row, i) => (row.id = n - i));
  state.copies = kept;
  for (const follower of state.followers) {
    follower.skipped = kept.filter((r) => r.followerId === follower.id && r.status !== "copied").length;
  }
}
