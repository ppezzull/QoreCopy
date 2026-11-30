import { Avatar } from "@/components/avatar";
import { CopiesFeed } from "@/components/copies-feed";
import { CountUp } from "@/components/count-up";
import { Down } from "@/components/down";
import { FollowForm, FollowToggle } from "@/components/follow";
import { HomeTabs } from "@/components/home-tabs";
import { HeroOrb, LiveBlock } from "@/components/live";
import { LivePnl } from "@/components/live-pnl";
import { Permission } from "@/components/wallet";
import { getMe } from "@/lib/session";
import { Bars, Panel, StatTile, ruleRows } from "@/components/panels";
import { PriceChart } from "@/components/price-chart";
import { qorSeries } from "@/lib/price";
import { browserApi, getJson } from "@/lib/api";
import { fmtMinAgo, fmtNum, fmtBps, short } from "@/lib/format";
import type { Copy, Follower, Health, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

const RANK_TONE = ["bg-sun text-ink", "bg-[#c9ccd6] text-ink", "bg-[#d08b52] text-ink"];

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
        <Avatar addr={l.addr} size={36} />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold truncate" title={l.addr}>
            {short(l.addr, 10)}
          </span>
          <span className="block text-xs text-fog">{fmtNum(l.n)} swaps</span>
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

// FOMO "Clans" tile, used for the traders we copy.
function FollowTile({ l, swaps, api }: { l: Leader; swaps: Swap[]; api: string }) {
  return (
    <a href={`/leaders/${l.addr}`} className="glass lift flex items-center gap-3 rounded-2xl p-3">
      <Avatar addr={l.addr} size={44} />
      <span className="min-w-0">
        <span className="block font-semibold truncate">{short(l.addr, 10)}</span>
        <span className="block text-sm text-fog">
          {fmtNum(l.n)} swaps · <span className="whitespace-nowrap text-sun font-semibold">{compact.format(l.volQOR)} QOR</span>
        </span>
        <span className="block">
          <LivePnl api={api} addr={l.addr} initial={swaps} compact />
        </span>
      </span>
    </a>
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
    <div className="grid gap-5 lg:grid-cols-[380px_minmax(0,1fr)] items-start">
      {/* Right side on desktop, top on the phone: hero card, followed traders. */}
      <div className="stagger space-y-5 lg:order-2">
        <section className="card-violet aurora relative overflow-hidden rounded-3xl p-6 md:p-8">
          <HeroOrb api={browserApi()} initial={health} />
          <span className="relative z-10 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-aqua border border-aqua/30">
            <span className="pulse text-aqua" aria-hidden="true" /> QORECHAIN TESTNET
          </span>
          <h1 className="relative z-10 font-display mt-4 text-3xl md:text-[42px] font-bold leading-[1.05] text-white">
            <span className="rise block" style={{ "--i": 2 } as React.CSSProperties}>
              they trade. you copy.
            </span>
            <span className="rise qgrad-text block" style={{ "--i": 5 } as React.CSSProperties}>
              the chain keeps the receipt.
            </span>
          </h1>
          {series && (
            <div className="rise relative z-10 mt-6 rounded-2xl border border-white/15 bg-black/65 p-4 backdrop-blur md:max-w-[62%]" style={{ "--i": 7 } as React.CSSProperties}>
              <PriceChart points={series.points} quote={series.quote} label={`QOR in pool ${series.pool}, from a followed trader's swaps`} />
            </div>
          )}
          <div className="relative z-10 mt-6 flex flex-wrap items-end gap-x-8 gap-y-4">
            <LiveBlock api={browserApi()} initial={health} />
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-aqua px-3 py-1.5 text-sm font-bold text-ink">
                <CountUp value={copied} /> copied
              </span>
              <span className="rounded-full border border-white/20 bg-black/55 px-3 py-1.5 text-sm font-semibold text-white">
                <CountUp value={skipped} /> skipped
              </span>
              <span className="rounded-full border border-white/20 bg-black/55 px-3 py-1.5 text-sm font-semibold text-white">
                lag {avgLag === null ? "not measured yet" : fmtBps(avgLag)}
              </span>
            </div>
          </div>
        </section>

        <section aria-labelledby="following">
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <h2 id="following" className="font-display text-xl font-bold">
              Following
            </h2>
            <span className="rounded-md bg-brand/15 px-1.5 py-0.5 text-xs font-bold text-brand">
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
            <div className="mb-3">
              <Permission me={me} />
            </div>
          ) : (
            config?.signIn && (
              <p className="mb-3 text-sm text-fog">
                These pairs run on the daemon&apos;s own accounts. Connect QoreX to choose your own traders, up to {config.limit} at a
                time, copied from your wallet.
              </p>
            )
          )}
          {followed.length === 0 ? (
            <p className="text-sm text-fog">{me ? "You follow no trader yet. Pick one from the Traders tab, or paste an address." : "No trader is followed yet."}</p>
          ) : (
            <div className="stagger grid gap-3 grid-cols-[repeat(auto-fit,minmax(190px,1fr))]">
              {followed.map((l, i) => (
                <FollowTile key={l.addr} l={l} swaps={swapLists[i]?.swaps ?? []} api={browserApi()} />
              ))}
            </div>
          )}
        </section>

        <section aria-label="The network at a glance" className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="traders indexed" value={leaders.length} />
          <StatTile label="swaps indexed" value={totalSwaps} tone="text-aqua" />
          <StatTile label="QOR volume" value={totalVol / 1e6} decimals={1} suffix="M" tone="text-lilac" />
          <StatTile label="pools traded" value={poolRows.length} />
        </section>

        <div className="grid gap-5 md:grid-cols-2">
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

        <section className="card-orange lift flex items-center justify-between gap-4 rounded-2xl px-5 py-4 text-white">
          <div>
            <p className="font-display text-lg font-bold">Five attacks, one brain</p>
            <p className="text-sm text-white/85">See how the rules stop a whale swap, a hostile memo and a burst.</p>
          </div>
          <a href="/lab" className="qbtn shrink-0 bg-ink px-4 py-2.5 font-bold text-aqua">
            Open the lab
          </a>
        </section>
      </div>

      {/* FOMO's discovery panel: Feed and Traders. */}
      <section aria-label="Discover" className="rise glass rounded-3xl pb-2 lg:order-1 lg:sticky lg:top-20">
        <HomeTabs
          tabs={[
            { id: "feed", label: "Feed", content: <CopiesFeed initial={copies} traders={traders} api={browserApi()} limit={12} /> },
            {
              id: "traders",
              label: "Traders",
              content: (
                <ol>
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
  );
}
