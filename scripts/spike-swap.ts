// Spike step B: one swap on pool 2 signed hybrid by an account of ours, 0.5 QOR to fUSD,
// with the minimum output taken from the quote. Testnet, the account must be funded.
//   node --env-file=.env.local scripts/spike-swap.ts [follower-1] [500000]
import { balance, broadcast, loadAccount, quote, registerPqcKey, swapMsg, waitForTx } from "../apps/daemon/src/hand.ts";
import { FUSD, POOL } from "./spike-lib.ts";

const [name = "follower-1", amount = "500000"] = process.argv.slice(2);
const acc = await loadAccount(name);

const registered = await registerPqcKey(acc);
if (registered) {
  console.log(`ML-DSA-87 key registered for ${acc.cosmos}: ${registered} (code ${(await waitForTx(registered)).code})`);
}

const amountIn = BigInt(amount);
const q = await quote(POOL, "uqor", amountIn);
const minOut = q.amountOut - q.amountOut / 100n; // 1% tolerance
const before = { qor: await balance(acc.cosmos), fusd: await balance(acc.cosmos, FUSD) };
console.log(`quote: ${amountIn} uqor -> ${q.amountOut} fUSD base units, impact ${q.impactBps} bps, min out ${minOut}`);

const hash = await broadcast(acc, [swapMsg(acc, POOL, "uqor", amountIn, FUSD, minOut)]);
const tx = await waitForTx(hash);
const after = { qor: await balance(acc.cosmos), fusd: await balance(acc.cosmos, FUSD) };

const swap = tx.events.find((e) => e.type === "amm_swap")?.attributes;
const hybrid = tx.events.find((e) => e.type === "pqc_hybrid_verify")?.attributes;
const feeQor = before.qor - after.qor - (swap ? BigInt(swap.amount_in) : 0n);

console.log(`tx ${hash}  code ${tx.code}  height ${tx.height}  gas ${tx.gasUsed}`);
console.log(`amm_swap: ${swap ? `sender ${swap.sender === acc.cosmos ? "is ours" : "IS NOT OURS"}, ${swap.amount_in} uqor -> ${swap.amount_out} fUSD base units, fee ${swap.fee_bps} bps` : "MISSING"}`);
console.log(`hybrid: ${hybrid ? hybrid.status : "MISSING"}`);
console.log(`balances: QOR ${before.qor} -> ${after.qor}, fUSD ${before.fusd} -> ${after.fusd}; gas paid ${feeQor} uqor`);
