import { appendFile, mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { appendBlocked, blockedFile, mergeBlocked, readBlocked } from "../src/blocked.ts";
import { createState, type CopyRecord } from "../src/state.ts";

const ACCOUNT = "qor1nysn99yq5v4edxa0uzc8w65mfpw676nqlaqllf";
const TRADER = "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft";

function row(over: Partial<CopyRecord> = {}): CopyRecord {
  return {
    id: 1,
    followerId: `${ACCOUNT}:${TRADER}`,
    account: ACCOUNT,
    trader: TRADER,
    traderTxHash: "AA",
    poolId: 3,
    denomIn: "uqor",
    denomOut: "fUSD",
    amountIn: 1000n,
    amountOut: 900n,
    copyAmountIn: null,
    minOut: null,
    copyAmountOut: null,
    lagBps: null,
    status: "skipped",
    rule: 2,
    reason: "pool-not-allowed",
    txHash: null,
    receiptNote: null,
    atSeconds: 100,
    ...over,
  };
}

describe("blocked copies", () => {
  it("names the file next to the follows file", () => {
    expect(blockedFile("/data/follows.json")).toBe("/data/blocked.jsonl");
  });

  it("writes a blocked copy and reads it back", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qorecopy-blocked-"));
    const file = join(dir, "blocked.jsonl");
    await appendBlocked(file, row());
    await appendBlocked(file, row({ status: "copied", traderTxHash: "BB" }));
    await appendFile(file, "not json\n");
    const read = await readBlocked(file);
    expect(read).toHaveLength(1);
    expect(read[0]?.status).toBe("skipped");
    expect(read[0]?.rule).toBe(2);
    expect(read[0]?.amountIn).toBe(1000n);
    expect(read[0]?.reason).toBe("pool-not-allowed");
  });

  it("cuts the file on disk to the 500 rows it keeps", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qorecopy-blocked-"));
    const file = join(dir, "blocked.jsonl");
    for (let i = 0; i < 510; i++) await appendBlocked(file, row({ traderTxHash: `T${i}` }));
    expect(await readBlocked(file)).toHaveLength(500);
    const left = (await readFile(file, "utf8")).trim().split("\n");
    expect(left).toHaveLength(500);
    expect(JSON.parse(left[0]!).traderTxHash).toBe("T10");
  });

  it("keeps the later line when the same swap is written twice", async () => {
    const dir = await mkdtemp(join(tmpdir(), "qorecopy-blocked-"));
    const file = join(dir, "blocked.jsonl");
    await appendBlocked(file, row({ status: "skipped", reason: "pool-not-allowed" }));
    await appendBlocked(file, row({ status: "failed", reason: "our transaction did not swap", txHash: "CC" }));
    const read = await readBlocked(file);
    expect(read).toHaveLength(1);
    expect(read[0]?.status).toBe("failed");
    expect(read[0]?.txHash).toBe("CC");
  });

  it("puts a blocked copy beside a chain copy and counts it on the follower", () => {
    const state = createState([], [{ mirror: null, account: ACCOUNT, trader: TRADER, level: "B" }]);
    const follower = state.followers[0]!;
    state.copies = [row({ followerId: follower.id, status: "copied", traderTxHash: "CHAIN", atSeconds: 50, txHash: "DD" })];
    mergeBlocked(state, [row({ followerId: follower.id, atSeconds: 200 })]);
    expect(state.copies.map((c) => c.traderTxHash)).toEqual(["AA", "CHAIN"]);
    expect(state.copies[0]?.id).toBe(2);
    expect(follower.skipped).toBe(1);
  });
});
