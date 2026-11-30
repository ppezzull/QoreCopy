// Check of the Mano without funds: build swap + receipt, sign hybrid, ask the node to simulate it.
// Prints public facts only. Nothing is broadcast and nothing lands on chain: simulation changes no state.
//   node --env-file=.env.local scripts/spike-dry-run.ts [both|swap|receipt]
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

// The node's own answer, with no funds: it shows whether the messages decode and route. Signature
// verification is skipped in simulation, so this proves nothing about the hybrid signature.
const which = process.argv[2] ?? "both";
const chosen = which === "swap" ? [messages[0]] : which === "receipt" ? [messages[1]] : messages;
const r = await fetch(`${net.rest}/cosmos/tx/v1beta1/simulate`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ tx_bytes: Buffer.from(signer.sign({ chainId: "qorechain-diana", accountNumber: 0n, sequence: 0n, messages: chosen, signBytesVersion, fee: { amount: [{ denom: "uqor", amount: "120000" }], gas: "800000" } }).txRawBytes).toString("base64") }),
});
console.log(`simulate ${which}: HTTP ${r.status} ${(await r.text()).replace(/[^\x20-\x7E]/g, "?").slice(0, 600)}`);
