import { describe, expect, it } from "vitest";
import { receiptNote } from "@qorecopy/core";
import { mirrorCopy, walletCopy, withWindowRetry } from "../src/real-hand.ts";

const RELAYER = "qor1v32g7t4820x26vwrq7tdr97ll9v8en5cde9dak";
const PAYER = "qor1nysn99yq5v4edxa0uzc8w65mfpw676nqlaqllf";
const note = receiptNote({
  trader: "qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k",
  poolId: 2,
  tokenIn: "QOR",
  amountIn: 500_000n,
  tokenOut: "fUSD",
  amountOut: 2_188n,
  txHash: "55EF8E91B4C0D2A7E1F3B5C6D7E8F90123456789ABCDEF0123456789ABCDEF01",
});
const order = { poolId: 2, denomIn: "uqor", copyAmountIn: 500_000n, denomOut: "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA", minOut: 2_167n };

describe("copy memo", () => {
  it("puts the receipt note on the wallet copy, and keeps it when a journal call is added", () => {
    const bare = walletCopy(RELAYER, PAYER, order, note, null);
    expect(bare.memo).toBe(note);
    expect(bare.messages).toHaveLength(1);
    expect(bare.messages[0].typeUrl).toBe("/cosmos.authz.v1beta1.MsgExec");

    const withJournal = walletCopy(RELAYER, PAYER, order, note, "0x1111111111111111111111111111111111111111");
    expect(withJournal.memo).toBe(note);
    expect(withJournal.messages).toHaveLength(2);
  });

  it("puts the same note on a mirror copy", () => {
    const built = mirrorCopy(PAYER, order, note, null);
    expect(built.memo).toBe(note);
    expect(built.messages[0].typeUrl).toBe("/qorechain.amm.v1.MsgSwapExactIn");
  });
});

describe("the journal window", () => {
  const refusal = new Error("refused, code 5 (sdk): no open EVM authorisation window");

  it("sends once when the chain accepts the copy", async () => {
    let renewed = 0;
    const hash = await withWindowRetry(async () => "H1", async () => void renewed++);
    expect(hash).toBe("H1");
    expect(renewed).toBe(0);
  });

  it("renews the window once and sends again when the chain refuses the copy", async () => {
    let renewed = 0;
    let sent = 0;
    const hash = await withWindowRetry(
      async () => {
        if (sent++ === 0) throw refusal;
        return "H1";
      },
      async () => void renewed++,
    );
    expect(hash).toBe("H1");
    expect(renewed).toBe(1);
    expect(sent).toBe(2);
  });

  it("fails the copy when a renewed window is still refused: no receipt-less copy goes out", async () => {
    let sent = 0;
    await expect(
      withWindowRetry(async () => {
        sent++;
        throw refusal;
      }, async () => {}),
    ).rejects.toThrow("window");
    expect(sent).toBe(2);
  });

  it("does not resend after an error that is not a chain refusal", async () => {
    let sent = 0;
    await expect(
      withWindowRetry(async () => {
        sent++;
        throw new Error("connect ECONNRESET");
      }, async () => {}),
    ).rejects.toThrow("ECONNRESET");
    expect(sent).toBe(1);
  });
});
