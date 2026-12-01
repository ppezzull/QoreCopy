"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Follow and unfollow go to our own route handlers, which act for the signed-in wallet: the session
// sits in an httpOnly cookie and never reaches this code. Pause and resume live in follow-button.tsx.
// The follow to finish once a sign-in lands. Only the latest press waits, and a failed or rejected
// sign-in drops it, so a later sign-in never sends a follow nobody just asked for.
let retry: (() => void) | null = null;
function dropRetry() {
  if (!retry) return;
  window.removeEventListener("qorecopy:signed-in", retry);
  window.removeEventListener("qorecopy:signin-failed", dropRetry);
  retry = null;
}

function useFollow() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(url: string, method: "POST" | "DELETE", body?: { trader: string }, retried = false) {
    setPending(true);
    setError(null);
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
        }
        router.refresh();
      } else if (res.status === 400) {
        setError("Not a qor1 address you can follow.");
      } else if (res.status === 401) {
        // Signed out: open the QoreX sign-in from the header, then finish this follow once it lands.
        // A second 401 right after a sign-in stops here instead of asking again.
        setError("Connect QoreX in the top bar to follow.");
        if (!retried) {
          dropRetry();
          const again = () => {
            dropRetry();
            void send(url, method, body, true);
          };
          retry = again;
          window.addEventListener("qorecopy:signed-in", again);
          window.addEventListener("qorecopy:signin-failed", dropRetry);
          window.dispatchEvent(new Event("qorecopy:connect"));
        }
      } else if (res.status === 409) {
        const { error, limit } = (await res.json().catch(() => ({}))) as { error?: string; limit?: number };
        setError(error === "limit-reached" ? `You follow ${limit} traders, the most allowed. Unfollow one first.` : "Already followed.");
      } else if (res.status === 503) {
        setError("This daemon cannot copy for wallet users: it has no relayer account.");
      } else {
        setError("The daemon refused the request. Check that it is running.");
      }
    } catch {
      setError("Could not reach the daemon.");
    } finally {
      setPending(false);
    }
  }

  return {
    pending,
    error,
    follow: (trader: string) => send("/api/me/follows", "POST", { trader }),
    unfollow: (trader: string) => send(`/api/me/follows/${encodeURIComponent(trader)}`, "DELETE"),
  };
}

const BUTTON =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-edge px-3 text-[13px] font-medium transition-colors hover:bg-raise hover:border-[#2b323d] disabled:opacity-50";

/** Follow or unfollow one trader, for the signed-in wallet. */
export function FollowToggle({ trader, followed }: { trader: string; followed: boolean }) {
  const { pending, error, follow, unfollow } = useFollow();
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
      {error && (
        <span className="text-xs text-rust" role="alert">
          {error}
        </span>
      )}
    </span>
  );
}

/** A field for a trader that is not in the leaderboard. */
export function FollowForm() {
  const { pending, error, follow } = useFollow();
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
      {error && (
        <span className="text-xs text-rust" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}
