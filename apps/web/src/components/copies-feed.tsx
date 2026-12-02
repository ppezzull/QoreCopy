"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Avatar } from "@/components/avatar";
import { Pill, TokenIcon, type PillTone } from "@/components/fomo";
import { TxLink } from "@/components/tx";
import { useHealthStream } from "@/components/live";
import { explorerTx, fmtAgo, fmtAmount, fmtBps, short } from "@/lib/format";
import { RULES, ruleSentence } from "@/lib/rules";
import type { Copy } from "@/lib/types";

// Status is always a word in a pill, never colour alone.
const STATUS: Record<Copy["status"], { tone: PillTone; word: string }> = {
  copied: { tone: "blue", word: "Copied" },
  skipped: { tone: "orange", word: "Skipped" },
  failed: { tone: "red", word: "Failed" },
};

// One row of the feed, FOMO style: avatar, name, status pill, time; the swap on the line below;
// for a copy, an inner card with what we did.
export function FeedItem({ copy, trader, fresh, order }: { copy: Copy; trader?: string; fresh?: boolean; order?: number }) {
  const who = copy.trader || trader || copy.followerId;
  const s = STATUS[copy.status];
  const traderTx = explorerTx(copy.traderTxHash);
  return (
    <article
      className={`flex gap-3 rounded-lg border-b border-edge px-2 py-3 transition-colors last:border-b-0 hover:bg-white/[0.025] ${fresh ? "enter" : "rise"}`}
      style={order === undefined ? undefined : ({ "--i": Math.min(order, 10) } as React.CSSProperties)}
    >
      <Avatar addr={who} size={32} />
      <div className="min-w-0 flex-1">
        <header className="flex items-center gap-2">
          {trader ? (
            <Link href={`/leaders/${trader}`} className="font-semibold truncate hover:underline" title={trader}>
              {short(trader, 10)}
            </Link>
          ) : (
            <span className="font-semibold truncate">{who}</span>
          )}
          <Pill tone={s.tone}>{s.word}</Pill>
          <span className="ml-auto text-xs text-fog whitespace-nowrap" suppressHydrationWarning>
            {traderTx ? (
              <a href={traderTx} className="hover:text-chalk" title={`Trader transaction ${copy.traderTxHash}`} suppressHydrationWarning>
                {fmtAgo(copy.at)}
              </a>
            ) : (
              fmtAgo(copy.at)
            )}
          </span>
        </header>

        <p className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm">
          <TokenIcon token={copy.tokenIn} />
          <span className="font-semibold">{copy.tokenIn}</span>
          <span className="text-fog" aria-hidden="true">→</span>
          <span className="sr-only">to</span>
          <TokenIcon token={copy.tokenOut} />
          <span className="font-semibold">{copy.tokenOut}</span>
          <span className="num ml-1">{fmtAmount(copy.amountIn, copy.tokenIn)}</span>
          <span className="text-fog">{copy.tokenIn}</span>
        </p>

        {copy.status === "copied" ? (
          <div className="mt-2 rounded-lg border border-edge bg-ink/60 px-3 py-2.5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-fog">We copied</p>
                <p className="font-semibold">
                  {fmtAmount(copy.copyAmountIn, copy.tokenIn)} {copy.tokenIn}
                  <span className="text-fog font-normal"> → {fmtAmount(copy.copyAmountOut, copy.tokenOut)} {copy.tokenOut}</span>
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-fog">Lag cost</p>
                <p className={`font-semibold ${copy.lagBps !== null && copy.lagBps > 0 ? "text-rust" : "text-mint"}`}>
                  {fmtBps(copy.lagBps)}
                </p>
              </div>
            </div>
            <p className="mt-2 flex flex-wrap items-center gap-2 text-xs text-fog">
              min out {fmtAmount(copy.minOut, copy.tokenOut)} · our tx <TxLink hash={copy.txHash} />
              {copy.receiptNote && <span className="receipt">{copy.receiptNote}</span>}
            </p>
          </div>
        ) : copy.status === "skipped" ? (
          <div className="mt-2 rounded-lg border border-edge bg-ink/60 px-3 py-2.5">
            <p className="text-xs text-fog">Stopped by</p>
            <p className="font-semibold">
              Rule {copy.rule ?? "?"} · {ruleSentence(copy.rule)}
            </p>
            <p className="mt-1 text-sm text-fog">{RULES.find((r) => r.n === copy.rule)?.why ?? "This swap was not copied."}</p>
            <p className="mt-2 text-xs text-fog">
              pool {copy.poolId}
              {copy.reason && <span className="data"> · {copy.reason}</span>}
            </p>
          </div>
        ) : (
          <p className="mt-1.5 text-sm text-blood">
            {copy.reason ?? "The copy failed."}
            {copy.txHash && <span className="text-fog"> · our tx <TxLink hash={copy.txHash} /></span>}
          </p>
        )}
      </div>
    </article>
  );
}

