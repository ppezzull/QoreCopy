"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { FollowButton } from "@/components/follow";
import { fmtAgo, fmtUqor } from "@/lib/format";
import type { Follower } from "@/lib/types";

// Budget readout plus Stop/Start. The POST goes to our own route handler,
// which attaches the daemon token server side. The token never reaches the browser.
export function FollowerCard({ follower }: { follower: Follower }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function toggle() {
    setPending(true);
    setError(null);
    try {
      const action = follower.stopped ? "start" : "stop";
      const res = await fetch(`/api/followers/${encodeURIComponent(follower.id)}/${action}`, {
        method: "POST",
      });
      if (res.ok) {
        router.refresh();
      } else if (res.status === 401) {
        setError("The daemon rejected the request: token missing or wrong.");
      } else {
        setError("The daemon refused the request. Check that it is running.");
      }
    } catch {
      setError("Could not reach the daemon.");
    } finally {
      setPending(false);
    }
  }

  const budget = follower.budgetDailyUqor;
  const spent = follower.spentTodayUqor;
  const pct =
    budget && !Number.isNaN(Number(budget)) && Number(budget) > 0
      ? Math.min(100, Math.round((Number(spent) / Number(budget)) * 100))
      : 0;

  return (
    <div className="panel p-4">
      <div className="flex items-baseline justify-between gap-4 mb-3">
        <h3 className="font-display text-lg">
          Copying <span className="data">{follower.trader}</span>
        </h3>
        <span className={`badge ${follower.stopped ? "text-rust" : "text-mint"}`}>
          {follower.stopped ? "stopped" : "following"}
        </span>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
        <dt className="text-fog">Budget today</dt>
        <dd className="data">
          {fmtUqor(spent)} / {fmtUqor(budget)} QOR ({pct}%)
        </dd>
        <dt className="text-fog">Remaining</dt>
        <dd className="data">{fmtUqor(follower.remainingTodayUqor)} QOR</dd>
        <dt className="text-fog">Copies / skipped</dt>
        <dd className="data">
          {follower.copies} / {follower.skipped}
        </dd>
        <dt className="text-fog">Last copy</dt>
        <dd className="data">{fmtAgo(follower.lastCopyAt)}</dd>
      </dl>
      <div className="mt-3 h-1.5 bg-ink rounded-full overflow-hidden" role="presentation">
        <div className="h-full bg-gold" style={{ width: `${pct}%` }} />
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="button"
          onClick={toggle}
          disabled={pending}
          className="border border-edge rounded px-4 py-1.5 text-sm hover:border-gold hover:text-gold disabled:opacity-50"
        >
          {pending ? "Working" : follower.stopped ? "Start" : "Stop"}
        </button>
        <FollowButton trader={follower.trader} followed />
        {error && (
          <p className="text-sm text-rust" role="alert">
            {error}
          </p>
        )}
      </div>
    </div>
  );
}
