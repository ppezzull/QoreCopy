"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Follow and unfollow go to our own route handlers, which attach the daemon token server side.
// The token never reaches the browser. Stop and Start live in follow-button.tsx.
function useFollow() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(url: string, method: "POST" | "DELETE", body?: { trader: string }) {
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
        setError("Not a qor1 address.");
      } else if (res.status === 401) {
        setError("The daemon rejected the request: token missing or wrong.");
      } else if (res.status === 409) {
        setError("Already followed.");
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
    follow: (trader: string) => send("/api/follows", "POST", { trader }),
    unfollow: (trader: string) => send(`/api/follows/${encodeURIComponent(trader)}`, "DELETE"),
  };
}

const BUTTON =
  "shrink-0 rounded-xl border border-edge bg-raise px-4 py-1.5 text-sm font-semibold transition-opacity hover:border-aqua hover:text-aqua disabled:opacity-50";

/** Follow or unfollow one trader, whatever the daemon was started with. */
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
