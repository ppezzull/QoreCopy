# QoreCopy, architecture

QoreCopy is a copy trading daemon for QoreChain's native AMM, on the public testnet `qorechain-diana` only. Users choose whom to follow, at runtime: a pair is a paying account plus a trader, and the paying account is either a mirror account whose keys the daemon holds, or a wallet user's own account, moved through the relayer under an authz grant. Each swap of a followed trader is copied inside fixed limits, and every copy is built to leave a receipt on a second ledger in the same transaction. One line: choose a trader, and every swap they make is copied inside your limits, with a receipt in the same transaction.

The daemon is deterministic. No language model takes part in any decision: the trader's swap is the order, the policy is code, the chain is the last check.

## The four parts

```mermaid
flowchart LR
    T[Trader on the native pool] -->|amm_swap on chain| E[Eye]
    E --> B[Brain]
    B -->|outside the rules: skip recorded| S[Copy records]
    B -->|inside the rules| H[Hand]
    H -->|swap plus receipt, one transaction| C[Chain]
    C -->|events and history| I[Index]
    I --> A[API on 127.0.0.1:8787]
    S --> A
    A -->|SSE| W[Web dashboard]
    W -->|follow, unfollow, stop, start| B
    U[Wallet user] -->|sign-in, follow| A
    B -.->|authz grant of a wallet user, read on chain| C
```

### The eye (`apps/daemon/src/watch.ts`)

A WebSocket subscription on the consensus node, `tm.event='Tx'`, filtered in our code by the sender addresses we follow. It never decides and never signs. If the socket drops it falls back to polling `tx_search` (`message.module='amm'`) every 10 seconds, and it reports `live`, `polling` or `down` to the API. Measured on 10 live swaps of a real trader on 2026-11-30: the event was parsed a median 4 ms after we first spotted the block (maximum 13 ms), and a median 1,657 ms after the block's own header timestamp (`docs/internal/03-spike.md`, step D).

### The brain (`packages/core/src/policy.ts`, `apps/daemon/src/brain.ts`)

Input: the trader's `amm_swap` event, the paying account's state, a fresh quote from the chain. Eight rules run in order, and the first that trips skips the copy. Who imposes each rule matters and is tabulated in `THREAT_MODEL.md`: `minOut` and the chain's 5 percent impact cap are chain guarantees, the rest is our code.

| # | Rule | Starting value |
|---|---|---|
| 1 | Trader is followed, not stopped, and the daemon may act for the paying account | config, and the authz grant on chain |
| 2 | Pool is allowlisted | pools 2, 4, 6, 7 |
| 3 | 60 seconds since our last copy of this trader | 60 s |
| 4 | Trader's swap is at most 1 percent of the pool reserve of that token | 1 percent |
| 5 | The paying account holds the input token | balance |
| 6 | Copy size plus maximum fee stays inside the daily cap | 30 QOR per followed trader per day |
| 7 | Quote gives output above zero and impact under 2 percent | 2 percent |
| 8 | `minOut` equals the quote minus the tolerance | 1 percent |

The copy size is fixed at 0.5 QOR. A swap whose input is not QOR is copied at the trader's own price on the same pool, and counted against the budget at its QOR value. Every skipped swap is recorded with the rule number and reason, and shown in the dashboard. The eye filters by the followed addresses, read fresh from the state on every swap, so a follow or unfollow applies immediately.

### The hand (`apps/daemon/src/hand.ts`, `real-hand.ts`)

Builds, signs and broadcasts. Every transaction is hybrid signed: an ML-DSA-87 key registered on chain with proof of possession, plus the classical key. Only the one-time key registration is classical. The budget counts 0.3 QOR per copy: the gas limit is capped at 2,000,000 at 0.15 uqor, so no transaction can cost more. A plain AMM transaction on this chain paid about 0.047 QOR, and a copy with its journal receipt paid 0.2497 QOR (`54573080…`, 2026-12-02, gas limit 1,664,530), both inside the cap. A transaction that would need more gas runs out of gas instead.

