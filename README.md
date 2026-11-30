# QoreCopy

Copy trading on QoreChain's native AMM. You pick a trader, and every swap they make on the native pools is replicated from your own funds, inside the limits you set. Each copy leaves a receipt on a second ledger, in the same transaction.

Status, 2026-11-30: the daemon watches three real traders on the public testnet `qorechain-diana`, and the eye, brain, index and API run live today. No copy has ever been sent: the mirror accounts are still unfunded, so the on-chain proofs of signing and of the atomic receipt do not exist yet. This README says which is which, and `pnpm evidence` re-checks every claim below against the chain. Testnet only.

## The problem

Following a good trader by hand means watching blocks and placing each swap yourself. You are slow, the price has already moved by the time you act, and nothing caps what you spend. And after you act, nothing ties your trade to the trader's: no receipt, no audit trail. QoreCopy replaces the manual loop with a deterministic daemon and writes a receipt on a CosmWasm ledger from the same Cosmos transaction that does the swap.

One line: choose a trader, and every swap they make is copied inside your limits, with a receipt in the same transaction.

## What works today and what does not

| Part | State |
|---|---|
| Brain: eight copy rules, pure deterministic code | Done, 98 Vitest tests green, including all 1,466 swaps of the 2026-11-29 fixture |
| Eye: live swap watcher on the testnet | Done and measured: it reads a trader's swap a median 4 ms after first spotting the block (10 live swaps, 2026-11-30) |
| Index: trader leaderboard from chain history | Done, matches the recorded fixture numbers |
| API and dashboard | API done and tested. Dashboard: a working baseline, five pages, live over SSE, Stop and Start buttons; the design pass is in progress |
| Journal contract (`QoreCopyJournal.sol`) | Written, 14 Foundry tests green, **not deployed** (`config/testnet.json` has `"journal": null`) |
| Hybrid signing (ML-DSA-87 plus classical) | Implemented, unit-tested. No swap signed by this code has been measured on chain yet |
| Swap and receipt in one transaction | Implemented, never run on the live chain. Today a copy would be a bare swap without a receipt |
| A real copy | Never happened. The five test accounts have no funds yet |
| Level A (chain-enforced limits via a linked key) | Unproven. The daemon runs level B (a mirror account whose keys the daemon holds) |

<!-- TODO(screenshot): paste a dashboard screenshot here (apps/web home page with the daemon up). None exists yet. -->

## Try it in three minutes, no keys needed

```sh
pnpm i
pnpm test             # 98 tests, about 1 s
pnpm test:contracts   # 14 tests; first time only: pnpm forge-std (needs Foundry 1.7.1)
pnpm typecheck
```

The dashboard also runs alone and shows its "daemon down" state:

```sh
pnpm --filter @qorecopy/web dev   # http://localhost:3000
```

## Run the whole thing

The daemon needs a `.env.local` in the repo root with the mirror account mnemonics. Only the variable names are listed here, never the values: `HOUSE_MNEMONIC`, `FOLLOWER_1_MNEMONIC`, `FOLLOWER_2_MNEMONIC`, `FOLLOWER_3_MNEMONIC`, `RELAYER_MNEMONIC`, `AGENT_ED25519_KEY`.

Terminal 1, the daemon (it prints `QoreCopy daemon on 127.0.0.1:8787, following 3 traders, <N> in the leaderboard`):

```sh
QORECOPY_TOKEN=<any string> node --env-file=.env.local apps/daemon/src/main.ts
```

Terminal 2, the dashboard, pointed at the daemon, with the same token so Stop and Start work:

```sh
cd apps/web && QORECOPY_API=http://127.0.0.1:8787 QORECOPY_TOKEN=<same string> pnpm dev
```

What you should see: the home page shows the live leaderboard with the three followed traders first, `GET http://127.0.0.1:8787/health` reports `watching: live`, and `/copies` lists every trader swap with what the brain decided (copies happen only once the mirror accounts hold funds). `POST /followers/:id/stop` halts a follower; writes without the token get a 401.

## Architecture in one drawing

