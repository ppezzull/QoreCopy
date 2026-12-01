import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { Down } from "@/components/down";
import { Bars, Panel, StatTile, ruleRows } from "@/components/panels";
import { browserApi, getJson } from "@/lib/api";
import { getMe } from "@/lib/session";
import "@/app/scroll.css";
import { fmtUqor, short } from "@/lib/format";
import type { Copy, Follower } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function CopiesPage() {
  const [copiesRes, followersRes] = await Promise.all([
    getJson<{ copies: Copy[] }>("/copies"),
    getJson<{ followers: Follower[] }>("/followers"),
  ]);

  // Signed in: this wallet's budgets. Signed out: the daemon's own mirror pairs.
  const me = await getMe();
  const followers = me ? me.follows : (followersRes?.followers ?? []).filter((f) => f.mirror !== null);
  const copies = copiesRes?.copies ?? [];
  const traders: Record<string, string> = {};
  for (const f of followers) traders[f.id] = f.trader;
  const count = (status: Copy["status"]) => copies.filter((c) => c.status === status).length;

  return (
    <div className="space-y-6">
      <div aria-hidden="true" className="sv-progress" />
      <header className="rise">
        <p className="label">every swap, every decision</p>
        <h1 className="font-display mt-2 text-4xl font-bold">
          Copy <span className="qgrad-text">feed</span>
        </h1>
        <p className="text-fog text-sm mt-1 max-w-prose">
          Every attempted copy, newest first. A copied row carries our transaction hash and the receipt
          written in that same transaction. A skipped row says which rule stopped it.
        </p>
      </header>
      {copiesRes === null ? (
        <Down what="The copy feed" />
      ) : (
        <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_380px]">
          <div className="rise glass rounded-3xl px-3 py-3">
            <CopiesFeed initial={copies} traders={traders} api={browserApi()} />
          </div>

          <aside aria-label="Summary" className="space-y-5 lg:sticky lg:top-20">
            <div className="sv-card grid grid-cols-3 gap-3">
              <StatTile label="copied" value={count("copied")} tone="text-aqua" />
              <StatTile label="skipped" value={count("skipped")} tone="text-rust" />
              <StatTile label="failed" value={count("failed")} tone={count("failed") ? "text-blood" : "text-chalk"} />
            </div>

            <Panel title="Rules at work" note={`What stopped a copy, out of ${copies.length} followed swaps seen.`}>
              <Bars rows={ruleRows(copies)} />
            </Panel>

            <Panel title={me ? "Your budgets today" : "Budgets today"} note="The daily cap is per account, shared by every trader it follows.">
              <ul className="space-y-4">
                {followers.map((f) => {
                  const budget = Number(f.budgetDailyUqor);
                  const pct = budget > 0 ? Math.min(100, Math.round((Number(f.spentTodayUqor) / budget) * 100)) : 0;
                  return (
                    <li key={f.id}>
                      <a href={`/leaders/${f.trader}`} className="flex items-center gap-3 hover:text-lilac">
                        <Avatar addr={f.trader} size={32} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{short(f.trader, 10)}</span>
                          <span className="block text-xs text-fog">
                            {fmtUqor(f.spentTodayUqor)} of {fmtUqor(f.budgetDailyUqor)} QOR spent · {f.stopped ? "stopped" : "copying"}
                          </span>
                        </span>
                        <span className="data text-sm font-semibold">{pct}%</span>
                      </a>
                      <div className="mt-2 h-2 overflow-hidden rounded-full bg-raise" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Daily budget used for ${short(f.trader, 10)}`}>
                        <div className="sv-fill h-full rounded-full bg-aqua" style={{ width: `${pct}%` }} />
                      </div>
                    </li>
                  );
                })}
              </ul>
            </Panel>
          </aside>
        </div>
      )}
    </div>
  );
}
