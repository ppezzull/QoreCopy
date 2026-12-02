"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";
import { short } from "@/lib/format";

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
  // Every outcome is a toast, success and error alike.
  const fail = (text: string) => toast(text, "error");

  async function send(url: string, method: "POST" | "DELETE", body?: { trader: string }, retried = false, trader = body?.trader ?? "") {
    setPending(true);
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
        } else {
          toast(`Unfollowed ${short(trader, 10)}. Its swaps are no longer copied.`, "ok");
        }
        router.refresh();
      } else if (res.status === 400) {
        fail("Not a qor1 address you can follow.");
      } else if (res.status === 401) {
        // Signed out: open the QoreX sign-in from the header, then finish this follow once it lands.
        // A second 401 right after a sign-in stops here instead of asking again.
        toast(retried ? "The sign-in did not stick. Connect QoreX in the top bar and try again." : "Approve the sign-in in QoreX to follow.", retried ? "error" : "info");
        if (!retried) {
          dropRetry();
          const again = () => {
            dropRetry();
            void send(url, method, body, true, trader);
          };
          retry = again;
          window.addEventListener("qorecopy:signed-in", again);
          window.addEventListener("qorecopy:signin-failed", dropRetry);
          window.dispatchEvent(new Event("qorecopy:connect"));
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
      setPending(false);
    }
  }

  return {
    pending,
    follow: (trader: string) => send("/api/me/follows", "POST", { trader }),
    unfollow: (trader: string) => send(`/api/me/follows/${encodeURIComponent(trader)}`, "DELETE", undefined, false, trader),
  };
}

const BUTTON =
  "inline-flex h-8 shrink-0 items-center whitespace-nowrap rounded-lg border border-edge px-3 text-[13px] font-medium transition-colors hover:bg-raise hover:border-[#2b323d] disabled:opacity-50";

/** Follow or unfollow one trader, for the signed-in wallet. */
export function FollowToggle({ trader, followed }: { trader: string; followed: boolean }) {
  const { pending, follow, unfollow } = useFollow();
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
    </span>
  );
}

/** A field for a trader that is not in the leaderboard. */
export function FollowForm() {
  const { pending, follow } = useFollow();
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
    </form>
  );
}
