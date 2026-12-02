import Link from "next/link";
import { IsoBuild } from "@/components/iso";
import { PageHero } from "@/components/page-hero";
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
        <Link href="/#tour" className="btn btn-blue">
          Take the tour
        </Link>
      </PageHero>

      <div className="grid items-start gap-10 lg:grid-cols-2">
        <div className="space-y-10">
      <section className="sv-card space-y-3">
        <h2 className="font-display text-xl">The problem</h2>
        <p>
          Skilled traders work the native AMM of QoreChain around the clock. Following them by hand is
          hopeless: bursts of swaps land seconds apart, and every manual copy pays gas, slippage, and your
          own hesitation. QoreCopy turns one choice, "follow this trader", into a deterministic daemon that
          watches the chain and mirrors each qualifying swap on your funds, inside limits you can tune per trader.
        </p>
        <p>
          The core promise is honesty about cost: with the journal configured, each copy records a receipt on the
          Native registry in the same transaction, and the daemon measures the lag cost of each copy in basis points
          against the trader's own price.
        </p>
      </section>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-xl">Six steps</h2>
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
            The Hand: the relayer sends a <span className="data">MsgExec</span> that carries your{" "}
            <span className="data">MsgSwapExactIn</span>, under the permission you gave, with your copy size and a
            minimum out taken from the quote minus tolerance.
          </li>
          <li>
            When the journal is configured, the same transaction carries a second message that calls the
            QoreCopyJournal contract, writing the receipt to the Native registry. The receipt note is always in the memo. Cosmos transactions are atomic over their messages: if the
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
        <h2 className="font-display text-xl">Architecture</h2>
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
              <Box>The Hand: relayer, your copy size, min out from quote</Box>
              <Arrow label="one Cosmos transaction, two messages" />
              <Box>
                MsgExec(MsgSwapExactIn) + MsgCrossVMCall to QoreCopyJournal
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
        <h2 className="font-display text-xl">The eight rules</h2>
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
        <h2 className="font-display text-xl">What the chain enforces vs what our code enforces</h2>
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
              <li>The 1% pool impact rule.</li>
              <li>
                The limits of each follow, with defaults of 0.5 QOR per copy, a 30 QOR daily budget, 60 second pacing, a
                2% impact ceiling and 1% slippage. You can change them per trader, down to 0.1 QOR and 30 seconds.
              </li>
              <li>Stopping a follower, which the daemon decides, not the chain.</li>
            </ul>
          </div>
        </div>
      </section>

      <section className="sv-card space-y-3">
        <h2 className="font-display text-xl">Limits, honestly</h2>
        <ul className="list-disc list-inside space-y-2 text-sm text-fog lg:columns-2 lg:gap-10">
          <li>
            The only payer is the wallet that signed in with QoreX. It follows up to two traders, and each followed trader has its own
            daily budget, 30 QOR by default. The tokens stay in that wallet: the user gives the relayer one permission, for the swap
            message, which expires after 30 days and can be taken back at any time. The daemon holds no key for that wallet.
          </li>
          <li>
            That permission carries no amount limit on chain: it covers any swap from the account, in any pool. The copy
            size, the allowed pools and the daily budget are enforced by the daemon&apos;s code. Whoever held the relayer key
            could trade the account badly on purpose, so use an account that holds only what you are ready to lose.
          </li>
          <li>
            No database: the index lives in memory and is rebuilt from the chain at startup. History older
            than the query window is not shown.
          </li>
          <li>
            Lag cost compares the trader's execution price with the price quoted for our copy when the daemon
            decides; on fast pools part of it is inherent to copying, not a bug.
          </li>
        </ul>
      </section>
    </div>
  );
}
