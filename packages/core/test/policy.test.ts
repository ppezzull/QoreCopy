import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { swapsInTxs, type AmmSwap, type RpcTransaction } from "../src/index.ts";
import {
  decide,
  defaultPolicyConfig,
  lagBps,
  parseReceiptNote,
  receiptNote,
  type DecisionInput,
  type FollowerState,
  type Quote,
} from "../src/policy.ts";

// 1,500 real AMM transactions of 2026-11-29, as returned by tx_search.
const txs: RpcTransaction[] = JSON.parse(
  gunzipSync(readFileSync(new URL("../../../fixtures/amm-swaps-2026-11-29.json.gz", import.meta.url))).toString(),
);

const swaps = swapsInTxs(txs);
const swapByHash = (hash: string): AmmSwap => {
  const s = swaps.find((s) => s.txHash === hash);
  if (!s) throw new Error(`no swap with hash ${hash} in the fixture`);
  return s;
};

const TRADER_1 = "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k";
const TRADER_2 = "qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt";
const TRADER_3 = "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft";

const follower = (over: Partial<FollowerState> = {}): FollowerState => ({
  stopped: false,
  trader: TRADER_3,
  tokenInBalance: 1_000_000n,
  spentToday: 0n,
  lastCopyAtSeconds: null,
  ...over,
});

const quote = (over: Partial<Quote> = {}): Quote => ({
  amountOut: 2_680_000n,
  impactBps: 50,
  fee: 1_500n,
  poolReserveIn: 1_000_000_000_000n,
  ...over,
});

const input = (over: Partial<DecisionInput>): DecisionInput => ({
  config: defaultPolicyConfig,
  follower: follower(),
  swap: swapByHash("C9B3392A7EA75BC873194DCD5AC62C449C7021CEF87731F9A2A47DB0C98500EF"),
  quote: quote(),
  nowSeconds: 1_000_000,
  ...over,
});

const copyOf = (d: DecisionInput) => {
  const r = decide(d);
  if (r.action !== "copy") throw new Error(`expected a copy, got rule ${r.rule} (${r.reason})`);
  return r;
};

