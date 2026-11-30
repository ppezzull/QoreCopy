import { describe, expect, it } from "vitest";
// @ts-expect-error the evidence script is plain JavaScript and ships no declarations
import { exitCode, lagFromSwaps, mergeCopies } from "./evidence.mjs";

// Shape of one entry of evidence/copies.json (CopyView from apps/daemon/src/api/app.ts).
const view = (over: Record<string, unknown> = {}) => ({
  id: 1,
  followerId: "follower-1",
  traderTxHash: "TRADER1",
  txHash: null,
  status: "skipped",
  reason: "cooldown",
  rule: 3,
  lagBps: null,
  at: "2026-11-30T10:00:00.000Z",
  ...over,
});

describe("mergeCopies", () => {
  it("merges new records by txHash, keeping the committed ones, newest first", () => {
    const committed = [view({ txHash: "OLD", status: "copied", at: "2026-11-30T09:00:00.000Z" })];
    const fresh = [view({ txHash: "NEW", status: "copied", at: "2026-11-30T11:00:00.000Z" }), view({ txHash: "OLD", status: "copied", at: "2026-11-30T09:00:00.000Z" })];
    expect(mergeCopies(committed, fresh).map((c: { txHash: string }) => c.txHash)).toEqual(["NEW", "OLD"]);
  });

  it("keeps and dedupes skipped records that have no tx hash", () => {
    const a = view({ at: "2026-11-30T09:00:00.000Z" });
    const b = view({ at: "2026-11-30T08:00:00.000Z" });
    const merged = mergeCopies([b, a], [view(a)]);
    expect(merged).toHaveLength(2);
    expect(merged[0]).toMatchObject({ at: "2026-11-30T09:00:00.000Z" });
  });
});

describe("lagFromSwaps", () => {
  it("measures our price against the trader's, in basis points", () => {
    // trader pays 2 per unit, we pay 2.5: a quarter more, 2500 bps
    const trader = { amountIn: 1_000_000n, amountOut: 500_000n };
    const ours = { amountIn: 1_000_000n, amountOut: 400_000n };
    expect(lagFromSwaps(trader, ours)).toBe(2500);
  });

  it("is negative when we paid less than the trader", () => {
    const trader = { amountIn: 1_000_000n, amountOut: 1_000_000n };
    const ours = { amountIn: 1_000_000n, amountOut: 1_100_000n };
    expect(lagFromSwaps(trader, ours)).toBeLessThan(0);
  });
});

describe("exitCode", () => {
  const row = (result: string) => ({ claim: "c", result, hash: "-", reading: "r" });

  it("is 0 only when every row is confirmed", () => {
    expect(exitCode([row("confirmed"), row("confirmed")])).toBe(0);
  });

  it("is 1 when a row is missing or failed", () => {
    expect(exitCode([row("confirmed"), row("missing")])).toBe(1);
    expect(exitCode([row("confirmed"), row("failed")])).toBe(1);
  });
});
