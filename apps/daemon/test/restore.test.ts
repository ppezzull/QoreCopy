import { describe, expect, it } from "vitest";
import { defaultPolicyConfig, receiptNote, type AmmSwap } from "@qorecopy/core";
import { createBrain, type Hand } from "../src/brain.ts";
import { applyChainCopies, execsFromResponse, rebuildSpend, restoredCopies, type ExecTx } from "../src/restore.ts";
import { mergeBlocked } from "../src/blocked.ts";
import { createState, spentToday } from "../src/state.ts";

const RELAYER = "qor1v32g7t4820x26vwrq7tdr97ll9v8en5cde9dak";
const PAYER = "qor1nysn99yq5v4edxa0uzc8w65mfpw676nqlaqllf";
const TRADER = "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k";
const FUSD = "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA";
const COST = 620_000n;
const RATES = { copySize: 500_000n, fee: 120_000n };
const WHEN = Math.floor(Date.parse("2026-12-02T01:22:33Z") / 1000);

const note = receiptNote({
  trader: TRADER,
  poolId: 2,
  tokenIn: "QOR",
  amountIn: 500_000n,
  tokenOut: "fUSD",
  amountOut: 575_852n,
  txHash: "A2C3FF2561468B3A046AF0594684A6B552B719EC6364F32DC3D76D76F1900000",
});

const exec = (over: Partial<ExecTx> = {}): ExecTx => ({
  hash: "C6BD1A04C78A2F8B6365CC0A7BD73D60D90A56D58F32536BBD2576CB2CF76F2D",
  height: 50n,
  timeSeconds: WHEN,
  code: 0,
  memo: note,
  feePayer: RELAYER,
  grantee: RELAYER,
  minOut: 569_837n,
  swap: { sender: PAYER, poolId: 2, denomIn: "uqor", denomOut: FUSD, amountIn: 500_000n, amountOut: 575_592n },
  ...over,
});

