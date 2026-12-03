// The Mano: builds, signs (hybrid) and sends the replica transactions. Testnet only.
// Keys come from the environment (.env.local on the machine that runs the daemon) and are never logged.
import { StargateClient } from "@cosmjs/stargate";
import {
  type EncodeObject,
  EthNativeSigner,
  buildRegisterPqcKeyMsg,
  deriveUnifiedAccount,
  fetchPqcStatus,
  msg,
  signProofOfPossession,
  type UnifiedAccount,
} from "@qorechain/sdk";
import { encodeFunctionData, hexToBytes, parseAbi } from "viem";

/** Every copy waits in one shared queue: a chain read that hangs must fail, not stall everyone. */
const timeout = () => AbortSignal.timeout(10_000);

export { closeEvmWindowMsg, openEvmWindowMsg } from "@qorechain/sdk";
/** The network the hand talks to: testnet by default, the daemon sets it from its config. */
export const net = { chainId: "qorechain-diana", rest: "https://api-testnet.qore.host", rpc: "https://rpc-testnet.qore.host" };
export function useNetwork(n: typeof net): void {
  Object.assign(net, n);
}
/** uqor paid per gas unit. The chain's floor is 0.1. */
const GAS_PRICE = 0.15;
/** Gas allowed when simulation does not answer. */
export const GAS_FALLBACK = 800_000;
/** The highest gas limit a transaction is sent with. A copy with its journal receipt asked 1,664,530 (tx 54573080…). */
export const GAS_MAX = 2_000_000;
/** The most a transaction can ever cost: the highest gas limit times gas price, 0.3 QOR. The budget counts this. */
export const MAX_FEE_UQOR = BigInt(Math.ceil(GAS_MAX * GAS_PRICE));

export async function balance(address: string, denom = "uqor"): Promise<bigint> {
  const r = await fetch(`${net.rest}/cosmos/bank/v1beta1/balances/${address}`, { signal: timeout() });
  if (!r.ok) return 0n;
  const b = ((await r.json()).balances as { denom: string; amount: string }[]).find((x) => x.denom === denom);
  return BigInt(b?.amount ?? 0);
}

/** The account called `name` in the environment (HOUSE_MNEMONIC, FOLLOWER_1_MNEMONIC, ...). */
export async function loadAccount(name: string): Promise<UnifiedAccount> {
  const key = `${name.toUpperCase().replace(/-/g, "_")}_MNEMONIC`;
  if (!process.env[key]) throw new Error(`missing ${key} in the environment: run with --env-file=.env.local`);
  return deriveUnifiedAccount(process.env[key]!, 0);
}

/** account number and sequence over net.rest; zero for an account the chain has not seen yet. */
export async function sequence(address: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const r = await fetch(`${net.rest}/cosmos/auth/v1beta1/accounts/${address}`, { signal: timeout() });
  if (!r.ok) return { accountNumber: 0n, sequence: 0n };
  const a = (await r.json()).account;
  const base = a?.base_account ?? a ?? {};
  return { accountNumber: BigInt(base.account_number ?? 0), sequence: BigInt(base.sequence ?? 0) };
}

/**
 * Signs and broadcasts. Hybrid by default; `classical` only for the one-time ML-DSA-87 key registration.
 * Returns the transaction hash, or throws with the chain's reason.
 */
