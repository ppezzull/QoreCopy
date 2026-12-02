import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { CountUp } from "@/components/count-up";
import { LivePnl, PnlFigure } from "@/components/live-pnl";
import { Down } from "@/components/down";
import { EditFollow, FollowToggle } from "@/components/follow";
import { FollowButton } from "@/components/follow-button";
import { Money, Pill, TokenIcon } from "@/components/fomo";
import { PriceChart } from "@/components/price-chart";
import { copyTrades, pnlQor } from "@/lib/pnl";
import { qorSeries } from "@/lib/price";
import { TxLink } from "@/components/tx";
import { browserApi, getJson } from "@/lib/api";
import { getMe } from "@/lib/session";
import "@/app/scroll.css";
import { QuantumOrb } from "@/components/quantum-orb";
import { badges, banner, nickname } from "@/lib/traits";
import { fmtAgo, fmtAmount, fmtMinAgo, fmtNum, fmtUqor, short } from "@/lib/format";
import type { Copy, Follower, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

// The API names known tokens; an unknown denom gets a short tag instead of a 40-character address.
const tokenOf = (name: string | null | undefined, denom: string) => name ?? "T:" + denom.slice(-6);

export default async function LeaderPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const addr = decodeURIComponent(address);

  const [leadersRes, swapsRes, followersRes, copiesRes] = await Promise.all([
    getJson<{ leaders: Leader[] }>("/leaders"),
    getJson<{ swaps: Swap[] }>(`/leaders/${encodeURIComponent(addr)}/swaps`),
    getJson<{ followers: Follower[] }>("/followers"),
    getJson<{ copies: Copy[] }>("/copies"),
  ]);

  const leader = leadersRes?.leaders.find((l) => l.addr === addr) ?? null;
  const swaps = swapsRes?.swaps ?? [];
  // The connected wallet is the account that pays.
  const me = await getMe();
  const self = me?.address === addr;
  const follower = self ? null : (me?.follows.find((f) => f.trader === addr) ?? null);
  const copies = follower ? (copiesRes?.copies ?? []).filter((c) => c.followerId === follower.id) : [];
  // Your own page: the copies paid from this wallet, across every trader you follow.
  const selfCopies = self ? (copiesRes?.copies ?? []).filter((c) => c.account === addr) : [];
  const selfTraders: Record<string, string> = {};
  if (self && me) {
    for (const f of me.follows) selfTraders[f.id] = f.trader;
    for (const c of selfCopies) if (!selfTraders[c.followerId]) selfTraders[c.followerId] = c.trader;
  }
  const selfPnl = self ? pnlQor(copyTrades(selfCopies)) : null;
  if (leadersRes === null && swapsRes === null && followersRes === null) return <Down what="This trader's history" />;

  const earned = leader ? badges(leader, leadersRes?.leaders ?? []) : [];
  const series = qorSeries(swaps);
  // What our own copies of this trader made. Null until a copy goes through.
  const ours = pnlQor(copyTrades(copies));
  const budget = Number(follower?.budgetDailyUqor ?? 0);
  const spent = Number(follower?.spentTodayUqor ?? 0);
  const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;

  const look = banner(addr);
  const stats: [string, React.ReactNode][] = leader
    ? [
        ["Swaps", <CountUp key="n" value={leader.n} />],
        ["Round trips", <CountUp key="r" value={leader.roundtrips} />],
        ["Swaps per day", leader.swapsPerDay === null ? "-" : <CountUp key="d" value={leader.swapsPerDay} decimals={1} />],
        ["Volume, QOR", fmtNum(leader.volQOR)],
      ]
    : [];

  return (
    <div className="space-y-4">
      <div aria-hidden="true" className="sv-progress" />

      {/* Header: this trader's own banner (glow, dashes and orb side come from the address), then who it is. */}
      <section className="rise glass flex flex-wrap items-center gap-x-6 gap-y-4 p-4">
        {/* This trader's own banner box, the orb whole inside it (zoom 2.1 in a box 1.5+ times wider than tall). */}
        <div aria-hidden="true" className={`relative h-[210px] w-full overflow-hidden rounded-lg sm:w-[340px] ${look.orbLeft ? "" : "sm:order-last"}`} style={look.base}>
          <div className="sv-drift absolute inset-x-0 -top-12 bottom-0" style={look.pattern} />
          <QuantumOrb pulse={null} zoom={2.1} className="absolute inset-0 h-full w-full" />
        </div>
      <div className="flex min-w-0 flex-1 basis-[22rem] flex-wrap items-end gap-x-6 gap-y-4">
        <div className="min-w-0 flex-1 basis-[22rem]">
          <nav aria-label="Breadcrumb" className="text-xs text-fog">
            <Link href="/" className="hover:text-chalk">
              Traders
            </Link>
            <span aria-hidden="true"> › </span>
            <span className="text-chalk">{nickname(addr)}</span>
          </nav>
          <div className="mt-2 flex items-center gap-3">
            <span className="shrink-0 overflow-hidden rounded-[8px] ring-1 ring-edge">
              <Avatar addr={addr} size={48} />
            </span>
            <div className="min-w-0">
              {/* A nickname drawn from the address, like the face. The address under it is the identity. */}
              <h1 className="font-display truncate text-3xl leading-tight md:text-[34px]" title={`A name generated from the address ${addr}`}>
                {nickname(addr)}
              </h1>
              <p className="data truncate text-xs text-fog" title={addr}>
                {addr}
              </p>
            </div>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-fog">
            {self ? (
              <Pill tone="blue">Your wallet</Pill>
            ) : follower ? (
              <Pill tone={follower.stopped ? "orange" : "blue"}>{follower.stopped ? "Copying stopped" : "Copying"}</Pill>
            ) : (
              <Pill tone="grey">Not copied</Pill>
            )}
            {leader && <span>Last swap {fmtMinAgo(leader.lastSwapMinAgo)}</span>}
            {leader?.spanDays != null && <span>{leader.spanDays < 1 ? "Active under a day" : `Active ${Math.round(leader.spanDays)} days`}</span>}
            {earned.map((b) => (
              <span key={b.label} title={b.why} className="inline-flex items-center gap-1 rounded-[4px] border border-edge px-1.5 py-0.5 text-chalk">
                <span aria-hidden="true">{b.glyph}</span>
                {b.label}
              </span>
            ))}
          </div>
        </div>
        {/* Not followed: Follow. Followed: Unfollow next to Stop and Start. */}
        <div className="flex items-center gap-2">
          {self ? (
            <p className="max-w-xs text-xs text-fog">This is your wallet. Your copies and your result are on this page. You cannot follow yourself.</p>
          ) : (
            <>
              {me && <FollowToggle trader={addr} followed={follower !== null} stats={leader ? { n: leader.n, swapsPerDay: leader.swapsPerDay } : undefined} />}
              {me && follower && <FollowButton follower={follower} />}
              {!me && <p className="max-w-xs text-xs text-fog">Connect QoreX to follow this trader. Its next swaps are then copied from your wallet, inside the limits.</p>}
            </>
          )}
        </div>
      </div>
      </section>

      {stats.length > 0 && (
        <section aria-label="Trader figures" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          {stats.map(([label, value]) => (
            <div key={label} className="sv-card glass stat">
              <p className="label">{label}</p>
              <p className="stat-value">{value}</p>
            </div>
          ))}
        </section>
      )}

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <section className="sv-card glass min-w-0">
          <div className="phead">
            <h2>Price</h2>
            {series && <span className="ml-auto text-xs text-fog">pool {series.pool}</span>}
          </div>
          <div className="p-4">
            {series ? (
              <PriceChart points={series.points} quote={series.quote} label={`QOR in pool ${series.pool}, from this trader's swaps`} />
            ) : (
              <p className="py-10 text-center text-sm text-fog">No priced swap yet, so there is no chart.</p>
            )}
          </div>
        </section>

        <div className="space-y-4">
          {/* The trader's result, live, next to what our copies made. */}
          <section className="sv-card glass">
            <div className="phead">
              <h2>{self ? "Your result" : "Result"}</h2>
            </div>
            <div className="space-y-4 p-4">
              {self ? (
                <div>
                  <p className="text-xs text-fog">Copies made from your wallet</p>
                  {selfPnl ? (
                    <p className="text-3xl">
                      <PnlFigure pnl={selfPnl} />
                    </p>
                  ) : (
                    <p className="stat-value text-fog">-</p>
                  )}
                  <p className="mt-1 text-xs text-fog">
                    {!selfPnl
                      ? "Not measured yet: no copied swap so far."
                      : selfPnl.closed
                        ? `Realised on ${selfPnl.closed} sells back to QOR, out of ${selfPnl.counted} copied swaps.`
                        : `QOR spent on ${selfPnl.counted} copied swaps still held. Nothing was sold back yet.`}
                  </p>
                </div>
              ) : (
                <LivePnl api={browserApi()} addr={addr} initial={swaps} />
              )}
              {follower && (
                <div className="border-t border-edge pt-4">
                  <p className="text-xs text-fog">{me ? "Your copies of this trader" : "Our copies of this trader"}</p>
                  {ours ? (
                    <p className="text-3xl">
                      <PnlFigure pnl={ours} />
                    </p>
                  ) : (
                    <p className="stat-value text-fog">-</p>
                  )}
                  <p className="mt-1 text-xs text-fog">
                    {!ours
                      ? "Not measured yet: no copied swap so far."
                      : ours.closed
                        ? `Realised on ${ours.closed} sells back to QOR, out of ${ours.counted} copied swaps.`
                        : `QOR spent on ${ours.counted} copied swaps still held. Nothing was sold back yet.`}
                  </p>
                </div>
              )}
            </div>
          </section>

          {follower && (
            <section className="sv-card glass">
              <div className="phead">
                <h2>Budget today</h2>
                <span className="ml-auto flex items-center gap-3">
                  <EditFollow trader={addr} stats={leader ? { n: leader.n, swapsPerDay: leader.swapsPerDay } : undefined} plan={follower} />
                  <span className="data text-xs text-fog">{pct}% used</span>
                </span>
              </div>
              <div className="p-4">
                <p className="label">Left today</p>
                <Money value={fmtUqor(follower.remainingTodayUqor)} unit="QOR" className="text-3xl" />
                <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-raise" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Daily budget used">
                  <div className="sv-fill h-full rounded-full bg-brand" style={{ width: `${pct}%` }} />
                </div>
                <dl className="mt-3 grid grid-cols-2 gap-y-1 text-xs">
                  <dt className="text-fog">Spent</dt>
                  <dd className="data text-right">
                    {fmtUqor(follower.spentTodayUqor)} / {fmtUqor(follower.budgetDailyUqor)} QOR
                  </dd>
                  <dt className="text-fog">Copied</dt>
                  <dd className="data text-right">{follower.copies}</dd>
                  <dt className="text-fog">Skipped</dt>
                  <dd className="data text-right">{follower.skipped}</dd>
                  <dt className="text-fog">Last copy</dt>
                  <dd className="text-right">{fmtAgo(follower.lastCopyAt)}</dd>
                </dl>
                <p className="mt-3 text-xs text-fog">
                  Paid from your wallet <span className="data">{short(follower.account, 12)}</span>. This trader has its own daily cap.
                </p>
              </div>
            </section>
          )}
        </div>
      </div>

      {/* Swaps as a dense table, newest first. */}
      <section className="sv-card glass">
        <div className="phead">
          <h2>Swaps</h2>
          <span className="data text-xs text-fog">{swaps.length}</span>
        </div>
        {swaps.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-fog">
            {self ? "No swap from your own wallet is in the index yet." : "No swaps recorded for this trader yet."}
          </p>
        ) : (
          <div className="relative overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">Pair</th>
                  <th scope="col" className="r">
                    Sold
                  </th>
                  <th scope="col" className="r">
                    Bought
                  </th>
                  <th scope="col" className="r">
                    Pool
                  </th>
                  <th scope="col" className="r">
                    Block
                  </th>
                  <th scope="col">Transaction</th>
                </tr>
              </thead>
              <tbody className="sv-rows">
                {swaps.map((s, i) => {
                  const tin = tokenOf(s.tokenIn, s.denomIn);
                  const tout = tokenOf(s.tokenOut, s.denomOut);
                  return (
                    <tr key={`${s.txHash}-${s.msgIndex}-${i}`} className="sv-row">
                      <td>
                        <span className="flex items-center gap-2">
                          <span className="relative h-5 w-8 shrink-0">
                            <span className="absolute left-0 top-0">
                              <TokenIcon token={tin} size={18} />
                            </span>
                            <span className="absolute right-0 top-0 rounded-full ring-2 ring-panel">
                              <TokenIcon token={tout} size={18} />
                            </span>
                          </span>
                          {tin} <span className="text-fog" aria-hidden="true">→</span>
                          <span className="sr-only">to</span> {tout}
                        </span>
                      </td>
                      <td className="num r">
                        {fmtAmount(s.amountIn, tin)} <span className="text-fog">{tin}</span>
                      </td>
                      <td className="num r">
                        {fmtAmount(s.amountOut, tout)} <span className="text-fog">{tout}</span>
                      </td>
                      <td className="num r text-fog">{s.poolId}</td>
                      <td className="num r text-fog">{s.height}</td>
                      <td>
                        <TxLink hash={s.txHash} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* What we did with this trader's swaps. */}
      <section aria-label="Copies of this trader" className="sv-card glass">
        <div className="phead">
          <h2>Copy feed</h2>
        </div>
        <div className="px-2 pb-2">
          {self ? (
            selfCopies.length > 0 ? (
              <CopiesFeed key={me?.address ?? "signed-out"} initial={selfCopies} traders={selfTraders} api={browserApi()} limit={20} />
            ) : (
              <p className="px-2 py-8 text-center text-sm text-fog">No copy has been made from your wallet yet.</p>
            )
          ) : follower ? (
            <CopiesFeed key={me?.address ?? "signed-out"} initial={copies} traders={{ [follower.id]: addr }} api={browserApi()} limit={20} />
          ) : (
            <p className="px-2 py-8 text-center text-sm text-fog">Nothing is copied from this trader.</p>
          )}
        </div>
      </section>
    </div>
  );
}
