import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fromThisSite } from "@/lib/same-origin";
import { getMe } from "@/lib/session";

// One lab at a time. The pid file survives a reload of this route, so a second click cannot start another run.
const PID_FILE = "/tmp/qorecopy-lab.pid";
// Which test the running lab is: "1" to "5" for one card, "all" for the five. Only that card shows it is running.
const WHICH_FILE = "/tmp/qorecopy-lab.which";
// The wallet that started the run still on disk. The page shows that run's status only to this wallet.
const OWNER_FILE = "/tmp/qorecopy-lab.owner";

function whichRuns(): number | "all" | null {
  try {
    const raw = readFileSync(WHICH_FILE, "utf8").trim();
    if (raw === "all") return "all";
    const n = Number(raw);
    return Number.isInteger(n) && n >= 1 && n <= 5 ? n : null;
  } catch {
    return null;
  }
}
const LOG_FILE = "/tmp/qorecopy-lab.log";
// The house account pays every trader swap of a run. A few runs an hour are enough to show the lab,
// and the house keeps enough to show it again later.
const STARTS_FILE = "/tmp/qorecopy-lab.starts";
const MAX_STARTS_PER_HOUR = 10;

/** Run starts in the last hour, oldest first. */
function recentStarts(nowMs: number): number[] {
  try {
    const raw = JSON.parse(readFileSync(STARTS_FILE, "utf8")) as unknown;
    return Array.isArray(raw) ? raw.filter((t): t is number => typeof t === "number" && nowMs - t < 3_600_000) : [];
  } catch {
    return [];
  }
}

function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 4; i++) {
    if (existsSync(path.join(dir, "pnpm-workspace.yaml"))) return dir;
    dir = path.dirname(dir);
  }
  return path.resolve(process.cwd(), "../..");
}

/** The two account keys, from the environment first and from .env.local when that is how the machine is set up. Nothing is printed. */
function accountKeys(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of ["HOUSE_MNEMONIC", "RELAYER_MNEMONIC"]) {
    const value = process.env[key];
    if (value) out[key] = value;
  }
  if (out.HOUSE_MNEMONIC && out.RELAYER_MNEMONIC) return out;
  return { ...readAccountKeys(path.join(root, ".env.local")), ...out };
}

/** Pulls the two account keys the lab needs. A broken line in the file is skipped, and nothing is printed. */
function readAccountKeys(file: string): Record<string, string> {
  const want = new Set(["HOUSE_MNEMONIC", "RELAYER_MNEMONIC"]);
  const out: Record<string, string> = {};
  let text = "";
  try {
    text = readFileSync(file, "utf8");
  } catch {
    return out;
  }
  for (const line of text.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eq = trimmed.indexOf("=");
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    if (!want.has(key)) continue;
    let value = trimmed.slice(eq + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (value) out[key] = value;
  }
  return out;
}

function livePid(): number | null {
  try {
    const pid = Number(readFileSync(PID_FILE, "utf8"));
    if (!Number.isInteger(pid) || pid <= 0) return null;
    process.kill(pid, 0);
    return pid;
  } catch {
    return null;
  }
}

let child: ChildProcess | null = null;
// Set before the first await and cleared once the PID file is written: two clicks at once start one run.
let starting = false;

function statusLine(): string | null {
  try {
    const line = readFileSync("/tmp/qorecopy-lab.status", "utf8").trim().split("\n").at(-1) ?? "";
    if (!line || /mnemonic|seed|phrase/i.test(line)) return null;
    return line.slice(0, 240);
  } catch {
    return null;
  }
}

function labOwner(): string | null {
  try {
    const owner = readFileSync(OWNER_FILE, "utf8").trim();
    return /^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(owner) ? owner : null;
  } catch {
    return null;
  }
}

export async function GET() {
  const running = livePid() !== null;
  return Response.json({ running, which: running ? whichRuns() : null, status: statusLine(), account: labOwner() });
}

export async function POST(req: Request) {
  if (!fromThisSite(req.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  if (starting || livePid() !== null) return Response.json({ running: true }, { status: 409 });
  starting = true;
  try {
    return await start(req);
  } finally {
    starting = false;
  }
}

async function start(req: Request): Promise<Response> {
  // The daemon says who this is: a cookie that only looks like a session is not one.
  const me = await getMe();
  if (!me) return Response.json({ error: "sign-in" }, { status: 401 });
  // The copies that land are paid from the wallet that starts the run, never from anyone else's.
  if (!me.permission) return Response.json({ error: "Allow copying first: the copies that land are paid from your wallet." }, { status: 403 });
  const starts = recentStarts(Date.now());
  if (starts.length >= MAX_STARTS_PER_HOUR) {
    return Response.json({ error: `The lab already ran ${MAX_STARTS_PER_HOUR} times in the last hour. Try again later.` }, { status: 429 });
  }

  // No body: all five. { attack: 1..5 }: that card only.
  let only: string | undefined;
  const raw = await req.text();
  if (raw.trim()) {
    let attack: unknown;
    try {
      attack = (JSON.parse(raw) as { attack?: unknown }).attack;
    } catch {
      return Response.json({ error: "attack must be 1 to 5" }, { status: 400 });
    }
    if (attack !== undefined) {
      if (typeof attack !== "number" || !Number.isInteger(attack) || attack < 1 || attack > 5) {
        return Response.json({ error: "attack must be 1 to 5" }, { status: 400 });
      }
      only = String(attack);
    }
  }

  const root = repoRoot();
  const keys = accountKeys(root);
  if (!keys.HOUSE_MNEMONIC || !keys.RELAYER_MNEMONIC) {
    return Response.json({ error: "Set HOUSE_MNEMONIC and RELAYER_MNEMONIC in the environment." }, { status: 400 });
  }
  mkdirSync(path.dirname(LOG_FILE), { recursive: true });
  writeFileSync("/tmp/qorecopy-lab.status", only === undefined ? "lab: starting\n" : `lab: starting test ${only}\n`);
  writeFileSync(LOG_FILE, "");
  child = spawn(process.execPath, only === undefined ? ["scripts/lab.ts"] : ["scripts/lab.ts", only], {
    cwd: root,
    stdio: ["inherit", "pipe", "pipe"],
    env: { ...process.env, ...keys, QORECOPY_LAB_COPIER: me.address },
  });
  const relay = (data: Buffer, error: boolean) => {
    appendFileSync(LOG_FILE, data);
    const text = data.toString();
    const line = text.startsWith("lab:") ? text : `lab: ${text}`;
    if (error) console.error(line);
    else console.log(line);
  };
  child.stdout?.on("data", (data: Buffer) => relay(data, false));
  child.stderr?.on("data", (data: Buffer) => relay(data, true));
  if (child.pid === undefined) return Response.json({ error: "the lab did not start" }, { status: 500 });
  writeFileSync(PID_FILE, String(child.pid));
  writeFileSync(WHICH_FILE, only ?? "all");
  writeFileSync(OWNER_FILE, me.address);
  writeFileSync(STARTS_FILE, JSON.stringify([...starts, Date.now()]));
  child.on("exit", () => {
    child = null;
    try {
      unlinkSync(PID_FILE);
      unlinkSync(WHICH_FILE);
    } catch {
      // already gone
    }
  });
  return Response.json({ running: true }, { status: 202 });
}
