// Spike step C: the journal contract on the testnet, and the receipt in the same transaction as a swap.
// Testnet, follower-1 must be funded. The journal address is read from QORECOPY_JOURNAL.
//   node --env-file=.env.local scripts/spike-crossvm.ts window deploy|call
//   node --env-file=.env.local scripts/spike-crossvm.ts deploy
//   node --env-file=.env.local scripts/spike-crossvm.ts record
//   node --env-file=.env.local scripts/spike-crossvm.ts swap-receipt [recordAndRevert]
import { spawnSync } from "node:child_process";
import { createPublicClient, createWalletClient, defineChain, encodeFunctionData, http, parseAbi } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { broadcast, loadAccount, net, openEvmWindowMsg, quote, receiptMsg, swapMsg, waitForTx } from "../apps/daemon/src/hand.ts";
import { FUSD, POOL, RECEIPTS, receiptsCount } from "./spike-lib.ts";

const [cmd = "", ...args] = process.argv.slice(2);
const acc = await loadAccount(process.env.SPIKE_ACCOUNT ?? "follower-1"); // e.g. SPIKE_ACCOUNT=house reads HOUSE_MNEMONIC
const journal = (process.env.QORECOPY_JOURNAL ?? "") as `0x${string}`;
const AMOUNT = 500_000n;

const diana = defineChain({
  id: 9800,
  name: "QoreChain testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: ["https://evm-testnet.qore.host"] } },
});
const ABI = parseAbi(["function record(string note) returns (bytes)"]);
const wallet = () =>
  createWalletClient({ chain: diana, transport: http(), account: privateKeyToAccount(acc.privateKey as `0x${string}`) });
const publicClient = createPublicClient({ chain: diana, transport: http() });

async function swapAndReceipt(fn: "record" | "recordAndRevert") {
  if (!journal) throw new Error("set QORECOPY_JOURNAL to the deployed journal address");
  const q = await quote(POOL, "uqor", AMOUNT);
  const countBefore = await receiptsCount(net.rest);
  const note = `qc1|spike|${fn}`;
  let outcome: string;
  try {
    const hash = await broadcast(acc, [swapMsg(acc, POOL, "uqor", AMOUNT, FUSD, q.amountOut - q.amountOut / 100n), receiptMsg(acc, journal, note, fn)]);
    const tx = await waitForTx(hash);
    const types = tx.events.map((e) => e.type);
    const response = tx.events.find((e) => e.type === "crossvm_response")?.attributes;
    outcome = `tx ${hash} code ${tx.code} height ${tx.height} gas ${tx.gasUsed}\n  amm_swap ${types.includes("amm_swap")}  crossvm_request ${types.includes("crossvm_request")}  crossvm_response ${response?.status ?? "none"}`;
  } catch (e) {
    outcome = `REFUSED: ${(e as Error).message.slice(0, 600)}`;
  }
  const countAfter = await receiptsCount(net.rest);
  console.log(`${fn}:\n  ${outcome}\n  receipts ${countBefore} -> ${countAfter}`);
}

const cmds: Record<string, () => Promise<void>> = {
  async window() {
    // deploy: unscoped. call: only transactions to the journal.
    const msg = openEvmWindowMsg({
      sender: acc.cosmos,
      blocks: args[0] === "deploy" ? 600 : 1200,
      maxTxs: args[0] === "deploy" ? 2 : 40,
      maxValue: 3_000_000,
      allowedTargets: args[0] === "deploy" ? [] : [journal],
    });
    console.log(`window opened for ${args[0]}: ${await broadcast(acc, [msg])}`);
  },
  async deploy() {
    // The private key goes to the child process environment only: never printed, never on the command line.
    const r = spawnSync("forge", ["script", "script/QoreCopyJournal.s.sol", "--rpc-url", "qorechain_testnet", "--broadcast"], {
      cwd: "packages/contracts",
      env: { ...process.env, PRIVATE_KEY: acc.privateKey, RECEIPTS_CONTRACT: RECEIPTS },
      encoding: "utf8",
    });
    const out = `${r.stdout}${r.stderr}`.split(acc.privateKey.slice(2)).join("<redacted>");
    console.log(out.split("\n").filter((l) => /QoreCopyJournal|Deployed|error|Error|revert|refused|window/i.test(l)).join("\n") || out.slice(-1500));
  },
  async record() {
    const countBefore = await receiptsCount(net.rest);
    const hash = await wallet().sendTransaction({ to: journal, data: encodeFunctionData({ abi: ABI, functionName: "record", args: ["qc1|spike|record"] }), gas: 900_000n });
    const rcpt = await publicClient.waitForTransactionReceipt({ hash });
    console.log(`record: tx ${hash} status ${rcpt.status}; receipts ${countBefore} -> ${await receiptsCount(net.rest)}`);
  },
  "swap-receipt": () => swapAndReceipt(args[0] === "recordAndRevert" ? "recordAndRevert" : "record"),
};

if (!cmds[cmd]) {
  console.log("commands: window deploy|call, deploy, record, swap-receipt [recordAndRevert]");
  process.exit(cmd ? 1 : 0);
}
cmds[cmd]().catch((e: Error) => {
  console.error(`error: ${String(e.message).split(acc.privateKey.slice(2)).join("<redacted>").slice(0, 800)}`);
  process.exitCode = 1;
});