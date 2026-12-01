import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { CountUp } from "@/components/count-up";
import { Down } from "@/components/down";
import { FollowForm, FollowToggle } from "@/components/follow";
import { HomeTabs } from "@/components/home-tabs";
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
import type { Copy, Follower, Health, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const RANK_TONE = ["bg-brand text-white", "bg-chalk text-ink", "bg-fog text-ink"];

// FOMO leaderboard row: rank, face, name, swaps; volume and last swap on the right.
function TraderRow({ l, rank }: { l: Leader; rank: number }) {
  return (
    <li className="flex items-center gap-2">
      <a href={`/leaders/${l.addr}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-xl px-1 py-2.5 transition-all hover:translate-x-1 hover:bg-raise">
        <span
          className={`grid h-6 w-6 shrink-0 place-items-center rounded-full text-xs font-bold ${RANK_TONE[rank - 1] ?? "text-fog"}`}
        >
          {rank}
        </span>
        <span className="relative shrink-0">
          <Avatar addr={l.addr} size={36} />
          <span className="absolute -bottom-1.5 -right-2">
            <LevelBadge swaps={l.n} small />
          </span>
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold truncate" title={l.addr}>
            {short(l.addr, 10)}
          </span>
          {/* The swap count lives in the level badge's tooltip; the row is too narrow for both. */}
          <RarityTag volQOR={l.volQOR} />
        </span>
        <span className="text-right">
          <span className="block font-semibold whitespace-nowrap">{compact.format(l.volQOR)} QOR</span>
          <span className="block text-xs text-fog whitespace-nowrap">{fmtMinAgo(l.lastSwapMinAgo)}</span>
        </span>
      </a>
      <FollowToggle trader={l.addr} followed={l.followed} />
    </li>
  );
}

// Hairline between sections, with the two blue squares.
function Rule() {
  return (
    <div aria-hidden="true" className="rule bleed">
      <span />
      <span />
    </div>
  );
}

export default async function HomePage() {
  const [health, leadersRes, copiesRes, followersRes, me, config] = await Promise.all([
    getJson<Health>("/health"),
    getJson<{ leaders: Leader[] }>("/leaders"),
    getJson<{ copies: Copy[] }>("/copies"),
    getJson<{ followers: Follower[] }>("/followers"),
    getMe(),
    getJson<{ signIn: boolean; limit: number }>("/auth/config"),
  ]);

  const leaders = leadersRes?.leaders ?? [];
  const followers = followersRes?.followers ?? [];
  const copies = copiesRes?.copies ?? [];
  const traders: Record<string, string> = {};
  for (const f of followers) traders[f.id] = f.trader;

  const byVolume = [...leaders].sort((a, b) => b.volQOR - a.volQOR);
  // Signed in: the traders this wallet follows, also one the index has not seen swap yet.
  // Signed out: the pairs the daemon's own mirror accounts run.
  const unseen = (addr: string): Leader =>
    ({ addr, n: 0, volQOR: 0, inQOR: 0, roundtrips: 0, liq: 0, createdPools: 0, pools: {}, pairs: {}, lastSwapMinAgo: null, spanDays: null, swapsPerDay: null, lastTx: null, followed: true, copiers: 1 });
  const followed = me ? me.follows.map((f) => leaders.find((l) => l.addr === f.trader) ?? unseen(f.trader)) : byVolume.filter((l) => l.followed);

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
  const copied = followers.reduce((n, f) => n + f.copies, 0);
  const skipped = followers.reduce((n, f) => n + f.skipped, 0);

  if (health === null && leadersRes === null) return <Down what="Live status" />;

  return (
    <>
      <Tour />

      {/* Hero, as wide as the window and running under the floating nav: the live dash field, one line, two buttons. */}
      <section className="bleed relative isolate -mt-24 flex min-h-[min(760px,92vh)] flex-col items-center justify-end overflow-hidden px-4 pt-40 pb-16 text-center">
        <HeroField api={browserApi()} />
        <p className="label relative z-10 flex items-center gap-2">
          <span className="pulse text-brand" aria-hidden="true" /> QoreChain testnet
        </p>
        <h1 className="font-display relative z-10 mt-4 text-5xl leading-[0.95] text-balance text-white sm:text-6xl md:text-[84px]">They trade. You copy.</h1>
        <p className="relative z-10 mt-4 max-w-xl text-base text-white md:text-lg">
          Copy trading on QoreChain&apos;s native pools, inside fixed limits. Each copy is designed to write its receipt in the same transaction.
        </p>
        <div className="relative z-10 mt-6 flex flex-wrap justify-center gap-2">
          <a href="#following" className="btn btn-blue">
            Follow a trader
          </a>
          <a href="/how" className="btn btn-white">
            How it works
          </a>
          <TourButton className="btn border border-white/50 text-white" />
        </div>
      </section>

      <Rule />

      {/* Live: the chain on the blue panel, the price line on the dotted one. */}
      <section aria-label="Live from the chain" className="grid border border-edge lg:grid-cols-2">
        <div className="card-violet plus flex min-h-[380px] flex-col items-center justify-between gap-8 p-8 text-center md:p-10">
          <p className="text-sm">Live from the chain</p>
          <div data-tour="live">
            <LiveBlock api={browserApi()} initial={health} />
          </div>
          <div className="flex flex-wrap justify-center gap-2">
            <span className="rounded-md bg-white px-3 py-1.5 text-sm font-semibold text-black">
              <CountUp value={copied} /> copied
            </span>
            <span className="rounded-md border border-white px-3 py-1.5 text-sm font-semibold text-white">
              <CountUp value={skipped} /> skipped
            </span>
            <span className="rounded-md border border-white px-3 py-1.5 text-sm font-semibold text-white">
              lag {avgLag === null ? "not measured yet" : fmtBps(avgLag)}
            </span>
          </div>
        </div>
        <div className="dotgrid flex items-center p-5 md:p-10">
          {series ? (
            <div data-tour="chart" className="w-full border border-edge bg-ink p-4">
              <PriceChart points={series.points} quote={series.quote} label={`QOR in pool ${series.pool}, from a followed trader's swaps`} />
            </div>
          ) : (
            <p className="mx-auto max-w-xs bg-ink p-4 text-center text-sm text-fog">No followed trader has swapped QOR yet, so there is no price line to draw.</p>
          )}
        </div>
      </section>

      <section aria-label="The network at a glance" className="mt-3 grid grid-cols-2 gap-3 md:grid-cols-4">
        <StatTile label="traders indexed" value={leaders.length} />
        <StatTile label="swaps indexed" value={totalSwaps} />
        <StatTile label="QOR volume" value={totalVol / 1e6} decimals={1} suffix="M" />
        <StatTile label="pools traded" value={poolRows.length} />
      </section>

      <Rule />

      <section aria-labelledby="following">
        <div className="mb-5 flex flex-wrap items-end gap-3">
          <h2 id="following" className="font-display text-4xl leading-none md:text-5xl">
            Following
          </h2>
          <span className="data text-fog">
            {followed.length}
            {me ? ` of ${me.limit}` : ""}
          </span>
          {me && (
            <span className="ml-auto">
              <FollowForm />
            </span>
          )}
        </div>
        {me ? (
          <div className="mb-4">
            <Permission me={me} />
          </div>
        ) : (
          config?.signIn && (
            <p className="mb-4 text-sm text-fog">
              These pairs run on the daemon&apos;s own accounts. Connect QoreX to choose your own traders, up to {config.limit} at a time,
              copied from your wallet.
            </p>
          )
        )}
        {followed.length === 0 ? (
          <p className="text-sm text-fog">{me ? "You follow no trader yet. Pick one from the Traders tab, or paste an address." : "No trader is followed yet."}</p>
        ) : (
          <div className="stagger grid gap-3 grid-cols-[repeat(auto-fit,minmax(230px,1fr))]">
            {followed.map((l, i) => (
              <PlayerCard key={l.addr} l={l} swaps={swapLists[i]?.swaps ?? []} api={browserApi()} />
            ))}
          </div>
        )}
      </section>

      <Rule />

      <div className="grid items-start gap-3 lg:grid-cols-[380px_minmax(0,1fr)]">
        <div className="space-y-3">
          <QuestCard followed={followed.length} copied={copied} skipped={skipped} />
          <section aria-label="Discover" className="glass pb-2">
            <HomeTabs
              tabs={[
                {
                  id: "feed",
                  label: "Feed",
                  content: (
                    <div data-tour="feed">
                      <CopiesFeed initial={copies} traders={traders} api={browserApi()} limit={12} />
                    </div>
                  ),
                },
                {
                  id: "traders",
                  label: "Traders",
                  content: (
                    <ol data-tour="traders">
                      {byVolume.slice(0, 15).map((l, i) => (
                        <TraderRow key={l.addr} l={l} rank={i + 1} />
                      ))}
                    </ol>
                  ),
                },
              ]}
            />
          </section>
        </div>
        <div className="space-y-3">
          <div className="grid gap-3 md:grid-cols-2">
            <Panel title="Pool activity" note={`Swaps per pool across the ${leaders.length} indexed traders.`}>
              <Bars rows={poolRows} />
            </Panel>
            <Panel
              title="Rules at work"
              note={copies.length ? `What stopped a copy, out of ${copies.length} followed swaps seen.` : "No followed swap seen yet."}
            >
              <Bars rows={ruleRows(copies)} />
            </Panel>
          </div>
          <section className="card-orange plus flex flex-wrap items-center justify-between gap-4 p-8">
            <div>
              <p className="font-display text-3xl leading-none">Five attacks, one brain</p>
              <p className="mt-2 text-sm">Five attack scenarios against the copy pipeline. Each result shows up once it has run on testnet.</p>
            </div>
            <a href="/lab" className="btn btn-white shrink-0">
              Open the lab
            </a>
          </section>
        </div>
      </div>
    </>
  );
}
