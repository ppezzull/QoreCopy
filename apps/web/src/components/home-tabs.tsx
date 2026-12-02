"use client";

import { useEffect, useState } from "react";

// FOMO's discovery panel: a row of text tabs, one panel visible at a time.
export function HomeTabs({ tabs }: { tabs: { id: string; label: string; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0]?.id);
  // #traders and #feed open that tab. The hero and the quest link here so Follow a trader shows the leaderboard.
  useEffect(() => {
    const apply = () => {
      const id = window.location.hash.slice(1);
      if (id === "traders" || id === "feed") setActive(id);
    };
    apply();
    window.addEventListener("hashchange", apply);
    return () => window.removeEventListener("hashchange", apply);
  }, []);
  return (
    <div>
      <div role="tablist" aria-label="Discover" className="flex gap-5 border-b border-edge px-4">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={active === t.id}
            aria-controls={`panel-${t.id}`}
            tabIndex={active === t.id ? 0 : -1}
            onClick={() => setActive(t.id)}
            onKeyDown={(e) => {
              const step = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
              if (!step) return;
              const next = tabs[(tabs.findIndex((x) => x.id === t.id) + step + tabs.length) % tabs.length];
              setActive(next.id);
              document.getElementById(`tab-${next.id}`)?.focus();
            }}
            className={`-mb-px border-b-2 py-3 text-[15px] font-semibold transition-colors ${
              active === t.id ? "border-brand text-chalk" : "border-transparent text-fog hover:text-chalk"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>
      {tabs.map((t) => (
        <div key={t.id} role="tabpanel" id={`panel-${t.id}`} aria-labelledby={`tab-${t.id}`} hidden={active !== t.id} tabIndex={0} className="enter px-3 pt-2">
          {t.content}
        </div>
      ))}
    </div>
  );
}
