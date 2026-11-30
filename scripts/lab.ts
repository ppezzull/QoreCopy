// The attack lab on the testnet: `house` plays the trader, `follower-1` copies it with the daemon's
// own brain and hand. Results go to evidence/lab.json, read by the daemon's /lab page.
// Testnet, both accounts must be funded (house also needs fUSD for attack 1).
//   node --env-file=.env.local scripts/lab.ts
import { mkdir, writeFile } from "node:fs/promises";
import { swapsInTxs, type AmmSwap } from "../packages/core/src/index.ts";
import { loadConfig } from "../apps/daemon/src/config.ts";
import { balance, broadcast, loadAccount, net, quote, registerPqcKey, sequence, swapMsg, useNetwork, waitForTx } from "../apps/daemon/src/hand.ts";
import { runLab, type LabChain } from "../apps/daemon/src/lab.ts";
import { createRealHand } from "../apps/daemon/src/real-hand.ts";

const POOL = 2;
const config = await loadConfig();
useNetwork(config.network);
const house = await loadAccount("house");
const mirror = await loadAccount("follower-1");
const hand = await createRealHand(["follower-1"], config.journal);

for (const acc of [house, mirror]) {
  const hash = await registerPqcKey(acc);
  if (hash) console.log(`ML-DSA-87 key registered for ${acc.cosmos}: ${hash} (code ${(await waitForTx(hash)).code})`);
}

/** The swaps inside a transaction, in the shape `swapsInTxs` reads. Waits for the block. */
const swapsIn = async (txHash: string): Promise<AmmSwap[]> => {
  await waitForTx(txHash);
  const t = (await (await fetch(`${net.rest}/cosmos/tx/v1beta1/txs/${txHash}`)).json()).tx_response;
  return swapsInTxs([{ hash: t.txhash, height: t.height, tx_result: { events: t.events ?? [] } }]);
};

const chain: LabChain = {
  traderSwap: async ({ denomIn, amountIn, denomOut, memo }) => {
    const q = await quote(POOL, denomIn, amountIn);
    const minOut = q.amountOut - q.amountOut / 100n; // 1% tolerance
    const hash = await broadcast(house, [swapMsg(house, POOL, denomIn, amountIn, denomOut, minOut)], memo);
    const [swap] = await swapsIn(hash);
    if (!swap) throw new Error(`trader swap ${hash} has no amm_swap event`);
    return swap;
  },
  follower: async () => ({ sequence: (await sequence(mirror.cosmos)).sequence, balanceUqor: await balance(mirror.cosmos) }),
  swapsIn,
};

const runs = await runLab({ trader: house.cosmos, policy: config.policy, journal: config.journal, hand, chain });
await mkdir(new URL("../evidence/", import.meta.url), { recursive: true });
await writeFile(new URL("../evidence/lab.json", import.meta.url), `${JSON.stringify(runs, null, 2)}\n`);
console.log(`written evidence/lab.json: ${runs.filter((r) => r.outcome === "as-expected").length} of 5 as expected`);
if (runs.some((r) => r.outcome !== "as-expected")) process.exitCode = 1;
