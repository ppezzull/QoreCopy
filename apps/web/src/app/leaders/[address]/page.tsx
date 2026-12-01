import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { CountUp } from "@/components/count-up";
import { LivePnl, PnlFigure } from "@/components/live-pnl";
import { QuantumOrb } from "@/components/quantum-orb";
import { Down } from "@/components/down";
import { FollowToggle } from "@/components/follow";
import { FollowButton } from "@/components/follow-button";
import { Money, Pill, TokenIcon } from "@/components/fomo";
import { PriceChart } from "@/components/price-chart";
import { copyTrades, pnlQor } from "@/lib/pnl";
import { qorSeries } from "@/lib/price";
import { TxLink } from "@/components/tx";
import { browserApi, getJson } from "@/lib/api";
import { getMe } from "@/lib/session";
import "@/app/scroll.css";
import { badges, banner, nickname } from "@/lib/traits";
import { fmtAgo, fmtAmount, fmtMinAgo, fmtNum, fmtUqor, short } from "@/lib/format";
import type { Copy, Follower, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

// The API names known tokens; an unknown denom gets a short tag instead of a 40-character address.
const tokenOf = (name: string | null | undefined, denom: string) => name ?? "T:" + denom.slice(-6);

function Stat({ value, label }: { value: React.ReactNode; label: string }) {
  return (
    <div>
      <p className="font-display text-lg font-bold">{value}</p>
      <p className="text-xs text-fog">{label}</p>
    </div>
  );
}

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
  // Signed in: this wallet's own pair with the trader. Signed out: the daemon's mirror pair, if any, read only.
  const me = await getMe();
  const follower = (me ? me.follows : (followersRes?.followers ?? []).filter((f) => f.mirror !== null)).find((f) => f.trader === addr) ?? null;
  const copies = follower ? (copiesRes?.copies ?? []).filter((c) => c.followerId === follower.id) : [];
  if (leadersRes === null && swapsRes === null && followersRes === null) return <Down what="This trader's history" />;

  const look = banner(addr);
  const earned = leader ? badges(leader, leadersRes?.leaders ?? []) : [];
  const series = qorSeries(swaps);
  // What our own copies of this trader made. Null until a copy goes through.
  const ours = pnlQor(copyTrades(copies));
  const budget = Number(follower?.budgetDailyUqor ?? 0);
  const spent = Number(follower?.spentTodayUqor ?? 0);
  const pct = budget > 0 ? Math.min(100, Math.round((spent / budget) * 100)) : 0;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_380px] items-start">
      <div aria-hidden="true" className="sv-progress" />
      <div className="space-y-5 min-w-0">
        {/* Profile header: banner, face, name, stats, the follow button. */}
        <section className="rise glass overflow-hidden rounded-3xl">
          {/* The banner is this trader's own: the glow, the dashes and the side of the lattice come from the address. */}
          <div aria-hidden="true" className="relative h-32 overflow-hidden md:h-40" style={look.base}>
            <div className="sv-drift absolute inset-x-0 -top-12 bottom-0" style={look.pattern} />
            <QuantumOrb pulse={null} className={`sv-swell absolute -top-24 h-[340px] w-[380px] opacity-80 ${look.orbLeft ? "-left-6" : "-right-6"}`} />
          </div>
          <div className="px-5 pb-5">
            <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
              <div className="relative z-10 -mt-12 shrink-0 rounded-[4px] ring-4 ring-ink">
                <Avatar addr={addr} size={96} />
              </div>
              <div className="min-w-[9.5rem] flex-1 pb-1">
                {/* A nickname drawn from the address, like the face. The address under it is the identity. */}
                <h1 className="font-display text-2xl font-bold truncate" title={`A name generated from the address ${addr}`}>
                  {nickname(addr)}
                </h1>
                <p className="data text-xs text-fog" title={addr}>
                  {addr.slice(0, 10)}...{addr.slice(-6)}
                </p>
              </div>
              {/* Not followed: Follow. Followed: Unfollow next to Stop and Start. */}
              <div className="flex items-center gap-2 pb-1">
                {me && <FollowToggle trader={addr} followed={follower !== null} />}
                {me && follower && <FollowButton follower={follower} />}
              </div>
            </div>
            {leader && (
              <div className="mt-4 flex gap-8">
                <Stat value={<CountUp value={leader.n} />} label="Swaps" />
                <Stat value={<CountUp value={leader.roundtrips} />} label="Round trips" />
                <Stat value={leader.swapsPerDay === null ? "-" : <CountUp value={leader.swapsPerDay} decimals={1} />} label="Per day" />
              </div>
            )}
            {earned.length > 0 && (
              <ul className="stagger mt-4 flex flex-wrap gap-2" aria-label="What sets this trader apart">
                {earned.map((b) => (
                  <li key={b.label} title={b.why} className="flex items-center gap-1.5 rounded-full border border-edge bg-raise px-3 py-1 text-xs font-semibold">
                    <span aria-hidden="true" className="text-aqua">
                      {b.glyph}
                    </span>
                    {b.label}
                  </li>
                ))}
              </ul>
            )}
            <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-fog">
              {follower ? (
                <Pill tone={follower.stopped ? "orange" : "blue"}>{follower.stopped ? "Copying stopped" : "Copying"}</Pill>
              ) : (
                <Pill tone="grey">Not copied</Pill>
              )}
              {leader && <span>Last swap {fmtMinAgo(leader.lastSwapMinAgo)}</span>}
              {leader && <span>{fmtNum(leader.volQOR)} QOR volume</span>}
              {leader?.spanDays != null && <span>Active {Math.round(leader.spanDays)} days</span>}
            </div>
            {!follower && (
              <p className="mt-3 text-sm text-fog max-w-prose">
                {me
                  ? "You do not follow this trader. Follow it and its next swaps are copied from your wallet, inside the limits."
                  : "Connect QoreX to follow this trader. Its next swaps are then copied from your wallet, inside the limits."}
              </p>
            )}
          </div>
        </section>

        {/* FOMO's headline figure: the trader's result, live, next to what our copies made. */}
        <section className="sv-card glass grid gap-5 rounded-3xl p-5 sm:grid-cols-2">
          <LivePnl api={browserApi()} addr={addr} initial={swaps} />
          {follower && (
            <div className="sm:border-l sm:border-edge sm:pl-5">
              <p className="text-sm text-fog">{me ? "Your copies of this trader" : "Our copies of this trader"}</p>
              {ours ? (
                <p className="text-4xl">
                  <PnlFigure pnl={ours} />
                </p>
              ) : (
                <p className="font-display text-4xl font-bold text-fog">-</p>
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
        </section>

        {series && (
          <section className="sv-card glass rounded-3xl p-5">
            <PriceChart points={series.points} quote={series.quote} label={`QOR in pool ${series.pool}, from this trader's swaps`} />
          </section>
        )}

        {/* Budget as FOMO's big balance figure. */}
        {follower && (
          <section className="sv-card glass rounded-3xl p-5">
            <p className="text-sm text-fog">Budget left today</p>
            <Money value={fmtUqor(follower.remainingTodayUqor)} unit="QOR" className="text-4xl" />
            <p className="mt-1 text-sm text-fog">
              <span className="text-sun font-semibold">{fmtUqor(follower.spentTodayUqor)}</span> of {fmtUqor(follower.budgetDailyUqor)} QOR
              spent · {follower.copies} copied · {follower.skipped} skipped · last copy {fmtAgo(follower.lastCopyAt)}
            </p>
            <div className="mt-3 h-2 overflow-hidden rounded-full bg-raise" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Daily budget used">
              <div className="sv-fill h-full rounded-full bg-sun" style={{ width: `${pct}%` }} />
            </div>
            <p className="mt-2 text-xs text-fog">
              {follower.mirror ? (
                <>
                  Mirror account <span className="data">{follower.mirror}</span> (<span className="data">{short(follower.account, 12)}</span>),
                  level {follower.level}.
                </>
              ) : (
                <>
                  Paid from your wallet <span className="data">{short(follower.account, 12)}</span>. The daily budget is shared by every trader this wallet follows.
                </>
              )}
            </p>
          </section>
        )}

        {/* Swaps as FOMO position rows, with token names. */}
        <section className="sv-card glass rounded-3xl p-2">
          <h2 className="px-3 pt-3 pb-2 font-display text-lg font-bold">
            Swaps <span className="text-fog text-sm font-normal">{swaps.length}</span>
          </h2>
          {swaps.length === 0 ? (
            <p className="px-3 pb-3 text-fog text-sm">No swaps recorded for this trader yet.</p>
          ) : (
            <ul className="sv-rows">
              {swaps.map((s, i) => {
                const tin = tokenOf(s.tokenIn, s.denomIn);
                const tout = tokenOf(s.tokenOut, s.denomOut);
                return (
                  <li key={`${s.txHash}-${s.msgIndex}-${i}`} className="sv-row flex items-center gap-3 rounded-xl border-t border-edge px-3 py-3 transition-colors first:border-t-0 hover:bg-white/[0.03]">
                    <span className="relative h-9 w-12 shrink-0">
                      <span className="absolute left-0 top-0"><TokenIcon token={tin} size={26} /></span>
                      <span className="absolute right-0 bottom-0 rounded-full ring-2 ring-panel"><TokenIcon token={tout} size={26} /></span>
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block font-semibold">
                        {tin} <span className="text-fog" aria-hidden="true">→</span>
                        <span className="sr-only">to</span> {tout}
                      </span>
                      <span className="block text-xs text-fog">
                        pool {s.poolId} · block {s.height} · <TxLink hash={s.txHash} />
                      </span>
                    </span>
                    <span className="text-right">
                      <span className="block font-semibold whitespace-nowrap">
                        {fmtAmount(s.amountIn, tin)} <span className="text-fog font-normal">{tin}</span>
                      </span>
                      <span className="block text-xs text-mint whitespace-nowrap">
                        {fmtAmount(s.amountOut, tout)} {tout}
                      </span>
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* FOMO's profile feed: what we did with this trader's swaps. */}
      <aside aria-label="Copies of this trader" className="rise glass rounded-3xl lg:sticky lg:top-20">
        <h2 className="px-4 pt-4 font-display text-lg font-bold">Feed</h2>
        <div className="px-3 pb-2">
          {follower ? (
            <CopiesFeed initial={copies} traders={{ [follower.id]: addr }} api={browserApi()} limit={20} />
          ) : (
            <p className="px-1 py-4 text-sm text-fog">Nothing is copied from this trader.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