```mermaid
flowchart LR
    T[Trader] -->|amm_swap event| E[Eye: websocket, tx_search fallback]
    E --> B[Brain: 8 rules, pure code]
    B -->|skip: recorded with rule and reason| L[(Copy records)]
    B -->|copy| H[Hand: hybrid signature]
    H -->|one Cosmos transaction| C[(Chain)]
    C -->|history and events| I[Index: leaderboard]
    I --> A[API: Hono on 127.0.0.1:8787]
    L --> A
    A -->|SSE| W[Web: Next.js dashboard]
    W -->|stop / start| B
```

One replica is one Cosmos transaction with two messages:

1. `MsgSwapExactIn`: the fixed copy size with `minOut` taken from a fresh quote.
2. `MsgCrossVMCall`: the EVM contract `QoreCopyJournal`, which calls the CrossVM bridge precompile and writes the receipt into the Native contract `qday-receipts`.

A Cosmos transaction is atomic over its messages: if the receipt fails, the swap is undone too. That is the design: the table above says it has not been run on the live chain yet. `THREAT_MODEL.md` says which of the eight rules the chain imposes and which are only our code.

## Repository map

| Path | What |
|---|---|
| `apps/daemon` | Eye (`watch.ts`), brain wiring (`brain.ts`), hand (`hand.ts`, `real-hand.ts`), attack lab (`lab.ts`), HTTP API (`api/`), entry point (`main.ts`) |
| `apps/web` | Next.js 16 dashboard: home, trader page, copies feed, attack lab, how-it-works |
| `packages/core` | Pure policy, event parsing, leaderboard builder, with the Vitest tests |
| `packages/contracts` | `QoreCopyJournal.sol`, Foundry tests and deploy script |
| `packages/scaffold` | Intact output of `create-qorechain-dapp@0.14.0`, credited below |
| `fixtures/` | 1,500 real AMM transactions (1,466 swaps) of 2026-11-29 and the leaderboard computed from them |
| `scripts/` | Spike steps, attack lab entry, evidence checker, fixture download |
| `evidence/` | Lab results and copy records, read by `pnpm evidence` |
| `config/testnet.json` | Chain endpoints, pools, traders, policy values, journal address |

## Documents

| File | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | The four parts, the two transactions, the config, level A or B |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | Attackers, assets, who imposes each rule, what is not protected |
| [`AI_USAGE.md`](AI_USAGE.md) | How the code was built with agents, and what the human decided and verified |
| [`JUDGES.md`](JUDGES.md) | Accounts, hashes, commands to re-check every claim |
| `docs/internal/` | Team documents in Italian: plan, architecture, spike, tests, submission, tooling, chain references, dashboard plan |

## Kits and credits

Used in code: `@qorechain/sdk` 0.14.0, `@qorechain/evm` 0.14.0, `@qorechain/pqc` 0.2.3 (through the SDK), Hono 4, Next.js 16, React 19, Tailwind 4, Vitest 4, Foundry 1.7.1, viem 2. Versions are pinned in the `package.json` files.

Credited:

- `create-qorechain-dapp@0.14.0`: its output is imported intact in [`packages/scaffold`](packages/scaffold).
- [`qorechain/build-before-qday`](https://github.com/qorechain/build-before-qday), workshop 2 (`02-pq-agent`, `01-qday-vault`) and workshop 3 (`02-cross-vm`): the hybrid-signing agent pattern and, in `packages/contracts`, the CrossVM checkout pattern (`CrossVmCheckout.sol`) that `QoreCopyJournal.sol` follows, including the `vm.etch` mock approach in tests.

## Declared limits

Short list, full detail in [`THREAT_MODEL.md`](THREAT_MODEL.md):

- All limits except `minOut` and the chain's 5 percent impact cap are code, not chain guarantees. The 30 QOR daily cap binds our brain only, not anyone holding the keys.
- State is memory only: a daemon restart resets the budget, the cooldown and the stopped flags.
- Without the deployed journal, a copy is a bare swap and leaves no receipt.
- Copying costs lag: our price is the trader's price plus whatever the pool moved in between. The dashboard shows this cost per copy.
- Everything above concerns a public testnet with faucet funds. No mainnet claim.

## Licence

MIT. See [LICENSE](LICENSE).
