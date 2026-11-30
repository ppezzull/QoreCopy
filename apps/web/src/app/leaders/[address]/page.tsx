import { Down } from "@/components/down";
import { FollowButton } from "@/components/follow";
import { FollowerCard } from "@/components/follower-card";
import { TxLink } from "@/components/tx";
import { getJson } from "@/lib/api";
import { fmtAmount, fmtMinAgo, fmtNum } from "@/lib/format";
import type { Follower, Leader, Swap } from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function LeaderPage({ params }: { params: Promise<{ address: string }> }) {
  const { address } = await params;
  const addr = decodeURIComponent(address);

  const [leadersRes, swapsRes, followersRes] = await Promise.all([
    getJson<{ leaders: Leader[] }>("/leaders"),
    getJson<{ swaps: Swap[] }>(`/leaders/${encodeURIComponent(addr)}/swaps`),
    getJson<{ followers: Follower[] }>("/followers"),
  ]);

  const leader = leadersRes?.leaders.find((l) => l.addr === addr) ?? null;
  const swaps = swapsRes?.swaps ?? [];
  const follower = followersRes?.followers.find((f) => f.trader === addr) ?? null;
  const nothingLoaded = leadersRes === null && swapsRes === null && followersRes === null;

  return (
    <div className="space-y-8">
      <header>
        <p className="text-sm text-fog">
          <a href="/" className="underline decoration-edge underline-offset-2 hover:decoration-gold">
            Live
          </a>{" "}
          / trader
        </p>
        <h1 className="font-display text-2xl mt-1 data break-all">{addr}</h1>
        {leader ? (
          <p className="text-fog text-sm mt-1">
            {fmtNum(leader.n)} swaps, {fmtNum(leader.volQOR)} QOR volume, {leader.inQOR} with QOR as input,{" "}
            {fmtNum(leader.roundtrips)} round trips, last swap {fmtMinAgo(leader.lastSwapMinAgo)}.
          </p>
        ) : (
          <p className="text-fog text-sm mt-1">Trader not in the current leaderboard.</p>
        )}
      </header>

      {nothingLoaded && <Down what="This trader's history" />}

      <section>
        <h2 className="font-display text-xl mb-3">Copying</h2>
        {follower ? (
          <div className="max-w-xl">
            <FollowerCard follower={follower} />
            <p className="text-sm text-fog mt-2">
              Mirror account <span className="data">{follower.mirror}</span> (
              <span className="data">{follower.account.slice(0, 12)}</span>), level {follower.level}.
            </p>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-4 max-w-prose">
            <p className="text-fog">
              Nobody copies this trader yet. Follow it and its next swaps are copied on a mirror
              account's funds, inside the limits.
            </p>
            <FollowButton trader={addr} followed={false} />
          </div>
        )}
      </section>

      <section>
        <h2 className="font-display text-xl mb-3">Recent swaps</h2>
        {swaps.length === 0 ? (
          <p className="text-fog">No swaps recorded for this trader yet.</p>
        ) : (
          <table className="tables w-full">
            <thead>
              <tr>
                <th scope="col">Height</th>
                <th scope="col">Tx</th>
                <th scope="col">Pool</th>
                <th scope="col">Swap</th>
                <th scope="col">Fee</th>
              </tr>
            </thead>
            <tbody>
              {swaps.map((s, i) => (
                <tr key={`${s.txHash}-${s.msgIndex}-${i}`}>
                  <td className="data">{s.height}</td>
                  <td>
                    <TxLink hash={s.txHash} />
                  </td>
                  <td className="data">{s.poolId}</td>
                  <td className="data">
                    {fmtAmount(s.amountIn, s.denomIn)} {s.denomIn} &gt; {fmtAmount(s.amountOut, s.denomOut)}{" "}
                    {s.denomOut}
                  </td>
                  <td className="data text-fog">{s.feeBps !== null ? `${s.feeBps} bps` : "-"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
