"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

// v2: step 3 changed (shared daily cap), so a "done" flag from v1 no longer hides the tour.
const KEY = "qorecopy:tour:v2";
const EVENT = "qorecopy:tour";

// Restarts the tour from anywhere on the home page.
export function TourButton({ className }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event(EVENT))}>
      Take the tour
    </button>
  );
}

type Step = {
  target?: string; // value of a data-tour attribute; no target means a centered card
  tab?: "traders" | "feed"; // Discover tab to open before measuring
  title: string;
  text: string;
};

export const STEPS: Step[] = [
  {
    title: "Welcome to QoreCopy",
    // Says only what runs today: README status, no copy sent yet, fixed limits (no limit control in the UI).
    text: "Pick a trader to follow. QoreCopy tries to copy each of their swaps from your own funds, under fixed limits, and skips any swap that breaks a rule. Each copy is designed to write a receipt in the same transaction. On testnet, no copy has been sent yet.",
  },
  {
    target: "traders",
    tab: "traders",
    title: "Pick a trader",
    text: "This is the leaderboard, built from chain history. Open a trader to see their swaps.",
  },
  {
    target: "follow-toggle",
    tab: "traders",
    title: "Follow a trader",
    text: "Connect QoreX first, then Follow: the daemon copies that trader from your wallet. You can follow up to 2 traders at a time. Each copy has a fixed size, with at most one copy per minute and a 30 QOR daily budget for each trader you follow, kept by the daemon. Unfollow stops it.",
  },
  {
    target: "feed",
    tab: "feed",
    title: "The copies feed",
    text: "The latest swaps by followed traders show up here as copied, skipped or failed. A skipped swap names the rule that stopped it.",
  },
  {
    target: "chart",
    title: "QOR price at one trader's swaps",
    text: "Hover or tap a point to read it. On a computer, drag across the chart to zoom into those blocks.",
  },
  {
    target: "live",
    title: "Watching live",
    text: "The dashboard follows the chain live. The block height and the feed update by themselves.",
  },
  {
    target: "nav-how",
    title: "That is the tour",
    text: "To see it again, press Take the tour under the headline, or open How.",
  },
];

const PAD = 6;
const GAP = 12;

