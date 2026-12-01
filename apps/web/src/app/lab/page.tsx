import { IsoShield } from "@/components/iso";
import { PageHero } from "@/components/page-hero";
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
    <div className="space-y-5">
      <PageHero label="five attacks, one brain" title="Attack lab" art={<IsoShield />}>
        <p>
          Five attacks against the copy pipeline, each launched on the real testnet with its outcome read
          back from the chain.
        </p>
      </PageHero>

      {!anyLoaded && (
        <div className="panel p-6 text-center">
          <p className="font-display text-lg text-rust">Daemon not connected</p>
          <p className="text-fog mt-1 max-w-prose">
            Attack results could not be read. Start the daemon and reload this page.
          </p>
        </div>
      )}

      {anyLoaded && (
        <>
          <section aria-label="Scoreboard" className="grid grid-cols-3 gap-3">
            <div className="glass stat">
              <p className="label">Attacks run</p>
              <p className="stat-value">
                {ran}
                <span className="text-base text-fog"> / {ATTACKS.length}</span>
              </p>
            </div>
            <div className="glass stat">
              <p className="label">As expected</p>
              <p className="stat-value">{asExpected}</p>
            </div>
            <div className="glass stat">
              <p className="label">Unexpected</p>
              <p className={`stat-value ${ran - asExpected > 0 ? "text-blood" : ""}`}>{runs.filter((r) => r?.run?.outcome === "unexpected").length}</p>
            </div>
          </section>
          {ran === 0 && <p className="text-xs text-fog">No attack has been launched yet. Each card fills in with the real outcome and its transactions once it runs.</p>}

          <ol className="stagger grid list-none gap-4 p-0 lg:grid-cols-2">
            {ATTACKS.map((attack, i) => {
              const run = runs[i]?.run ?? null;
              const outcome = run ? OUTCOME[run.outcome] : null;
              return (
                <li key={attack.id} className="glass lift">
                  <div className="phead">
                    <span className="data text-xs text-fog" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <h2>{attack.title}</h2>
                    <span className={`ml-auto badge ${outcome ? outcome.tone : "text-fog"}`}>{run ? outcome?.label ?? run.outcome : "not run yet"}</span>
                  </div>
                  <dl className="grid gap-x-6 gap-y-2 p-4 text-sm md:grid-cols-[8.5rem_1fr]">
                    <dt className="text-xs text-fog md:text-sm">The attack</dt>
                    <dd>{attack.what}</dd>
                    <dt className="text-xs text-fog md:text-sm">Expected</dt>
                    <dd>{attack.expected}</dd>
                    <dt className="text-xs text-fog md:text-sm">Who stops it</dt>
                    <dd>{attack.stoppedBy}</dd>
                    <dt className="text-xs text-fog md:text-sm">Real outcome</dt>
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
                        <dt className="text-xs text-fog md:text-sm">On chain</dt>
                        <dd className="flex flex-wrap gap-x-4 gap-y-1">
                          {run.txHashes.map((h) => (
                            <TxLink key={h} hash={h} />
                          ))}
                        </dd>
                      </>
                    )}
                    {run?.at && (
                      <>
                        <dt className="text-xs text-fog md:text-sm">Recorded</dt>
                        <dd className="data text-fog">{fmtAgo(run.at)}</dd>
                      </>
                    )}
                  </dl>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
