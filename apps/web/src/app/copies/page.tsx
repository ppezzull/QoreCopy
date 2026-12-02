import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { EditFollow } from "@/components/follow";
import { LiveCopies } from "@/components/copies-feed";
import { Down } from "@/components/down";
import { IsoCopy } from "@/components/iso";
import { PageHero } from "@/components/page-hero";
import { Panel } from "@/components/panels";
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
        <LiveCopies
          key={me?.address ?? "signed-out"}
          initial={copies}
          traders={traders}
          api={browserApi()}
          budgets={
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
          }
        />
      )}
    </div>
  );
}
