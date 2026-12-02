// Native AMM swap, as the chain reports it in the `amm_swap` event of a transaction.

export interface AmmSwap {
  /** Transaction hash, uppercase as returned by tx_search. */
  txHash: string;
  height: bigint;
  /** Position of the swap message inside the transaction. */
  msgIndex: number;
  poolId: number;
  sender: string;
  denomIn: string;
  denomOut: string;
  amountIn: bigint;
  amountOut: bigint;
  feeBps: number;
  /** Sent through authz (MsgExec): how every copy is sent, ours or another copier's. */
  viaAuthz?: boolean;
}

/** Shape of one entry of the `txs` array returned by CometBFT `tx_search`. */
export interface RpcTransaction {
  hash: string;
  height: string;
  tx_result: { events?: RpcEvent[] };
}

export interface RpcEvent {
  type: string;
  attributes: { key: string; value: string }[];
}

/** Parses one `amm_swap` event. Returns null for any other event or one with missing fields. */
export function parseAmmSwap(txHash: string, height: bigint, event: RpcEvent): AmmSwap | null {
  if (event.type !== "amm_swap") return null;
  const a: Record<string, string> = {};
  for (const { key, value } of event.attributes) a[key] = value;

  const required = ["pool_id", "sender", "denom_in", "denom_out", "amount_in", "amount_out", "fee_bps", "msg_index"];
  if (required.some((k) => a[k] === undefined)) return null;

  return {
    txHash,
    height,
    msgIndex: Number(a.msg_index),
    poolId: Number(a.pool_id),
    sender: a.sender,
    denomIn: a.denom_in,
    denomOut: a.denom_out,
    amountIn: BigInt(a.amount_in),
    amountOut: BigInt(a.amount_out),
    feeBps: Number(a.fee_bps),
    ...(a.authz_msg_index !== undefined ? { viaAuthz: true } : {}),
  };
}

/** All swaps of a `tx_search` page, in chain order. */
export function swapsInTxs(txs: RpcTransaction[]): AmmSwap[] {
  const out: AmmSwap[] = [];
  for (const tx of txs) {
    const height = BigInt(tx.height);
    for (const event of tx.tx_result.events ?? []) {
      const swap = parseAmmSwap(tx.hash, height, event);
      if (swap) out.push(swap);
    }
  }
  return out;
}
