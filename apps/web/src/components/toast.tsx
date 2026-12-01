"use client";

import { useEffect, useRef, useState } from "react";

// Toasts: the one place the app reports how an action went (follow, unfollow, stop, sign-in, permission).
// Call toast() from anywhere on the client; the Toaster in the layout shows it. Each toast carries an icon
// and words, never colour alone. Two live regions stay in the page at all times (errors assertive, the
// rest polite), so screen readers announce a toast added into them. Hover or focus pauses the timers.

type Tone = "ok" | "error" | "info";
type Item = { id: number; text: string; tone: Tone; until: number };
const EVENT = "qorecopy:toast";

export function toast(text: string, tone: Tone = "info") {
  window.dispatchEvent(new CustomEvent<{ text: string; tone: Tone }>(EVENT, { detail: { text, tone } }));
}

const ICON: Record<Tone, { glyph: string; tone: string; label: string }> = {
  ok: { glyph: "✓", tone: "text-mint border-mint/40", label: "Done" },
  error: { glyph: "!", tone: "text-blood border-blood/40", label: "Error" },
  info: { glyph: "i", tone: "text-lilac border-lilac/40", label: "Note" },
};

let next = 0;

export function Toaster() {
  const [items, setItems] = useState<Item[]>([]);
  const paused = useRef(false);

  useEffect(() => {
    const on = (e: Event) => {
      const { text, tone } = (e as CustomEvent<{ text: string; tone: Tone }>).detail;
      // Errors stay longer: they usually ask the reader to do something.
      const item = { id: ++next, text, tone, until: Date.now() + (tone === "error" ? 7000 : 4500) };
      setItems((list) => [...list.filter((t) => t.text !== text), item].slice(-3));
    };
    // One clock for all toasts; while the stack is hovered or focused, every deadline moves forward.
    const tick = setInterval(() => {
      if (paused.current) setItems((list) => list.map((t) => ({ ...t, until: t.until + 500 })));
      else setItems((list) => (list.some((t) => t.until <= Date.now()) ? list.filter((t) => t.until > Date.now()) : list));
    }, 500);
    window.addEventListener(EVENT, on);
    return () => {
      clearInterval(tick);
      window.removeEventListener(EVENT, on);
    };
  }, []);

  const dismiss = (id: number) => setItems((list) => list.filter((x) => x.id !== id));
  const card = (t: Item) => {
    const icon = ICON[t.tone];
    return (
      <div key={t.id} className="enter pointer-events-auto flex items-start gap-3 rounded-[10px] border border-edge bg-panel p-3 text-sm text-chalk shadow-2xl">
        <span aria-hidden="true" className={`grid size-6 shrink-0 place-items-center rounded-full border text-xs font-bold ${icon.tone}`}>
          {icon.glyph}
        </span>
        <p className="min-w-0 flex-1 pt-0.5">
          <span className="sr-only">{icon.label}: </span>
          {t.text}
        </p>
        <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="grid size-6 shrink-0 place-items-center rounded-md text-fog hover:bg-raise hover:text-chalk">
          <svg viewBox="0 0 16 16" className="size-3" aria-hidden="true">
            <path d="M3 3l10 10M13 3L3 13" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    );
  };

  // Above the phone tab bar; bottom right on wider screens.
  return (
    <div
      className="pointer-events-none fixed inset-x-3 bottom-20 z-[90] flex flex-col gap-2 md:inset-x-auto md:right-6 md:bottom-6 md:w-[360px]"
      onMouseEnter={() => (paused.current = true)}
      onMouseLeave={() => (paused.current = false)}
      onFocus={() => (paused.current = true)}
      onBlur={() => (paused.current = false)}
    >
      <div role="alert" className="flex flex-col gap-2">
        {items.filter((t) => t.tone === "error").map(card)}
      </div>
      <div role="status" aria-live="polite" className="flex flex-col gap-2">
        {items.filter((t) => t.tone !== "error").map(card)}
      </div>
    </div>
  );
}
