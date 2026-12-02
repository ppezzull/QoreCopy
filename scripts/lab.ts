// The attack lab on the testnet: `house` plays the trader. Copies are paid by the wallet named in
// QORECOPY_LAB_COPIER, which must have allowed copying. The relayer submits them. The web app sets
// it to the signed-in wallet that starts the run: nobody's wallet pays for a run they did not start.
// Results go to evidence/lab.json, read by the attack page.
// Attack 1 spends 1 fUSD from the house on pool 3.
//   QORECOPY_LAB_COPIER=qor1... pnpm lab
import { unlinkSync, writeFileSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { swapsInTxs, type AmmSwap } from "../packages/core/src/index.ts";
import { loadConfig } from "../apps/daemon/src/config.ts";
import { balance, broadcast, loadAccount, net, quote, registerPqcKey, sequence, swapMsg, useNetwork, waitForTx } from "../apps/daemon/src/hand.ts";
import { runLab, type LabChain } from "../apps/daemon/src/lab.ts";
import { createRealHand } from "../apps/daemon/src/real-hand.ts";

process.on("exit", () => {
  try {
    unlinkSync("/tmp/qorecopy-lab.pid");
  } catch {
    // the page uses this file to know a run is still going
  }
});

const POOL = 2;
const STATUS_FILE = "/tmp/qorecopy-lab.status";

/** One line the lab page reads while the run is going. stdout is buffered when it goes to a file. */
const log = console.log.bind(console);
console.log = (...args: unknown[]) => {
  const line = args.map((part) => String(part)).join(" ");
  // runLab prints one line per finished attack. Keep that line where the page can read it.
  if (line.startsWith("attack-")) writeFileSync(STATUS_FILE, `lab: ${line.replace(/^attack-(\d+)/, "test $1").slice(0, 240)}\n`);
  log(...args);
};

function say(line: string): void {
  writeFileSync(STATUS_FILE, `${line}\n`);
  log(line);
}

const asked = process.argv[2];
let only: number | undefined;
if (asked !== undefined) {
  const n = Number(asked);
  if (!Number.isInteger(n) || n < 1 || n > 5) {
    say("lab: stopped: attack must be 1 to 5");
    process.exit(1);
  }
  only = n;
}

const config = await loadConfig();
useNetwork(config.network);
say(only === undefined ? "lab: started" : `lab: started test ${only}`);
const house = await loadAccount("house");
const copier = process.env.QORECOPY_LAB_COPIER ?? "";
if (!/^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(copier)) {
  say("lab: stopped: set QORECOPY_LAB_COPIER to the wallet that pays the copies (it must have allowed copying)");
  process.exit(1);
}
const hand = await createRealHand([], config.journal);
// A wallet that cannot pay or has not allowed copying would only fill the public cards with
// failures. Checked before anything runs, and nothing is written when it fails.
const needed = config.policy.copySize * BigInt(only === undefined ? 5 : 2);
if (!(await hand.allowed(copier))) {
  say("lab: stopped: the paying wallet has not allowed copying");
  process.exit(1);
}
if ((await balance(copier)) < needed) {
  say(`lab: stopped: the paying wallet needs at least ${Number(needed) / 1e6} QOR for this run`);
  process.exit(1);
}
const registered = await registerPqcKey(house);
if (registered) say(`lab: registered house key ${registered}`);
say(`lab: copier ${copier}`);

/** The swaps inside a transaction, in the shape `swapsInTxs` reads. Waits for the block. */
const swapsIn = async (txHash: string): Promise<AmmSwap[]> => {
  await waitForTx(txHash);
  const t = (await (await fetch(`${net.rest}/cosmos/tx/v1beta1/txs/${txHash}`)).json()).tx_response;
  return swapsInTxs([{ hash: t.txhash, height: t.height, tx_result: { events: t.events ?? [] } }]);
};

const chain: LabChain = {
  traderSwap: async ({ denomIn, amountIn, denomOut, memo, poolId }) => {
    const pool = poolId ?? POOL;
    const q = await quote(pool, denomIn, amountIn);
    const minOut = q.amountOut - q.amountOut / 100n; // 1% tolerance
    const hash = await broadcast(house, [swapMsg(house, pool, denomIn, amountIn, denomOut, minOut)], memo);
    const [swap] = await swapsIn(hash);
    if (!swap) throw new Error(`trader swap ${hash} has no amm_swap event`);
    return swap;
  },
  follower: async () => ({ sequence: (await sequence(copier)).sequence, balanceUqor: await balance(copier) }),
  swapsIn,
};

type SavedRun = { id: string; attack: number; outcome: string; txHashes: string[]; evidence: string; atSeconds: number; account?: string };
const file = new URL("../evidence/lab.json", import.meta.url);
const writeRuns = async (finished: SavedRun[]) => {
  // Each row names the wallet that paid. Another wallet's rows stay. A row with no wallet is dropped.
  const stamped = finished.map((r) => ({ ...r, account: copier }));
  let previous: SavedRun[] = [];
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as unknown;
    if (Array.isArray(raw)) previous = raw as SavedRun[];
  } catch {
    previous = [];
  }
  const ids = new Set(stamped.map((r) => r.id));
  const kept = previous.filter((r) => {
    if (!r?.account || r.account !== copier) return Boolean(r?.account);
    return only !== undefined && !ids.has(r.id);
  });
  const runs = [...kept, ...stamped].sort((a, b) => a.attack - b.attack || (a.account ?? "").localeCompare(b.account ?? ""));
  await mkdir(new URL("../evidence/", import.meta.url), { recursive: true });
  await writeFile(file, `${JSON.stringify(runs, null, 2)}\n`);
};

try {
  const runs = await runLab({
    trader: house.cosmos,
    copier,
    policy: config.policy,
    journal: config.journal,
    hand,
    chain,
    only,
    onAttack: (finished) => writeRuns(finished),
  });
  await writeRuns(runs);
  say(only === undefined ? `lab: finished, ${runs.filter((r) => r.outcome === "as-expected").length} of 5 passed` : `lab: finished test ${only}, ${runs[0]?.outcome === "as-expected" ? "passed" : "did not hold"}`);
  if (runs.some((r) => r.outcome !== "as-expected")) process.exitCode = 1;
} catch (e) {
  const raw = (e as Error).message ?? "";
  const message = /mnemonic|seed|phrase/i.test(raw) ? "A required account key is missing." : raw.replace(/[^\x20-\x7E]/g, "?").slice(0, 300);
  const n = only ?? 1;
  await writeRuns([{ id: `attack-${n}`, attack: n, outcome: "unexpected", txHashes: [], evidence: `Did not run: ${message}`, atSeconds: Math.floor(Date.now() / 1000) }]);
  say(`lab: stopped: ${message}`);
  process.exitCode = 1;
}
