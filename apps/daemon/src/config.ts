// The daemon's settings, all data: chain, endpoints, pools, traders, rules. No network checks in code.
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import type { PolicyConfig } from "@qorecopy/core";

export interface DaemonConfig {
  network: { chainId: string; rest: string; rpc: string };
  receiptsContract: string;
  /** Address of QoreCopyJournal (0x...), or null until it is deployed. */
  journal: string | null;
  policy: PolicyConfig;
  /** The mirror accounts, by their name in the environment. A new pair goes to the one with the fewest traders. */
  mirrors: string[];
  /** Followed on a first run, before anyone chooses: examples for the demo. Then the daemon's own follows file wins. */
  examples: { mirror: string; trader: string }[];
  api: { port: number };
  /** How many traders one account may follow at a time. Default 2. */
  tradersPerUser?: number;
}

/** JSON cannot hold big integers: money arrives as decimal strings. */
type FileConfig = Omit<DaemonConfig, "policy"> & {
  policy: Omit<PolicyConfig, "copySize" | "dailyCap"> & { copySize: string; dailyCap: string };
};

export const DEFAULT_CONFIG_PATH = fileURLToPath(new URL("../../../config/testnet.json", import.meta.url));

export async function loadConfig(path = process.env.QORECOPY_CONFIG ?? DEFAULT_CONFIG_PATH): Promise<DaemonConfig> {
  const f = JSON.parse(await readFile(path, "utf8")) as FileConfig;
  return {
    ...f,
    journal: f.journal ?? process.env.QORECOPY_JOURNAL ?? null,
    policy: { ...f.policy, copySize: BigInt(f.policy.copySize), dailyCap: BigInt(f.policy.dailyCap) },
  };
}