describe("policy rules in order", () => {
  it("rule 1: a stopped follower never copies", () => {
    const r = decide(input({ follower: follower({ stopped: true }) }));
    expect(r).toEqual({ action: "skip", rule: 1, reason: "stopped" });
  });

  it("rule 1: a swap of another sender trips too, even when not stopped", () => {
    const r = decide(input({ follower: follower({ trader: TRADER_1 }) }));
    expect(r).toEqual({ action: "skip", rule: 1, reason: "trader-not-followed" });
  });

  it("rule 2: a pool outside the allowlist skips", () => {
    const pool1 = swapByHash("C9B3392A7EA75BC873194DCD5AC62C449C7021CEF87731F9A2A47DB0C98500EF");
    const r = decide(input({ swap: { ...pool1, poolId: 1 } }));
    expect(r).toEqual({ action: "skip", rule: 2, reason: "pool-not-allowed" });
  });

  it("rule 3: a copy inside the cooldown skips", () => {
    const r = decide(input({ follower: follower({ lastCopyAtSeconds: 999_950 }), nowSeconds: 1_000_000 }));
    expect(r).toEqual({ action: "skip", rule: 3, reason: "cooldown" });
  });

  it("rule 3: a copy exactly 60 seconds after the last one goes through", () => {
    copyOf(input({ follower: follower({ lastCopyAtSeconds: 999_940 }), nowSeconds: 1_000_000 }));
  });

  it("rule 4: a trader swap over 1% of the pool reserve skips", () => {
    const r = decide(input({ quote: quote({ poolReserveIn: 1_000_000_000n }) }));
    expect(r).toEqual({ action: "skip", rule: 4, reason: "trader-swap-too-big" });
  });

  it("rule 5: a follower with less than the copy size skips", () => {
    const r = decide(input({ follower: follower({ tokenInBalance: 499_999n }) }));
    expect(r).toEqual({ action: "skip", rule: 5, reason: "insufficient-balance" });
  });

  it("rule 6: size plus fee over the daily cap skips", () => {
    const r = decide(input({ follower: follower({ spentToday: 29_900_000n }) }));
    expect(r).toEqual({ action: "skip", rule: 6, reason: "daily-cap" });
  });

  it("rule 6: a copy sized in another token is counted at its QOR value", () => {
    const config = { ...defaultPolicyConfig, copySize: 25_000n }; // 0.025 fUSD, about 0.5 QOR
    const spent = defaultPolicyConfig.dailyCap - 500_000n - 1_500n; // room for one copy and its fee
    expect(decide(input({ config, follower: follower({ spentToday: spent }), copyValue: 500_000n })).action).toBe("copy");
    expect(decide(input({ config, follower: follower({ spentToday: spent + 1n }), copyValue: 500_000n }))).toEqual({
      action: "skip",
      rule: 6,
      reason: "daily-cap",
    });
  });

  it("rule 7: a zero quote skips", () => {
    const r = decide(input({ quote: quote({ amountOut: 0n }) }));
    expect(r).toEqual({ action: "skip", rule: 7, reason: "zero-output" });
  });

  it("rule 7: impact of exactly 2% skips, the doc allows only below it", () => {
    const r = decide(input({ quote: quote({ impactBps: 200 }) }));
    expect(r).toEqual({ action: "skip", rule: 7, reason: "impact-too-high" });
  });

  it("rule 8: the happy path copies with minOut = quote minus 1%, rounded down", () => {
    const r = copyOf(input({}));
    expect(r).toEqual({ action: "copy", amountIn: 500_000n, minOut: 2_653_200n });
  });

  it("rule 8 rounds down: 268 uqor of output with 1% tolerance gives 266", () => {
    const r = copyOf(input({ quote: quote({ amountOut: 268n }) }));
    expect(r.action === "copy" && r.minOut).toBe(266n);
  });

  it("a swap tripping rules 2, 3, 4, 5, 6 and 7 reports rule 2, the first in order", () => {
    const r = decide(
      input({
        swap: { ...swapByHash("C9B3392A7EA75BC873194DCD5AC62C449C7021CEF87731F9A2A47DB0C98500EF"), poolId: 1 },
        follower: follower({ lastCopyAtSeconds: 999_999, tokenInBalance: 0n, spentToday: 30_000_000n }),
        quote: quote({ impactBps: 999, poolReserveIn: 0n }),
      }),
    );
    expect(r).toEqual({ action: "skip", rule: 2, reason: "pool-not-allowed" });
  });
});

describe("policy on real fixture swaps", () => {
  it("the huge pool 4 swap of trader 3 hits rule 4 with a realistic reserve", () => {
    // Real swap: 587.4 QOR into pool 4 (fBTC / QOR), over 1% of a 1,000 QOR reserve.
    const r = decide(
      input({
        swap: swapByHash("1D8BE71812C26099187509095E2A1729780F634070F4BB6512D9BD5F41B55F9D"),
        follower: follower({ trader: TRADER_3, tokenInBalance: 10_000_000n }),
        quote: quote({ poolReserveIn: 1_000_000_000n, amountOut: 5_000n }),
      }),
    );
    expect(r).toEqual({ action: "skip", rule: 4, reason: "trader-swap-too-big" });
  });

  it("the huge pool 2 swap of trader 1 hits rule 4 too", () => {
    const r = decide(
      input({
        swap: swapByHash("F18D987288101C4E18D6953013383E1FE2F87597A0942017593E1219E576A916"),
        follower: follower({ trader: TRADER_1 }),
        quote: quote({ poolReserveIn: 1_000_000_000n }),
      }),
    );
    expect(r).toEqual({ action: "skip", rule: 4, reason: "trader-swap-too-big" });
  });

  it("the huge pool 6 swap of trader 2 hits rule 4 as well", () => {
    const r = decide(
      input({
        swap: swapByHash("23FC45F1367B43DB710A654788B40B98C2562E9A9700DDFFCE1A2E07A38FD809"),
        follower: follower({ trader: TRADER_2 }),
        quote: quote({ poolReserveIn: 1_000_000_000n }),
      }),
    );
    expect(r).toEqual({ action: "skip", rule: 4, reason: "trader-swap-too-big" });
  });

  it("a modest real pool 2 swap of trader 3 copies", () => {
    // Real swap: 42.96 QOR into pool 2 (fUSD / QOR), under 1% of a large reserve.
    const r = copyOf(
      input({
        swap: swapByHash("C9B3392A7EA75BC873194DCD5AC62C449C7021CEF87731F9A2A47DB0C98500EF"),
        follower: follower({ trader: TRADER_3, tokenInBalance: 10_000_000n }),
        quote: quote({ amountOut: 2_680_000n }),
      }),
    );
    expect(r.amountIn).toBe(500_000n);
  });
});

