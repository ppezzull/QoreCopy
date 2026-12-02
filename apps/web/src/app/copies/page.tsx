import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { EditFollow } from "@/components/follow";
import { CopiesFeed } from "@/components/copies-feed";
import { Down } from "@/components/down";
import { IsoCopy } from "@/components/iso";
import { PageHero } from "@/components/page-hero";
import { Bars, Panel, StatTile, ruleRows } from "@/components/panels";
import { browserApi, getJson } from "@/lib/api";
import { getMe } from "@/lib/session";
import "@/app/scroll.css";
import { fmtUqor, short } from "@/lib/format";
import type { Copy } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CopiesPage() {
  const copiesRes = await getJson<{ copies: Copy[] }>("/copies");

  // The feed and the budgets belong to the connected wallet.
  const me = await getMe();
  const followers = me ? me.follows : [];
  const mineIds = new Set(followers.map((f) => f.id));
  const copies = (copiesRes?.copies ?? []).filter((c) => mineIds.has(c.followerId));
  const traders: Record<string, string> = {};
  for (const f of followers) traders[f.id] = f.trader;
  const count = (status: Copy["status"]) => copies.filter((c) => c.status === status).length;

  return (
    <div className="space-y-6">
      <div aria-hidden="true" className="sv-progress" />
      <PageHero label="every swap, every decision" title="Copy feed" art={<IsoCopy />}>
        <p>
          Every attempted copy, newest first. A copied row carries our transaction hash and the receipt
          written in that same transaction. A skipped row says which rule stopped it.
        </p>
      </PageHero>
      {copiesRes === null ? (
        <Down what="The copy feed" />
      ) : (
        <div className="space-y-4">
          <section aria-label="Totals" className="sv-card grid grid-cols-2 gap-3 md:grid-cols-4">
            <StatTile label="Followed swaps seen" value={copies.length} />
            <StatTile label="Copied" value={count("copied")} />
            <StatTile label="Skipped" value={count("skipped")} tone={count("skipped") ? "text-rust" : "text-chalk"} />
            <StatTile label="Failed" value={count("failed")} tone={count("failed") ? "text-blood" : "text-chalk"} />
          </section>
        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
          <section className="rise glass min-w-0">
            <div className="phead">
              <h2>Copy feed</h2>
              <span className="text-xs text-fog">newest first</span>
            </div>
            <div className="px-2 pb-2">
              <CopiesFeed key={me?.address ?? "signed-out"} initial={copies} traders={traders} api={browserApi()} />
            </div>
          </section>

          <aside aria-label="Summary" className="space-y-4 lg:sticky lg:top-20">

            <Panel title="Rules at work" note={`What stopped a copy, out of ${copies.length} followed swaps seen.`}>
              <Bars rows={ruleRows(copies)} />
            </Panel>

            <Panel title={me ? "Your budgets today" : "Budgets today"} note="Each followed trader has its own daily cap.">
              <ul className="space-y-4">
                {followers.map((f) => {
                  const budget = Number(f.budgetDailyUqor);
                  const pct = budget > 0 ? Math.min(100, Math.round((Number(f.spentTodayUqor) / budget) * 100)) : 0;
                  return (
                    <li key={f.id}>
                      <div className="flex items-center gap-3">
                        <Link href={`/leaders/${f.trader}`} className="flex min-w-0 flex-1 items-center gap-3 hover:text-lilac">
                          <Avatar addr={f.trader} size={32} />
                          <span className="min-w-0 flex-1">
                            <span className="block truncate font-semibold">{short(f.trader, 10)}</span>
                            <span className="block text-xs text-fog">
                              {fmtUqor(f.spentTodayUqor)} of {fmtUqor(f.budgetDailyUqor)} QOR spent · {f.stopped ? "stopped" : "copying"}
                            </span>
                          </span>
                          <span className="data text-sm font-semibold">{pct}%</span>
                        </Link>
                        <EditFollow trader={f.trader} plan={f} />
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-raise" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Daily budget used for ${short(f.trader, 10)}`}>
                        <div className="sv-fill h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </aside>
        </div>
        </div>
      )}
    </div>
  );
}
