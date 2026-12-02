"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/components/toast";
import type { Follower } from "@/lib/types";

// FOMO's Follow button, wired to pause and resume. The POST goes to our own route handler,
// which acts for the signed-in wallet.
export function FollowButton({ follower }: { follower: Follower }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function toggle() {
    setPending(true);
    try {
      const action = follower.stopped ? "start" : "stop";
      const res = await fetch(`/api/me/follows/${encodeURIComponent(follower.trader)}/${action}`, { method: "POST" });
      if (res.ok) {
        toast(action === "stop" ? "Copying stopped. This trader stays followed." : "Copying this trader again.", "ok");
        router.refresh();
      } else if (res.status === 401) toast("Connect QoreX in the top bar first.", "error");
      else toast("The daemon refused the request. Check that it is running.", "error");
    } catch {
      toast("Could not reach the daemon.", "error");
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
    </div>
  );
}

// FOMO's share button beside Follow: the system share sheet where there is one, else the link is copied.
export function ShareButton({ title }: { title: string }) {
  async function share() {
    const url = window.location.href;
    if (navigator.share) {
      try {
        await navigator.share({ title, url });
      } catch {
        /* closed without sharing */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      toast("Link copied", "ok");
    } catch {
      toast("Could not copy the link", "error");
    }
  }
  return (
    <button type="button" onClick={share} className="btn btn-ghost w-9" style={{ padding: 0 }} aria-label="Share this trader" title="Share">
      <svg className="shrink-0" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 3v12M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" />
      </svg>
    </button>
  );
}
