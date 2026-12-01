import Link from "next/link";
import { IsoBuild } from "@/components/iso";
import { PageHero, Rule } from "@/components/page-hero";
import { RULES } from "@/lib/rules";
import "@/app/scroll.css";

export const metadata = {
  title: "How QoreCopy works",
};

function Box({ tone = "", children }: { tone?: string; children: React.ReactNode }) {
  return (
    <div className={`sv-lit glass lift rounded-xl px-3 py-2 text-sm ${tone}`}>{children}</div>
  );
}

function Arrow({ label }: { label?: string }) {
  return (
    <div className="flex flex-col items-center text-fog text-xs" aria-hidden="true">
      {/* A blue square runs down the line: the data moving from one piece to the next. */}
      <span className="flow" />
      {label && <span className="mt-0.5">{label}</span>}
    </div>
  );
}

export default function HowPage() {
  return (
    <div className="space-y-12">
      <div aria-hidden="true" className="sv-progress" />
      <PageHero label="eye, brain, hand, index" title="How QoreCopy works" art={<IsoBuild />}>
        <Link href="/?tour=1" className="btn btn-blue">
          Take the tour
        </Link>
      </PageHero>
      <Rule />

      <div className="grid items-start gap-10 lg:grid-cols-2">
        <div className="space-y-10">
      <section className="sv-card space-y-3">
        <h2 className="font-display text-2xl font-bold">The problem</h2>
        <p>
          Skilled traders work the native AMM of QoreChain around the clock. Following them by hand is
          hopeless: bursts of swaps land seconds apart, and every manual copy pays gas, slippage, and your
          own hesitation. QoreCopy turns one choice, "follow this trader", into a deterministic daemon that
          watches the chain and mirrors each qualifying swap on your funds, inside fixed limits.
        </p>
        <p>
          The core promise is honesty about cost: each copy is designed to record, in the same transaction, a
          receipt on the Native registry, and the dashboard measures the lag cost of each copy in basis points against
          the trader's own price.
        </p>
      </section>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-2xl font-bold">Six steps</h2>
        <ol className="sv-rail sv-rows relative space-y-2 pl-4 list-decimal list-inside text-chalk [&>li]:rounded-xl [&>li]:border [&>li]:border-white/10 [&>li]:bg-panel [&>li]:px-4 [&>li]:py-3">
          <li>
            The Eye subscribes to the node's transaction events and keeps only swaps signed by followed
            traders; if the websocket drops it falls back to polling every 10 seconds.
          </li>
          <li>
            Each swap event goes to the Brain: eight deterministic rules, no model, no memo reading. The
            first failing rule skips the copy and logs it.
          </li>
          <li>
            The rules check the follow list, allowed pools, 60 second pacing, pool impact, token balance,
            the daily budget, a fresh quote, and the slippage tolerance.
          </li>
          <li>
            The Hand sends a <span className="data">MsgSwapExactIn</span> with a fixed copy size and a
            minimum out taken from the quote minus tolerance.
          </li>
          <li>
            The same transaction carries a second message that calls the QoreCopyJournal contract, writing
            the receipt to the Native registry. Cosmos transactions are atomic over their messages: if the
            receipt cannot be written, the swap is cancelled.
          </li>
          <li>
            The Index rebuilds history from the chain into memory and serves it over HTTP; this dashboard
            reads that API and updates from its event stream.
          </li>
        </ol>
      </section>
        </div>

      <section className="sv-card space-y-3 lg:sticky lg:top-24">
        <h2 className="font-display text-2xl font-bold">Architecture</h2>
        <div className="glass rounded-3xl p-6 flex flex-col items-center gap-1">
          <div className="flex flex-col items-center">
            <Box>Trader swaps on a native AMM pool</Box>
            <Arrow label="amm_swap event" />
            <Box>The Eye: chain watcher, polling fallback</Box>
            <Arrow label="event" />
            <Box>The Brain: 8 rules, deterministic code</Box>
          </div>
          <div className="grid md:grid-cols-2 gap-6 w-full mt-2">
            <div className="flex flex-col items-center">
              <Arrow label="outside the rules" />
              <Box tone="text-rust">Logged as skipped, with rule and reason</Box>
            </div>
            <div className="flex flex-col items-center">
              <Arrow label="inside the rules" />
              <Box>The Hand: fixed size, min out from quote</Box>
              <Arrow label="one Cosmos transaction, two messages" />
              <Box>
                MsgSwapExactIn + MsgCrossVMCall to QoreCopyJournal
              </Box>
              <Arrow label="atomic: both or neither" />
              <Box tone="text-mint">Pool swap done, receipt on the Native registry</Box>
            </div>
          </div>
          <div className="mt-4 flex flex-col items-center w-full">
            <Arrow label="chain events feed history" />
            <Box>The Index: in-memory stats, HTTP API</Box>
            <Arrow label="JSON + SSE" />
            <Box tone="text-brand">This dashboard, plus the Stop button</Box>
          </div>
        </div>
      </section>
      </div>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-2xl font-bold">The eight rules</h2>
        <ol className="grid gap-3 list-none p-0 sm:grid-cols-2 lg:grid-cols-4">
          {RULES.map((r) => (
            <li key={r.n} className="sv-card glass lift rounded-2xl p-4">
              <span className="qgrad-text font-display text-3xl font-bold">{r.n}</span>
              <h3 className="mt-1 font-semibold">{r.name}</h3>
              <p className="mt-1 text-sm text-fog">{r.why}</p>
            </li>
          ))}
        </ol>
      </section>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-2xl font-bold">What the chain enforces vs what our code enforces</h2>
        <div className="grid md:grid-cols-2 gap-4">
          <div className="glass lift rounded-2xl p-4">
            <h3 className="text-mint font-display mb-2">Enforced by the chain</h3>
            <ul className="list-disc list-inside space-y-1 text-sm">
              <li>A single swap cannot move a pool price by more than 5%.</li>
              <li>The two messages are atomic: receipt fails, swap reverts.</li>
              <li>The journal contract accepts only printable notes of 1 to 140 characters, no quotes, no backslashes.</li>
              <li>Only allowlisted targets can be called through the cross-VM bridge.</li>
            </ul>
          </div>
          <div className="glass lift rounded-2xl p-4">
            <h3 className="text-lilac font-display mb-2">Enforced by our code only</h3>
            <ul className="list-disc list-inside space-y-1 text-sm">
              <li>The follow list and the allowed pools (2, 4, 6, 7).</li>
              <li>The 60 second pacing and the 1% pool impact rule.</li>
              <li>The fixed copy size and the 30 QOR daily budget.</li>
              <li>The 2% impact ceiling and the 1% slippage tolerance, both tighter than the chain's.</li>
              <li>Stopping a follower, which the daemon decides, not the chain.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-2xl font-bold">Limits, honestly</h2>
        <ul className="list-disc list-inside space-y-2 text-sm text-fog lg:columns-2 lg:gap-10">
          <li>
            Level B by default: the daemon holds the key of a separately funded mirror account. The daily
            budget is the real limit by construction, because the account only holds that much.
          </li>
          <li>
            Level A, where an agent key signs through a relayer, is still unverified on the live network.
          </li>
          <li>
            Wallet users sign in with QoreX and follow up to two traders, sharing one daily budget for the account. The tokens
            stay in the user&apos;s wallet: the user gives the relayer one permission, for the swap message, and can take it
            back at any time.
          </li>
          <li>
            That permission carries no amount limit on chain: it covers any swap from the account, in any pool. The copy
            size, the allowed pools and the daily budget are enforced by the daemon&apos;s code. Whoever held the relayer key
            could trade the account badly on purpose, so use an account that holds only what you are ready to lose. A copy
            through this permission has not been run on the live network yet.
          </li>
          <li>
            No database: the index lives in memory and is rebuilt from the chain at startup. History older
            than the query window is not shown.
          </li>
          <li>
            Lag cost is measured against the trader's execution price within the same block window; on
            fast pools part of it is inherent to copying, not a bug.
          </li>
        </ul>
      </section>
    </div>
  );
}
