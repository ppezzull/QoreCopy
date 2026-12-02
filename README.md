# QoreCopy

Copy trading on QoreChain's native AMM. You pick a trader, and every swap they make on the native pools is replicated from your own funds, inside fixed limits. Each copy leaves a receipt on a second ledger, in the same transaction.

Status, 2026-12-01: the daemon runs live on the public testnet `qorechain-diana`, and the eye, brain, index, API and dashboard run with it. Whom to follow is chosen at runtime, not fixed in a file: the operator adds pairs through the API, and a person can sign in with the QoreX wallet and be copied from their own account (`docs/WALLET_USERS.md`). Three example pairs are seeded on a first run. Copies have been sent: the lab ran its five attacks on 2026-12-02 and four copies landed (hashes in `evidence/lab.json`). The journal contract is deployed and one swap plus receipt in the same transaction is proven on chain (`pnpm evidence`), and the production daemon uses it: a copy made on 2026-12-02 for a signed-in wallet (`22E59D0A…`) carries a swap and a Cross-VM receipt in one transaction, plus a receipt note in the memo. The authz grant and a copy under it are proven on chain; the QoreX sign-in itself is not recorded as evidence. This README says which is which, and `pnpm evidence` re-checks every claim below against the chain. Testnet only.

## The problem

Following a good trader by hand means watching blocks and placing each swap yourself. You are slow, the price has already moved by the time you act, and nothing caps what you spend. And after you act, nothing ties your trade to the trader's: no receipt, no audit trail. QoreCopy replaces the manual loop with a deterministic daemon and writes a receipt on a CosmWasm ledger from the same Cosmos transaction that does the swap.

One line: choose a trader, and every swap they make is copied inside your limits, with a receipt in the same transaction.

## What works today and what does not

| Part | State |
|---|---|
| Brain: eight copy rules, pure deterministic code | Done, 158 Vitest tests in 16 files green, including all 1,466 swaps of the 2026-11-29 fixture |
| Eye: live swap watcher on the testnet | Done and measured: it reads a trader's swap a median 4 ms after first spotting the block (10 live swaps, 2026-11-30) |
| Index: trader leaderboard from chain history | Done, matches the recorded fixture numbers; it fills each trader's last 50 swaps |
| Following at runtime | Done: follow and unfollow any trader through the API, pairs kept in `data/follows.json`, a pair copies only swaps after it was created |
| Wallet users: sign in with QoreX, copied from their own account | Done in the daemon, unit tested: sign-in, the authz grant and the per-user follows (`docs/WALLET_USERS.md`). The grant and a copy under it are proven on chain (`22E59D0A…`); the QoreX sign-in itself is not recorded as evidence |
| API and dashboard | API done and tested. Dashboard: new design, home with feed and traders tabs, trader page, copies, attack lab, how-it-works, a first-visit tour, quests, a price chart; follow and unfollow from the page |
| Journal contract (`QoreCopyJournal.sol`) | Deployed at `0x56191CA3B7443999183940094893e1754da7075f`, 14 Foundry tests green, one swap plus receipt proven on chain. **The production daemon uses it** (`QORECOPY_JOURNAL`, set on Dokploy), and a lab copy carries its receipt (`22E59D0A…`) |
| Hybrid signing (ML-DSA-87 plus classical) | Implemented, unit-tested. No swap signed by this code has been measured on chain yet |
| Swap and receipt in one transaction | Implemented, never run on the live chain. Today a copy would be a bare swap without a receipt |
| A real copy | Never happened. The five test accounts have no funds yet |
| Level A (chain-enforced limits via a linked key) | Unproven. The daemon runs level B (a mirror account whose keys the daemon holds) |

<!-- TODO(screenshot): paste a dashboard screenshot here (apps/web home page with the daemon up). None exists yet. -->

## Try it in three minutes, no keys needed

```sh
pnpm i
pnpm test             # 158 tests in 16 files, about 1 s
pnpm test:contracts   # 14 tests; first time only: pnpm forge-std (needs Foundry 1.7.1)
pnpm typecheck
```

The dashboard also runs alone and shows its "daemon down" state:

```sh
pnpm --filter @qorecopy/web dev   # http://localhost:3000
```

## Run the whole thing

The daemon needs a `.env.local` in the repo root. Copy `.env.example` and set `RELAYER_MNEMONIC`. Without it the daemon starts and says so, and a signed-in wallet cannot be copied.

Terminal 1, the daemon (it prints `QoreCopy daemon on 127.0.0.1:8787, following <pairs> traders, <traders> in the leaderboard`). `QORECOPY_TOKEN` is optional: with no token set, the write endpoints refuse everyone.

```sh
QORECOPY_TOKEN=<any string> node --env-file=.env.local apps/daemon/src/main.ts
```

Terminal 2, the dashboard, pointed at the daemon. It needs no token to be read: the same token, set here, is held server side and lets its Follow, Unfollow, Stop and Start buttons reach the daemon.

```sh
cd apps/web && QORECOPY_API=http://127.0.0.1:8787 QORECOPY_TOKEN=<same string> pnpm dev
```

What you should see: the home page shows the live leaderboard with the example pairs' traders first, `GET http://127.0.0.1:8787/health` reports `watching: live`, and `/copies` lists every followed trader's swap with what the brain decided (copies happen only once the paying accounts hold funds). `POST /followers/:id/stop` halts a pair; writes without the token get a 401, and `GET /followers` lists the mirror pairs only.

