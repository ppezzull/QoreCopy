"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

// Follow and unfollow go to our own route handlers, which attach the daemon token server side.
// The token never reaches the browser.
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
        router.refresh();
      } else if (res.status === 400) {
        setError("That is not a qor1 account address.");
      } else if (res.status === 401) {
        setError("The daemon rejected the request: token missing or wrong.");
      } else if (res.status === 409) {
        setError("This trader is already followed.");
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

const BUTTON = "border border-edge rounded px-3 py-1 text-sm hover:border-gold hover:text-gold disabled:opacity-50";

export function FollowButton({ trader, followed }: { trader: string; followed: boolean }) {
  const { pending, error, follow, unfollow } = useFollow();
  return (
    <span className="inline-flex items-center gap-3">
      <button
        type="button"
        onClick={() => void (followed ? unfollow(trader) : follow(trader))}
        disabled={pending}
        className={BUTTON}
      >
        {pending ? "Working" : followed ? "Unfollow" : "Follow"}
      </button>
      {error && (
        <span className="text-sm text-rust" role="alert">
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
      className="flex flex-wrap items-center gap-3"
      onSubmit={(e) => {
        e.preventDefault();
        const trader = String(new FormData(e.currentTarget).get("trader") ?? "").trim();
        if (trader) void follow(trader);
      }}
    >
      <label htmlFor="trader-address" className="text-sm text-fog">
        Follow a trader by address
      </label>
      <input
        id="trader-address"
        name="trader"
        required
        pattern="qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}"
        placeholder="qor1..."
        spellCheck={false}
        autoCapitalize="none"
        autoCorrect="off"
        className="data bg-transparent border border-edge rounded px-3 py-1 text-sm w-72 max-w-full focus:border-gold focus:outline-none"
      />
      <button type="submit" disabled={pending} className={BUTTON}>
        {pending ? "Working" : "Follow"}
      </button>
      {error && (
        <p className="text-sm text-rust basis-full" role="alert">
          {error}
        </p>
      )}
    </form>
  );
}
