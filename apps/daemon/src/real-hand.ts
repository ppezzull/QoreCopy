// The hand as the daemon uses it: real chain reads, hybrid-signed transactions.
// Two kinds of payer. A mirror account: the daemon holds its key and signs for it. A wallet user:
// the daemon holds no key of theirs; the relayer sends the swap under the user's on-chain permission.
import { MAX_EVM_WINDOW_BLOCKS, MAX_EVM_WINDOW_TXS, fetchEvmWindow, type EncodeObject, type UnifiedAccount } from "@qorechain/sdk";
import type { Hand, Payer } from "./brain.ts";
import { delegatedSwapMsg, maySwapFor } from "./delegate.ts";
import {
  MAX_FEE_UQOR,
  balance,
  broadcast,
  closeEvmWindowMsg,
  loadAccount,
  net,
  openEvmWindowMsg,
  poolReserves,
  quote,
  receiptMsg,
  registerPqcKey,
  swapMsg,
  waitForTx,
} from "./hand.ts";

/** A window with less than this left is renewed before the copy, so a copy never meets an expired one. */
const WINDOW_LOW_BLOCKS = 600n;
const WINDOW_LOW_TXS = 10n;

/**
 * The journal call runs inside an EVM window the chain opens per account and limits in blocks and
 * transactions. Reads the account's window and opens a new one, at the chain's maximum, when it is
 * missing, nearly spent, or does not allow the journal. A live window is closed in the same transaction.
 * `force` skips the read: used after the chain refused a copy.
 */
export async function renewJournalWindow(acc: UnifiedAccount, journal: `0x${string}`, force = false): Promise<boolean> {
  const w = await fetchEvmWindow({ rest: net.rest, address: acc.cosmos });
  const allowed = w.allowedTargets.some((t) => t.toLowerCase() === journal.toLowerCase());
  if (!force && w.live && allowed && w.remainingBlocks > WINDOW_LOW_BLOCKS && w.remainingTxs > WINDOW_LOW_TXS) return false;
  const open = openEvmWindowMsg({
    sender: acc.cosmos,
    blocks: Number(MAX_EVM_WINDOW_BLOCKS),
    maxTxs: Number(MAX_EVM_WINDOW_TXS),
    maxValue: 3_000_000,
    allowedTargets: [journal],
  });
  await broadcast(acc, w.live ? [closeEvmWindowMsg(acc.cosmos), open] : [open]);
  return true;
}

/** A refusal the chain gave before a block, or a failed execution: the transaction was not applied, so sending again cannot double a copy. */
const isChainRefusal = (e: unknown) => /^(refused|code \d)/.test(e instanceof Error ? e.message : String(e));

/**
 * Sends a copy that carries the journal call. When the chain refuses it, renews the window once and
 * sends again; a second refusal fails the copy. The bare swap is never sent in its place: a copy
 * either carries its receipt or is recorded as failed.
 */
export async function withWindowRetry(send: () => Promise<string>, renew: () => Promise<unknown>): Promise<string> {
  try {
    return await send();
  } catch (e) {
    if (!isChainRefusal(e)) throw e;
    await renew();
    return send();
  }
}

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
      // A wallet copy: the swap's sender is the user; the relayer wraps it, signs, pays the fee and writes the receipt.
      const signer = await account(isWallet(payer) ? RELAYER : payer);
      const built = isWallet(payer) ? walletCopy(signer.cosmos, payer, s, note, journalAddress) : mirrorCopy(signer.cosmos, s, note, journalAddress);
      const send = () => broadcast(signer, built.messages, built.memo);
      if (!journalAddress) return send();
      await renewJournalWindow(signer, journalAddress);
      return withWindowRetry(send, () => renewJournalWindow(signer, journalAddress, true));
    },
    swappedOut: async (txHash) => {
      const swap = (await waitForTx(txHash)).events.find((e) => e.type === "amm_swap");
      return swap ? BigInt(swap.attributes.amount_out) : null;
    },
    receipt: async (payer, note) => {
      const signer = isWallet(payer) ? RELAYER : payer;
      const acc = await account(signer);
      await renewJournalWindow(acc, journalAddress!);
      return withWindowRetry(() => send(signer, [receiptMsg(acc, journalAddress!, note)]), () => renewJournalWindow(acc, journalAddress!, true));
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