describe("restored copies", () => {
  const followers = [{ id: `${PAYER}:${TRADER}`, account: PAYER, trader: TRADER }];

  it("keeps a copy only when the relayer signed it and the memo is ours", () => {
    const rows = restoredCopies(
      [
        exec(),
        exec({ hash: "AA", feePayer: PAYER, memo: note }),
        exec({ hash: "BB", memo: "" }),
        exec({ hash: "CC", memo: "qc1|not a receipt" }),
        exec({ hash: "DD", code: 12 }),
      ],
      RELAYER,
      followers,
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      status: "copied",
      account: PAYER,
      trader: TRADER,
      followerId: `${PAYER}:${TRADER}`,
      traderTxHash: "A2C3FF25",
      poolId: 2,
      copyAmountIn: 500_000n,
      copyAmountOut: 575_592n,
      minOut: 569_837n,
      txHash: "C6BD1A04C78A2F8B6365CC0A7BD73D60D90A56D58F32536BBD2576CB2CF76F2D",
      receiptNote: note,
    });
  });

  it("reads the signer and the memo from a txs-by-query answer", () => {
    const [tx] = execsFromResponse({
      tx_responses: [
        {
          txhash: "c6bd1a04c78a2f8b6365cc0a7bd73d60d90a56d58f32536bbd2576cb2cf76f2d",
          height: "11119112",
          code: 0,
          timestamp: "2026-12-02T01:22:33Z",
          events: [
            { type: "tx", attributes: [{ key: "fee_payer", value: RELAYER }] },
            {
              type: "amm_swap",
              attributes: [
                { key: "pool_id", value: "2" },
                { key: "sender", value: PAYER },
                { key: "denom_in", value: "uqor" },
                { key: "denom_out", value: FUSD },
                { key: "amount_in", value: "500000" },
                { key: "amount_out", value: "575592" },
              ],
            },
          ],
        },
      ],
      txs: [
        {
          body: {
            memo: note,
            messages: [
              {
                "@type": "/cosmos.authz.v1beta1.MsgExec",
                grantee: RELAYER,
                msgs: [{ "@type": "/qorechain.amm.v1.MsgSwapExactIn", sender: PAYER, min_out: "569837" }],
              },
            ],
          },
        },
      ],
    });
    expect(tx).toMatchObject({ feePayer: RELAYER, grantee: RELAYER, memo: note, code: 0, timeSeconds: WHEN, minOut: 569_837n });
    expect(tx.swap).toMatchObject({ sender: PAYER, poolId: 2, amountIn: 500_000n, amountOut: 575_592n });
  });

  it("rebuilds today's spend and the last copy time, and does not copy the old swap again", async () => {
    const state = createState([], [{ mirror: null, account: PAYER, trader: TRADER, level: "B" }], 100n);
    const older = exec({ hash: "11", timeSeconds: WHEN - 86_400, height: 10n });
    const newer = exec({ hash: "22", timeSeconds: WHEN + 30, height: 40n });
    applyChainCopies(state, restoredCopies([older, newer, exec()], RELAYER, state.followers), RATES, WHEN + 30);
    expect(state.followers[0].sinceHeight).toBe(100n);
    expect(state.followers[0].lastCopyAtSeconds).toBe(WHEN + 30);
    expect(state.followers[0].copies).toBe(3);
    expect(spentToday(state, PAYER, Math.floor((WHEN + 30) / 86_400))).toBe(COST * 2n);
    expect(state.copies[0].txHash).toBe("22");

    const sent: unknown[] = [];
    const hand: Hand = {
      quote: async () => ({ amountOut: 1n, impactBps: 1 }),
      poolReserve: async () => 1n,
      balance: async () => 1n,
      maxFeeUqor: () => 120_000n,
      allowed: async () => true,
      copy: async () => {
        sent.push(1);
        return "NEW";
      },
      swappedOut: async () => 1n,
      receipt: async () => "STOP",
    };
    const brain = createBrain({ state, policy: defaultPolicyConfig, journal: null, hand, nowSeconds: () => WHEN + 40 });
    const again: AmmSwap = {
      txHash: "A2C3FF2561468B3A046AF0594684A6B552B719EC6364F32DC3D76D76F1900000",
      height: 100n,
      msgIndex: 0,
      poolId: 2,
      sender: TRADER,
      denomIn: "uqor",
      denomOut: FUSD,
      amountIn: 1_000_000n,
      amountOut: 1n,
      feeBps: 30,
    };
    brain.onSwap(again);
    await brain.idle();
    expect(sent).toHaveLength(0);
    expect(state.copies.filter((c) => c.txHash === "NEW")).toHaveLength(0);
    expect(spentToday(state, PAYER, Math.floor((WHEN + 30) / 86_400))).toBe(COST * 2n);
  });

  it("counts each copy at the size it really spent, so a restart gives a bigger plan no fresh budget", () => {
    const state = createState([], [{ mirror: null, account: PAYER, trader: TRADER, level: "B", copySize: "10000000", dailyCap: "20000000" }], 100n);
    const big = exec({ hash: "33", timeSeconds: WHEN });
    big.swap = { ...big.swap!, amountIn: 10_000_000n };
    applyChainCopies(state, restoredCopies([big], RELAYER, state.followers), RATES, WHEN + 30);
    // 10 QOR plus the fee allowance, not the 0.62 QOR of a default copy: a second 10 QOR copy no longer fits under 20.
    expect(state.followers[0].spentTodayUqor).toBe(10_120_000n);
    expect(spentToday(state, PAYER, Math.floor((WHEN + 30) / 86_400))).toBe(10_120_000n);
  });

  it("counts today's failed copies from blocked.jsonl too, once, and never skips", () => {
    const state = createState([], [{ mirror: null, account: PAYER, trader: TRADER, level: "B" }], 100n);
    const f = state.followers[0];
    applyChainCopies(state, restoredCopies([exec({ hash: "44", timeSeconds: WHEN })], RELAYER, state.followers), RATES, WHEN + 30);
    const row = (status: "failed" | "skipped", hash: string) => ({
      id: 0, followerId: f.id, account: PAYER, trader: TRADER, traderTxHash: hash, poolId: 2, denomIn: "uqor", denomOut: FUSD,
      amountIn: 1_000_000n, amountOut: 1n, copyAmountIn: status === "failed" ? 500_000n : null, minOut: null, copyAmountOut: null,
      lagBps: null, status, rule: null, reason: null, txHash: null, receiptNote: null, atSeconds: WHEN + 10,
    });
    mergeBlocked(state, [row("failed", "F1"), row("skipped", "S1")]);
    rebuildSpend(state, RATES, WHEN + 30);
    rebuildSpend(state, RATES, WHEN + 30); // called twice: still counted once
    expect(f.spentTodayUqor).toBe(COST * 2n);
    expect(spentToday(state, PAYER, Math.floor((WHEN + 30) / 86_400))).toBe(COST * 2n);
  });
});
