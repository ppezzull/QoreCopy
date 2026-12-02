# AI_USAGE

Last updated: 2026-12-02. Spike steps B (hybrid signature) and C (journal through Cross-VM) now have on chain results (see `JUDGES.md`); step A (level A) was not built, and the one real copy measured since then is quoted below. The submission is due 2026-12-02, 23:59 UTC. This document is updated as work proceeds. An agent session wrote it from the project docs, the git history and two session handoff notes.

## Setup

The project is built with Claude Code in named sessions on the owner's Mac, by a team of two: ppezz (backend, through agent sessions) and Manuel Di Paolo (frontend, and since 2026-12-01 daemon work too). Manuel commits to `main` directly, on branches named `manuel/*` merged between 2026-11-30 and 2026-12-01 (`git log --format='%h %an %ad %s'` shows the split).

- `pezbrain`: research and planning. Read the owner's notes, wrote the internal plan in `docs/internal/01-piano.md` through `07-riferimenti.md`, then handed over.
- `qorecopy`: the daemon, the core policy, the contracts, the first dashboard and the public documents. It wrote everything committed before 2026-11-30.

Both sessions ran on GLM. CraftHost AI, the agency's self-hosted models, were used once, for the test described under Mistakes: nothing in the repository comes from them.

Tooling: MCP servers listed in `.mcp.json.example` (`@qorechain/mcp` for chain reads and simulation, `chrome-devtools` against a debug Chrome on port 9225, `next-devtools` for the web app, and a local `edits` server for assembling the demo video), an inter-session message bus between sessions, and parallel read-only subagents for research. The scaffold `create-qorechain-dapp@0.14.0` and the official workshop code are third party sources used as inputs, credited in the README.

## The hard rule: no model in the daemon

The daemon copies trades with a user's funds, inside limits the user chose. Its inputs from a public chain (memos, token names, event data) are untrusted, and a prompt injected through a memo must not change what the daemon does. So the policy is pure deterministic code (`packages/core/src/policy.ts`), tested with unit tests, and no language model runs anywhere in the daemon's decision path. The agents wrote that code; none of them runs inside the daemon.

## Workflow

- Plan first, with a verifiable goal and acceptance criteria per step, before any code.
- Spike before building: `docs/internal/03-spike.md` lists what must be proven on chain before the architecture is trusted.
- Planning and building were separate sessions with a written handoff. One session owns the code: tests, fixes and refactoring that share context run in line, never in parallel agents.
- Handoff files when the context grew too long: `pezbrain` handed over on 2026-11-30 at 06:18 CET; `qorecopy` wrote its own handoff the same morning at 07:00 CET, at about 239,000 tokens of context.
- Subagents for work that is independent and reads a lot: research, and later one agent per public document and one for the evidence script, each on its own file. Their output is not verified until the main session re-checks it against the source.
- Internal docs in Italian, code and public docs in English. Nothing pushed without a request from the owner.

## What the agents generated

All code up to 2026-11-30 by the `qorecopy` session, one area per commit; the table covers that first day. From then on, commits under Manuel Di Paolo's name are his, and the remaining commits under `ppezzull` are the owner's agent sessions (internal documents, the per-account daily cap fix, the public documents):

| Commit | Area |
|---|---|
| `bea95d0` | pnpm workspace, `packages/core` with tests on the swap fixture, official scaffold imported intact |
| `576a1e0` | testnet account generator, SDK dependencies |
| `91037a5` | policy, trader index, `QoreCopyJournal.sol` with Foundry tests |
| `db2487b` | daemon and web packages, daemon state contract |
| `cd76519` | hand, eye (watcher), HTTP API, five dashboard pages, spike scripts |
| `75b51ed` | daemon loop, real hand, config, entry point |
| `343888f` | live watcher, spike step D measured |
| `a45e9b4` | attack lab: five attacks against the daemon's own brain and hand |
| `e7af080` | two fixes found on a read-through: the API token check and a crash on a zero-output swap |
| `cc23039` | the user chooses whom to follow: follow and unfollow any trader at runtime |
| after it | `THREAT_MODEL.md`, this document, `README.md`, `ARCHITECTURE.md`, `JUDGES.md` and `scripts/evidence.mjs`, each drafted by a separate subagent and then corrected by the main session |

