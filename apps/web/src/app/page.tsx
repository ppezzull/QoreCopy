import { AddrLink } from "@/components/tx";
import { CopiesFeed } from "@/components/copies-feed";
import { Down } from "@/components/down";
import { FollowButton, FollowForm } from "@/components/follow";
import { LiveStatus } from "@/components/live";
import { getJson, apiBase } from "@/lib/api";
import { fmtMinAgo, fmtNum, fmtAmount, fmtBps } from "@/lib/format";
import type { Copy, Follower, Health, Leader } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const [health, leadersRes, copiesRes, followersRes] = await Promise.all([
    getJson<Health>("/health"),
    getJson<{ leaders: Leader[] }>("/leaders"),
    getJson<{ copies: Copy[] }>("/copies"),
    getJson<{ followers: Follower[] }>("/followers"),
  ]);

  const leaders = leadersRes?.leaders ?? [];
  const followers = followersRes?.followers ?? [];
  const copies = copiesRes?.copies ?? [];
  const traders: Record<string, string> = {};
  for (const f of followers) traders[f.id] = f.trader;

  // Followed traders first, then by volume.
  const ranked = [...leaders].sort((a, b) => Number(b.followed) - Number(a.followed) || b.volQOR - a.volQOR);

  const lagBps = copies.filter((c) => c.status === "copied" && c.lagBps !== null).map((c) => c.lagBps as number);
  const avgLag = lagBps.length ? lagBps.reduce((a, b) => a + b, 0) / lagBps.length : null;

  const sampleReceipt = copies.find((c) => c.receiptNote)?.receiptNote ?? null;
  const connected = health !== null || leadersRes !== null;

  return (
    <div className="space-y-10">
      <section>
        <h1 className="font-display text-3xl md:text-4xl leading-snug max-w-3xl">
          Pick a trader. Every swap they make is copied on your funds, inside limits you set, and each
          copy leaves a receipt in the same transaction.
        </h1>
        {sampleReceipt && (
          <p className="mt-4">
            <span className="receipt">{sampleReceipt}</span>
            <span className="block text-sm text-fog mt-1 max-w-prose">
              One real receipt: swap and receipt share one transaction. If the receipt cannot be written,
              the swap is cancelled.
            </span>
          </p>
        )}
        <p className="mt-4">
          <LiveStatus api={apiBase()} initial={health} />
        </p>
      </section>

      {!connected ? (
        <Down what="Live status" />
      ) : (
        <>
          <section>
            <div className="flex flex-wrap items-baseline justify-between gap-3 mb-3">
              <h2 className="font-display text-xl">Leaderboard</h2>
              <FollowForm />
            </div>
            {ranked.length === 0 ? (
              <p className="text-fog">
                No leaders yet. Once traders swap on the native pools, they rank here.
              </p>
            ) : (
              <table className="tables w-full">
                <thead>
                  <tr>
                    <th scope="col">Trader</th>
                    <th scope="col">Swaps</th>
                    <th scope="col">Volume QOR</th>
                    <th scope="col">Swaps/day</th>
                    <th scope="col">Round trips</th>
                    <th scope="col">Last swap</th>
                    <th scope="col">Last tx</th>
                    <th scope="col">Follow</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.slice(0, 10).map((l) => (
                    <tr key={l.addr} className={l.followed ? "bg-gold/5" : undefined}>
                      <td>
                        <AddrLink addr={l.addr} />
                      </td>
                      <td className="data">{fmtNum(l.n)}</td>
                      <td className="data">{fmtNum(l.volQOR)}</td>
                      <td className="data">{l.swapsPerDay ?? "-"}</td>
                      <td className="data">{fmtNum(l.roundtrips)}</td>
                      <td className="data text-fog">{fmtMinAgo(l.lastSwapMinAgo)}</td>
                      <td>
                        <a
                          href={`/leaders/${l.addr}`}
                          className="data underline decoration-edge underline-offset-2 hover:decoration-gold"
                        >
                          history
                        </a>
                      </td>
                      <td>
                        <FollowButton trader={l.addr} followed={l.followed} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>

          <section>
            <div className="flex items-baseline justify-between mb-3">
              <h2 className="font-display text-xl">Recent copies</h2>
              <p className="text-sm text-fog">
                Average lag cost:{" "}
                <span className="data text-chalk">{avgLag === null ? "-" : fmtBps(avgLag)}</span> over{" "}
                {lagBps.length} copied swap{lagBps.length === 1 ? "" : "s"}. Positive means we paid more
                than the trader.
              </p>
            </div>
            <CopiesFeed initial={copies} traders={traders} api={apiBase()} compact />
          </section>
        </>
      )}
    </div>
  );
}
