"use client";

import { useEffect, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Avatar } from "@/components/avatar";
import { toast } from "@/components/toast";
import { fmtNum, short } from "@/lib/format";
import type { Follower } from "@/lib/types";

// config/testnet.json. Shown after a follow. Not editable.
const LIMITS = ["Copy size 0.5 QOR", "Daily cap 30 QOR", "Cooldown 60 s", "Max price impact 2%", "Slippage 1%"];

export type FollowStats = { n: number; swapsPerDay: number | null };

function statsLine(stats: FollowStats | undefined): string | null {
  if (!stats) return null;
  const swaps = `${fmtNum(stats.n)} swaps`;
  if (stats.swapsPerDay === null) return swaps;
  const rate = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(stats.swapsPerDay);
  return `${swaps} · ${rate} a day`;
}

function LimitsDialog({ trader, stats, onClose }: { trader: string; stats?: FollowStats; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  const line = statsLine(stats);
  if (typeof document === "undefined") return null;
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="limits-title"
        className="glass w-full max-w-md rounded-2xl p-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <Avatar addr={trader} size={40} />
          <div className="min-w-0 flex-1">
            <p id="limits-title" className="data truncate font-semibold" title={trader}>
              {short(trader, 12)}
            </p>
            {line && <p className="text-xs text-fog">{line}</p>}
          </div>
          <button type="button" autoFocus onClick={onClose} className="rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-on-brand">
            Close
          </button>
        </div>
        <p className="label mt-5">Your limits</p>
        <ul className="mt-2 flex flex-wrap gap-2">
          {LIMITS.map((label) => (
            <li key={label} className="rounded-full border border-edge px-3 py-1.5 text-sm text-chalk">
              {label}
            </li>
          ))}
        </ul>
      </div>
    </div>,
    document.body,
  );
}

// Follow and unfollow go to our own route handlers, which act for the signed-in wallet: the session
// sits in an httpOnly cookie and never reaches this code. Pause and resume live in follow-button.tsx.
// The follow to finish once a sign-in lands. Only the latest press waits, and a failed or rejected
// sign-in drops it, so a later sign-in never sends a follow nobody just asked for.
type Waiting = { again: () => void; drop: () => void };
let waiting: Waiting | null = null;
function stopWaiting() {
  if (!waiting) return;
  window.removeEventListener("qorecopy:signed-in", waiting.again);
  window.removeEventListener("qorecopy:signin-failed", waiting.drop);
  waiting = null;
}

function useFollow() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  // The button stays busy until the refreshed page shows the new state, so it never flashes the old one.
  const [refreshing, startRefresh] = useTransition();
  const [limitsFor, setLimitsFor] = useState<string | null>(null);
  // Every outcome is a toast, success and error alike.
  const fail = (text: string) => toast(text, "error");

  async function send(url: string, method: "POST" | "DELETE", body?: { trader: string }, retried = false, trader = body?.trader ?? "") {
    setPending(true);
    let hold = false; // true while this press waits for the QoreX sign-in
    try {
      const res = await fetch(url, {
        method,
        ...(body ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}),
      });
      if (res.ok) {
        // The "Follow a trader" quest ticks only for a follow made in this browser.
        if (method === "POST") {
          try {
            localStorage.setItem("qorecopy:followed", "1");
          } catch {
            // storage blocked: the quest stays open
          }
          window.dispatchEvent(new Event("qorecopy:followed"));
          toast(`Following ${short(trader, 10)}.`, "ok");
          setLimitsFor(trader);
        } else {
          toast(`Unfollowed ${short(trader, 10)}. Its swaps are no longer copied.`, "ok");
        }
        startRefresh(() => router.refresh());
      } else if (res.status === 400) {
        const { error } = (await res.json().catch(() => ({}))) as { error?: string };
        fail(error === "own-address" ? "You cannot follow your own wallet." : "Not a qor1 address you can follow.");
      } else if (res.status === 401) {
        // Signed out: open the QoreX sign-in from the header, then finish this follow once it lands.
        // A second 401 right after a sign-in stops here instead of asking again.
        toast(retried ? "The sign-in did not stick. Connect QoreX in the top bar and try again." : "Approve the sign-in in QoreX to follow.", retried ? "error" : "info");
        if (!retried) {
          waiting?.drop(); // an earlier press stops waiting
          const w: Waiting = {
            again: () => {
              stopWaiting();
              void send(url, method, body, true, trader);
            },
            drop: () => {
              stopWaiting();
              setPending(false);
            },
          };
          waiting = w;
          window.addEventListener("qorecopy:signed-in", w.again);
          window.addEventListener("qorecopy:signin-failed", w.drop);
          // The header's wallet button cancels this event when it takes the sign-in; nobody did, nothing to wait for.
          hold = !window.dispatchEvent(new Event("qorecopy:connect", { cancelable: true }));
          if (!hold) stopWaiting();
        }
      } else if (res.status === 409) {
        const { error, limit } = (await res.json().catch(() => ({}))) as { error?: string; limit?: number };
        fail(error === "limit-reached" ? `You already follow ${limit} traders, the most allowed. Unfollow one first.` : "You already follow this trader.");
      } else if (res.status === 503) {
        fail("This daemon cannot copy for wallet users: it has no relayer account.");
      } else {
        fail("The daemon refused the request. Check that it is running.");
      }
    } catch {
      fail("Could not reach the daemon.");
    } finally {
      if (!hold) setPending(false);
    }
  }

  return {
    pending: pending || refreshing,
    limitsFor,
    closeLimits: () => setLimitsFor(null),
    follow: (trader: string) => send("/api/me/follows", "POST", { trader }),
    unfollow: (trader: string) => send(`/api/me/follows/${encodeURIComponent(trader)}`, "DELETE", undefined, false, trader),
  };
}