Manuel Di Paolo's commits, merged from 2026-11-30: the dashboard design pass and rebuild (home with feed and traders tabs, tour, quests, price chart), wallet users in the daemon (`auth.ts`, `delegate.ts`, the `/auth/*` and `/me/*` endpoints and their tests), fixes found in its security review, and two daemon fixes of his own (pool reserves read from the wrapped answer, the index filling each trader's last 50 swaps).

Tests as of 2026-12-02, run on this machine: `pnpm test` passes 200 tests in 20 files, including the policy against 1,466 real AMM swaps from 2026-11-29, the index against the same day's leader numbers, and the wallet user flows (`apps/daemon/test/users.test.ts`). `pnpm test:contracts` passes 14 Foundry tests, including a fuzz and invariant suite that keeps the receipt counter equal to successful bridge calls over 32 runs.

## What the human decided and verified

Decisions recorded in the plan and the handoffs:

- No local chain. The public node build has stub keepers and the full binary never started on the owner's Mac (attempts of 2026-11-29). Everything that touches the chain is tested on the public testnet only.
- Fixed copy size of 0.5 QOR, a daily budget cap, a 60 second pause between copies of the same trader.
- The cut order if time runs out: shrink the attack lab, shrink the dashboard, never cut the spike, the hand, the journal or the full copy loop.
- Subagents without rationing.
- Secrets only in `.env.local` (git ignored), no push without a request, no writes to the owner's personal notes vault.

What only a human can do here:

