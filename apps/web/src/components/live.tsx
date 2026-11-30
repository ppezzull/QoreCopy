"use client";

import { useEffect, useState } from "react";
import type { Health } from "@/lib/types";

// One hook, one EventSource per component that needs it. The daemon API
// allows cross-origin GET from localhost, so the browser connects directly.
export function useHealthStream(api: string, onCopyEvent?: (event: string, data: string) => void) {
  const [health, setHealth] = useState<Health | null>(null);
  const [connected, setConnected] = useState(false);

  useEffect(() => {
    let source: EventSource | null = null;
    let closed = false;
    const open = () => {
      source = new EventSource(`${api}/copies/stream`);
      source.addEventListener("health", (e) => {
        try {
          setHealth(JSON.parse((e as MessageEvent).data) as Health);
          setConnected(true);
        } catch {
          /* ignore malformed frames */
        }
      });
      if (onCopyEvent) {
        for (const name of ["copy", "skip", "failed"]) {
          source.addEventListener(name, (e) => onCopyEvent(name, (e as MessageEvent).data));
        }
      }
      source.onopen = () => setConnected(true);
      source.onerror = () => {
        setConnected(false);
        // EventSource retries on its own; after a failed close, reconnect.
        if (source && source.readyState === EventSource.CLOSED && !closed) {
          source.close();
          setTimeout(open, 3000);
        }
      };
    };
    open();
    return () => {
      closed = true;
      source?.close();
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
  return watching === "live" ? "text-mint" : "text-gold";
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

// Big status readout for the home hero.
export function LiveStatus({ api, initial }: { api: string; initial: Health | null }) {
  const { health, connected } = useHealthStream(api);
  const h = connected ? health : initial;
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
      <span className="text-fog">
        Block{" "}
        <span className="data text-chalk" role="status">
          {h ? h.blockHeight.toLocaleString("en-US") : "-"}
        </span>
      </span>
      <span className="text-fog">
        Eye{" "}
        <span className={`data ${tone(connected, h?.watching ?? null)}`}>
          {h ? WATCHING_LABEL[h.watching] : "unknown"}
        </span>
      </span>
      <span className="text-fog">
        Level <span className="data text-chalk">{h ? h.level : "-"}</span>
      </span>
    </div>
  );
}