describe("attack 3: a burst of 20 swaps in one minute", () => {
  it("yields at most one copy", () => {
    let state = follower({ trader: TRADER_1 });
    const swap = { ...swapByHash("F18D987288101C4E18D6953013383E1FE2F87597A0942017593E1219E576A916"), poolId: 2 };
    const q = quote({ poolReserveIn: 100_000_000_000n });
    let copies = 0;
    for (let i = 0; i < 20; i++) {
      const r = decide({ config: defaultPolicyConfig, follower: state, swap, quote: q, nowSeconds: 1_000_000 + i });
      if (r.action === "copy") {
        copies += 1;
        // The daemon records the copy in the state after a success: this is what rules out the burst.
        state = { ...state, lastCopyAtSeconds: 1_000_000 + i };
      }
    }
    expect(copies).toBe(1);
  });
});

describe("receiptNote", () => {
  it("matches the example of the doc", () => {
    expect(
      receiptNote({
        trader: "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
        poolId: 2,
        tokenIn: "QOR",
        amountIn: 500_000n,
        tokenOut: "fUSD",
        amountOut: 268n,
        txHash: "55EF8E91B4C0D2A7E1F3B5C6D7E8F90123456789ABCDEF0123456789ABCDEF01",
      }),
    ).toBe("qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:268|h:55EF8E91");
  });

  it("stays under 140 characters with the longest token names", () => {
    const note = receiptNote({
      trader: "qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft",
      poolId: 7,
      tokenIn: "QOR",
      amountIn: 999_999_999_999n,
      tokenOut: "Quantum Cat",
      amountOut: 12_345_678_901_234n,
      txHash: "1D8BE71812C26099187509095E2A1729780F634070F4BB6512D9BD5F41B55F9D",
    });
    expect(note).toMatch(/^qc1\|t:qor1sad98a\|p:7\|a:QOR:\d+:Quantum Cat:\d+\|h:1D8BE718$/);
    expect(note.length).toBeLessThanOrEqual(140);
    expect(note.length).toBeGreaterThan(0);
  });

  it("rejects a field with a quote, a backslash or unprintable characters", () => {
    const base = {
      trader: "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
      poolId: 2,
      tokenIn: "QOR",
      amountIn: 1n,
      tokenOut: "fUSD",
      amountOut: 1n,
      txHash: "55EF8E91",
    };
    expect(() => receiptNote({ ...base, tokenOut: 'fUSD"}' })).toThrow();
    expect(() => receiptNote({ ...base, txHash: "AB\\CD" })).toThrow();
    expect(() => receiptNote({ ...base, tokenIn: "QO\tR" })).toThrow();
  });

  it("reads back the trader prefix, the pool and the hash prefix", () => {
    const note = receiptNote({
      trader: "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
      poolId: 2,
      tokenIn: "QOR",
      amountIn: 500_000n,
      tokenOut: "fUSD",
      amountOut: 2_188n,
      txHash: "55EF8E91B4C0D2A7E1F3B5C6D7E8F90123456789ABCDEF0123456789ABCDEF01",
    });
    expect(parseReceiptNote(note)).toEqual({
      traderPrefix: "qor1q8xqrz",
      poolId: 2,
      tokenIn: "QOR",
      amountIn: 500_000n,
      tokenOut: "fUSD",
      amountOut: 2_188n,
      txHashPrefix: "55EF8E91",
    });
    expect(parseReceiptNote("qc1|not a receipt")).toBeNull();
    expect(parseReceiptNote("")).toBeNull();
  });
});

describe("lagBps", () => {
  it("is 100 when we pay 1% more per unit than the trader", () => {
    expect(lagBps(1_000_000n, 1_010_000n)).toBe(100);
  });

  it("is 0 for identical prices", () => {
    expect(lagBps(500_000n, 500_000n)).toBe(0);
  });

  it("is negative when we paid less than the trader", () => {
    expect(lagBps(1_000_000n, 990_000n)).toBe(-100);
  });
});
