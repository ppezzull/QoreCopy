// Offline check of the Mano: build swap + receipt, sign hybrid, print public facts only. Nothing is broadcast.
//   node --env-file=.env.local scripts/spike-dry-run.ts
import { createHash } from "node:crypto";
import { EthNativeSigner } from "@qorechain/sdk";
import { loadAccount, net, receiptMsg, swapMsg, balance } from "../apps/daemon/src/hand.ts";

const acc = await loadAccount("follower-1");
const messages = [
  swapMsg(acc, 2, "uqor", 500_000n, "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA", 2100n),
  receiptMsg(acc, "0x0000000000000000000000000000000000000001", "qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:2188|h:55EF8E91"),
];
console.log(messages.map((m) => m.typeUrl).join(" + "));
const signer = new EthNativeSigner(acc, { signMode: "hybrid", rest: net.rest });
const signBytesVersion = await signer.resolveSignBytesVersion("qorechain-diana");
console.log("sign bytes form", signBytesVersion);
const signed = signer.sign({
  chainId: "qorechain-diana", accountNumber: 0n, sequence: 0n, messages, signBytesVersion,
  fee: { amount: [{ denom: "uqor", amount: "120000" }], gas: "800000" },
});
console.log("signed bytes", signed.txRawBytes.length, "tx hash", createHash("sha256").update(signed.txRawBytes).digest("hex").toUpperCase().slice(0, 16));
console.log("balance", (await balance(acc.cosmos)).toString(), "uqor");
