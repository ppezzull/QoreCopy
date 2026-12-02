// Sign-in with a wallet: the user signs a one-time message, the daemon checks the signature and
// hands out a session. No password, no key: the daemon only ever sees a public address and a signature.
// Sessions live in memory, so a restart signs everyone out; what they follow is on disk and stays.
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Checks that `signature` is `address` signing exactly `message`. Throws, or returns false, when it is not. */
export type VerifyLogin = (login: { address: string; message: string; signature: unknown }) => Promise<boolean>;

const CHALLENGE_SECONDS = 5 * 60;
const SESSION_SECONDS = 24 * 3600;
/** More sessions than this and the oldest go. Each one took a real signature from a chain account. */
const MAX_SESSIONS = 10_000;

export function createAuth(opts: { chainId: string; verify: VerifyLogin; nowSeconds?: () => number }) {
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  // A challenge is not stored: its id carries the message and an HMAC under this key. Asking for
  // challenges keeps nothing in memory, so a flood of them cannot push anyone's sign-in out.
  const key = randomBytes(32);
  const mac = (payload: string) => createHmac("sha256", key).update(payload).digest();
  // Messages that opened a session, until they expire: each one signs in once. Keyed by the message,
  // which carries a random nonce, not by the id: base64 has more than one spelling of the same bytes.
  const used = new Map<string, number>();
  const sessions = new Map<string, { address: string; expires: number }>();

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
      const ok = await opts.verify({ address, message: challenge.message, signature }).catch(() => false);
      // Checked again after the wait: two requests racing with one signature get one session.
      if (!ok || used.has(challenge.message)) return null;
      used.set(challenge.message, challenge.expires);
      const token = randomBytes(32).toString("hex");
      const expiresAtSeconds = now() + SESSION_SECONDS;
      sessions.set(token, { address, expires: expiresAtSeconds });
      while (sessions.size > MAX_SESSIONS) sessions.delete(sessions.keys().next().value!);
      return { token, expiresAtSeconds };
    },
    /** The address a token belongs to, or null. */
    who(token: string | undefined): string | null {
      const s = token ? sessions.get(token) : undefined;
      if (!s) return null;
      if (s.expires < now()) {
        sessions.delete(token!);
        return null;
      }
      return s.address;
    },
    close(token: string): void {
      sessions.delete(token);
    },
  };
}

export type Auth = ReturnType<typeof createAuth>;
