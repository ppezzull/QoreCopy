// Spike step A2: can a relayer swap for a user who granted it that one message through authz?
// The user's funds stay in the user's account; the relayer signs (hybrid) and pays the fee.
// Testnet. relayer must be funded; `fund` moves a little from it to the stand-in user (follower-1).
//   node --env-file=.env.local scripts/spike-authz.ts fund|grant|show|try-swap|revoke
import { msg } from "@qorechain/sdk";
import { balance, broadcast, loadAccount, net, quote, registerPqcKey, swapMsg, waitForTx } from "../apps/daemon/src/hand.ts";
import { delegatedSwapMsg, grantMsg, grantsTo, revokeMsg } from "../apps/daemon/src/delegate.ts";
import { FUSD, POOL } from "./spike-lib.ts";

const [cmd = ""] = process.argv.slice(2);
const user = await loadAccount("follower-1");
const relayer = await loadAccount("relayer");
const report = async (what: string, hash: string) => {
  const tx = await waitForTx(hash);
  console.log(`${what}: ${hash} code ${tx.code}, gas ${tx.gasUsed}`);
  return tx;
};

const cmds: Record<string, () => Promise<void>> = {
  async fund() {
    const key = await registerPqcKey(relayer);
    if (key) await report("relayer ML-DSA-87 key registered", key);
    const send = msg.bank.send({ fromAddress: relayer.cosmos, toAddress: user.cosmos, amount: [{ denom: "uqor", amount: "5000000" }] });
    await report("relayer sent 5 QOR to the user", await broadcast(relayer, [send], "spike authz: fund the user"));
  },
  async grant() {
    const key = await registerPqcKey(user);
    if (key) await report("user ML-DSA-87 key registered", key);
    const grant = grantMsg(user.cosmos, relayer.cosmos, Math.floor(Date.now() / 1000) + 7 * 24 * 3600);
    await report("user granted the relayer the swap message", await broadcast(user, [grant], "spike authz: grant"));
  },
  async show() {
    for (const g of await grantsTo(net.rest, user.cosmos, relayer.cosmos)) console.log(`grant: ${g.msg} expires ${g.expiration ?? "never"}`);
    console.log(`user ${user.cosmos}: ${await balance(user.cosmos)} uqor, ${await balance(user.cosmos, FUSD)} fUSD`);
    console.log(`relayer ${relayer.cosmos}: ${await balance(relayer.cosmos)} uqor`);
  },
  async "try-swap"() {
    const before = { qor: await balance(user.cosmos), fusd: await balance(user.cosmos, FUSD), relayer: await balance(relayer.cosmos) };
    const q = await quote(POOL, "uqor", 500_000n);
    try {
      const inner = swapMsg(user, POOL, "uqor", 500_000n, FUSD, q.amountOut - q.amountOut / 100n);
      const tx = await report("relayer executed the user's swap", await broadcast(relayer, [delegatedSwapMsg(relayer.cosmos, inner)], "spike authz: delegated swap"));
      const after = { qor: await balance(user.cosmos), fusd: await balance(user.cosmos, FUSD), relayer: await balance(relayer.cosmos) };
      console.log(`ACCEPTED. amm_swap present: ${tx.events.some((e) => e.type === "amm_swap")}`);
      console.log(`user QOR ${before.qor} -> ${after.qor}, user fUSD ${before.fusd} -> ${after.fusd}, relayer QOR ${before.relayer} -> ${after.relayer}`);
    } catch (e) {
      console.log(`REFUSED: ${(e as Error).message}`);
    }
  },
  async revoke() {
    const revoke = revokeMsg(user.cosmos, relayer.cosmos);
    await report("user revoked the grant", await broadcast(user, [revoke], "spike authz: revoke"));
  },
};

if (!cmds[cmd]) {
  console.log("commands: fund, grant, show, try-swap, revoke");
  process.exit(cmd ? 1 : 0);
}
cmds[cmd]().catch((e: Error) => {
  console.error(`error: ${e.message.replace(/[^\x20-\x7E]/g, "?").slice(0, 600)}`);
  process.exitCode = 1;
});
