"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Follower } from "@/lib/types";

// FOMO's Follow button, wired to Stop and Start. The POST goes to our own route handler,
// which attaches the daemon token server side; the token never reaches the browser.
export function FollowButton({ follower }: { follower: Follower }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setPending(true);
    setError(null);
    try {
      const action = follower.stopped ? "start" : "stop";
      const res = await fetch(`/api/followers/${encodeURIComponent(follower.id)}/${action}`, { method: "POST" });
      if (res.ok) router.refresh();
      else if (res.status === 401) setError("The daemon rejected the request: token missing or wrong.");
      else setError("The daemon refused the request. Check that it is running.");
    } catch {
      setError("Could not reach the daemon.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <button
        type="button"
        onClick={toggle}
        disabled={pending}
        className={`rounded-xl px-5 py-2 text-[15px] font-semibold transition-opacity disabled:opacity-50 ${
          follower.stopped ? "glow-blue" : "border border-edge bg-raise text-chalk hover:border-blood hover:text-blood"
        }`}
      >
        {pending ? "Working" : follower.stopped ? "Copy again" : "Stop copying"}
      </button>
      {error && (
        <p className="text-xs text-rust" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
