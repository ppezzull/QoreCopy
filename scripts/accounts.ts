// Creates the throwaway testnet accounts and writes their secrets to .env.local (mode 0600).
// Never prints key material: only names and addresses. Existing secrets are kept.
//   node --env-file-if-exists=.env.local scripts/accounts.ts
import { generateKeyPairSync } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { deriveUnifiedAccount, generateMnemonic } from "@qorechain/sdk";

const ENV = ".env.local";
const ACCOUNTS = ["house", "follower-1", "follower-2", "follower-3", "relayer"];

const existing: Record<string, string> = existsSync(ENV)
  ? Object.fromEntries(
      readFileSync(ENV, "utf8")
        .split("\n")
        .filter((l) => /^[A-Z0-9_]+=/.test(l))
        .map((l) => [l.slice(0, l.indexOf("=")), l]),
    )
  : {};

const lines = ["# QoreCopy testnet accounts (qorechain-diana). Never fund on mainnet. Never commit."];
const env = (name: string, make: () => string): string => {
  const key = name.toUpperCase().replace("-", "_");
  const line = existing[key] ?? `${key}="${make()}"`;
  lines.push(line);
  return line.slice(line.indexOf("=") + 1).replace(/^"(.*)"$/, "$1");
};

for (const name of ACCOUNTS) {
  const acc = await deriveUnifiedAccount(env(`${name}_mnemonic`, () => generateMnemonic(256)), 0);
  console.log(`${name.padEnd(11)} qor ${acc.cosmos}   evm ${acc.evm}`);
}

// The agent key (ed25519 seed, hex) acts for a follower through a linked authenticator: level A only.
env("agent_ed25519_key", () => Buffer.from(generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }).d!, "base64url").toString("hex"));
console.log("agent       ed25519 key saved");

writeFileSync(ENV, lines.join("\n") + "\n", { mode: 0o600 });
chmodSync(ENV, 0o600);
console.log(`\nsaved to ${ENV}`);
