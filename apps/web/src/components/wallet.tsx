"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { short } from "@/lib/format";
import type { Me, WalletMessage } from "@/lib/types";

// The QoreX wallet, as a page sees it (docs.qorechain.io/qorex/dapp-integration). The page asks,
// the user approves in the wallet. No key and no secret ever reaches this code.
type QorexNative = {
  capabilities?: string[];
  enable(chainId: string): Promise<void>;
  getKey(chainId: string): Promise<{ bech32Address: string }>;
  signArbitrary(chainId: string, address: string, message: string): Promise<unknown>;
  signAndBroadcast(tx: { chainId: string; messages: WalletMessage[]; memo?: string }): Promise<{ txHash: string; code: number }>;
};
const qorex = (): QorexNative | undefined => (window as unknown as { qorex?: { native?: QorexNative } }).qorex?.native;

/** What went wrong, in words the user can act on. */
function explain(e: unknown, chainId: string): string {
  const err = e as { code?: number; message?: string };
  if (err?.code === 4001) return "You closed the request in QoreX. Nothing was signed.";
  const text = String(err?.message ?? e);
  if (/network|chain/i.test(text) && text.includes(chainId)) return `QoreX is on another network. Switch it to ${chainId} in QoreX (Developer mode), then try again.`;
  if (err?.code === 4100) return "QoreX refused: this account cannot sign yet. Send one transaction from QoreX first, then try again.";
  return text.replace(/^QoreX:\s*/, "").slice(0, 200) || "QoreX did not answer.";
}

const BUTTON = "inline-flex h-9 items-center whitespace-nowrap rounded-lg px-3.5 text-[13px] font-medium transition-colors disabled:opacity-50";
const QUIET = `${BUTTON} border border-edge hover:bg-raise`;

