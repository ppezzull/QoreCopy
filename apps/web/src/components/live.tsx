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
  retry: ReturnType<typeof setTimeout> | null;
} = { api: null, source: null, listeners: new Set(), health: null, connected: false, retry: null };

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
        } catch {
          return; // ignore malformed frames
        }
      }
      tell(name, data);
    });
  }
  source.onopen = () => {
    hub.connected = true;
    tell("open", "");
  };
  source.onerror = () => {
    hub.connected = false;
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
}

export function useHealthStream(api: string, onCopyEvent?: (event: string, data: string) => void) {
  const [health, setHealth] = useState<Health | null>(hub.health);
  const [connected, setConnected] = useState(hub.connected);

  useEffect(() => {
    const listener: Listener = (event, data) => {
      setHealth(hub.health);
      setConnected(hub.connected);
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

  return { health, connected };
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
  const { health, connected } = useHealthStream(api);
  const label = connected && health ? WATCHING_LABEL[health.watching] : "daemon not connected";
  return (
    <span
      role="status"
      className={`data text-xs border border-edge rounded-full px-3 py-1 ${tone(connected, health?.watching ?? null)}`}
      title={connected && health ? `Block ${health.blockHeight}, level ${health.level}` : undefined}
    >
      {label}
    </span>
  );
}

// The live block height and eye status, for the home hero card.
export function LiveBlock({ api, initial }: { api: string; initial: Health | null }) {
  const { health, connected } = useHealthStream(api);
  const h = (connected ? health : null) ?? initial;
  return (
    <div>
      <p className="relative flex items-center gap-2 text-sm text-white/80">
        {h?.watching === "live" && <span className="pulse text-mint" aria-hidden="true" />}
        {h ? WATCHING_LABEL[h.watching] : "daemon not connected"} · block
      </p>
      <p className="relative font-display text-4xl md:text-5xl font-bold tracking-tight text-white">
        {h ? <CountUp value={Number(h.blockHeight)} duration={700} /> : "-"}
      </p>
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
