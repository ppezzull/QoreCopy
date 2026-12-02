"use client";

import { useEffect, useState } from "react";
import { CountUp } from "@/components/count-up";
import { QuantumOrb } from "@/components/quantum-orb";
import type { Health } from "@/lib/types";

// One EventSource per page, shared by every component that listens. Browsers cap connections
// per origin at six, so one stream per component runs out fast. The daemon API allows
// cross-origin GET from localhost, so the browser connects directly.
type Listener = (event: string, data: string) => void;
const hub: {
  api: string | null;
  source: EventSource | null;
  listeners: Set<Listener>;
  health: Health | null;
  connected: boolean;
  settled: boolean; // the stream has answered once (opened, sent health, or failed), so the state shown is real
  retry: ReturnType<typeof setTimeout> | null;
} = { api: null, source: null, listeners: new Set(), health: null, connected: false, settled: false, retry: null };

const tell = (event: string, data: string) => hub.listeners.forEach((l) => l(event, data));

function openHub(api: string) {
  const source = new EventSource(`${api}/copies/stream`);
  hub.api = api;
  hub.source = source;
  for (const name of ["health", "copy", "skip", "failed", "follower"]) {
    source.addEventListener(name, (e) => {
      const data = (e as MessageEvent).data as string;
      if (name === "health") {
        try {
          hub.health = JSON.parse(data) as Health;
          hub.connected = true;
          hub.settled = true;
        } catch {
          return; // ignore malformed frames
        }
      }
      tell(name, data);
    });
  }
  source.onopen = () => {
    hub.connected = true;
    hub.settled = true;
    tell("open", "");
  };
  source.onerror = () => {
    hub.connected = false;
    hub.settled = true;
    tell("error", "");
    // EventSource retries on its own; after a hard close, reconnect while someone listens.
    if (source.readyState === EventSource.CLOSED && hub.source === source) {
      hub.retry = setTimeout(() => hub.listeners.size && openHub(api), 3000);
    }
  };
}

function closeHub() {
  if (hub.retry) clearTimeout(hub.retry);
  hub.source?.close();
  hub.source = null;
  hub.connected = false;
  // A later reopen starts from "nothing heard yet", so the skeleton shows again instead of "not connected".
  hub.settled = false;
  hub.health = null;
}

export function useHealthStream(api: string, onCopyEvent?: (event: string, data: string) => void) {
  // The first render matches the server's HTML (nothing heard yet); the effect below syncs from the hub at
  // once. Starting from the hub's state broke hydration whenever a block arrived before this component hydrated.
  const [health, setHealth] = useState<Health | null>(null);
  const [connected, setConnected] = useState(false);
  const [settled, setSettled] = useState(false);

  useEffect(() => {
    const listener: Listener = (event, data) => {
      setHealth(hub.health);
      setConnected(hub.connected);
      setSettled(hub.settled);
      if (onCopyEvent && (event === "copy" || event === "skip" || event === "failed")) onCopyEvent(event, data);
    };
    hub.listeners.add(listener);
    if (!hub.source || hub.api !== api) {
      closeHub();
      openHub(api);
    }
    listener("sync", "");
    return () => {
      hub.listeners.delete(listener);
      if (hub.listeners.size === 0) closeHub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api]);

  return { health, connected, settled };
}

const WATCHING_LABEL: Record<Health["watching"], string> = {
  live: "watching live",
  polling: "polling",
  down: "eye down",
};

function tone(connected: boolean, watching: Health["watching"] | null): string {
  if (!connected || watching === null || watching === "down") return "text-rust";
  return watching === "live" ? "text-mint" : "text-brand";
}

export function HealthPill({ api }: { api: string }) {
  const { health, connected, settled } = useHealthStream(api);
  const label = connected && health ? WATCHING_LABEL[health.watching] : "daemon not connected";
  // Until the stream answers, a skeleton: no "daemon not connected" flash before it connects.
  if (!settled) return <span role="status" aria-label="Connecting to the daemon" className="skeleton block h-7 w-7 rounded-full sm:w-[118px]" />;
  return (
    <span
      role="status"
      className={`status ${tone(connected, health?.watching ?? null)}`}
      title={connected && health ? `Block ${health.blockHeight}, level ${health.level}` : undefined}
    >
      {/* Phones show the dot alone; the words stay for screen readers. */}
      <span className="sr-only sm:not-sr-only">{label}</span>
    </span>
  );
}

// The live block height and eye status, for the home hero card.
export function LiveBlock({ api, initial }: { api: string; initial: Health | null }) {
  const { health, connected } = useHealthStream(api);
  const h = (connected ? health : null) ?? initial;
  return (
    <div>
      <p className="label flex items-center gap-1.5">
        {h?.watching === "live" && <span className="pulse !size-1.5 text-mint" aria-hidden="true" />}
        Block, {h ? WATCHING_LABEL[h.watching] : "daemon not connected"}
      </p>
      <p className="stat-value">{h ? <CountUp value={Number(h.blockHeight)} duration={700} /> : "-"}</p>
    </div>
  );
}

// The hero's WebGL lattice, pulsing on each new block. Sits behind the card's content.
export function HeroOrb({ api, initial }: { api: string; initial: Health | null }) {
  const { health, connected } = useHealthStream(api);
  const h = (connected ? health : null) ?? initial;
  return (
    <QuantumOrb
      pulse={h ? Number(h.blockHeight) : null}
      className="absolute -right-28 -top-10 h-[600px] w-[640px] opacity-90 md:-right-16 [mask-image:radial-gradient(closest-side,black_65%,transparent)]"
    />
  );
}