/** Header control: connect the wallet and sign in, or show who is signed in. */
export function WalletButton({ me, chainId, insecure = false }: { me: Me | null; chainId: string; insecure?: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const busy = useRef(false); // one sign-in at a time, even when two Follow presses ask for it
  async function signIn() {
    if (busy.current) return;
    busy.current = true;
    let ok = false;
    try {
      ok = (await attempt()) === true;
    } finally {
      busy.current = false;
      // A Follow waiting on this sign-in is dropped when it does not land.
      if (!ok) window.dispatchEvent(new Event("qorecopy:signin-failed"));
    }
  }

  // True only when the session is set; every other way out shows its error and returns nothing.
  async function attempt() {
    setError(null);
    const wallet = qorex();
    if (!wallet) return setError("QoreX is not installed in this browser. Get it at qorechain.io/qorex.");
    setPending(true);
    try {
      await wallet.enable(chainId);
      const address = (await wallet.getKey(chainId)).bech32Address;
      const json = { "content-type": "application/json" };
      const challenge = await fetch("/api/auth/challenge", { method: "POST", headers: json, body: JSON.stringify({ address }) });
      if (!challenge.ok) return setError("The daemon did not start a sign-in. Check that it is running.");
      const { id, message } = (await challenge.json()) as { id: string; message: string };
      const signature = await wallet.signArbitrary(chainId, address, message);
      const session = await fetch("/api/auth/session", { method: "POST", headers: json, body: JSON.stringify({ id, address, signature }) });
      if (session.status === 401) return setError("The signature did not verify. If this account has never sent a transaction, send one from QoreX first.");
      if (!session.ok) return setError("The daemon refused the sign-in.");
      window.dispatchEvent(new Event("qorecopy:signed-in"));
      router.refresh();
      return true;
    } catch (e) {
      setError(explain(e, chainId));
    } finally {
      setPending(false);
    }
  }

  // A Follow pressed while signed out asks for the sign-in here.
  const signInRef = useRef(signIn);
  signInRef.current = signIn;
  useEffect(() => {
    if (me) return;
    const on = () => void signInRef.current();
    window.addEventListener("qorecopy:connect", on);
    return () => window.removeEventListener("qorecopy:connect", on);
  }, [me]);

  async function signOut() {
    setPending(true);
    await fetch("/api/auth/session", { method: "DELETE" }).catch(() => undefined);
    setPending(false);
    router.refresh();
  }

  if (me) {
    return (
      <span className="flex items-center gap-2">
        <span className="data hidden text-sm text-fog sm:inline" title={me.address}>
          {short(me.address, 10)}
        </span>
        <button type="button" onClick={() => void signOut()} disabled={pending} className={QUIET}>
          Sign out
        </button>
      </span>
    );
  }
  return (
    <span className="relative flex items-center gap-2">
      {insecure && (
        <span className="rounded-md border border-rust px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rust" title="This daemon accepts any signature at sign-in. Local development only.">
          dev sign-in
        </span>
      )}
      <button type="button" onClick={() => void signIn()} disabled={pending} className={`${BUTTON} glow-blue`}>
        {pending ? "Check QoreX" : "Connect QoreX"}
      </button>
      {error && (
        <span role="alert" className="glass absolute top-full right-0 z-50 mt-2 w-64 rounded-xl p-3 text-xs text-chalk">
          {error}
        </span>
      )}
    </span>
  );
}

/** The one permission a user gives: the relayer may send swaps from their account. Give it, or take it back. */
export function Permission({ me }: { me: Me }) {
  const router = useRouter();
  const [pending, setPending] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function send(message: WalletMessage, memo: string, want: boolean) {
    setError(null);
    const wallet = qorex();
    if (!wallet) return setError("QoreX is not installed in this browser.");
    setPending("Check QoreX");
    try {
      const res = await wallet.signAndBroadcast({ chainId: me.chainId, messages: [message], memo });
      if (res.code !== 0) return setError(`The chain refused the transaction (code ${res.code}).`);
      // The transaction is in a block; the daemon reads the permission from the chain. Wait until it shows.
      setPending("Waiting for the chain");
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 2000));
        const now = (await fetch("/api/me", { headers: { "x-qorecopy": "1" } }).then((r) => (r.ok ? r.json() : null)).catch(() => null)) as Me | null;
        if (now && Boolean(now.permission) === want) break;
      }
      router.refresh();
    } catch (e) {
      setError(explain(e, me.chainId));
    } finally {
      setPending(null);
    }
  }

  if (!me.relayer || !me.messages) {
    return <p className="text-sm text-fog">This daemon runs without a relayer account, so it cannot copy for wallet users.</p>;
  }
  const until = me.permission?.expiresAt ? new Date(me.permission.expiresAt).toISOString().slice(0, 10) : null;
  return (
    <div className="glass rounded-2xl p-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="min-w-0 flex-1 text-sm">
          <span className="font-semibold">{me.permission ? `Copying is allowed${until ? ` until ${until}` : ""}.` : "Copying is not allowed yet."}</span>{" "}
          <span className="text-fog">
            {me.permission
              ? "QoreCopy's relayer can make swaps from your account. Take the permission back at any time."
              : "Sign one permission in QoreX: QoreCopy's relayer may then make swaps from your account, for 30 days or until you take it back."}
          </span>
        </p>
        {me.permission ? (
          <button type="button" disabled={pending !== null} onClick={() => void send(me.messages!.revoke, "QoreCopy: take back the swap permission", false)} className={QUIET}>
            {pending ?? "Take it back"}
          </button>
        ) : (
          <button type="button" disabled={pending !== null} onClick={() => void send(me.messages!.grant, "QoreCopy: allow swap copies", true)} className={`${BUTTON} glow-blue`}>
            {pending ?? "Allow copying"}
          </button>
        )}
      </div>
      <p className="mt-2 text-xs text-fog">
        Your tokens stay in your wallet and the relayer cannot send them to another account. The permission itself has no size
        limit: it covers any swap, in any pool. The copy size, the allowed pools and the daily budget are limits of QoreCopy&apos;s
        code, not of the chain. Use an account that holds only what you are ready to lose.
      </p>
      {error && (
        <p role="alert" className="mt-2 text-xs text-rust">
          {error}
        </p>
      )}
    </div>
  );
}
