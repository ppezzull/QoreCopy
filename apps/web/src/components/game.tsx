import Link from "next/link";
// Game pieces over real trader data (rules in lib/game.ts): a level hex, an XP bar to the next level, a
// rarity tag, milestone badges, and the collectible player card that puts them together.
import { Avatar } from "@/components/avatar";
import { LivePnl } from "@/components/live-pnl";
import { fmtNum, short } from "@/lib/format";
import { badges, level, tier } from "@/lib/game";
import type { Leader, Swap } from "@/lib/types";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

export function LevelBadge({ swaps, small = false }: { swaps: number; small?: boolean }) {
  const l = level(swaps);
  return (
    <span
      className={`lv-badge ${small ? "lv-sm" : ""}`}
      title={`Level ${l.level}: ${fmtNum(swaps)} on-chain swaps. Level ${l.level + 1} at ${fmtNum(l.to)}.`}
      role="img"
      aria-label={`Level ${l.level}`}
    >
      {l.level}
    </span>
  );
}

export function XpBar({ swaps }: { swaps: number }) {
  const l = level(swaps);
  const pct = Math.round(l.progress * 100);
  return (
    <div className="mt-3">
      <div className="flex items-baseline justify-between font-pixel text-[11px] leading-none text-fog">
        <span>LV {l.level}</span>
        <span>
          {fmtNum(swaps)}/{fmtNum(l.to)}
        </span>
      </div>
      <div
        className="mt-1.5 h-2 overflow-hidden rounded-[2px] bg-white/10"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        aria-label={`Level ${l.level}: ${fmtNum(swaps)} of ${fmtNum(l.to)} swaps for level ${l.level + 1}`}
      >
        <div className="xp-fill barfill h-full" style={{ width: `${Math.max(4, pct)}%` }} />
      </div>
    </div>
  );
}

export function RarityTag({ volQOR }: { volQOR: number }) {
  const t = tier(volQOR);
  return (
    <span
      className="rarity-tag font-pixel"
      style={{ "--rar": `var(--color-${t.tier})` } as React.CSSProperties}
      title={`${t.label}: rarity from QOR volume (rare from 10k, epic from 100k, legendary from 1M)`}
    >
      {t.label}
    </span>
  );
}

export function BadgeChips({ l, max = 3 }: { l: Leader; max?: number }) {
  const list = badges(l).slice(0, max);
  if (!list.length) return null;
  return (
    <span className="mt-2 flex flex-wrap gap-1">
      {list.map((b) => (
        <span key={b.id} className="badge-chip" title={b.why}>
          {b.label}
        </span>
      ))}
    </span>
  );
}

// A followed trader as a collectible card, edged in its rarity colour.
export function PlayerCard({ l, swaps, api }: { l: Leader; swaps: Swap[]; api: string }) {
  const t = tier(l.volQOR);
  return (
    <Link href={`/leaders/${l.addr}`} className="player-card lift block rounded-2xl p-3" style={{ "--rar": `var(--color-${t.tier})` } as React.CSSProperties}>
      <span className="flex items-center gap-3">
        <span className="relative shrink-0">
          <Avatar addr={l.addr} size={46} />
          <span className="absolute -bottom-1.5 -right-2">
            <LevelBadge swaps={l.n} small />
          </span>
        </span>
        <span className="min-w-0">
          <span className="block truncate font-semibold">{short(l.addr, 10)}</span>
          <RarityTag volQOR={l.volQOR} />
        </span>
      </span>
      <XpBar swaps={l.n} />
      <span className="mt-2 flex items-baseline justify-between text-xs">
        <span className="text-fog">{fmtNum(l.n)} swaps</span>
        <span className="font-semibold text-xp">{compact.format(l.volQOR)} QOR</span>
      </span>
      <span className="block">
        <LivePnl api={api} addr={l.addr} initial={swaps} compact />
      </span>
      <BadgeChips l={l} />
    </Link>
  );
}
