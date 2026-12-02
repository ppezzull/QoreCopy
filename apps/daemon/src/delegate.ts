// Delegation: a user grants the relayer one message, the AMM swap, through authz. The relayer then
// executes swaps whose sender is the user. The user's funds never leave the user's account, the
// relayer cannot send them anywhere, and the user revokes the grant from the wallet at any time.
import { type EncodeObject, msg, qorechainRegistry } from "@qorechain/sdk";

export const SWAP_TYPE_URL = "/qorechain.amm.v1.MsgSwapExactIn";

/** The relayer's wrapper around a swap message whose sender is the user. */
export function delegatedSwapMsg(relayer: string, swap: EncodeObject): EncodeObject {
  return msg.authz.exec({ grantee: relayer, msgs: [qorechainRegistry().encodeAsAny(swap)] });
}

/** `GenericAuthorization{msg}` as an Any: one string field, so the bytes are tag 0x0a, length, text. */
export function genericAuthorization(msgTypeUrl: string): { typeUrl: string; value: Uint8Array } {
  const text = new TextEncoder().encode(msgTypeUrl);
  if (text.length > 127) throw new Error("message type too long for a one-byte length");
  return { typeUrl: "/cosmos.authz.v1beta1.GenericAuthorization", value: Uint8Array.from([0x0a, text.length, ...text]) };
}

/** What the user signs once in the wallet: the relayer may send the swap message for this account until `expiresAtSeconds`. */
export function grantMsg(user: string, relayer: string, expiresAtSeconds: number): EncodeObject {
  return msg.authz.grant({
    granter: user,
    grantee: relayer,
    grant: { authorization: genericAuthorization(SWAP_TYPE_URL), expiration: { seconds: BigInt(expiresAtSeconds), nanos: 0 } },
  });
}

/** Takes the permission back. */
export function revokeMsg(user: string, relayer: string): EncodeObject {
  return msg.authz.revoke({ granter: user, grantee: relayer, msgTypeUrl: SWAP_TYPE_URL });
}

/** A message as a wallet takes it from a page: type and protobuf bytes in base64. */
export function forWallet(m: EncodeObject): { typeUrl: string; value: string } {
  return { typeUrl: m.typeUrl, value: Buffer.from(qorechainRegistry().encode(m)).toString("base64") };
}

export interface GrantView {
  /** The message type the grant allows. */
  msg: string;
  /** ISO time, or null when the grant never expires. */
  expiration: string | null;
}

/** The grants `granter` gave `grantee`, as the chain holds them now. */
export async function grantsTo(rest: string, granter: string, grantee: string): Promise<GrantView[]> {
  const r = await fetch(`${rest}/cosmos/authz/v1beta1/grants?granter=${granter}&grantee=${grantee}`, { signal: AbortSignal.timeout(10_000) });
  if (!r.ok) return [];
  const grants = ((await r.json()).grants ?? []) as { authorization?: { msg?: string }; expiration?: string | null }[];
  return grants.map((g) => ({ msg: g.authorization?.msg ?? "", expiration: g.expiration ?? null }));
}

/** True when the user lets the relayer swap for it, and the grant has not expired. */
export async function maySwapFor(rest: string, user: string, relayer: string, nowMs = Date.now()): Promise<boolean> {
  return (await grantsTo(rest, user, relayer)).some((g) => g.msg === SWAP_TYPE_URL && (g.expiration === null || Date.parse(g.expiration) > nowMs));
}
