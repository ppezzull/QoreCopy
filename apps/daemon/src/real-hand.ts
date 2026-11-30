// The hand as the daemon uses it: real chain reads, hybrid-signed transactions, the keys of the mirror accounts.
import type { EncodeObject, UnifiedAccount } from "@qorechain/sdk";
import type { Hand } from "./brain.ts";
import {
  MAX_FEE_UQOR,
  balance,
  broadcast,
  loadAccount,
  poolReserves,
  quote,
  receiptMsg,
  registerPqcKey,
  swapMsg,
  waitForTx,
} from "./hand.ts";

export type RealHand = Hand & {
  /** The follower's account on chain, qor1... */
  address(followerId: string): Promise<string>;
  /** Registers each mirror account's ML-DSA-87 key once, so it can sign hybrid. */
  registerKeys(): Promise<string[]>;
};

export async function createRealHand(followerIds: string[], journal: string | null): Promise<RealHand> {
  const accounts = new Map<string, Promise<UnifiedAccount>>();
  const account = (id: string) => {
    if (!accounts.has(id)) accounts.set(id, loadAccount(id));
    return accounts.get(id)!;
  };
  const journalAddress = journal as `0x${string}` | null;
  const send = async (id: string, messages: EncodeObject[]) => broadcast(await account(id), messages);

  return {
    address: async (id) => (await account(id)).cosmos,
    quote,
    poolReserve: async (poolId, denom) => (await poolReserves(poolId))[denom] ?? 0n,
    balance: async (id, denom) => balance((await account(id)).cosmos, denom),
    maxFeeUqor: () => MAX_FEE_UQOR,
    copy: async (id, s, note) => {
      const acc = await account(id);
      const messages: EncodeObject[] = [swapMsg(acc, s.poolId, s.denomIn, s.copyAmountIn, s.denomOut, s.minOut)];
      // shortcut: without a journal the copy is a bare swap, upgrade once the journal is deployed
      if (journalAddress) messages.push(receiptMsg(acc, journalAddress, note));
      return send(id, messages);
    },
    swappedOut: async (txHash) => {
      const swap = (await waitForTx(txHash)).events.find((e) => e.type === "amm_swap");
      return swap ? BigInt(swap.attributes.amount_out) : null;
    },
    receipt: async (id, note) => send(id, [receiptMsg(await account(id), journalAddress!, note)]),
    registerKeys: async () => {
      const hashes: string[] = [];
      for (const id of followerIds) {
        try {
          const hash = await registerPqcKey(await account(id));
          if (hash) hashes.push(`${id}: ${hash}`);
        } catch (e) {
          // An account with no funds yet cannot register: the daemon still indexes and watches.
          console.error(`${id}: ML-DSA-87 key not registered, ${e instanceof Error ? e.message : String(e)}`);
        }
      }
      return hashes;
    },
  };
}
