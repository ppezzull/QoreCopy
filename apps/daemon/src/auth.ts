// Sign-in with a wallet: the user signs a one-time message, the daemon checks the signature and
// hands out a session. No password, no key: the daemon only ever sees a public address and a signature.
// Sessions live in memory, so a restart signs everyone out; what they follow is on disk and stays.
import { randomBytes } from "node:crypto";

/** Checks that `signature` is `address` signing exactly `message`. Throws, or returns false, when it is not. */
export type VerifyLogin = (login: { address: string; message: string; signature: unknown }) => Promise<boolean>;

const CHALLENGE_SECONDS = 5 * 60;
const SESSION_SECONDS = 24 * 3600;
/** More open challenges than this and the oldest go: nobody can fill the memory by asking. */
const MAX_OPEN = 10_000;

export function createAuth(opts: { chainId: string; verify: VerifyLogin; nowSeconds?: () => number }) {
  const now = opts.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  // Keyed by a random id, not by address: asking for a challenge in someone's name does not cancel theirs.
  const challenges = new Map<string, { address: string; message: string; expires: number }>();
  const sessions = new Map<string, { address: string; expires: number }>();
  const trim = (m: Map<string, unknown>) => {
    while (m.size > MAX_OPEN) m.delete(m.keys().next().value!);
  };

  return {
    /**
     * The text the wallet shows and signs, good for five minutes, used once. It names the site, so a
     * user asked to sign it on any other page can see the request does not belong there.
     */
    challenge(address: string, site: string): { id: string; message: string } {
      const id = randomBytes(16).toString("hex");
      const message = `Sign in to QoreCopy at ${site}\nAddress: ${address}\nChain: ${opts.chainId}\nNonce: ${randomBytes(16).toString("hex")}\nIssued: ${new Date(now() * 1000).toISOString()}`;
      challenges.set(id, { address, message, expires: now() + CHALLENGE_SECONDS });
      trim(challenges);
      return { id, message };
    },
    /** A session token when the signature is good; null otherwise. The challenge is spent either way. */
    async open(id: string, address: string, signature: unknown): Promise<{ token: string; expiresAtSeconds: number } | null> {
      const challenge = challenges.get(id);
      challenges.delete(id);
      if (!challenge || challenge.address !== address || challenge.expires < now()) return null;
      const ok = await opts.verify({ address, message: challenge.message, signature }).catch(() => false);
      if (!ok) return null;
      const token = randomBytes(32).toString("hex");
      const expiresAtSeconds = now() + SESSION_SECONDS;
      sessions.set(token, { address, expires: expiresAtSeconds });
      trim(sessions);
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