A copy paid by a wallet user is different: the daemon holds no key of theirs. The user signs one authz grant naming one message type, `MsgSwapExactIn`, with an end date 30 days out; the relayer then broadcasts `MsgExec` around a swap whose sender is the user, and pays the fee. The grant is checked on chain before every copy (`apps/daemon/src/delegate.ts`, `maySwapFor`), and a missing grant skips with rule 1, `no-permission`. One relayer signs for every wallet user, so their copies share one queue, one transaction at a time; mirror accounts queue separately, one per account.

### The index and the API (`apps/daemon/src/main.ts`, `api/`)

At startup the index downloads the AMM history with `tx_search` and rebuilds the leaderboard in memory: swaps, QOR volume, buys and sells, last swap per trader. After that it refreshes from the latest page every 10 seconds. There is no database. A restart rebuilds successful copies from the chain. A copy that was blocked or failed is one line in `blocked.jsonl`, next to the follows file, and is read back on startup.

The API is Hono on `127.0.0.1:8787`. Reads, open: `GET /health`, `/leaders`, `/leaders/:address/swaps`, `/followers` (the mirror pairs only), `/copies`, `/copies/stream` (SSE), `/lab/runs/:id`, and `GET /auth/config` (chain id, whether sign-in is on, the relayer, the per-user limit). Operator writes, behind a token in `X-QoreCopy-Token`, refusing everyone when no token is configured: `POST /follows {trader}`, `DELETE /follows/:id`, `POST /followers/:id/stop` and `/start`. Wallet user writes, behind a session token from sign-in: `POST /auth/challenge`, `POST /auth/session`, `DELETE /auth/session`, `GET /me`, `POST /me/follows {trader}`, `DELETE /me/follows/:trader`, `POST /me/follows/:trader/stop` and `/start`. The wallet endpoints answer 503 when no relayer is configured (`apps/daemon/src/api/app.ts`).

### Who pays, and how a pair is created

A pair is one paying account following one trader, and it is what copies. The paying account is either:

- a **mirror account** (`mirrors` in `config/testnet.json`), whose keys the daemon holds. `POST /follows` puts a new trader on the mirror account with the fewest traders.
- a **wallet user's own account**. The user signs in with QoreX (a one-time message, checked against the keys the chain holds for that address) and follows their own traders with `POST /me/follows`; the copy moves their funds through the relayer under the grant they signed. One user follows at most `tradersPerUser` traders (default 2). Full detail in [`docs/WALLET_USERS.md`](docs/WALLET_USERS.md).

The pairs live in `data/follows.json` (git ignored, written whole and renamed). On a first run, before anyone has chosen, they are seeded from `examples` in `config/testnet.json`, three traders followed for the demo only. A pair copies only swaps in a block after it was created: nothing is replayed at startup or after a follow. The daily cap of rule 6 is per followed trader (`spentTodayUqor` on the follower). An unfollow gives none of that trader's spend back while the daemon stays up.

## The two messages of a replica

One replica is one Cosmos transaction, which is atomic over its messages.

1. **`MsgSwapExactIn`**: the fixed copy size, `minOut` taken from a fresh quote minus the 1 percent tolerance. The chain reverts the swap if the actual output is below `minOut`.
2. **`MsgCrossVMCall`**: synchronous, toward the EVM contract `QoreCopyJournal` (`packages/contracts/src/QoreCopyJournal.sol`). The contract validates the receipt note, counts it, and calls the CrossVM bridge precompile at `0x...0901` with `{"record":{"note":"..."}}` toward the Native CosmWasm receipts contract `qday-receipts` (`qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`). If the Native side refuses, the contract reverts, and the swap is undone with it.

If the receipt fails, the swap fails with it. If the swap fails, nothing was spent except, in the worst case, the fee.

The receipt note carries at most 140 printable ASCII characters, no quote and no backslash, so it cannot inject JSON:

