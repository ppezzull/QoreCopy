import { spawn, type ChildProcess } from "node:child_process";
import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import { sessionToken } from "@/lib/session";

// One lab at a time. The pid file survives a reload of this route, so a second click cannot start another run.
const PID_FILE = "/tmp/qorecopy-lab.pid";
const LOG_FILE = "/tmp/qorecopy-lab.log";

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

function statusLine(): string | null {
  try {
    const line = readFileSync("/tmp/qorecopy-lab.status", "utf8").trim().split("\n").at(-1) ?? "";
    if (!line || /mnemonic|seed|phrase/i.test(line)) return null;
    return line.slice(0, 240);
  } catch {
    return null;
  }
}

export async function GET() {
  return Response.json({ running: livePid() !== null, status: statusLine() });
}

export async function POST(req: Request) {
  if (!(await sessionToken())) return Response.json({ error: "sign-in" }, { status: 401 });
  if (livePid() !== null) return Response.json({ running: true }, { status: 409 });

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
  writeFileSync("/tmp/qorecopy-lab.status", only === undefined ? "lab: starting\n" : `lab: starting attack-${only}\n`);
  writeFileSync(LOG_FILE, "");
  child = spawn(process.execPath, only === undefined ? ["scripts/lab.ts"] : ["scripts/lab.ts", only], {
    cwd: root,
    stdio: ["inherit", "pipe", "pipe"],
    env: { ...process.env, ...keys },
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
  child.on("exit", () => {
    child = null;
    try {
      unlinkSync(PID_FILE);
    } catch {
      // already gone
    }
  });
  return Response.json({ running: true }, { status: 202 });
}
