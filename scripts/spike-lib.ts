// Shared by the spike scripts. Public testnet facts, no secrets.
export const RECEIPTS = "qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8";
export const FUSD = "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA";
export const POOL = 2;

/** How many receipts the Native contract holds right now. */
export async function receiptsCount(rest: string): Promise<number> {
  const q = Buffer.from('{"count":{}}').toString("base64");
  const r = await fetch(`${rest}/cosmwasm/wasm/v1/contract/${RECEIPTS}/smart/${q}`);
  if (!r.ok) throw new Error(`receipts count failed: HTTP ${r.status}`);
  return (await r.json()).data.count;
}
