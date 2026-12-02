import { describe, expect, it } from "vitest";
import { defaultPolicyConfig, lagBps, swapsInTxs, type AmmSwap, type RpcTransaction } from "@qorecopy/core";
import { createBrain, type Hand, type CopyRequest } from "../src/brain.ts";
import { HISTORY_PER_TRADER, createState, type DaemonState } from "../src/state.ts";

const TRADER = "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k";
const FUSD = "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA";

const swap = (over: Partial<AmmSwap> = {}): AmmSwap => ({
  txHash: "55EF8E919558577AAE8075BA5F504B027FD7949423AAC72CD078FAB2123F2F81",
  height: 10972910n,
  msgIndex: 0,
  poolId: 2,
  sender: TRADER,
  denomIn: "uqor",
  denomOut: FUSD,
  amountIn: 1_000_000n,
  amountOut: 4_376n,
  feeBps: 30,
  ...over,
});

/** A hand that answers like the chain and remembers what it was asked to send. */
function fakeHand(over: Partial<Hand> = {}) {
  const sent: { followerId: string; request: CopyRequest; note: string }[] = [];
  const receipts: { followerId: string; note: string }[] = [];
  const hand: Hand = {
    quote: async () => ({ amountOut: 2_188n, impactBps: 4 }),
    poolReserve: async () => 1_000_000_000_000n,
    balance: async () => 100_000_000n,
    maxFeeUqor: () => 120_000n,
    allowed: async () => true,
    copy: async (followerId, request, note) => {
      sent.push({ followerId, request, note });
      return `TX${sent.length}`;
    },
    swappedOut: async () => 2_185n,
    receipt: async (followerId, note) => {
      receipts.push({ followerId, note });
      return "STOP";
    },
    ...over,
  };
  return { hand, sent, receipts };
}

function setup(hand: Hand, journal: string | null = "0x1111111111111111111111111111111111111111") {
  const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B" }]);
  const brain = createBrain({ state, policy: defaultPolicyConfig, journal, hand, nowSeconds: () => 1_000_000 });
  return { state, brain };
}