const BUTTON =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-edge px-3 text-[13px] font-medium transition-colors hover:bg-raise hover:border-[#2b323d] disabled:opacity-50";

/** Follow or unfollow one trader, for the signed-in wallet. */
export function FollowToggle({ trader, followed, stats }: { trader: string; followed: boolean; stats?: FollowStats }) {
  const { pending, follow, unfollow, limitsFor, closeLimits } = useFollow();
  return (
    <span data-tour="follow-toggle" className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={() => void (followed ? unfollow(trader) : follow(trader))}
        disabled={pending}
        className={BUTTON}
      >
        {pending ? "Working" : followed ? "Unfollow" : "Follow"}
      </button>
      {limitsFor && <LimitsDialog trader={limitsFor} stats={stats} onClose={closeLimits} />}
    </span>
  );
}

/** A field for a trader that is not in the leaderboard. */
export function FollowForm() {
  const { pending, follow, limitsFor, closeLimits } = useFollow();
  return (
    <form
      className="flex flex-col items-end gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        const trader = String(new FormData(e.currentTarget).get("trader") ?? "").trim();
        if (trader) void follow(trader);
      }}
    >
      <span className="flex items-center gap-2">
        <label htmlFor="trader-address" className="sr-only">
          Follow a trader by address
        </label>
        <input
          id="trader-address"
          name="trader"
          required
          pattern="qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}"
          placeholder="Paste a qor1 address"
          spellCheck={false}
          autoCapitalize="none"
          autoCorrect="off"
          className="w-44 rounded-xl border border-edge bg-raise px-3 py-1.5 text-sm text-chalk placeholder:text-fog focus:border-aqua focus:outline-none sm:w-56"
        />
        <button type="submit" disabled={pending} className={BUTTON}>
          {pending ? "Working" : "Follow"}
        </button>
      </span>
      {limitsFor && <LimitsDialog trader={limitsFor} onClose={closeLimits} />}
    </form>
  );
}

function uqorToQor(uqor: string | null | undefined, fallback: string): string {
  if (!uqor || !/^\d+$/.test(uqor)) return fallback;
  const padded = uqor.padStart(7, "0");
  const whole = padded.slice(0, -6).replace(/^0+(?=\d)/, "");
  const frac = padded.slice(-6).replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole;
}

function qorToUqor(text: string): string | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,6})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  const raw = (whole + frac.padEnd(6, "0")).replace(/^0+/, "");
  if (raw === "" || raw.length > 15) return null;
  return raw;
}