export async function broadcast(acc: UnifiedAccount, messages: EncodeObject[], memo = "", mode: "hybrid" | "classical" = "hybrid"): Promise<string> {
  const transport = await StargateClient.connect(net.rpc);
  try {
    const req = { chainId: net.chainId, ...(await sequence(acc.cosmos)), memo, messages };
    const signer = new EthNativeSigner(acc, { signMode: mode, rest: net.rest });
    // The network switches the hybrid sign-bytes form from v1 to v2 at its own upgrade height.
    const signBytesVersion = mode === "hybrid" ? await signer.resolveSignBytesVersion(net.chainId) : undefined;
    const fee = (gasLimit: number) => ({ amount: [{ denom: "uqor", amount: String(Math.ceil(gasLimit * GAS_PRICE)) }], gas: String(gasLimit) });
    let gasLimit = GAS_FALLBACK;
    try {
      const probe = signer.sign({ ...req, signBytesVersion, fee: fee(GAS_FALLBACK) });
      const sim = await fetch(`${net.rest}/cosmos/tx/v1beta1/simulate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ tx_bytes: Buffer.from(probe.txRawBytes).toString("base64") }),
        signal: timeout(),
      });
      const used = (await sim.json())?.gas_info?.gas_used;
      // Capped: a transaction that needs more runs out of gas instead of costing more than the budget counts.
      if (sim.ok && used) gasLimit = Math.min(Math.ceil(Number(used) * 1.3), GAS_MAX);
    } catch {
      // keep the fallback
    }
    let res: Awaited<ReturnType<typeof signer.signAndBroadcast>>;
    try {
      res = await signer.signAndBroadcast(transport, { ...req, fee: fee(gasLimit) });
    } catch (e) {
      // Refused before a block. The log can carry raw address bytes: keep it printable.
      const err = e as { code?: number; codespace?: string; log?: string };
      throw new Error(`refused, code ${err.code ?? "?"} (${err.codespace ?? "?"}): ${(err.log ?? String(e)).replace(/[^\x20-\x7E]/g, "?").slice(0, 400)}`);
    }
    if (res.code !== 0) throw new Error(`code ${res.code}: ${(res.rawLog ?? "").replace(/[^\x20-\x7E]/g, "?").slice(0, 400)}`);
    return res.transactionHash;
  } finally {
    transport.disconnect();
  }
}

export interface TxRecord {
  code: number;
  height: number;
  gasUsed: bigint;
  events: { type: string; attributes: Record<string, string> }[];
}

/** The chain's own record of a transaction: code, gas, events. Null until it is in a block. */
export async function txEvents(hash: string): Promise<TxRecord | null> {
  const r = await fetch(`${net.rest}/cosmos/tx/v1beta1/txs/${hash}`, { signal: timeout() });
  if (!r.ok) return null;
  const t = (await r.json()).tx_response;
  const events: { type: string; attributes: { key: string; value: string }[] }[] = t.events ?? [];
  return {
    code: t.code,
    height: Number(t.height),
    gasUsed: BigInt(t.gas_used ?? 0),
    events: events.map((e) => ({ type: e.type, attributes: Object.fromEntries(e.attributes.map((a) => [a.key, a.value])) })),
  };
}

/** Waits until the transaction is in a block and the net.rest index has it. */
export async function waitForTx(hash: string, timeoutMs = 60_000): Promise<TxRecord> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const tx = await txEvents(hash).catch(() => null); // a read that timed out is a retry, not a failed copy
    if (tx) return tx;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`transaction ${hash} not found after ${timeoutMs} ms`);
}

/** Registers the account's ML-DSA-87 key once. Returns the hash, or null when it was already registered. */
export async function registerPqcKey(acc: UnifiedAccount): Promise<string | null> {
  if ((await fetchPqcStatus({ rest: net.rest, address: acc.cosmos })).registered) return null;
  const proofOfPossession = signProofOfPossession({ chainId: net.chainId, account: acc.cosmos, keypair: acc.pqc });
  return broadcast(acc, [buildRegisterPqcKeyMsg(acc.cosmos, { pqcKeypair: acc.pqc, proofOfPossession })], "register ML-DSA-87 key", "classical");
}

/** A fixed-in swap on a native AMM pool, with a minimum output. */
export function swapMsg(acc: { cosmos: string }, poolId: number, denomIn: string, amountIn: bigint, denomOut: string, minOut: bigint): EncodeObject {
  return msg.amm.swapExactIn({
    sender: acc.cosmos,
    poolId: String(poolId),
    tokenIn: { denom: denomIn, amount: String(amountIn) },
    denomOut,
    minOut: String(minOut),
  });
}

const JOURNAL_ABI = parseAbi(["function record(string note) returns (bytes)", "function recordAndRevert(string note)"]);

/** A call to the journal contract from the account, executed inside this transaction. */
export function receiptMsg(acc: { cosmos: string }, journal: `0x${string}`, note: string, fn: "record" | "recordAndRevert" = "record"): EncodeObject {
  return {
    typeUrl: "/qorechain.crossvm.v1.MsgCrossVMCall",
    value: {
      sender: acc.cosmos,
      sourceVm: "cosmwasm", // ignored by the chain, kept for wire compatibility
      targetVm: "evm",
      targetContract: journal,
      payload: hexToBytes(encodeFunctionData({ abi: JOURNAL_ABI, functionName: fn, args: [note] })),
      funds: [],
      async: false,
      asyncGasLimit: "0",
      asyncMaxFactor: "0",
    },
  };
}

export interface Quote {
  amountOut: bigint;
  fee: bigint;
  impactBps: number;
}

export async function quote(poolId: number, denomIn: string, amountIn: bigint): Promise<Quote> {
  const q = new URLSearchParams({ pool_id: String(poolId), denom_in: denomIn, amount_in: String(amountIn) });
  const r = await fetch(`${net.rest}/qorechain/amm/v1/quote/exact_in?${q}`, { signal: timeout() });
  if (!r.ok) throw new Error(`quote failed: HTTP ${r.status} ${(await r.text()).slice(0, 200)}`);
  const j = await r.json();
  return { amountOut: BigInt(j.amount_out), fee: BigInt(j.fee), impactBps: j.impact_bps };
}

/** Reserves of a pool, by denom. */
export async function poolReserves(poolId: number): Promise<Record<string, bigint>> {
  const r = await fetch(`${net.rest}/qorechain/amm/v1/pools/${poolId}`, { signal: timeout() });
  if (!r.ok) throw new Error(`pool ${poolId} failed: HTTP ${r.status}`);
  // The chain wraps the pool as {"pool": {...}}; an unwrapped answer is accepted too.
  const j = await r.json();
  const p = j.pool ?? j;
  if (p.reserve_a === undefined || p.reserve_b === undefined) throw new Error(`pool ${poolId}: no reserves in the answer`);
  return { [p.token_a]: BigInt(p.reserve_a), [p.token_b]: BigInt(p.reserve_b) };
}
