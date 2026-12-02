"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";

// Signed out, a test button answers with this instead of sitting disabled.
const SIGN_IN = "Connect QoreX first. Your wallet pays the copies that are supposed to land.";

type Which = number | "all" | null;
type LabState = { running: boolean; which: Which };

// Starts the five attacks. The page reads each result from the daemon once the script has written it.
export function LabRun({ signedIn, account }: { signedIn: boolean; account: string | null }) {
  const router = useRouter();
  const [running, setRunning] = useState(false);
  // Which test runs: a card number, "all", or null when the route cannot say (an older run).
  const [which, setWhich] = useState<Which>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [owner, setOwner] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const wasRunning = useRef(false);

  useEffect(() => {
    let stop = false;
    const tick = async () => {
      const body = (await fetch("/api/lab").then((r) => (r.ok ? r.json() : null)).catch(() => null)) as { running?: boolean; which?: Which; status?: string | null; account?: string | null } | null;
      if (stop || !body) return;
      const on = Boolean(body.running);
      const now: Which = on ? (body.which ?? null) : null;
      setRunning(on);
      setWhich(now);
      // Every check tells the cards, not only a change: a card that marked itself running clears here
      // even when its run ended before any check saw it.
      window.dispatchEvent(new CustomEvent<LabState>("qorecopy:lab", { detail: { running: on, which: now } }));
      setStatus(body.status ?? null);
      setOwner(body.account ?? null);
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
  }, [running, router]);

  async function run() {
    if (!signedIn) return toast(SIGN_IN, "error");
    const ok = window.confirm(
      "Test all five on testnet? The house account makes the swap. Copies that are supposed to land are paid from your wallet. This takes a few minutes.",
    );
    if (!ok) return;
    setError(null);
    const res = await fetch("/api/lab", { method: "POST" });
    if (res.status === 401) return toast(SIGN_IN, "error");
    if (!res.ok && res.status !== 409) {
      const body = (await res.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error ?? "The lab did not start.");
      return;
    }
    setRunning(true);
    if (res.ok) {
      setWhich("all");
      window.dispatchEvent(new CustomEvent<LabState>("qorecopy:lab", { detail: { running: true, which: "all" } }));
    } // a 409 is a run already going: the next status check says which one
  }

  // Only the run of all five shows here as running. A single card's run only locks this button.
  const mine = running && which !== null && which !== "all" ? false : running;
  return (
    <div className="glass flex flex-wrap items-center gap-x-4 gap-y-2 p-4">
      <button type="button" className="btn btn-blue" disabled={running} title={running && !mine ? "Another test is running" : undefined} onClick={() => void run()}>
        {mine ? "Running on testnet…" : "Test all five"}
      </button>
      <p className="max-w-xl text-xs text-fog">
        {signedIn
          ? "Each card can run on its own. A copy that is supposed to land is paid from your wallet."
          : "Connect QoreX first. Your wallet pays the copies that are supposed to land."}
        {account && owner === account && status ? <span className="mt-1 block text-chalk" role="status">{status}</span> : null}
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
  const [lab, setLab] = useState<LabState>({ running: false, which: null });
  const [error, setError] = useState<string | null>(null);
  // This card shows it is running when it was started, or when all five run. Another card's run only locks it.
  const running = lab.running && (lab.which === null || lab.which === "all" || lab.which === attack);

  useEffect(() => {
    const on = (e: Event) => setLab((e as CustomEvent<LabState>).detail);
    window.addEventListener("qorecopy:lab", on);
    return () => window.removeEventListener("qorecopy:lab", on);
  }, []);

  async function run() {
    if (!signedIn) return toast(SIGN_IN, "error");
    const ok = window.confirm(
      `Test ${title} on testnet? The house account makes the swap. A copy that is supposed to land is paid from your wallet.${NOTE[attack] ?? ""} The other cards stay as they are.`,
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
      if (res.status === 401) toast(SIGN_IN, "error");
      else if (res.status === 409) setError("A lab is already running.");
      else if (res.ok) window.dispatchEvent(new CustomEvent<LabState>("qorecopy:lab", { detail: { running: true, which: attack } })); // until the next status check says so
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
      <button
        type="button"
        className="btn btn-blue"
        disabled={lab.running || busy}
        title={lab.running && !running ? "Another test is running" : undefined}
        onClick={() => void run()}
      >
        {running || busy ? "Running on testnet…" : "Test this feature"}
      </button>
      {error ? <span className="mt-1 text-xs text-blood">{error}</span> : null}
    </span>
  );
}