function bpsToPct(bps: number | null | undefined, fallback: string): string {
  if (bps === null || bps === undefined) return fallback;
  const whole = Math.floor(bps / 100);
  const frac = String(bps % 100).padStart(2, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : String(whole);
}

function pctToBps(text: string, max: number): number | null {
  const t = text.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const [whole, frac = ""] = t.split(".");
  const bps = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (!Number.isInteger(bps) || bps > max) return null;
  return bps;
}

function wholeSeconds(text: string): number | null {
  const t = text.trim();
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  if (n > 86_400) return null;
  return n;
}

type FollowPlanView = Pick<Follower, "copySizeUqor" | "budgetDailyUqor" | "cooldownSeconds" | "maxImpactBps" | "slippageToleranceBps">;

function EditDialog({ trader, stats, plan, onClose }: { trader: string; stats?: FollowStats; plan: FollowPlanView; onClose: () => void }) {
  const router = useRouter();
  const [copy, setCopy] = useState(() => uqorToQor(plan.copySizeUqor, "0.5"));
  const [cap, setCap] = useState(() => uqorToQor(plan.budgetDailyUqor, "30"));
  const [cooldown, setCooldown] = useState(String(plan.cooldownSeconds ?? 60));
  const [impact, setImpact] = useState(() => bpsToPct(plan.maxImpactBps, "2"));
  const [slippage, setSlippage] = useState(() => bpsToPct(plan.slippageToleranceBps, "1"));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !pending) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, pending]);

  async function save() {
    const copySize = qorToUqor(copy);
    const dailyCap = qorToUqor(cap);
    const cooldownSeconds = wholeSeconds(cooldown);
    const maxImpactBps = pctToBps(impact, 500);
    const slippageToleranceBps = pctToBps(slippage, 1_000);
    if (!copySize || !dailyCap || cooldownSeconds === null || maxImpactBps === null || slippageToleranceBps === null || BigInt(copySize) > BigInt(dailyCap)) {
      setError("Check the five limits. Copy size has to fit in the daily cap.");
      return;
    }
    // The daemon's floor: every copy is one relayer transaction in a queue all users share.
    if (BigInt(copySize) < 100_000n || cooldownSeconds < 30) {
      setError("A copy has to be at least 0.1 QOR, with at least 30 seconds between copies.");
      return;
    }
    setPending(true);
    setError(null);
    try {
      const res = await fetch(`/api/me/follows/${encodeURIComponent(trader)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ copySize, dailyCap, cooldownSeconds, maxImpactBps, slippageToleranceBps }),
      });
      if (res.ok) {
        toast(`Limits saved for ${short(trader, 10)}.`, "ok");
        onClose();
        router.refresh();
        return;
      }
      setError(res.status === 401 ? "Sign in again to save these limits." : "The daemon did not save these limits.");
    } catch {
      setError("Could not reach the daemon.");
    } finally {
      setPending(false);
    }
  }

  const line = statsLine(stats);
  if (typeof document === "undefined") return null;
  const field = "w-full rounded-lg border border-edge bg-raise px-3 py-1.5 text-sm text-chalk focus:border-aqua focus:outline-none";
  return createPortal(
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-black/60 p-4 sm:items-center" onClick={() => !pending && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="edit-follow-title" className="glass w-full max-w-md rounded-2xl p-5" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start gap-3">
          <Avatar addr={trader} size={40} />
          <div className="min-w-0 flex-1">
            <p id="edit-follow-title" className="data truncate font-semibold" title={trader}>
              {short(trader, 12)}
            </p>
            {line && <p className="text-xs text-fog">{line}</p>}
          </div>
        </div>
        <p className="label mt-5">Your limits</p>
        <div className="mt-2 grid grid-cols-2 gap-3">
          <label className="text-xs text-fog">
            Copy size
            <span className="mt-1 flex items-center gap-2">
              <input value={copy} onChange={(e) => setCopy(e.target.value)} inputMode="decimal" className={field} />
              <span>QOR</span>
            </span>
          </label>
          <label className="text-xs text-fog">
            Daily cap
            <span className="mt-1 flex items-center gap-2">
              <input value={cap} onChange={(e) => setCap(e.target.value)} inputMode="decimal" className={field} />
              <span>QOR</span>
            </span>
          </label>
          <label className="text-xs text-fog">
            Cooldown
            <span className="mt-1 flex items-center gap-2">
              <input value={cooldown} onChange={(e) => setCooldown(e.target.value)} inputMode="numeric" className={field} />
              <span>s</span>
            </span>
          </label>
          <label className="text-xs text-fog">
            Max price impact
            <span className="mt-1 flex items-center gap-2">
              <input value={impact} onChange={(e) => setImpact(e.target.value)} inputMode="decimal" className={field} />
              <span>%</span>
            </span>
          </label>
          <label className="text-xs text-fog">
            Slippage
            <span className="mt-1 flex items-center gap-2">
              <input value={slippage} onChange={(e) => setSlippage(e.target.value)} inputMode="decimal" className={field} />
              <span>%</span>
            </span>
          </label>
        </div>
        {error && <p className="mt-3 text-xs text-rust">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={pending} className={BUTTON}>
            Close
          </button>
          <button type="button" onClick={() => void save()} disabled={pending} className="rounded-full bg-brand px-4 py-1.5 text-sm font-medium text-on-brand disabled:opacity-50">
            {pending ? "Saving" : "Save"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** Opens the limits for one followed trader. Saving applies to that trader only. */
export function EditFollow({ trader, stats, plan }: { trader: string; stats?: FollowStats; plan: FollowPlanView }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className={BUTTON}>
        Edit follow
      </button>
      {open && <EditDialog trader={trader} stats={stats} plan={plan} onClose={() => setOpen(false)} />}
    </>
  );
}
