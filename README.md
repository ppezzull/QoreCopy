# QoreCopy

> **Copy trading on QoreChain's native AMM. Every copied swap leaves a receipt on a second ledger, in the same transaction.**

[![Built on QoreChain](https://build.qorechain.io/badge/qorecopy.svg)](https://build.qorechain.io/p/qorecopy) ![Network](https://img.shields.io/badge/Network-qorechain--diana_(testnet)-1f6feb) ![Hybrid](https://img.shields.io/badge/Signature-ML--DSA--87_hybrid-7c3aed) ![Cross-VM](https://img.shields.io/badge/Cross--VM-EVM_to_Native-0ea5e9) ![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6) ![Foundry](https://img.shields.io/badge/Foundry-1.7.1-5c4ee5) ![Tests](https://img.shields.io/badge/tests-204_%2B_14-16a34a) ![License](https://img.shields.io/badge/License-MIT-lightgrey)

![QoreCopy](docs/brand/cover.png)

**Built for [Build Before Q-Day](https://build.qorechain.io/p/qorecopy) (the QoreChain Developer Fest), category Cross-VM, with the AI-Native and Regional (Italy) options. Testnet only.**

**Links:** [Live app](https://qorecopy.pezserv.org) · [Project page](https://build.qorechain.io/p/qorecopy) · [Video (3 min)](https://videos.recordly.dev/s/f3991b6b0ba03cf8d427f8f77aafa85c6c77e293e490b5ea2b484a0fd191bc00) · [JUDGES.md](JUDGES.md) (re-check every claim) · [THREAT_MODEL.md](THREAT_MODEL.md) · [AI_USAGE.md](AI_USAGE.md)

---

## Project Vision

### Overview

Following a good trader by hand means watching blocks and placing each swap yourself. You are slow, the price has already moved by the time you act, nothing caps what you spend, and nothing ties your trade to the trader's.

QoreCopy replaces that loop. You pick a trader, and every swap they make on the native pools is replicated from your own funds, inside limits you can read: copy size, daily cap, cooldown, pool allowlist, price impact, slippage. A deterministic daemon decides; **no language model is in the decision path**. Each copy is **one Cosmos transaction** that carries the swap and a receipt written on the Native `qday-receipts` contract through the Cross-VM bridge.

You sign in with the QoreX wallet and keep your keys. You sign one `authz` grant for `MsgSwapExactIn`; a relayer broadcasts `MsgExec` around a swap whose sender is you, and the daemon checks the grant on chain before every copy.

### Core Innovation

**A copy and its receipt are one atomic transaction.** An EVM contract (`QoreCopyJournal`) calls the Cross-VM precompile, which calls the approved Native receipts contract, in the same transaction as the AMM swap. If the receipt fails, the swap is undone. The receipt is not a log somewhere else: it is on a second ledger, readable by anyone, in the same block.

It runs in production today: a copy paid by a signed-in wallet, made by the production daemon on 2026-12-02, is [`22E59D0A…`](https://dashboard.qorechain.io/explorer/tx/22E59D0ADDECE6D20BD8BC38DBDB312CC8203296F040BC81D7DC0C939175AA44): `MsgExec` plus `MsgCrossVMCall`, code 0, with the `crossvm_request` and `crossvm_response` events.

---

## Verify in 5 minutes

| Step | Command or link | You should see |
|---|---|---|
| 1 | `pnpm i && pnpm test` | 200 Vitest tests in 20 files pass, including the eight rules against all 1,466 real swaps of 2026-11-29 |
| 2 | `pnpm test:contracts` (needs Foundry 1.7.1) | 14 Foundry tests pass: the journal against a mocked bridge |
| 3 | `pnpm evidence` (read only, no key) | 11 rows read from the chain: **8 confirmed, 3 missing, 0 failed** (the missing ones are listed in [JUDGES.md](JUDGES.md)) |
| 4 | [Live app](https://qorecopy.pezserv.org), `/copies` and `/lab` | the leaderboard, each decision with its rule and reason, and the five attacks with their hashes |
| 5 | The hashes below, in the explorer | the same transactions the commands re-read |

### On-chain proof

| Claim | Transaction (explorer) | What it shows |
|---|---|---|
| Copy with its receipt, by the production daemon | [`22E59D0A…`](https://dashboard.qorechain.io/explorer/tx/22E59D0ADDECE6D20BD8BC38DBDB312CC8203296F040BC81D7DC0C939175AA44) | `MsgExec` (wallet's swap) + `MsgCrossVMCall`, code 0, memo carries the receipt note |
| Swap and receipt in the same transaction | [`5EF3BC55…`](https://dashboard.qorechain.io/explorer/tx/5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6) | `amm_swap` and `crossvm_response`, receipt id 137 at the same height |
| Hybrid ML-DSA-87 signature | [`C58DC931…`](https://dashboard.qorechain.io/explorer/tx/C58DC93125E4476C6FFFBAEE6B87448FAE4F24898E9CE9065FEE6271A550E872) | `pqc_hybrid_verify status=verified`; `pnpm evidence` finds it on 8 of 8 transactions |
| Journal contract | `0x56191CA3B7443999183940094893e1754da7075f` | `QoreCopyJournal`, deployed on `qorechain-diana`, compiler settings in `packages/contracts/foundry.toml` (solc 0.8.28, optimizer 200) |
| Five attacks held | `evidence/lab.json` | Hostile memo, burst, empty budget, Stop, a pool not copied: each with its transaction hashes |

The explorer does not verify source code, so the contract, its tests and its compiler settings are in this repository.

---

## Technical Architecture

```mermaid
flowchart LR
    T[Trader] -->|amm_swap event| E[Eye: websocket, tx_search fallback]
    E --> B[Brain: 8 rules, pure code]
    B -->|skip: recorded with rule and reason| L[(Copy records)]
    B -->|copy| H[Hand: hybrid ML-DSA-87 signature]
    H -->|"one Cosmos tx: MsgExec(MsgSwapExactIn) + MsgCrossVMCall"| C[(QoreChain)]
    C -->|"EVM journal, Cross-VM precompile"| Q[("qday-receipts, CosmWasm")]
    C -->|history and events| I[Index: leaderboard]
    I --> A[API: Hono]
    L --> A
    A -->|SSE| W[Web: Next.js dashboard]
    U[Wallet user] -->|QoreX sign-in, authz grant| A
```

| Part | Role | Tech | Guarantee |
|---|---|---|---|
| **Eye** | reads the traders' swaps | `@qorechain/sdk`, websocket | never decides, never signs |
| **Brain** | eight rules, in order | pure TypeScript, `packages/core` | deterministic; no model; tested on 1,466 real swaps |
| **Hand** | builds, signs, broadcasts | `@qorechain/sdk`, `@qorechain/evm` | hybrid signature on every transaction; renews the EVM window before each copy |
| **Receipt** | second-ledger record | `QoreCopyJournal.sol`, Cross-VM bridge | atomic with the swap; a copy that cannot carry it fails instead of going out without |
| **Index** | trader leaderboard | chain history | matches the recorded fixture |
| **API and web** | read model and dashboard | Hono, Next.js 16, SSE | sign-in with QoreX, follow, unfollow, stop, start |

One replica is one transaction with two messages and a memo:

1. `MsgExec` around `MsgSwapExactIn`: the fixed copy size, `minOut` from a fresh quote, the sender is the user.
2. `MsgCrossVMCall`: the EVM contract `QoreCopyJournal`, which calls the bridge precompile and writes the receipt into `qday-receipts`.
3. A `qc1|…` receipt note in the memo, which the daemon reads back after a restart to rebuild the day's budgets.

**The chain enforces part of the limits.** The relayer's EVM calls run inside a scoped EVM window that only allows the journal address, up to 1,000 transactions and 17,280 blocks. The daemon reads the window before each copy and reopens it at the maximum when it is nearly spent. The rest of the limits (copy size, daily cap, cooldown, pool allowlist) are the daemon's code; `THREAT_MODEL.md` says which is which.

---

## What the fest rewards, and where QoreCopy answers

| Criterion (weight) | Where to look |
|---|---|
| Works as described (25%) | the live app, the video, the five attacks in `/lab`, `pnpm evidence` |
| Verified QoreChain usage (25%) | kits found in the repo (`@qorechain/sdk`, `@qorechain/qoresign`); features proven from the listed addresses: AMM pools, fUSD/fETH/fBTC, hybrid transactions, PQC key registration, EVM window, Cross-VM, approved Native contracts |
| Post-quantum correctness and security (20%) | hybrid signature on every transaction ([`C58DC931…`](https://dashboard.qorechain.io/explorer/tx/C58DC93125E4476C6FFFBAEE6B87448FAE4F24898E9CE9065FEE6271A550E872)), `THREAT_MODEL.md` with the five attack proofs and what is not protected |
| Originality (15%) | copy trading on the native AMM with the receipt in the same transaction; a wallet user copied from their own account under an `authz` grant |
| Clarity, UX, docs (15%) | this README, `ARCHITECTURE.md`, `JUDGES.md`, the dashboard |

**Cross-VM (our category).** The EVM contract is called from a Cosmos transaction through the bridge and writes on a CosmWasm contract the project does not own: the approved `qday-receipts`. The EVM window is scoped to the journal address. Production proof: `22E59D0A…`.

**AI-Native.** [`AI_USAGE.md`](AI_USAGE.md) says which agents built what, what a person decided and verified, and the mistakes the agents made.

**Regional (Italy).** Team of two, based in Italy.

---

## Features

- **Copy inside limits you can read.** Eight rules in order, each recorded with its number and reason when it skips a copy.
- **No model in the decision path.** Memos, token names and event data are untrusted input and are never read by the daemon.
- **A receipt in the same transaction.** Journal through Cross-VM, plus a note in the memo.
- **Wallet users.** Sign in with QoreX, sign one `authz` grant, follow and unfollow, take the grant back at any time ([`docs/WALLET_USERS.md`](docs/WALLET_USERS.md)).
- **The cost of lag, per copy.** Our price is the trader's price plus whatever the pool moved in between; the dashboard shows it.
- **Attack lab.** Five attacks run on the testnet from the dashboard, each with its on-chain hashes.
- **A restart loses nothing that matters.** Budgets and copy times are rebuilt from the chain, blocked copies from `blocked.jsonl`, sessions from hashed tokens.

---

## Tech Stack

- **TypeScript (strict)**, Node 26, pnpm workspace: `packages/core` (policy, parsing, leaderboard), `apps/daemon` (Hono API, eye, brain, hand), `apps/web` (Next.js 16, React 19, Tailwind 4).
- **QoreChain kits:** `@qorechain/sdk` 0.14.0, `@qorechain/evm` 0.14.0, `@qorechain/qoresign` 0.2.0 (verifies the QoreX sign-in), `@qorechain/pqc` 0.2.3 (through the SDK). Scaffold: `create-qorechain-dapp@0.14.0`, imported intact in `packages/scaffold`.
- **Solidity 0.8.28 / Foundry 1.7.1:** `QoreCopyJournal.sol`, 14 tests (fuzz and invariant included).
- **Vitest 4:** 200 tests in 20 files.
- **Deployment:** Docker compose on Dokploy; secrets only in the host's environment.

---

## Getting Started

### Try it, no keys needed

```sh
pnpm i
pnpm test             # 200 tests, about 1 s
pnpm test:contracts   # 14 tests; first time only: pnpm forge-std (needs Foundry 1.7.1)
pnpm typecheck
pnpm evidence         # read only: re-checks the claims against the chain
pnpm --filter @qorecopy/web dev   # http://localhost:3000, shows its "daemon down" state
```

### Run the whole thing

The daemon needs a `.env.local` in the repo root: copy `.env.example` and set `RELAYER_MNEMONIC` (a testnet key). Without it the daemon starts and says so, and a signed-in wallet cannot be copied.

```sh
# terminal 1: the daemon on 127.0.0.1:8787
QORECOPY_TOKEN=<any string> node --env-file=.env.local apps/daemon/src/main.ts

# terminal 2: the dashboard, pointed at the daemon
cd apps/web && QORECOPY_API=http://127.0.0.1:8787 QORECOPY_TOKEN=<same string> pnpm dev
```

To write the receipt through the journal, set `QORECOPY_JOURNAL=0x56191CA3B7443999183940094893e1754da7075f`. Empty keeps the memo-only receipt. `GET /health` reports `watching: live`; `/copies` lists every followed trader's swap and what the brain decided.

---

## Repo Layout

| Path | What |
|---|---|
| `apps/daemon` | Eye (`watch.ts`), brain wiring (`brain.ts`), hand (`hand.ts`, `real-hand.ts`), wallet sign-in (`auth.ts`), delegation (`delegate.ts`), attack lab (`lab.ts`), HTTP API (`api/`), entry point (`main.ts`) |
| `apps/web` | Next.js dashboard: home with feed and traders, trader page, copies, attack lab, how it works |
| `packages/core` | Pure policy, event parsing, leaderboard builder, with the Vitest tests |
| `packages/contracts` | `QoreCopyJournal.sol`, Foundry tests and deploy script |
| `packages/scaffold` | Intact output of `create-qorechain-dapp@0.14.0` (`npx create-qorechain-dapp my-dapp --template fullstack-web --local`) |
| `fixtures/` | 1,500 real AMM transactions (1,466 swaps) of 2026-11-29 and the leaderboard computed from them |
| `scripts/` | Attack lab entry, evidence checker, journal deploy and `authz` spike scripts, fixture download |
| `evidence/` | Lab results and the hashes `pnpm evidence` re-reads |
| `config/testnet.json` | Chain endpoints, pools, traders, policy values |

## Documentation

| File | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | The parts, the transaction, the config, who enforces each limit |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | Attackers, assets, who imposes each rule, the five attack proofs, what is not protected |
| [`JUDGES.md`](JUDGES.md) | Accounts, hashes and the commands to re-check every claim |
| [`AI_USAGE.md`](AI_USAGE.md) | How the code was built with agents, what the human decided and verified |
| [`docs/WALLET_USERS.md`](docs/WALLET_USERS.md) | Sign-in with QoreX, the grant, and what is not proven |

---

## Declared Limits

- All limits except `minOut`, the chain's 5 percent impact cap and the journal's scoped EVM window are code, not chain guarantees. The 30 QOR daily cap, per followed trader, binds our brain only, not anyone holding the keys. A key whose limits the chain enforces was considered and is not built.
- A wallet user's `authz` grant names one message type and an end date (30 days) but has no amount limit: whoever holds the relayer key can swap any amount of that user's tokens, in any pool, though not send them anywhere.
- Not proven on chain: an undone transaction leaving no receipt (the one attempt ran out of gas), the Stop receipt through the API, mirror accounts and keys, and the QoreX sign-in itself as evidence.
- State is memory only. A restart rebuilds today's budgets from the chain and `blocked.jsonl`; what is followed, its limits and its stopped flag stay in `data/follows.json`.
- Without `QORECOPY_JOURNAL`, a copy carries only the memo note and no journal receipt.
- Copying costs lag; no cap on it. Everything above concerns a public testnet with faucet funds. No mainnet claim.

## Credits

- [`create-qorechain-dapp@0.14.0`](https://www.npmjs.com/package/create-qorechain-dapp): its output is imported intact in [`packages/scaffold`](packages/scaffold).
- [`qorechain/build-before-qday`](https://github.com/qorechain/build-before-qday), workshop 2 (`02-pq-agent`, `01-qday-vault`) and workshop 3 (`02-cross-vm`): the hybrid-signing agent pattern, and the CrossVM checkout pattern (`CrossVmCheckout.sol`) that `QoreCopyJournal.sol` follows, including the `vm.etch` mock approach in tests.
- Token icons in `apps/web/public/tokens`: the QoreChain icon from [qorechain.io](https://www.qorechain.io) for QOR, and the BTC, ETH and USD icons of [`cryptocurrency-icons@0.18.1`](https://github.com/spothq/cryptocurrency-icons) (CC0) for fBTC, fETH and fUSD.
- Built during the fest: the first commit is dated 2026-11-29.

## Contributors

Built by a team of two for Build Before Q-Day.

- [ppezzull](https://github.com/ppezzull) — daemon, contracts, evidence, public documents
- [slashmanuel](https://github.com/slashmanuel) — dashboard, design system, cover, video

---

**Event:** Build Before Q-Day, QoreChain Developer Fest — submission 2026-12-02 23:59 UTC.

MIT. See [LICENSE](LICENSE).
