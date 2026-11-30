import { TxLink } from "@/components/tx";
import { getJson } from "@/lib/api";
import { fmtAgo } from "@/lib/format";
import { ATTACKS } from "@/lib/rules";
import type { LabRun } from "@/lib/types";

export const dynamic = "force-dynamic";

const OUTCOME: Record<string, { label: string; tone: string }> = {
  pending: { label: "running", tone: "text-gold" },
  "as-expected": { label: "as expected", tone: "text-mint" },
  unexpected: { label: "unexpected", tone: "text-blood" },
};

export default async function LabPage() {
  const runs = await Promise.all(ATTACKS.map((a) => getJson<{ run: LabRun | null }>(`/lab/runs/${a.id}`)));
  const anyLoaded = runs.some((r) => r !== null);

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl">Attack lab</h1>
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
        <ol className="space-y-4 list-none p-0">
          {ATTACKS.map((attack, i) => {
            const run = runs[i]?.run ?? null;
            const outcome = run ? OUTCOME[run.outcome] : null;
            return (
              <li key={attack.id} className="panel p-5">
                <div className="flex items-baseline gap-3 flex-wrap">
                  <span className="font-display text-2xl text-fog" aria-hidden="true">
                    {i + 1}
                  </span>
                  <h2 className="font-display text-lg">{attack.title}</h2>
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
