import Link from "next/link";
import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { CountUp } from "@/components/count-up";
import { Down } from "@/components/down";
import { FollowForm, FollowToggle } from "@/components/follow";
import { LevelBadge, PlayerCard, RarityTag } from "@/components/game";
import { HeroField } from "@/components/hero-field";
import { LiveBlock } from "@/components/live";
import { Bars, Panel, StatTile, ruleRows } from "@/components/panels";
import { QuestCard } from "@/components/quests";
import { Tour, TourButton } from "@/components/tour";
import { Permission } from "@/components/wallet";
import { PriceChart } from "@/components/price-chart";
import { qorSeries } from "@/lib/price";
import { browserApi, getJson } from "@/lib/api";
import { getMe } from "@/lib/session";
import { fmtMinAgo, fmtNum, fmtBps, short } from "@/lib/format";
import { nickname } from "@/lib/traits";
import type { Copy, Health, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

// Leaderboard row as in a trading app's table: rank, trader, figures, the follow button.
function TraderRow({ l, rank, you }: { l: Leader; rank: number; you: boolean }) {
  return (
    <tr>
      <td className="num w-10 text-fog">{rank}</td>
      <td>
        <Link href={`/leaders/${l.addr}`} className="flex items-center gap-2.5 hover:text-lilac">
          <span className="relative shrink-0">
            <Avatar addr={l.addr} size={26} />
            <span className="absolute -right-2 -bottom-1.5">
              <LevelBadge swaps={l.n} small />
            </span>
          </span>
          <span className="ml-1 min-w-0">
            <span className="block truncate font-semibold">{nickname(l.addr)}</span>
            <span className="data block text-xs text-fog" title={l.addr}>
              {short(l.addr, 10)}
            </span>
          </span>
          <RarityTag volQOR={l.volQOR} />
        </Link>
      </td>
      <td className="num r">{fmtNum(l.n)}</td>
      <td className="num r">{fmtNum(l.roundtrips)}</td>
      <td className="num r">{l.swapsPerDay === null ? "-" : fmtNum(Math.round(l.swapsPerDay))}</td>
      <td className="num r">{compact.format(l.volQOR)}</td>
      <td className="num r">{fmtNum(l.copiers)}</td>
      <td className="r text-fog">{fmtMinAgo(l.lastSwapMinAgo)}</td>
      <td className="r">
        <span className="inline-flex justify-end">
          {you ? <span className="text-xs text-fog">You</span> : <FollowToggle trader={l.addr} followed={l.followed} stats={{ n: l.n, swapsPerDay: l.swapsPerDay }} />}
        </span>
      </td>
    </tr>
  );
}

export default async function HomePage({ searchParams }: { searchParams: Promise<{ q?: string | string[] }> }) {
  const rawQ = (await searchParams).q;
  const q = (Array.isArray(rawQ) ? rawQ[0] : rawQ ?? "").trim().slice(0, 80);
  const [health, leadersRes, copiesRes, me, config] = await Promise.all([
    getJson<Health>("/health"),
    getJson<{ leaders: Leader[] }>("/leaders"),
    getJson<{ copies: Copy[] }>("/copies"),
    getMe(),
    getJson<{ signIn: boolean; limit: number }>("/auth/config"),
  ]);

  const leaders = leadersRes?.leaders ?? [];
  // Counts and the feed are this wallet's copies. Mirror accounts are not part of them.
  const mine = me?.follows ?? [];
  const mineIds = new Set(mine.map((f) => f.id));
  const copies = (copiesRes?.copies ?? []).filter((c) => mineIds.has(c.followerId));
  const traders: Record<string, string> = {};
  for (const f of mine) traders[f.id] = f.trader;

  const byVolume = [...leaders].sort((a, b) => b.volQOR - a.volQOR);
  // FOMO's trader search: by address or by the name drawn from it, over every indexed trader.
  const needle = q.toLowerCase();
  const ranked = byVolume.map((l, i) => ({ l, rank: i + 1 }));
  const listed = (needle ? ranked.filter(({ l }) => l.addr.toLowerCase().includes(needle) || nickname(l.addr).toLowerCase().includes(needle)) : ranked).slice(0, 15);
  // FOMO's "Your rank" row: where the signed-in wallet stands among the indexed traders, if it swapped at all.
  const myRank = me ? ranked.find(({ l }) => l.addr === me.address) ?? null : null;
  // The connected wallet's traders. A trader the index has not seen swap yet still appears.
  const unseen = (addr: string): Leader =>
    ({ addr, n: 0, volQOR: 0, inQOR: 0, roundtrips: 0, liq: 0, createdPools: 0, pools: {}, pairs: {}, lastSwapMinAgo: null, spanDays: null, swapsPerDay: null, lastTx: null, followed: true, copiers: 1 });
  const followed = me ? me.follows.map((f) => leaders.find((l) => l.addr === f.trader) ?? unseen(f.trader)) : [];

  // The QOR line for the hero: the followed trader whose swaps give the most price points.
  const swapLists = await Promise.all(
    followed.map((l) => getJson<{ swaps: Swap[] }>(`/leaders/${encodeURIComponent(l.addr)}/swaps`)),
  );
  const series =
    swapLists
      .map((r) => qorSeries(r?.swaps ?? []))
      .filter((x) => x !== null)
      .sort((a, b) => b.points.length - a.points.length)[0] ?? null;

  // Network panels: swaps per pool over every indexed trader, named from the swaps we have seen.
  const poolName: Record<string, string> = {};
  for (const r of swapLists)
    for (const s of r?.swaps ?? []) {
      const pair = [s.tokenIn, s.tokenOut].filter(Boolean) as string[];
      if (pair.length === 2) poolName[String(s.poolId)] = pair.sort((a, b) => Number(b === "QOR") - Number(a === "QOR")).join("/");
    }
  const poolSwaps: Record<string, number> = {};
  for (const l of leaders) for (const [id, n] of Object.entries(l.pools)) poolSwaps[id] = (poolSwaps[id] ?? 0) + n;
  const poolRows = Object.entries(poolSwaps)
    .sort((a, b) => b[1] - a[1])
    .map(([id, n]) => ({ label: `Pool ${id}`, sub: poolName[id], value: n }));
  const totalSwaps = leaders.reduce((n, l) => n + l.n, 0);
  const totalVol = leaders.reduce((n, l) => n + l.volQOR, 0);

  const lagBps = copies.filter((c) => c.status === "copied" && c.lagBps !== null).map((c) => c.lagBps as number);
  const avgLag = lagBps.length ? lagBps.reduce((a, b) => a + b, 0) / lagBps.length : null;
  const copied = mine.reduce((n, f) => n + f.copies, 0);
  // A skipped row in this wallet's feed, not the follower counter: that counter is not what the quest shows.
  const skipped = copies.filter((c) => c.status === "skipped" && c.rule !== null).length;

  if (health === null && leadersRes === null) return <Down what="Live status" />;

  return (
    <div className="space-y-4">
      <Tour />

      {/* Header: what this is in one line and the three ways in, beside the live dash sphere (one ripple per
          new block), whole in a box of its own. */}
      <section className="rise glass flex flex-wrap items-center gap-x-8 gap-y-6 p-5 md:p-8">
        <div className="min-w-0 flex-1 basis-[22rem]">
          <p className="label flex items-center gap-2">
            <span className="pulse text-brand" aria-hidden="true" /> QoreChain testnet
          </p>
          <h1 className="font-display mt-1 text-4xl leading-tight text-white md:text-5xl">They trade. You copy.</h1>
          <p className="mt-3 max-w-xl text-sm text-fog md:text-base">
            Copy trading on QoreChain&apos;s native pools, inside fixed limits. Each copy is designed to write its receipt in the same transaction.
          </p>
        <div className="mt-5 flex flex-wrap gap-2">
          <a href="#traders" className="btn btn-blue">
            Follow a trader
          </a>
          <Link href="/how" className="btn btn-ghost">
            How it works
          </Link>
          <TourButton className="btn btn-ghost" />
        </div>
        </div>
        <div className="relative mx-auto size-[min(320px,calc(100vw-72px))] shrink-0 md:size-[340px]">
          <HeroField api={browserApi()} whole />
        </div>
      </section>

      <section aria-label="The network at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        <div data-tour="live" className="glass stat col-span-2 md:col-span-1">
          <LiveBlock api={browserApi()} initial={health} />
        </div>
        <StatTile label="Traders indexed" value={leaders.length} />
        <StatTile label="Swaps indexed" value={totalSwaps} />
        <StatTile label="QOR volume" value={totalVol / 1e6} decimals={1} suffix="M" />
        <StatTile label="Copied" value={copied} />
        <div className="glass stat col-span-2 md:col-span-1">
          <p className="label">Skipped · lag</p>
          <p className="stat-value">
            <CountUp value={skipped} />
            <span className="text-base text-fog"> · {avgLag === null ? "-" : fmtBps(avgLag)}</span>
          </p>
        </div>
      </section>

      {/* Every indexed trader, by volume, as a dense table. */}
      <section id="traders" aria-labelledby="traders-h" className="glass scroll-mt-20">
        <div className="phead">
          <h2 id="traders-h">Traders</h2>
          <span className="text-xs text-fog">
            {needle ? `${listed.length} matching "${q}"` : `by QOR volume, top ${Math.min(15, byVolume.length)} of ${leaders.length}`}
          </span>
          <form action="/#traders" className="ml-auto flex items-center gap-2" role="search">
            <input
              type="search"
              name="q"
              enterKeyHint="search"
              defaultValue={q}
              placeholder="Search name or address"
              aria-label="Search traders by name or address"
              maxLength={80}
              className="h-8 w-44 rounded-md border border-edge bg-ink px-2.5 text-xs text-chalk placeholder:text-fog focus:border-brand focus:outline-none sm:w-60"
            />
            {needle && (
              <Link href="/#traders" className="text-xs text-fog hover:text-chalk">
                Clear
              </Link>
            )}
          </form>
        </div>
        {me && (
          <div className="flex items-center gap-3 border-b border-edge px-4 py-3">
            <Avatar addr={me.address} size={36} />
            <div className="min-w-0 flex-1">
              <p className="text-xs text-fog">Your rank</p>
              <p className="data font-semibold">
                <span className="text-brand">#</span> {myRank ? myRank.rank : "-"}
              </p>
            </div>
            <p className="text-right text-xs text-fog">
              {myRank ? (
                <>
                  <span className="data block text-sm font-semibold text-chalk">{compact.format(myRank.l.volQOR)}</span>
                  QOR volume
                </>
              ) : (
                "No swap on the native pools from this wallet yet."
              )}
            </p>
          </div>
        )}
        {byVolume.length === 0 ? (
          <p className="py-10 text-center text-sm text-fog">No trader indexed yet.</p>
        ) : listed.length === 0 ? (
          <p className="py-10 text-center text-sm text-fog">No indexed trader matches &quot;{q}&quot;.</p>
        ) : (
          <div data-tour="traders" className="relative overflow-x-auto">
            <table className="tbl">
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col">Trader</th>
                  <th scope="col" className="r">
                    Swaps
                  </th>
                  <th scope="col" className="r">
                    Round trips
                  </th>
                  <th scope="col" className="r">
                    Per day
                  </th>
                  <th scope="col" className="r">
                    Volume, QOR
                  </th>
                  <th scope="col" className="r">
                    Copiers
                  </th>
                  <th scope="col" className="r">
                    Last swap
                  </th>
                  <th scope="col" className="r">
                    <span className="sr-only">Follow</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {listed.map(({ l, rank }) => (
                  <TraderRow key={l.addr} l={l} rank={rank} you={me?.address === l.addr} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_380px]">
        <section aria-label="Price" className="glass min-w-0">
          <div className="phead">
            <h2>Price</h2>
            {series && <span className="ml-auto text-xs text-fog">pool {series.pool}, from a followed trader</span>}
          </div>
          <div data-tour="chart" className="p-4">
            {series ? (
              <PriceChart points={series.points} quote={series.quote} label={`QOR in pool ${series.pool}, from a followed trader's swaps`} />
            ) : (
              <p className="py-12 text-center text-sm text-fog">No followed trader has swapped QOR yet, so there is no price line to draw.</p>
            )}
          </div>
        </section>

        <section aria-labelledby="following" className="glass">
          <div className="phead">
            <h2 id="following">Following</h2>
            <span className="data text-xs text-fog">
              {followed.length}
              {me ? ` / ${me.limit}` : ""}
            </span>
          </div>
          <div className="space-y-3 p-4">
            {me && <FollowForm />}
            {me ? (
              <Permission me={me} />
            ) : (
              config?.signIn && (
                <p className="text-xs text-fog">
                  Connect QoreX to choose your own traders, up to {config.limit} at a time. Copies are paid from that wallet.
                </p>
              )
            )}
            {followed.length === 0 ? (
              <p className="py-6 text-center text-sm text-fog">{me ? "You follow no trader yet. Pick one from the table below, or paste an address." : "No trader is followed yet."}</p>
            ) : (
              <div className="grid gap-3">
                {followed.map((l, i) => (
                  <PlayerCard key={l.addr} l={l} swaps={swapLists[i]?.swaps ?? []} api={browserApi()} />
                ))}
              </div>
            )}
          </div>
        </section>
      </div>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <section aria-label="Copy feed" className="glass">
          <div className="phead">
            <h2>Copy feed</h2>
            <Link href="/copies" className="ml-auto text-xs text-fog hover:text-chalk">
              All copies
            </Link>
          </div>
          <div data-tour="feed" className="px-2 pb-2">
            <CopiesFeed key={me?.address ?? "signed-out"} initial={copies} traders={traders} api={browserApi()} limit={8} />
          </div>
        </section>
        <Panel title="Pool activity" note={`Swaps per pool across the ${leaders.length} indexed traders.`}>
          <Bars rows={poolRows} />
        </Panel>
        <div className="space-y-4">
          <Panel title="Rules at work" note={copies.length ? `What stopped a copy, out of ${copies.length} followed swaps seen.` : "No followed swap seen yet."}>
            <Bars rows={ruleRows(copies)} />
          </Panel>
          <QuestCard followed={followed.length} copied={copied} skipped={skipped} api={browserApi()} />
          <section className="glass flex items-center justify-between gap-4 p-4">
            <div>
              <p className="text-sm font-medium">Feature tests</p>
              <p className="mt-0.5 text-xs text-fog">Five situations that check a limit, with the chain result once each one runs.</p>
            </div>
            <Link href="/lab" className="btn btn-ghost shrink-0">
              Open
            </Link>
          </section>
        </div>
      </div>
    </div>
  );
}