// First element with this data-tour value that is actually on screen (hidden ones have no box).
function find(name?: string): HTMLElement | null {
  if (!name) return null;
  for (const el of document.querySelectorAll<HTMLElement>(`[data-tour="${name}"]`)) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

function mark(done: boolean) {
  try {
    if (done) localStorage.setItem(KEY, "done");
  } catch {
    /* storage can be blocked */
  }
}

export function Tour() {
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const [settled, setSettled] = useState(false); // the card slides between steps, but never flies in from the corner
  const card = useRef<HTMLDivElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const targetEl = useRef<HTMLElement | null>(null);

  // First visit, /#tour, or the Take the tour button.
  useEffect(() => {
    const start = () => {
      opener.current = document.activeElement as HTMLElement | null;
      setStep(0);
      setPos(null);
      setSettled(false);
      setOpen(true);
    };
    let seen = false;
    try {
      seen = localStorage.getItem(KEY) !== null;
    } catch {
      /* treat as unseen */
    }
    // /#tour starts it. A hash, not ?tour=1: Next's router keeps its own copy of the query and puts it
    // back on refresh, while the hash it leaves alone. It is dropped at once, so a reload does not restart it.
    const forced = () => {
      if (window.location.hash !== "#tour") return false;
      history.replaceState(null, "", window.location.pathname + window.location.search);
      return true;
    };
    const onHash = () => {
      if (forced()) start();
    };
    // No timer: a late dialog is the page's largest paint, and it shifts layout when it lands.
    if (forced() || !seen) start();
    window.addEventListener(EVENT, start);
    window.addEventListener("hashchange", onHash);
    return () => {
      window.removeEventListener(EVENT, start);
      window.removeEventListener("hashchange", onHash);
    };
  }, []);

  const close = useCallback(() => {
    mark(true);
    window.dispatchEvent(new Event("qorecopy:toured")); // ticks the quest without a reload
    setOpen(false);
    opener.current?.focus?.();
  }, []);

  const measure = useCallback(() => {
    const el = targetEl.current;
    setRect(el && el.isConnected ? el.getBoundingClientRect() : null);
  }, []);

  // Open the right tab, find the target, scroll it into view.
  useEffect(() => {
    if (!open) return;
    const s = STEPS[step];
    if (s.tab) {
      const tab = document.getElementById(`tab-${s.tab}`);
      if (tab && tab.getAttribute("aria-selected") !== "true") tab.click();
    }
    const t = setTimeout(() => {
      const el = find(s.target);
      targetEl.current = el;
      if (el) {
        const tall = el.getBoundingClientRect().height > window.innerHeight * 0.5;
        el.scrollIntoView({ block: tall ? "start" : "center", behavior: "instant" });
        if (tall) window.scrollBy({ top: -72, behavior: "instant" });
      }
      measure();
    }, 60);
    return () => clearTimeout(t);
  }, [open, step, measure]);

  useEffect(() => {
    if (!open) return;
    let raf = 0;
    const on = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(measure);
    };
    window.addEventListener("resize", on);
    window.addEventListener("scroll", on, true);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", on);
      window.removeEventListener("scroll", on, true);
    };
  }, [open, measure]);

  // The page stays still behind the open tour (the tour's own scrollIntoView still works on a hidden overflow).
  useEffect(() => {
    if (!open) return;
    const root = document.documentElement;
    const prev = root.style.overflow;
    root.style.overflow = "hidden";
    return () => {
      root.style.overflow = prev;
    };
  }, [open]);

  // Place the card next to the target, always inside the viewport.
  useLayoutEffect(() => {
    if (!open || !card.current) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = card.current.offsetWidth;
    const h = card.current.offsetHeight;
    const clamp = (v: number, max: number) => Math.max(GAP, Math.min(v, max - GAP));
    if (!rect) {
      setPos({ top: Math.max(GAP, (vh - h) / 2), left: Math.max(GAP, (vw - w) / 2) });
      return;
    }
    const left = clamp(rect.left, vw - w + GAP);
    const top = clamp(rect.top, vh - h + GAP);
    const below = rect.bottom + PAD + GAP;
    const above = rect.top - PAD - GAP - h;
    if (below + h <= vh - GAP) setPos({ top: below, left });
    else if (above >= GAP) setPos({ top: above, left });
    else if (rect.right + PAD + GAP + w <= vw - GAP) setPos({ top: clamp(top, vh - h + GAP), left: rect.right + PAD + GAP });
    else if (rect.left - PAD - GAP - w >= GAP) setPos({ top, left: rect.left - PAD - GAP - w });
    else setPos({ top: vh - h - GAP, left: Math.max(GAP, (vw - w) / 2) });
  }, [open, rect, step]);

  // Focus the card on every step. The card stays at opacity 0 until it has a position.
  const placed = pos !== null;
  useEffect(() => {
    if (!open || !placed) return;
    card.current?.focus({ preventScroll: true });
    setSettled(true);
  }, [open, step, placed]);

  if (!open || typeof document === "undefined") return null;

  const s = STEPS[step];
  const last = step === STEPS.length - 1;

  function onKeyDown(e: React.KeyboardEvent) {
    if (e.key === "Escape") {
      e.preventDefault();
      close();
    } else if (e.key === "Tab" && card.current) {
      const items = card.current.querySelectorAll<HTMLElement>("button");
      const first = items[0];
      const end = items[items.length - 1];
      if (e.shiftKey && (document.activeElement === first || document.activeElement === card.current)) {
        e.preventDefault();
        end.focus();
      } else if (!e.shiftKey && document.activeElement === end) {
        e.preventDefault();
        first.focus();
      }
    }
  }

  const btn =
    "min-h-8 min-w-8 rounded-xl px-3 py-1.5 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-aqua";

  return createPortal(
    <div className="pointer-events-none fixed inset-0 z-[100]">
      {/* Dims the page. Clicks pass through, so Follow works while this step is open. */}
      <div className={`absolute inset-0 ${rect ? "" : "bg-black/65"}`} aria-hidden="true" />
      {rect && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 rounded-2xl border border-aqua motion-safe:transition-transform motion-safe:duration-200"
          style={{
            transform: `translate(${rect.left - PAD}px, ${rect.top - PAD}px)`,
            width: rect.width + PAD * 2,
            height: rect.height + PAD * 2,
            boxShadow: "0 0 0 9999px rgba(0,0,0,0.65)",
          }}
        />
      )}
      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        tabIndex={-1}
        onKeyDown={onKeyDown}
        className={`pointer-events-auto fixed w-[min(340px,calc(100vw-24px))] rounded-2xl border border-edge bg-panel p-5 text-chalk shadow-2xl outline-none transition-opacity motion-reduce:transition-none motion-safe:duration-200 ${settled ? "motion-safe:transition-[transform,opacity]" : ""}`}
        style={{ top: 0, left: 0, transform: `translate(${pos?.left ?? 0}px, ${pos?.top ?? 0}px)`, opacity: pos ? 1 : 0 }}
      >
        <p className="font-mono text-xs text-fog">
          {step + 1} of {STEPS.length}
        </p>
        <h2 id="tour-title" className="font-display mt-1 text-xl font-bold">
          {s.title}
        </h2>
        <p className="mt-2 text-sm text-fog">{s.text}</p>
        <div className="mt-4 flex items-center gap-2">
          <button type="button" onClick={close} className={`${btn} text-fog hover:text-chalk`}>
            Skip
          </button>
          <span className="ml-auto flex gap-2">
            {step > 0 && (
              <button
                type="button"
                onClick={() => setStep(step - 1)}
                className={`${btn} border border-edge bg-raise hover:border-aqua hover:text-aqua`}
              >
                Back
              </button>
            )}
            <button
              type="button"
              onClick={() => (last ? close() : setStep(step + 1))}
              className={`${btn} bg-brand text-on-brand hover:opacity-90`}
            >
              {last ? "Finish" : "Next"}
            </button>
          </span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
