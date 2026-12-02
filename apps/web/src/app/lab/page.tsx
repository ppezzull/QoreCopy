import { readFileSync } from "node:fs";
import { LabRun, RunAttack } from "@/components/lab-run";
import { IsoShield } from "@/components/iso";
import { PageHero } from "@/components/page-hero";
import { TxLink } from "@/components/tx";
import { getJson } from "@/lib/api";
import { fmtAgo } from "@/lib/format";
import { ATTACKS } from "@/lib/rules";
import { getMe } from "@/lib/session";
import type { LabRun as LabRunResult } from "@/lib/types";

export const dynamic = "force-dynamic";

function labOwner(): string | null {
  try {
    const owner = readFileSync("/tmp/qorecopy-lab.owner", "utf8").trim();
    return /^qor1[qpzry9x8gf2tvdw0s3jn54khce6mua7l]{38}$/.test(owner) ? owner : null;
  } catch {
    return null;
  }
}

function labStatus(): string | null {
  try {
    const line = readFileSync("/tmp/qorecopy-lab.status", "utf8").trim().split("\n").at(-1) ?? "";
    if (!line || /mnemonic|seed|phrase/i.test(line)) return null;
    return line.slice(0, 280);
  } catch {
    return null;
  }
}

const OUTCOME: Record<string, { label: string; tone: string }> = {
  pending: { label: "running", tone: "text-brand" },
  "as-expected": { label: "passed", tone: "text-mint" },
  unexpected: { label: "did not hold", tone: "text-blood" },
};

export default async function LabPage() {
  const [runs, me] = await Promise.all([
    Promise.all(ATTACKS.map((a) => getJson<{ run: LabRunResult | null }>(`/lab/runs/${a.id}`))),
    getMe(),
  ]);
  // The file holds every wallet's runs. Signed out, and any other wallet, sees none of them.
  const visible = runs.map((r) => (me ? r : { run: null }));
  const anyLoaded = runs.some((r) => r !== null);
  const ran = visible.filter((r) => r?.run).length;
  const asExpected = visible.filter((r) => r?.run?.outcome === "as-expected").length;

  return (
    <div className="space-y-5">
      <PageHero label="five limits, checked on testnet" title="Feature tests" art={<IsoShield />}>
        <p>
          Five situations a trader can create. Each card says what we try, what should happen, and which
          limit blocks the copy. The result is read from the chain.
        </p>
      </PageHero>

      <LabRun signedIn={me !== null} account={me?.address ?? null} />
      {me && labOwner() === me.address && labStatus() && (
        <p className="glass px-4 py-3 text-sm text-chalk" role="status">
          {labStatus()}
        </p>
      )}

      {!anyLoaded && (
        <div className="panel p-6 text-center">
          <p className="font-display text-lg text-rust">Daemon not connected</p>
          <p className="text-fog mt-1 max-w-prose">
            Test results could not be read. Start the daemon and reload this page.
          </p>
        </div>
      )}

      {anyLoaded && (
        <>
          <section aria-label="Scoreboard" className="grid grid-cols-3 gap-3">
            <div className="glass stat">
              <p className="label">Tests run</p>
              <p className="stat-value">
                {ran}
                <span className="text-base text-fog"> / {ATTACKS.length}</span>
              </p>
            </div>
            <div className="glass stat">
              <p className="label">Passed</p>
              <p className="stat-value">{asExpected}</p>
            </div>
            <div className="glass stat">
              <p className="label">Did not hold</p>
              <p className={`stat-value ${ran - asExpected > 0 ? "text-blood" : ""}`}>{visible.filter((r) => r?.run?.outcome === "unexpected").length}</p>
            </div>
          </section>
          {ran === 0 && <p className="text-xs text-fog">No test has been run yet. Each card fills in with what the chain showed once it runs.</p>}

          <ol className="stagger grid list-none gap-4 p-0 lg:grid-cols-2">
            {ATTACKS.map((attack, i) => {
              const run = visible[i]?.run ?? null;
              const outcome = run ? OUTCOME[run.outcome] : null;
              return (
                <li key={attack.id} className="glass lift min-w-0 overflow-hidden">
                  <div className="phead">
                    <span className="data text-xs text-fog" aria-hidden="true">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <h2 className="min-w-0 truncate">{attack.title}</h2>
                    <span className={`ml-auto badge shrink-0 ${outcome ? outcome.tone : "text-fog"}`}>{run ? outcome?.label ?? run.outcome : "not tested"}</span>
                    <RunAttack attack={i + 1} title={attack.title} signedIn={me !== null} />
                  </div>
                  <dl className="grid gap-x-6 gap-y-2 p-4 text-sm md:grid-cols-[11.5rem_1fr] min-w-0">
                    <dt className="text-xs text-fog md:text-sm">What we try</dt>
                    <dd className="min-w-0">{attack.what}</dd>
                    <dt className="text-xs text-fog md:text-sm">What should happen</dt>
                    <dd className="min-w-0">{attack.expected}</dd>
                    <dt className="text-xs text-fog md:text-sm">What blocks it</dt>
                    <dd className="min-w-0">{attack.stoppedBy}</dd>
                    <dt className="text-xs text-fog md:text-sm">What the chain showed</dt>
                    <dd className="min-w-0 [overflow-wrap:break-word]">
                      {run ? (
                        <>
                          <span className={outcome?.tone}>{outcome?.label ?? run.outcome}</span>
                          {run.evidence ? <span className="text-fog">. {run.evidence}</span> : null}
                        </>
                      ) : (
                        <span className="text-fog">Not tested yet.</span>
                      )}
                    </dd>
                    {run && run.txHashes.length > 0 && (
                      <>
                        <dt className="text-xs text-fog md:text-sm">On chain</dt>
                        <dd className="flex min-w-0 flex-wrap gap-x-4 gap-y-1">
                          {run.txHashes.map((h) => (
                            <TxLink key={h} hash={h} />
                          ))}
                        </dd>
                      </>
                    )}
                    {run?.at && (
                      <>
                        <dt className="text-xs text-fog md:text-sm">Recorded</dt>
                        <dd className="data min-w-0 text-fog">{fmtAgo(run.at)}</dd>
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