// Live feed: server-rendered list, then SSE events prepend new rows.
export function CopiesFeed({
  initial,
  traders,
  api,
  limit = 50,
  filters = false,
  empty,
}: {
  initial: Copy[];
  traders: Record<string, string>;
  api: string;
  limit?: number;
  /** Show the All / Copied / Skipped / Failed chips. */
  filters?: boolean;
  /** What to say when there is no row at all. */
  empty?: React.ReactNode;
}) {
  const [only, setOnly] = useState<Copy["status"] | "all">("all");
  const [copies, setCopies] = useState<Copy[]>(initial);
  const [freshIds, setFreshIds] = useState<Set<number>>(new Set());
  // Rows present at load come in one after another; the order is fixed so later arrivals do not replay it.
  const [loadOrder] = useState(() => new Map(initial.map((c, i) => [c.id, i])));
  // Sign-in refreshes the server list (the totals) without remounting this component, so the first
  // snapshot would stay on screen. Adopt the server list when it changes. A live row that arrives
  // after that stays, until the next refresh includes it.
  const initialKey = initial.map((c) => `${c.id}:${c.status}:${c.txHash ?? ""}`).join(",");
  useEffect(() => {
    setCopies((prev) => {
      if (prev.length === initial.length && prev.every((c, i) => c.id === initial[i]?.id && c.status === initial[i]?.status && c.txHash === initial[i]?.txHash)) return prev;
      return initial;
    });
  }, [initialKey, initial]);
  // The stream carries every account. A row stays only when it belongs to a follow of the signed-in wallet.
  const allowed = Object.keys(traders).join(",");
  const onCopyEvent = useMemo(
    () => (_event: string, data: string) => {
      try {
        const copy = JSON.parse(data) as Copy;
        if (!traders[copy.followerId]) return;
        setCopies((prev) => [copy, ...prev.filter((c) => c.id !== copy.id)].slice(0, 50));
        setFreshIds((prev) => new Set(prev).add(copy.id));
      } catch {
        /* ignore malformed frames */
      }
    },
    // `allowed` changes when the signed-in follows change, including the step down to nobody.
    [allowed, traders],
  );
  const shown = copies.filter((c) => traders[c.followerId]);
  const visible = only === "all" ? shown : shown.filter((c) => c.status === only);
  const { connected } = useHealthStream(api, onCopyEvent);

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 px-2 pt-3 pb-1">
        <p className="flex items-center gap-2 text-xs" role="status">
          {connected ? (
            <>
              <span className="pulse text-mint" aria-hidden="true" />
              <span className="text-mint">Live</span>
            </>
          ) : (
            <span className="text-rust">Stream interrupted, showing the last known copies</span>
          )}
        </p>
        {filters && shown.length > 0 && (
          <div role="group" aria-label="Show" className="ml-auto flex rounded-md border border-edge bg-ink p-0.5">
            {(["all", "copied", "skipped", "failed"] as const).map((k) => {
              const n = k === "all" ? shown.length : shown.filter((c) => c.status === k).length;
              const on = only === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={on}
                  onClick={() => setOnly(k)}
                  className={`rounded-[3px] px-2.5 py-1 text-xs font-semibold leading-4 transition-colors [@media(pointer:coarse)]:px-3 [@media(pointer:coarse)]:py-2 ${
                    on ? "bg-aqua text-ink" : "text-fog hover:text-chalk"
                  }`}
                >
                  {k === "all" ? "All" : STATUS[k].word} <span className="data opacity-70">{n}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>
      {/* The live region is always present, so the first arrival is announced too. */}
      <div aria-live="polite" aria-relevant="additions">
        {shown.length === 0 ? (
          <div className="mx-auto max-w-sm px-2 py-10 text-center text-sm text-fog">
            {empty ?? "No copies yet. When a followed trader swaps, it shows up here with what we did."}
          </div>
        ) : visible.length === 0 ? (
          <p className="px-2 py-10 text-center text-sm text-fog">No {STATUS[only as Copy["status"]].word.toLowerCase()} copies in this list.</p>
        ) : (
          visible.slice(0, limit).map((copy) => (
            <FeedItem key={copy.id} copy={copy} trader={traders[copy.followerId]} fresh={freshIds.has(copy.id)} order={loadOrder.get(copy.id)} />
          ))
        )}
      </div>
    </div>
  );
}