- Fund the test accounts the daemon and the lab use (`house` and `relayer`). The faucet is behind a dashboard login, so the owner does it by hand. As of 2026-11-30 this was pending ("Not yet", owner's words); by 2026-12-02 the accounts were funded and the lab had run on chain. Steps B and C have transaction hashes (`JUDGES.md`); step A was not built.
- Register both team members for the hackathon (GitHub, X, QoreX on testnet). The team is two people since 2026-11-30.
- Own the dashboard, its design and texts: the agent wrote a working baseline, and Manuel Di Paolo rebuilt it since (home with feed and traders tabs, trader page, a first-visit tour, quests, a price chart), committing directly.

What a person has verified so far: very little, and this document does not pretend otherwise. The agent sessions ran the test suites and one live measurement (step D below). No human has independently confirmed the on chain results: the journal is deployed at `0x56191CA3B7443999183940094893e1754da7075f`, and the hashes are in `evidence/` and `JUDGES.md`, re-checked by `pnpm evidence`. Step D was measured by the `qorecopy` session, not by a person: 10 live swaps of a real trader, median 1,657 ms and maximum 1,715 ms from the block timestamp, median 4 ms and maximum 13 ms from our first sighting of the block, at 05:53 UTC on 2026-11-30 (`docs/internal/03-spike.md`).

## Mistakes and limits

Only what the sources support.

1. **The faucet assumption was wrong.** The `qorechain` MCP server exposes a `request_faucet` tool, and the plan counted on it. That tool always answers `NOT_AVAILABLE_ON_CHAIN`; funding needs a dashboard login. Consequence: the spike waited on manual funding. Fix: the owner funded the accounts by hand.
2. **The local chain never worked.** The public build ships stub keepers and the full binary did not start on the owner's Mac. Consequence: a standing rule that chain code is validated on the public testnet, and Foundry tests use mocks (`vm.etch`) that prove nothing on chain, which the repo states plainly.
3. **Level A is unproven.** The plan assumed a linked key with an `amm` spending rule can sign a swap. The only message types observed signed by linked keys so far are `MsgExecuteEVM` and `MsgExecuteCosmos`. Level A was not built. The daemon runs level B, in its current form: a signed-in wallet whose swaps the relayer sends under an authz grant (the earlier mirror accounts were dropped).
4. **chrome-devtools MCP friction.** Page tools need a numeric `pageId` in the arguments, screenshots only save inside the working directory, and headless Chrome hangs. Consequence: screenshots were slow to get; the two baseline screenshots were later dropped from the repository.
5. **next-devtools indexes other servers.** It also discovers dev servers of unrelated projects on this Mac (one on port 3005). Every call must pass QoreCopy's port explicitly or it reads the wrong app.
6. **The message bus truncated long messages** at about 400 characters. Fix: keep messages under 350 characters or point at a file instead.
7. **The lab attacked the wrong rule.** The first version of attack 4 (empty budget) sent two swaps back to back and expected the second to be skipped by the budget rule. The pacing rule trips first, so the attack would have proven nothing about the budget. The unit test with a fake chain caught it before it ever ran on the testnet. Fix: the attack waits out the 60 second pause.
8. **Two bugs shipped in the first daemon and were caught only by a read-through.** With `QORECOPY_TOKEN` unset, an empty header passed the token check and any local process could stop or start a follower. A trader swap paying out nothing crashed the copy, and the error was swallowed without a record. A subagent writing `THREAT_MODEL.md` found both while reading the code, several commits after it was written. Fix in `e7af080`, with a test each.
9. **A test on the self-hosted models failed.** On 2026-11-30 at 22:44 CET one small task (add three tests to an existing test file) was given to CraftHost AI's self-hosted models through the proxy, in an isolated copy of the repository: 10 calls, 201 seconds. The model replaced the whole file instead of adding to it, deleted the 56 lines of tests that were there, pointed the import at a wrong path, and could not correct that path in four consecutive attempts. Nothing from that run was kept. The task is small and the run was a single attempt on one model, so this says nothing about what those models can do with more context or a better brief. It is recorded because the earlier version of this document could not say whether they had been used at all.
10. **The budget runs on an assumed fee.** It counts 0.12 QOR per copy, the maximum the gas fallback of 800,000 allows, instead of a measured fee, and the hand keeps that fallback until a real fee exists. Measured since: the production copy `54573080…` (2026-12-02) paid 0.2497 QOR (840,755 gas, journal receipt included), paid by the relayer and not by the user's wallet, so the budget undercounts the relayer's real cost per copy.
11. **The first plan narrowed the product to three fixed traders.** The plan hard-coded the follower and trader pairs in the config, and the first documents presented the three traders as the product. The owner corrected this on 2026-11-30: the user chooses whom to follow, at runtime, and the config pairs are only examples for a demo. Fix in `cc23039`: follow and unfollow at runtime, pairs kept in `data/follows.json`. The daemon now seeds no pair and copies only for signed-in wallets.
12. **The follow feature shipped with five defects, found by Manuel Di Paolo in review.** (a) The daemon copied old swaps at every start and after every follow, because the eye replays the latest page of swaps; a pair now copies only swaps in a block after it was created. (b) An unfollow did not stop a copy already queued. (c) Two follows at the same moment could lose a pair on disk or follow a trader twice. (d) The follows file was not written atomically; it is now written whole and renamed. (e) Copy record ids could collide. All fixed on `main` on 2026-11-30 and 2026-12-01.
13. **A planning session overstated a category requirement.** It relayed "authenticated messaging", as published on `build.qorechain.io/prizes`, as "every owner command signed ML-DSA-87", which is stricter than the text. The published text is the reference: the daemon's answer to it is wallet sign-in, whose signature is checked against the keys the chain holds, plus the user's signed authz grant.

## How to check this

- `pnpm test`: 200 tests, 20 files. `pnpm test:contracts`: 14 tests. Both green on 2026-12-02.
- `pnpm typecheck` and `pnpm build` in `apps/web` were green at the 06:55 CET handoff of 2026-11-30.
- The fixture behind the policy and index tests: `fixtures/amm-swaps-2026-11-29.json.gz`, 1,466 swaps, plus `fixtures/amm-leaders-2026-11-29.json`.
- `git log --format='%h %an %ad %s' --date=short`: the commits in the table above, by the `qorecopy` session, followed by Manuel Di Paolo's and the owner's agent sessions, as described under "What the agents generated".
- On chain evidence is partial: on 2026-12-02 `pnpm evidence` confirmed 8 of 11 rows (the five lab attacks, the hybrid signature, the journal receipt, and swap plus receipt in one transaction) and 3 were missing (the reverted transaction, a recorded Stop, and the mirror-account row). It re-checks every README claim against the chain and exits non zero while one is not confirmed. The B and C hashes are in `JUDGES.md` and `evidence/transactions.json`; the results table of `docs/internal/03-spike.md` was not updated. The attack lab runs with `QORECOPY_LAB_COPIER=qor1... pnpm lab` (the wallet that pays its copies) and its results are served at `GET /lab/runs/:id`.
