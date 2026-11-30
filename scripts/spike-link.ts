// Spike step A: can a key linked to the follower with the `amm` permission make the follower's account swap?
// Testnet. follower-1 and relayer must be funded.
//   node --env-file=.env.local scripts/spike-link.ts link|show|try-swap
import { ed25519 } from "@noble/curves/ed25519";
import { fetchAuthenticators, linkAuthenticatorMsgs, signAuthenticatorLinkEd25519 } from "@qorechain/sdk";
import { broadcast, loadAccount, net, quote, registerPqcKey, swapMsg, waitForTx } from "../apps/daemon/src/hand.ts";
import { FUSD, POOL } from "./spike-lib.ts";

const [cmd = ""] = process.argv.slice(2);
const owner = await loadAccount("follower-1");
const relayer = await loadAccount("relayer");
if (!process.env.AGENT_ED25519_KEY) throw new Error("missing AGENT_ED25519_KEY: run scripts/accounts.ts");
const seed = Uint8Array.from(Buffer.from(process.env.AGENT_ED25519_KEY, "hex"));

const cmds: Record<string, () => Promise<void>> = {
  async link() {
    for (const [name, acc] of [["owner", owner], ["relayer", relayer]] as const) {
      const hash = await registerPqcKey(acc);
      if (hash) console.log(`${name}: ML-DSA-87 key registered, code ${(await waitForTx(hash)).code}`);
    }
    const proof = signAuthenticatorLinkEd25519({ chainId: net.chainId, account: owner.cosmos, privateKey: seed });
    const messages = linkAuthenticatorMsgs({
      owner: owner.cosmos,
      chainId: net.chainId,
      ...proof,
      permissions: ["amm"],
      expiryUnix: Math.floor(Date.now() / 1000) + 24 * 3600,
      label: "qorecopy spike",
    });
    const hash = await broadcast(owner, messages, "link amm key");
    console.log(`linked the agent key to ${owner.cosmos} with permission amm: ${hash} (code ${(await waitForTx(hash)).code})`);
  },
  async show() {
    const auths = await fetchAuthenticators({ rest: net.rest, address: owner.cosmos });
    for (const a of auths) {
      console.log(`${a.revoked ? "REVOKED" : "linked"}  ${a.scheme}  may: ${a.permissions.join(",")}  expires ${a.expiryUnix}`);
    }
    if (!auths.length) console.log("no linked key");
  },
  async "try-swap"() {
    // The attempt the documentation leaves open: the relayer signs a transaction whose swap
    // message has the follower as sender. Whatever the chain answers goes in the threat model.
    const q = await quote(POOL, "uqor", 500_000n);
    try {
      const hash = await broadcast(relayer, [swapMsg(owner, POOL, "uqor", 500_000n, FUSD, q.amountOut - q.amountOut / 100n)], "linked key swap attempt");
      const tx = await waitForTx(hash);
      console.log(`ACCEPTED: tx ${hash} code ${tx.code}; amm_swap present: ${tx.events.some((e) => e.type === "amm_swap")}`);
    } catch (e) {
      console.log(`REFUSED: ${(e as Error).message}`);
    }
  },
};

if (!cmds[cmd]) {
  console.log("commands: link, show, try-swap");
  process.exit(cmd ? 1 : 0);
}
cmds[cmd]().catch((e: Error) => {
  console.error(`error: ${e.message.replace(/[^\x20-\x7E]/g, "?").slice(0, 600)}`);
  process.exitCode = 1;
});
