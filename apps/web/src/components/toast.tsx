"use client";

import { useEffect, useState } from "react";

// Toasts: the one place the app reports how an action went (follow, unfollow, stop, sign-in, permission).
// Call toast() from anywhere on the client; the Toaster in the layout shows it. Each toast carries an icon
// and words, never colour alone. Errors are announced at once (role="alert"), the rest politely.

type Tone = "ok" | "error" | "info";
type Item = { id: number; text: string; tone: Tone };
const EVENT = "qorecopy:toast";

export function toast(text: string, tone: Tone = "info") {
  window.dispatchEvent(new CustomEvent<Omit<Item, "id">>(EVENT, { detail: { text, tone } }));
}

const ICON: Record<Tone, { glyph: string; tone: string; label: string }> = {
  ok: { glyph: "✓", tone: "text-mint border-mint/40", label: "Done" },
  error: { glyph: "!", tone: "text-blood border-blood/40", label: "Error" },
  info: { glyph: "i", tone: "text-lilac border-lilac/40", label: "Note" },
};

let next = 0;

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);

  useEffect(() => {
    const on = (e: Event) => {
      const { text, tone } = (e as CustomEvent<Omit<Item, "id">>).detail;
      const id = ++next;
      setItems((list) => [...list.filter((t) => t.text !== text), { id, text, tone }].slice(-3));
      // Errors stay longer: they usually ask the reader to do something.
      setTimeout(() => setItems((list) => list.filter((t) => t.id !== id)), tone === "error" ? 7000 : 4500);
    };
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);

  // Above the phone tab bar; bottom right on wider screens.
  return (
    <div className="pointer-events-none fixed inset-x-3 bottom-20 z-[90] flex flex-col items-stretch gap-2 md:inset-x-auto md:right-6 md:bottom-6 md:w-[360px]">
      {items.map((t) => {
        const icon = ICON[t.tone];
        return (
          <div key={t.id} role={t.tone === "error" ? "alert" : "status"} className="enter pointer-events-auto flex items-start gap-3 rounded-[10px] border border-edge bg-panel p-3 text-sm text-chalk shadow-2xl">
            <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${icon.tone}`}>
              {icon.glyph}
            </span>
            <p className="min-w-0 flex-1 pt-0.5">
              <span className="sr-only">{icon.label}: </span>
              {t.text}
            </p>
            <button
              type="button"
              onClick={() => setItems((list) => list.filter((x) => x.id !== t.id))}
              aria-label="Dismiss"
              className="grid size-6 shrink-0 place-items-center rounded-md text-fog hover:bg-raise hover:text-chalk"
            >
              <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
                <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
              </svg>
            </button>
          </div>
        );
      })}
    </div>
  );
}
