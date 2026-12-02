// Starts the daemon with RELAYER_MNEMONIC and QORECOPY_TOKEN from the environment (Dokploy sets them).
// An optional env file fills either key only when the environment does not already have it. Nothing is printed.
import { readFileSync } from "node:fs";
import { spawn } from "node:child_process";

const file = process.env.QORECOPY_ENV_FILE || "/run/secrets/env.local";
const keep = new Set(["RELAYER_MNEMONIC", "QORECOPY_TOKEN"]);

try {
  const text = readFileSync(file, "utf8");
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!keep.has(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    if (!process.env[key]) process.env[key] = value;
  }
} catch (e) {
  if (e?.code !== "ENOENT") throw e;
}

if (!process.env.RELAYER_MNEMONIC) {
  console.error("RELAYER_MNEMONIC is missing. Set it in the environment.");
  process.exit(1);
}

const child = spawn(process.execPath, ["apps/daemon/src/main.ts"], { stdio: "inherit", env: process.env });
for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => child.kill(signal));
}
child.on("exit", (code, signal) => {
  process.exit(code ?? (signal ? 1 : 0));
});
