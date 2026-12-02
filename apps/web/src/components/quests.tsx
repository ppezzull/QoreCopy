"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useHealthStream } from "@/components/live";

// A page link switches without a reload; a hash link (#traders, /#tour) stays a plain anchor, because the
// tour and the traders jump listen for the hash.
function Go({ href, className, children }: { href: string; className: string; children: React.ReactNode }) {
  return href.includes("#") ? <a href={href} className={className}>{children}</a> : <Link href={href} className={className}>{children}</Link>;
}

// First-visit quests, ticked from real state: the tour flag in this browser, followed traders, and the
// copies and skips the daemon recorded. No points or rewards are invented: the bar counts quests done.
export function QuestCard({ followed, copied, skipped, api }: { followed: number; copied: number; skipped: number; api: string }) {
  const [toured, setToured] = useState(false);
  const [didFollow, setDidFollow] = useState(false); // this visitor pressed Follow in this browser
  const [sawSkip, setSawSkip] = useState(false);
  useHealthStream(api, (event) => {
    if (event === "skip") setSawSkip(true);
  });
  useEffect(() => {
    try {
      setToured(localStorage.getItem("qorecopy:tour:v2") !== null);
      setDidFollow(localStorage.getItem("qorecopy:followed") !== null);
    } catch {
      // storage blocked: the tour quest stays open
    }
    const onFollow = () => setDidFollow(true);
    const onTour = () => setToured(true);
    window.addEventListener("qorecopy:followed", onFollow);
    window.addEventListener("qorecopy:toured", onTour);
    return () => {
      window.removeEventListener("qorecopy:followed", onFollow);
      window.removeEventListener("qorecopy:toured", onTour);
    };
  }, []);

  const quests = [
    { done: toured, title: "Take the tour", hint: "Seven steps through this page", href: "/#tour" },
    { done: didFollow, title: "Follow a trader", hint: "Pick one from the leaderboard", href: "#traders" },
    { done: skipped > 0 || sawSkip, title: "See a rule stop a swap", hint: "Each skipped swap names its rule", href: "/copies" },
    { done: copied > 0, title: "Land your first copy", hint: "Paid from the wallet you connect", href: "/copies" },
  ];
  const done = quests.filter((q) => q.done).length;

  return (
    <section aria-labelledby="quests" className="glass rise rounded-3xl p-4">
      <div className="flex items-center justify-between">
        <h2 id="quests" className="font-display text-xl font-bold">
          Quests
        </h2>
        <span className="font-pixel text-[10px] text-xp">
          {done}/{quests.length}
        </span>
      </div>
      <div
        className="mt-2 h-2 overflow-hidden rounded-[2px] bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={quests.length}
        aria-valuenow={done}
        aria-label={`${done} of ${quests.length} quests done`}
      >
        <div className="xp-fill barfill h-full" style={{ width: `${Math.max(4, (done / quests.length) * 100)}%` }} />
      </div>
      <ul className="mt-3 space-y-1">
        {quests.map((q) => (
          <li key={q.title}>
            <Go href={q.href} className="flex items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-raise">
              <span className={`quest-check ${q.done ? "is-done" : ""}`} aria-hidden="true">
                {q.done ? "✓" : ""}
              </span>
              <span className="min-w-0">
                <span className={`block text-sm font-semibold ${q.done ? "text-fog line-through" : ""}`}>{q.title}</span>
                <span className="block text-xs text-fog">{q.hint}</span>
              </span>
              <span className="sr-only">{q.done ? "done" : "not done yet"}</span>
            </Go>
          </li>
        ))}
      </ul>
    </section>
  );
}
