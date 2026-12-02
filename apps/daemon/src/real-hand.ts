// The hand as the daemon uses it: real chain reads, hybrid-signed transactions.
// Two kinds of payer. A mirror account: the daemon holds its key and signs for it. A wallet user:
// the daemon holds no key of theirs; the relayer sends the swap under the user's on-chain permission.
import type { EncodeObject, UnifiedAccount } from "@qorechain/sdk";
import type { Hand, Payer } from "./brain.ts";
import { delegatedSwapMsg, maySwapFor } from "./delegate.ts";
import {
  MAX_FEE_UQOR,
  balance,
  broadcast,
  loadAccount,
  net,
  poolReserves,
  quote,
  receiptMsg,
  registerPqcKey,
  swapMsg,
  waitForTx,
} from "./hand.ts";

/** The swap a copy sends. The memo on that transaction is the receipt note, unchanged. */
type CopyOrder = { poolId: number; denomIn: string; copyAmountIn: bigint; denomOut: string; minOut: bigint };

/** A wallet copy: the relayer executes the user's swap. The memo is the receipt note. */
export function walletCopy(relayer: string, payer: string, s: CopyOrder, note: string, journal: `0x${string}` | null): { messages: EncodeObject[]; memo: string } {
  const swap = swapMsg({ cosmos: payer }, s.poolId, s.denomIn, s.copyAmountIn, s.denomOut, s.minOut);
  const messages: EncodeObject[] = [delegatedSwapMsg(relayer, swap)];
  if (journal) messages.push(receiptMsg({ cosmos: relayer }, journal, note));
  return { messages, memo: note };
}

/** A mirror copy: the daemon signs for the account it holds. The memo is the receipt note. */
export function mirrorCopy(payer: string, s: CopyOrder, note: string, journal: `0x${string}` | null): { messages: EncodeObject[]; memo: string } {
  const messages: EncodeObject[] = [swapMsg({ cosmos: payer }, s.poolId, s.denomIn, s.copyAmountIn, s.denomOut, s.minOut)];
  if (journal) messages.push(receiptMsg({ cosmos: payer }, journal, note));
  return { messages, memo: note };
}

export type RealHand = Hand & {
  /** A mirror account's address on chain, qor1... */
  address(mirror: string): Promise<string>;
  /** The relayer's address, or null when the daemon has no relayer key: wallet users then cannot be served. */
  relayer(): Promise<string | null>;
  /** Registers each held account's ML-DSA-87 key once, so it can sign hybrid. */
  registerKeys(): Promise<string[]>;
};

export const RELAYER = "relayer";
/** A wallet user is named by its address; a mirror account by its name in the environment. */
const isWallet = (payer: Payer) => payer.startsWith("qor1");

export async function createRealHand(mirrors: string[], journal: string | null): Promise<RealHand> {
  const accounts = new Map<string, Promise<UnifiedAccount>>();
  const account = (id: string) => {
    if (!accounts.has(id)) accounts.set(id, loadAccount(id));
    return accounts.get(id)!;
  };
  const hasRelayer = Boolean(process.env.RELAYER_MNEMONIC);
  const journalAddress = journal as `0x${string}` | null;
  const send = async (id: string, messages: EncodeObject[]) => broadcast(await account(id), messages);
  const addressOf = async (payer: Payer) => (isWallet(payer) ? payer : (await account(payer)).cosmos);

  return {
    address: async (id) => (await account(id)).cosmos,
    relayer: async () => (hasRelayer ? (await account(RELAYER)).cosmos : null),
    quote,
    poolReserve: async (poolId, denom) => (await poolReserves(poolId))[denom] ?? 0n,
    balance: async (payer, denom) => balance(await addressOf(payer), denom),
    maxFeeUqor: () => MAX_FEE_UQOR,
    allowed: async (payer) => !isWallet(payer) || (hasRelayer && (await maySwapFor(net.rest, payer, (await account(RELAYER)).cosmos))),
    copy: async (payer, s, note) => {
      if (isWallet(payer)) {
        // The swap's sender is the user; the relayer wraps it, signs, pays the fee and writes the receipt.
        const relayer = await account(RELAYER);
        const built = walletCopy(relayer.cosmos, payer, s, note, journalAddress);
        return broadcast(relayer, built.messages, built.memo);
      }
      const acc = await account(payer);
      const built = mirrorCopy(acc.cosmos, s, note, journalAddress);
      return broadcast(acc, built.messages, built.memo);
    },
    swappedOut: async (txHash) => {
      const swap = (await waitForTx(txHash)).events.find((e) => e.type === "amm_swap");
      return swap ? BigInt(swap.attributes.amount_out) : null;
    },
    receipt: async (payer, note) => {
      const signer = isWallet(payer) ? RELAYER : payer;
      return send(signer, [receiptMsg(await account(signer), journalAddress!, note)]);
    },
    registerKeys: async () => {
      const hashes: string[] = [];
      for (const id of hasRelayer ? [...mirrors, RELAYER] : mirrors) {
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