describe("the brain", () => {
  it("copies a swap in the rules: swap and receipt in one transaction, budget and lag recorded", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap());
    await brain.idle();
    const c = state.copies[0];
    expect(c).toMatchObject({ status: "copied", followerId: TRADER, copyAmountIn: 500_000n, minOut: 2_167n, copyAmountOut: 2_185n, txHash: "TX1", rule: null });
    expect(c.receiptNote).toBe("qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:2188|h:55EF8E91");
    // trader: 1,000,000 / 4,376 per unit; ours: 500,000 / 2,188 per unit
    // trader: 1,000,000 / 4,376 per unit; ours: 500,000 / 2,188 per unit
    expect(c.lagBps).toBe(lagBps((1_000_000n * 10n ** 12n) / 4_376n, (500_000n * 10n ** 12n) / 2_188n));
    expect(f.sent[0]).toMatchObject({ followerId: "follower-1", note: c.receiptNote, request: { poolId: 2, denomIn: "uqor", copyAmountIn: 500_000n, denomOut: FUSD, minOut: 2_167n } });
    expect(state.followers[0]).toMatchObject({ copies: 1, skipped: 0, lastCopyAtSeconds: 1_000_000 });
    expect(state.followers[0]).toMatchObject({ mirror: "follower-1", spentTodayUqor: 620_000n });
  });

  it("copies this trader at the size saved on the follow", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    state.followers[0].copySize = 1_000_000n;
    brain.onSwap(swap());
    await brain.idle();
    expect(f.sent[0].request.copyAmountIn).toBe(1_000_000n);
    expect(state.followers[0].spentTodayUqor).toBe(1_120_000n);
  });

  it("does not copy twice inside the cooldown: 20 swaps in a minute give one copy", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    for (let i = 0; i < 20; i++) brain.onSwap(swap({ txHash: `HASH${i}` }));
    await brain.idle();
    expect(f.sent).toHaveLength(1);
    expect(state.copies).toHaveLength(20);
    expect(state.copies.filter((c) => c.status === "skipped").every((c) => c.rule === 3)).toBe(true);
  });

  it("never copies a copy: a swap sent through authz is indexed but not copied", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap({ viaAuthz: true }));
    await brain.idle();
    expect(f.sent).toHaveLength(0);
    expect(state.copies).toHaveLength(0);
    expect([...state.swapsByTrader.values()].flat()).toHaveLength(1);
  });

  it("never copies for a stopped follower", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    state.followers[0].stopped = true;
    brain.onSwap(swap());
    await brain.idle();
    expect(f.sent).toHaveLength(0);
    expect(state.copies[0]).toMatchObject({ status: "skipped", rule: 1, reason: "stopped" });
  });

  it("skips a swap on a pool that is not allowed, with that reason and not a sizing one", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    // Pool 3 is fUSD/fETH, outside the allowlist: seen live, it was reported as "no-qor-side".
    brain.onSwap(swap({ poolId: 3, denomIn: FUSD, denomOut: "erc20:feth", amountIn: 30n, amountOut: 2n }));
    await brain.idle();
    expect(f.sent).toHaveLength(0);
    expect(state.copies[0]).toMatchObject({ status: "skipped", rule: 2, reason: "pool-not-allowed" });
  });

  it("skips a trader swap that paid out nothing, instead of crashing on the lag", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap({ amountOut: 0n }));
    await brain.idle();
    expect(f.sent).toHaveLength(0);
    expect(state.copies[0]).toMatchObject({ status: "skipped", rule: 7, reason: "zero-output" });
  });

  it("records a copy the chain refuses as failed, with the reason, and keeps counting the fee", async () => {
    const f = fakeHand({ copy: async () => {
      throw new Error("code 13: min out not reached");
    } });
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap());
    await brain.idle();
    expect(state.copies[0]).toMatchObject({ status: "failed", reason: "code 13: min out not reached", txHash: null });
    expect(state.followers[0]).toMatchObject({ copies: 0, skipped: 1 });
    expect(state.followers[0].spentTodayUqor).toBe(620_000n);
  });

  it("is failed when our transaction lands without a swap", async () => {
    const f = fakeHand({ swappedOut: async () => null });
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap());
    await brain.idle();
    expect(state.copies[0]).toMatchObject({ status: "failed", reason: "our transaction did not swap", txHash: "TX1" });
  });

  it("sizes a copy of a non-QOR input at the trader's own price", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    // trader sells 4,376 fUSD base units for 1,000,000 uqor: 0.5 QOR of copy is 2,188 fUSD base units
    brain.onSwap(swap({ denomIn: FUSD, denomOut: "uqor", amountIn: 4_376n, amountOut: 1_000_000n }));
    await brain.idle();
    expect(f.sent[0].request).toMatchObject({ denomIn: FUSD, denomOut: "uqor", copyAmountIn: 2_188n });
    expect(state.followers[0].spentTodayUqor).toBe(620_000n);
  });

  it("cuts a copy of a cheap sale down to the copy size at the pool's price", async () => {
    // The pool pays 1,000,000 uqor for 4,376 fUSD; the trader sold 4,376 fUSD for only 100,000 uqor.
    const f = fakeHand({ quote: async (_pool, _denom, amountIn) => ({ amountOut: (amountIn * 1_000_000n) / 4_376n, impactBps: 4 }) });
    const { state, brain } = setup(f.hand);
    brain.onSwap(swap({ denomIn: FUSD, denomOut: "uqor", amountIn: 4_376n, amountOut: 100_000n }));
    await brain.idle();
    // At the trader's price the copy would spend 21,880 fUSD, worth 5 QOR. It spends 2,188, worth 0.5 QOR.
    expect(f.sent[0].request).toMatchObject({ denomIn: FUSD, copyAmountIn: 2_188n });
    expect(state.followers[0].spentTodayUqor).toBe(620_000n);
  });

  it("restarts the daily budget on a new UTC day", async () => {
    let now = 1_000_000;
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    const dated = createBrain({ state, policy: defaultPolicyConfig, journal: null, hand: f.hand, nowSeconds: () => now });
    const day = () => Math.floor(now / 86_400);
    // Yesterday's spend does not count: the first swap of a day always starts from a fresh budget.
    state.followers[0].spentTodayUqor = defaultPolicyConfig.dailyCap;
    state.followers[0].budgetDay = day() - 1;
    dated.onSwap(swap());
    await dated.idle();
    expect(state.copies[0].status).toBe("copied");
    state.followers[0].spentTodayUqor = defaultPolicyConfig.dailyCap;
    state.followers[0].budgetDay = day();
    now += 120;
    dated.onSwap(swap({ txHash: "SAMEDAY" }));
    await dated.idle();
    expect(state.copies[0]).toMatchObject({ status: "skipped", rule: 6 });
    now += 86_400;
    dated.onSwap(swap({ txHash: "NEXTDAY" }));
    await dated.idle();
    expect(state.copies[0].status).toBe("copied");
    expect(state.followers[0].spentTodayUqor).toBe(620_000n);
  });

  it("writes one stop receipt per stop, at most one per pair every ten minutes", async () => {
    const f = fakeHand();
    let now = 1_000_000;
    const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B" }]);
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: "0x1111111111111111111111111111111111111111", hand: f.hand, nowSeconds: () => now });
    const follower = state.followers[0];
    const tick = async () => {
      brain.watchStops();
      await brain.idle();
      await new Promise((r) => setTimeout(r, 0));
    };
    follower.stopped = true;
    await tick();
    await tick(); // still stopped: no second receipt
    expect(f.receipts).toHaveLength(1);
    // Stop and start in a loop: the relayer would pay for each receipt, so they wait ten minutes.
    for (let i = 0; i < 5; i++) {
      follower.stopped = false;
      now += 1;
      await tick();
      follower.stopped = true;
      now += 1;
      await tick();
    }
    expect(f.receipts).toHaveLength(1);
    // Started for ten minutes, then stopped again: this stop gets its own receipt.
    follower.stopped = false;
    now += 10 * 60;
    await tick();
    follower.stopped = true;
    await tick();
    expect(f.receipts.map((r) => r.note)).toEqual([`qc|stop|${TRADER}`, `qc|stop|${TRADER}`]);
  });

  it("defers, never drops, the receipt of a stop that comes within ten minutes of the last one", async () => {
    const f = fakeHand();
    let now = 1_000_000;
    const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B" }]);
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: "0x1111111111111111111111111111111111111111", hand: f.hand, nowSeconds: () => now });
    const follower = state.followers[0];
    const tick = async () => {
      brain.watchStops();
      await brain.idle();
      await new Promise((r) => setTimeout(r, 0));
    };
    follower.stopped = true;
    await tick();
    follower.stopped = false;
    now += 30;
    await tick();
    follower.stopped = true;
    now += 30;
    await tick();
    expect(f.receipts).toHaveLength(1); // too soon: it waits
    now += 10 * 60;
    await tick();
    expect(f.receipts).toHaveLength(2); // still stopped when its turn came: it gets its receipt
  });

  it("does not write a stop receipt again for a pair already stopped before a restart", async () => {
    const f = fakeHand();
    const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B", stopped: true }]);
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: "0x1111111111111111111111111111111111111111", hand: f.hand, nowSeconds: () => 1_000_000 });
    brain.watchStops();
    await brain.idle();
    expect(state.followers[0].stopped).toBe(true);
    expect(f.receipts).toHaveLength(0);
  });

  it("tries a failed stop receipt again after a minute", async () => {
    let fail = true;
    const f = fakeHand({
      receipt: async () => {
        if (fail) throw new Error("chain down");
        return "STOP";
      },
    });
    let now = 1_000_000;
    const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B" }]);
    let calls = 0;
    const counting: Hand = { ...f.hand, receipt: async (p, n) => (calls++, f.hand.receipt(p, n)) };
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: "0x1111111111111111111111111111111111111111", hand: counting, nowSeconds: () => now });
    state.followers[0].stopped = true;
    const tick = async () => {
      brain.watchStops();
      await brain.idle();
      await new Promise((r) => setTimeout(r, 0));
    };
    await tick();
    await tick();
    expect(calls).toBe(1);
    fail = false;
    now += 61;
    await tick();
    expect(calls).toBe(2);
  });

  it("keeps the last HISTORY_PER_TRADER swaps of a trader, also when nobody copies them", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    for (let i = 0; i < HISTORY_PER_TRADER + 5; i++) brain.onSwap(swap({ sender: "qor1someoneelse", txHash: `H${i}` }));
    await brain.idle();
    const list = state.swapsByTrader.get("qor1someoneelse")!;
    expect(list).toHaveLength(HISTORY_PER_TRADER);
    expect(list[0].txHash).toBe("H5");
    expect(state.copies).toHaveLength(0);
  });

  it("runs on real fixture swaps without touching more than the fake hand", async () => {
    const f = fakeHand();
    const { state, brain } = setup(f.hand);
    const txs: RpcTransaction[] = JSON.parse((await import("node:zlib")).gunzipSync((await import("node:fs")).readFileSync(new URL("../../../fixtures/amm-swaps-2026-11-29.json.gz", import.meta.url))).toString());
    for (const s of swapsInTxs(txs).filter((s) => s.sender === TRADER)) brain.onSwap(s);
    await brain.idle();
    expect(state.copies).toHaveLength(368);
    expect(state.followers[0].copies).toBeGreaterThan(0);
    const copied: DaemonState["copies"] = state.copies.filter((c) => c.status === "copied");
    for (const c of copied) expect(c.receiptNote!.length).toBeLessThanOrEqual(140);
  });

  it("gives each trader of the same mirror account its own daily budget", async () => {
    const OTHER = "qor1other0000000000000000000000000000000000";
    const f = fakeHand();
    // One copy worth of budget. Each trader can spend it once.
    const cap = defaultPolicyConfig.copySize + f.hand.maxFeeUqor();
    const state = createState([{ id: "follower-1", account: "qor1mirror" }], [{ mirror: "follower-1", trader: TRADER, level: "B" }, { mirror: "follower-1", trader: OTHER, level: "B" }]);
    let now = 1_000_000;
    const brain = createBrain({ state, policy: { ...defaultPolicyConfig, dailyCap: cap }, journal: null, hand: f.hand, nowSeconds: () => now });
    brain.onSwap(swap());
    brain.onSwap(swap({ sender: OTHER, txHash: "OTHER1" }));
    await brain.idle();
    now += 120; // past the cooldown, so the next swap reaches the budget rule
    brain.onSwap(swap({ txHash: "AGAIN" }));
    await brain.idle();
    expect(f.sent.map((x) => x.followerId)).toEqual(["follower-1", "follower-1"]);
    expect(state.copies.map((c) => [c.followerId, c.status, c.rule])).toEqual([
      [TRADER, "skipped", 6],
      [OTHER, "copied", null],
      [TRADER, "copied", null],
    ]);
  });
});
