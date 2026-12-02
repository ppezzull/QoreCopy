// Sign-in with a wallet: the user signs a one-time message, the daemon checks the signature and
// hands out a session. No password, no key: the daemon only ever sees a public address and a signature.
// Sessions are kept on disk as hashes of their tokens, so a restart or a redeploy signs nobody out.
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { chmod, mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Checks that `signature` is `address` signing exactly `message`. Throws, or returns false, when it is not. */
export type VerifyLogin = (login: { address: string; message: string; signature: unknown }) => Promise<boolean>;

const CHALLENGE_SECONDS = 5 * 60;
const SESSION_SECONDS = 24 * 3600;
/** More sessions than this and the oldest go. Each one took a real signature from a chain account. */
const MAX_SESSIONS = 10_000;

/** A session as it is kept on disk: the SHA-256 of its token, never the token itself. */
export interface SavedSession {
  hash: string;
  address: string;
  expires: number;
}

const hashOf = (token: string) => createHash("sha256").update(token).digest("hex");

export function createAuth(opts: {
  chainId: string;
  verify: VerifyLogin;
  nowSeconds?: () => number;
  /** Sessions from before a restart. Expired or malformed ones are dropped. */
  saved?: readonly SavedSession[];
  /** Keeps the sessions, after each sign-in, sign-out and expiry. Writes run one at a time; a failure is logged, the session still works. */
  save?: (sessions: SavedSession[]) => Promise<void>;
}) {
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  // A challenge is not stored: its id carries the message and an HMAC under this key. Asking for
  // challenges keeps nothing in memory, so a flood of them cannot push anyone's sign-in out.
  const key = randomBytes(32);
  const mac = (payload: string) => createHmac("sha256", key).update(payload).digest();
  // Messages that opened a session, until they expire: each one signs in once. Keyed by the message,
  // which carries a random nonce, not by the id: base64 has more than one spelling of the same bytes.
  const used = new Map<string, number>();
  // Keyed by the token's hash: the map and the file never hold a token that works.
  const sessions = new Map<string, { address: string; expires: number }>();
  for (const s of opts.saved ?? []) {
    if (typeof s?.hash === "string" && /^[0-9a-f]{64}$/.test(s.hash) && typeof s.address === "string" && typeof s.expires === "number" && s.expires >= now()) {
      sessions.set(s.hash, { address: s.address, expires: s.expires });
    }
  }
  let writing: Promise<void> = Promise.resolve();
  /** Writes what the sessions are when its turn comes: several changes close together end in one file. */
  const persist = () => {
    if (!opts.save) return;
    writing = writing
      .then(() => opts.save!([...sessions].filter(([, v]) => v.expires >= now()).map(([hash, v]) => ({ hash, ...v }))))
      .catch((e: Error) => console.error(`sessions were not saved: ${e.message}`));
  };

  /** The challenge an id stands for, when this daemon issued it; null otherwise. */
  const read = (id: string): { address: string; message: string; expires: number } | null => {
    const [payload, tag] = id.split(".");
    if (!payload || !tag) return null;
    const want = mac(payload);
    const got = Buffer.from(tag, "base64url");
    if (got.length !== want.length || !timingSafeEqual(got, want)) return null;
    try {
      const c = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { address?: unknown; message?: unknown; expires?: unknown };
      return typeof c.address === "string" && typeof c.message === "string" && typeof c.expires === "number"
        ? { address: c.address, message: c.message, expires: c.expires }
        : null;
    } catch {
      return null;
    }
  };

  return {
    /**
     * The text the wallet shows and signs, good for five minutes, used once. It names the site, so a
     * user asked to sign it on any other page can see the request does not belong there.
     */
    challenge(address: string, site: string): { id: string; message: string } {
      const message = `Sign in to QoreCopy at ${site}\nAddress: ${address}\nChain: ${opts.chainId}\nNonce: ${randomBytes(16).toString("hex")}\nIssued: ${new Date(now() * 1000).toISOString()}`;
      const payload = Buffer.from(JSON.stringify({ address, message, expires: now() + CHALLENGE_SECONDS })).toString("base64url");
      return { id: `${payload}.${mac(payload).toString("base64url")}`, message };
    },
    /** A session token when the signature is good; null otherwise. A challenge opens one session at most. */
    async open(id: string, address: string, signature: unknown): Promise<{ token: string; expiresAtSeconds: number } | null> {
      for (const [k, expires] of used) {
        if (expires >= now()) break; // oldest first: the rest are newer
        used.delete(k);
      }
      const challenge = read(id);
      if (!challenge || challenge.address !== address || challenge.expires < now() || used.has(challenge.message)) return null;
      // One attempt per challenge, good signature or not: a replayed challenge never makes the daemon ask the
      // chain again, and two requests racing with one signature get one session.
      used.set(challenge.message, challenge.expires);
      const ok = await opts.verify({ address, message: challenge.message, signature }).catch(() => false);
      if (!ok) return null;
      const token = randomBytes(32).toString("hex");
      const expiresAtSeconds = now() + SESSION_SECONDS;
      sessions.set(hashOf(token), { address, expires: expiresAtSeconds });
      while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
      persist();
      return { token, expiresAtSeconds };
    },
    /** The address a token belongs to, or null. */
    who(token: string | undefined): string | null {
      const hash = token ? hashOf(token) : undefined;
      const s = hash ? sessions.get(hash) : undefined;
      if (!s) return null;
      if (s.expires < now()) {
        sessions.delete(hash!);
        persist();
        return null;
      }
      return s.address;
    },
    close(token: string): void {
      if (sessions.delete(hashOf(token))) persist();
    },
    /** Resolves once every change so far is on disk (or failed and was logged). For tests and shutdown. */
    saved(): Promise<void> {
      return writing;
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;

/** The sessions file, or none when it does not exist yet. A damaged file signs everyone out, it does not stop the daemon. */
export async function readSessions(file: string): Promise<SavedSession[]> {
  try {
    const raw = JSON.parse(await readFile(file, "utf8")) as unknown;
    return Array.isArray(raw) ? (raw as SavedSession[]) : [];
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error(`sessions file ${file} unreadable: everyone signs in again`);
    return [];
  }
}

/** Written whole to a second file, then renamed over the first. Owner-only: hashes, but still sessions. */
export async function writeSessions(file: string, sessions: SavedSession[]): Promise<void> {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.tmp`, JSON.stringify(sessions), { mode: 0o600 });
  await chmod(`${file}.tmp`, 0o600);
  await rename(`${file}.tmp`, file);
}
