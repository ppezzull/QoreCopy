import { TxLink } from "@/components/tx";
import { getJson } from "@/lib/api";
import { fmtAgo } from "@/lib/format";
import { ATTACKS } from "@/lib/rules";
import type { LabRun } from "@/lib/types";

export const dynamic = "force-dynamic";

const OUTCOME: Record<string, { label: string; tone: string }> = {
  pending: { label: "running", tone: "text-brand" },
  "as-expected": { label: "as expected", tone: "text-mint" },
  unexpected: { label: "unexpected", tone: "text-blood" },
};

export default async function LabPage() {
  const runs = await Promise.all(ATTACKS.map((a) => getJson<{ run: LabRun | null }>(`/lab/runs/${a.id}`)));
  const anyLoaded = runs.some((r) => r !== null);
  const ran = runs.filter((r) => r?.run).length;
  const asExpected = runs.filter((r) => r?.run?.outcome === "as-expected").length;

  return (
    <div className="space-y-6">
      <header className="rise">
        <p className="label">five attacks, one brain</p>
        <h1 className="font-display mt-2 text-4xl font-bold">
          Attack <span className="qgrad-text">lab</span>
        </h1>
        <p className="text-fog text-sm mt-1 max-w-prose">
          Five attacks against the copy pipeline, each launched on the real testnet with its outcome read
          back from the chain.
        </p>
      </header>

      {!anyLoaded && (
        <div className="panel p-6">
          <p className="font-display text-lg text-rust">Daemon not connected</p>
          <p className="text-fog mt-1 max-w-prose">
            Attack results could not be read. Start the daemon and reload this page.
          </p>
        </div>
      )}

      {anyLoaded && (
        <ol className="stagger grid gap-4 list-none p-0 lg:grid-cols-2">
          <li className="card-violet aurora flex flex-col justify-between rounded-3xl p-5">
            <div>
              <p className="label !text-aqua">scoreboard</p>
              <p className="font-display mt-2 text-5xl font-bold text-white">
                {ran} <span className="text-2xl font-medium text-white/70">of {ATTACKS.length} run</span>
              </p>
              <p className="mt-1 text-sm text-white/80">
                {ran === 0
                  ? "No attack has been launched yet. Each card fills in with the real outcome and its transactions once it runs."
                  : `${asExpected} ended as expected.`}
              </p>
            </div>
            <div className="mt-4 flex gap-1.5" aria-hidden="true">
              {runs.map((r, i) => (
                <span key={i} className={`h-2 flex-1 rounded-full ${r?.run ? (r.run.outcome === "as-expected" ? "bg-aqua" : "bg-rust") : "bg-white/20"}`} />
              ))}
            </div>
          </li>
          {ATTACKS.map((attack, i) => {
            const run = runs[i]?.run ?? null;
            const outcome = run ? OUTCOME[run.outcome] : null;
            return (
              <li key={attack.id} className="glass lift rounded-3xl p-5">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="qgrad-text font-display text-3xl font-bold" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h2 className="font-display text-xl font-bold">{attack.title}</h2>
                  <span className={`ml-auto badge ${outcome ? outcome.tone : "text-fog"}`}>
                    {run ? outcome?.label ?? run.outcome : "not run yet"}
                  </span>
                </div>
                <dl className="mt-3 grid gap-x-8 gap-y-1 text-sm md:grid-cols-[10rem_1fr]">
                  <dt className="text-fog">The attack</dt>
                  <dd>{attack.what}</dd>
                  <dt className="text-fog">Expected</dt>
                  <dd>{attack.expected}</dd>
                  <dt className="text-fog">Who stops it</dt>
                  <dd>{attack.stoppedBy}</dd>
                  <dt className="text-fog">Real outcome</dt>
                  <dd>
                    {run ? (
                      <>
                        <span className={outcome?.tone}>{run.outcome.replace("-", " ")}</span>
                        {run.evidence ? <span className="text-fog">. {run.evidence}</span> : null}
                      </>
                    ) : (
                      <span className="text-fog">not measured yet, no chain data to show</span>
                    )}
                  </dd>
                  {run && run.txHashes.length > 0 && (
                    <>
                      <dt className="text-fog">On chain</dt>
                      <dd className="flex flex-wrap gap-x-4 gap-y-1">
                        {run.txHashes.map((h) => (
                          <TxLink key={h} hash={h} />
                        ))}
                      </dd>
                    </>
                  )}
                  {run?.at && (
                    <>
                      <dt className="text-fog">Recorded</dt>
                      <dd className="data text-fog">{fmtAgo(run.at)}</dd>
                    </>
                  )}
                </dl>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}