```
qc1|t:<first 10 of the trader>|p:<pool>|a:<tokenIn>:<amount>:<tokenOut>:<amount>|h:<first 8 of the trader hash>
```

A follower that is stopped sends one last receipt with the note `qc|stop|<trader>` and then copies nothing until started again.

The live chain accepts `MsgSwapExactIn` and `MsgCrossVMCall` in one transaction. On 2026-12-02 `scripts/spike-crossvm.ts swap-receipt` landed one (`5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6`) and `qday-receipts` counted a new receipt at the same height; `pnpm evidence` re-reads it. The journal is deployed at `0x56191CA3B7443999183940094893e1754da7075f`. The production daemon uses it: `QORECOPY_JOURNAL` is set on Dokploy, and `config/testnet.json` keeps `"journal": null` as the default. A copy made by the daemon (`22E59D0ADDECE6D20BD8BC38DBDB312CC8203296F040BC81D7DC0C939175AA44`, lab attack 2) carries the swap, the journal call and a `qc1|` note in the memo (`packages/core/src/policy.ts`). Before each copy the hand reads the signer's EVM window and opens a new one at the chain's maximum when it is nearly spent; a copy the chain still refuses fails and is recorded as failed. The `recordAndRevert` variant ran out of gas on its one attempt and is not measured.

## Configuration

Everything variable lives in `config/testnet.json`: chain id and endpoints, the receipts contract, the journal address (null until deployed), the policy values of the eight rules, the token names and decimals, the mirror account names (`mirrors`), the example pairs seeded on a first run (`examples`), the optional per-user trader limit (`tradersPerUser`, default 2) and the API port. Money values are decimal strings because JSON cannot hold big integers. `QORECOPY_CONFIG` selects a different file; `QORECOPY_JOURNAL` overrides the journal address; `QORECOPY_FOLLOWS` selects a different follows file. No `if` on the network anywhere in the code.

Secrets stay in the environment. Locally that is `.env.local`. On Dokploy, set `RELAYER_MNEMONIC` and `HOUSE_MNEMONIC` on the compose app. The daemon copies with the relayer key. The lab process also needs the house key, because the house account is the trader in an attack. The names are in `.env.example`. Nothing else is stored anywhere. For local development without a wallet, `QORECOPY_INSECURE_LOGIN=1` makes sign-in accept any signature; the daemon refuses to start with it unless the chain id is `qorechain-diana` and `NODE_ENV` is not `production` (`apps/daemon/src/main.ts`).

## Who enforces the limits

The daemon runs level B: the copy limits are our code, and the chain adds only its 5 percent price-impact cap and `minOut`. A level A, where a key linked to the follower account carries spending rules the chain enforces, was considered and is not built: whether a linked key can sign an `amm` swap has not been tested on the live chain. The accepted risk of level B is in `THREAT_MODEL.md`: the 30 QOR daily cap binds our brain, not an attacker who holds the relayer or mirror keys.

## What is proven and what is not

| Claim | Proof |
|---|---|
| The eight rules hold on 1,466 real swaps of 2026-11-29 | 200 Vitest tests in 20 files, `pnpm test` |
| The journal contract reverts if the bridge refuses | 14 Foundry tests with a mocked bridge, `pnpm test:contracts`. A mock proves nothing about the live chain |
| The eye sees a trader's swap within milliseconds | Measured on 10 live swaps, 2026-11-30 (step D above) |
| A hybrid signed swap on chain | `C58DC93125E4476C…` carries `pqc_hybrid_verify status=verified` (`pnpm evidence`) |
| Swap and receipt in one transaction | `5EF3BC55542ECECE…`, run by `scripts/spike-crossvm.ts`, and `22E59D0ADDECE6D2…` by the production daemon (`pnpm evidence`) |
| Level A limits enforced by the chain | Not built |
| A real copy, end to end | Four copies landed during the lab on 2026-12-02 (`evidence/lab.json`). `pnpm evidence` re-checks every claim against the chain and exits non zero while any row is unconfirmed |
