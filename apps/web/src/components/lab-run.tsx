"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

// Starts the five attacks. The page reads each result from the daemon once the script has written it.
export function LabRun({ signedIn }: { signedIn: boolean }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const body = (await fetch("/api/lab").then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { running?: boolean; status?: string | null } | null;
      if (stop || !body) return;
      const on = Boolean(body.running);
      setRunning(on);
      setStatus(body.status ?? null);
      if (on) router.refresh();
    };
    void tick();
    const id = setInterval(() => void tick(), 2000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [router]);

  useEffect(() => {
    if (wasRunning.current && !running) router.refresh();
    wasRunning.current = running;
    window.dispatchEvent(new CustomEvent("qorecopy:lab", { detail: running }));
  }, [running, router]);

  async function run() {
    const ok = window.confirm(
      "Run the five attacks on testnet? The house account is the attacker. Copies that are supposed to land are paid from your wallet. This takes a few minutes.",
    );
    if (!ok) return;
    setError(null);
    const res = await fetch("/api/lab", { method: "POST" });
    if (res.status === 401) {
      setError("Sign in first. Your wallet pays the copies that are supposed to land.");
      return;
    }
    if (!res.ok && res.status !== 409) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "The lab did not start.");
      return;
    }
    setRunning(true);
  }

  return (
    <div className="glass flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <button type="button" className="btn btn-blue" disabled={!signedIn || running} onClick={() => void run()}>
        {running ? "Running on testnet…" : "Run the five attacks"}
      </button>
      <p className="max-w-xl text-xs text-fog">
        {signedIn
          ? "Each card can run on its own. A copy that is supposed to land is paid from your wallet."
          : "Connect QoreX first. Your wallet pays the copies that are supposed to land."}
        {status ? <span className="mt-1 block text-chalk" role="status">{status}</span> : null}
        {error ? <span className="mt-1 block text-blood">{error}</span> : null}
      </p>
    </div>
  );
}

const NOTE: Record<number, string> = {
  1: " It spends 1 fUSD from the house on pool 3. No copy is sent.",
  3: " It sends twenty swaps, so this one takes a couple of minutes.",
  4: " It waits out a real 60 second cooldown.",
};

/** Starts one attack from its card. A run already going is left alone. */
export function RunAttack({ attack, title, signedIn }: { attack: number; title: string; signedIn: boolean }) {
  const [busy, setBusy] = useState(false);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const on = (e: Event) => setRunning(Boolean((e as CustomEvent<boolean>).detail));
    window.addEventListener("qorecopy:lab", on);
    return () => window.removeEventListener("qorecopy:lab", on);
  }, []);

  async function run() {
    const ok = window.confirm(
      `Run attack ${attack}, ${title}, on testnet? The house account is the attacker. A copy that is supposed to land is paid from your wallet.${NOTE[attack] ?? ""} The other cards stay as they are.`,
    );
    if (!ok) return;
    setError(null);
    setBusy(true);
    try {
      const res = await fetch("/api/lab", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ attack }),
      });
      if (res.status === 401) setError("Sign in first. Your wallet pays the copies that are supposed to land.");
      else if (res.status === 409) setError("A lab is already running.");
      else if (!res.ok) {
        const body = (await res.json().catch(() => null)) as { error?: string } | null;
        setError(body?.error ?? "The lab did not start.");
      }
    } catch {
      setError("Could not reach the lab.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <span className="inline-flex shrink-0 flex-col">
      <button type="button" className="btn btn-blue" disabled={!signedIn || running || busy} onClick={() => void run()}>
        {running ? "Running on testnet…" : "Run this attack"}
      </button>
      {error ? <span className="mt-1 text-xs text-blood">{error}</span> : null}
    </span>
  );
}
