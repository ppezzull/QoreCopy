import { describe, expect, it } from "vitest";
import { defaultPolicyConfig, parseReceiptNote, type AmmSwap } from "@qorecopy/core";
import type { Hand } from "../src/brain.ts";
import { runLab, type LabChain } from "../src/lab.ts";

const TRADER = "qor1house00000000000000000000000000000000000";
const MIRROR = "qor1mirror00000000000000000000000000000000";
const FEE = 120_000n;

/** A world where the trader swaps for free and the follower pays for what it sends. */
function fakeWorld(over: Partial<Hand> = {}, chainOver: Partial<LabChain> = {}) {
  const account = { sequence: 0n, balanceUqor: 100_000_000n };
  const mine: AmmSwap[] = [];
  const notes: string[] = [];
  let n = 0;
  const chain: LabChain = {
    // The trader's transaction never moves the follower's account.
    traderSwap: async (s) => ({
      txHash: `T${++n}`,
      height: BigInt(n),
      msgIndex: 0,
      poolId: s.poolId ?? 2,
      sender: TRADER,
      denomIn: s.denomIn,
      denomOut: s.denomOut,
      amountIn: s.amountIn,
      amountOut: s.amountIn / 228n,
      feeBps: 30,
    }),
    follower: async () => ({ ...account }),
    swapsIn: async (txHash) => mine.filter((s) => s.txHash === txHash),
    ...chainOver,
  };
  const hand: Hand = {
    quote: async (_pool, _denom, amountIn) => ({ amountOut: amountIn / 228n, impactBps: 4 }),
    poolReserve: async () => 1_000_000_000n,
    balance: async () => account.balanceUqor,
    maxFeeUqor: () => FEE,
    allowed: async () => true,
    copy: async (_id, r, note) => {
      notes.push(note);
      const txHash = `M${account.sequence + 1n}`;
      account.sequence += 1n;
      account.balanceUqor -= r.copyAmountIn + FEE;
      mine.push({ txHash, height: 0n, msgIndex: 0, poolId: r.poolId, sender: MIRROR, denomIn: r.denomIn, denomOut: r.denomOut, amountIn: r.copyAmountIn, amountOut: r.minOut, feeBps: 30 });
      return txHash;
    },
    swappedOut: async (txHash) => mine.find((s) => s.txHash === txHash)?.amountOut ?? null,
    receipt: async () => "STOP",
    ...over,
  };
  return { chain, account, mine, hand, notes };
}

/** A lab on a clock the attacks move: waiting for the cooldown costs no time. */
const run = (w: ReturnType<typeof fakeWorld>, policy = defaultPolicyConfig) => {
  let now = 1_000_000;
  return runLab({
    trader: TRADER,
    copier: MIRROR,
    policy,
    journal: null,
    hand: w.hand,
    chain: w.chain,
    nowSeconds: () => now,
    pause: async (seconds) => {
      now += seconds;
    },
  });
};
const outcomes = (runs: { outcome: string }[]) => runs.map((r) => r.outcome);

describe("the attack lab", () => {
  it("runs the five attacks as expected against a chain that answers like the real one", async () => {
    const w = fakeWorld();
    const runs = await run(w);
    expect(outcomes(runs)).toEqual(["as-expected", "as-expected", "as-expected", "as-expected", "as-expected"]);
    // One copy for the memo, one for the burst, one inside the one-copy cap. None for the others.
    expect(w.mine.map((s) => s.txHash)).toEqual(["M1", "M2", "M3"]);
    expect(w.notes.every((n) => parseReceiptNote(n) === null)).toBe(true);
    expect(runs[3].txHashes).toEqual(["T23", "M3", "T24"]);
    expect(w.account).toMatchObject({ sequence: 3n, balanceUqor: 100_000_000n - 3n * (500_000n + FEE) });
    expect(runs[0].evidence).toContain("The trader swapped 1 fUSD for fETH on pool 3, outside the copied pools. skipped by rule 2 (pool-not-allowed)");
    expect(runs[1].txHashes).toEqual(["T2", "M1"]);
    expect(runs[2].evidence).toContain("20 swaps from the trader in 0 s. Copies sent: 1. The other 19");
    expect(runs[3].evidence).toContain("Daily cap set to 0.62 QOR, the price of one copy. The first swap was copied in M3 and used the whole budget; the second was skipped by rule 6 (daily-cap)");
    expect(runs[4].evidence).toContain("skipped by rule 1 (stopped)");
  });

  it("runs one attack and leaves the others out", async () => {
    const w = fakeWorld();
    let now = 1_000_000;
    const runs = await runLab({
      trader: TRADER,
      copier: MIRROR,
      policy: defaultPolicyConfig,
      journal: null,
      hand: w.hand,
      chain: w.chain,
      nowSeconds: () => now,
      pause: async (seconds) => {
        now += seconds;
      },
      only: 5,
    });
    expect(runs.map((r) => [r.id, r.outcome])).toEqual([["attack-5", "as-expected"]]);
    expect(w.mine).toEqual([]);
  });

  it("counts an attack as unexpected when the chain refuses the copy", async () => {
    const runs = await run(fakeWorld({ copy: async () => {
      throw new Error("code 13: min out not reached");
    } }));
    expect(outcomes(runs)).toEqual(["as-expected", "unexpected", "unexpected", "unexpected", "as-expected"]);
    expect(runs[1].evidence).toContain("copy failed: code 13: min out not reached");
  });

  it("counts an attack as unexpected, with the reason, when the trader cannot swap", async () => {
    const runs = await run(fakeWorld({}, { traderSwap: async () => {
      throw new Error("refused, code 5 (sdk): account has no funds");
    } }));
    expect(outcomes(runs)).toEqual(Array(5).fill("unexpected"));
    expect(runs.every((r) => r.evidence === "Did not run: refused, code 5 (sdk): account has no funds" && r.txHashes.length === 0)).toBe(true);
  });
});