## Architecture in one drawing

```mermaid
flowchart LR
    T[Trader] -->|amm_swap event| E[Eye: websocket, tx_search fallback]
    E --> B[Brain: 8 rules, pure code]
    B -->|skip: recorded with rule and reason| L[(Copy records)]
    B -->|copy| H[Hand: hybrid signature]
    H -->|mirror copy| C[(Chain)]
    H -->|wallet copy: MsgExec signed by the relayer| R[Relayer]
    R -->|one Cosmos transaction| C
    C -->|history and events| I[Index: leaderboard]
    I --> A[API: Hono on 127.0.0.1:8787]
    L --> A
    A -->|SSE| W[Web: Next.js dashboard]
    W -->|follow / unfollow / stop / start, token held server side| B
    U[Wallet user] -->|sign-in, follow, authz grant| A
```

One replica is one Cosmos transaction with two messages:

1. `MsgSwapExactIn`: the fixed copy size with `minOut` taken from a fresh quote.
2. `MsgCrossVMCall`: the EVM contract `QoreCopyJournal`, which calls the CrossVM bridge precompile and writes the receipt into the Native contract `qday-receipts`.

A Cosmos transaction is atomic over its messages: if the receipt fails, the swap is undone too. That is the design: the table above says it has not been run on the live chain yet. `THREAT_MODEL.md` says which of the eight rules the chain imposes and which are only our code.

## Repository map

| Path | What |
|---|---|
| `apps/daemon` | Eye (`watch.ts`), brain wiring (`brain.ts`), hand (`hand.ts`, `real-hand.ts`), wallet sign-in (`auth.ts`) and delegation (`delegate.ts`), in-memory state (`state.ts`), attack lab (`lab.ts`), HTTP API (`api/`), entry point (`main.ts`) |
| `apps/web` | Next.js 16 dashboard: home with feed and traders tabs, trader page, copies feed, attack lab, how-it-works, first-visit tour, quests, price chart |
| `packages/core` | Pure policy, event parsing, leaderboard builder, with the Vitest tests |
| `packages/contracts` | `QoreCopyJournal.sol`, Foundry tests and deploy script |
| `packages/scaffold` | Intact output of `create-qorechain-dapp@0.14.0`, credited below |
| `fixtures/` | 1,500 real AMM transactions (1,466 swaps) of 2026-11-29 and the leaderboard computed from them |
| `data/` | The followed pairs (`follows.json`, git ignored), written at runtime, seeded from `examples` on a first run |
| `scripts/` | Attack lab entry, evidence checker, journal deploy and authz spike scripts, fixture download |
| `evidence/` | Lab results and copy records, read by `pnpm evidence` |
| `config/testnet.json` | Chain endpoints, pools, traders, policy values, journal address |

## Documents

| File | Content |
|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | The four parts, the two transactions, the config, level A or B |
| [`THREAT_MODEL.md`](THREAT_MODEL.md) | Attackers, assets, who imposes each rule, what is not protected |
| [`AI_USAGE.md`](AI_USAGE.md) | How the code was built with agents, and what the human decided and verified |
| [`JUDGES.md`](JUDGES.md) | Accounts, hashes, commands to re-check every claim |
| [`docs/WALLET_USERS.md`](docs/WALLET_USERS.md) | How a person signs in with QoreX and is copied from their own account, and what is not proven on chain |
| `docs/internal/` | Team documents in Italian: plan, architecture, spike, tests, submission, tooling, chain references, dashboard plan |

## Kits and credits

Used in code: `@qorechain/sdk` 0.14.0, `@qorechain/evm` 0.14.0, `@qorechain/pqc` 0.2.3 (through the SDK), Hono 4, Next.js 16, React 19, Tailwind 4, Vitest 4, Foundry 1.7.1, viem 2. Versions are pinned in the `package.json` files.

Credited:

- `create-qorechain-dapp@0.14.0`: its output is imported intact in [`packages/scaffold`](packages/scaffold).
- [`qorechain/build-before-qday`](https://github.com/qorechain/build-before-qday), workshop 2 (`02-pq-agent`, `01-qday-vault`) and workshop 3 (`02-cross-vm`): the hybrid-signing agent pattern and, in `packages/contracts`, the CrossVM checkout pattern (`CrossVmCheckout.sol`) that `QoreCopyJournal.sol` follows, including the `vm.etch` mock approach in tests.

## Declared limits

Short list, full detail in [`THREAT_MODEL.md`](THREAT_MODEL.md):

- All limits except `minOut` and the chain's 5 percent impact cap are code, not chain guarantees. The 30 QOR daily cap, per followed trader, binds our brain only, not anyone holding the keys.
- A wallet user's authz grant names one message type and an end date (30 days) but has no amount limit: whoever holds the relayer key can swap any amount of that user's tokens, in any pool, though not send them anywhere.
- State is memory only. A restart rebuilds today's budgets from the chain and `blocked.jsonl`, and the last copy times from the chain; what is followed, its limits and its stopped flag stay in `data/follows.json`.
- Without the deployed journal, a copy is a bare swap and leaves no receipt.
- Copying costs lag: our price is the trader's price plus whatever the pool moved in between. The dashboard shows this cost per copy.
- Everything above concerns a public testnet with faucet funds. No mainnet claim.

## Licence

MIT. See [LICENSE](LICENSE).
