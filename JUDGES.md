# JUDGES

How to check QoreCopy in a few minutes. Everything here is on the public testnet `qorechain-diana` (REST `https://api-testnet.qore.host`, RPC `https://rpc-testnet.qore.host`). All commands run from a clone of this repository.

An honest note first: the code and its local tests are in place, and copies have been sent on the testnet. The five attacks of the lab ran on 2026-12-02 and four copies landed (hashes in `evidence/lab.json`). `QoreCopyJournal` is deployed and one swap plus receipt in the same transaction is proven on chain, and the production daemon uses it: a lab copy paid by a signed-in wallet (`22E59D0A…`, 2026-12-02) carries a swap and a Cross-VM receipt in one transaction. The QoreX sign-in itself is not recorded as evidence. The transaction hashes below that are still marked TODO stay unconfirmed, and `pnpm evidence` exits non zero while any row is unconfirmed. This file is updated as hashes land, before the deadline.

## Three minutes without keys

```sh
pnpm i
pnpm test             # 200 tests in 20 files, including the 8 rules against 1,466 real swaps of 2026-11-29
pnpm test:contracts   # 14 Foundry tests of the journal contract (first time: pnpm forge-std)
pnpm --filter @qorecopy/web dev   # dashboard on http://localhost:3000, shows its "daemon down" state
```

## Five minutes with the daemon

The daemon needs `.env.local` in the repo root with the mirror account mnemonics (names in the README, values never committed). Then:

```sh
QORECOPY_TOKEN=<any string> node --env-file=.env.local apps/daemon/src/main.ts
```

Then `http://127.0.0.1:8787/health` shows the block height and `watching: live`, `/leaders` shows the leaderboard, and `/copies` lists every followed trader's swap with what the brain decided. With the dashboard running (`cd apps/web && QORECOPY_API=http://127.0.0.1:8787 QORECOPY_TOKEN=<same string> pnpm dev`, the token held server side for the follow, unfollow, stop and start buttons) the same views are on the pages, live over SSE.

## The accounts

All one purpose, all funded only by the faucet (100 QOR per account per 24 hours).

| Account | Address | Role |
|---|---|---|
| `house` | `qor15yuczdw0uvx6fcdh826z5a58z8jhpl3xrdr5kr` | Our own trader, used by the attack lab |
| `follower-1` | `qor1m87h2s68pk0uh2v4txd0zhasat554j8pk9r74l` | Mirror account, pays the copies of the example pair for trader 1 |
| `follower-2` | `qor18a7vq22m43het5l5lg25cum98xv3jrut6wyy30` | Mirror account, example pair for trader 2 |
| `follower-3` | `qor1y6lj4cyyhpuke04eahk93lvycxkzkgfmx7x40y` | Mirror account, example pair for trader 3 |
| `relayer` | `qor1v32g7t4820x26vwrq7tdr97ll9v8en5cde9dak` | Signs the wallet users' copies under their authz grants (`docs/WALLET_USERS.md`); unused until someone signs in |

The example traders, seeded as the followed pairs on a first run (users choose whom to follow at runtime, so the live list can differ):

| Followed by | Trader | Activity on 2026-11-29 |
|---|---|---|
| `follower-1` | `qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k` | 368 swaps in 9 days, about 1.06 million QOR volume |
| `follower-2` | `qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt` | 275 swaps in 3.7 days, about 1.02 million QOR volume |
| `follower-3` | `qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft` | 204 swaps, about 2.76 million QOR volume |

The receipts ledger is the Native CosmWasm contract `qday-receipts`, `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`, no admin, already on the bridge allowlist. Read its counter:

```sh
curl -s "https://api-testnet.qore.host/cosmwasm/wasm/v1/contract/qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8/smart/eyJjb3VudCI6e319"
```

## The transactions

Each hash below will be filled in as soon as the step runs, and `pnpm evidence` re-checks each one against the chain automatically.

| Claim | Hash | Status |
|---|---|---|
| Swap signed hybrid (ML-DSA-87 plus classical) by our code | `C58DC93125E4476C6FFFBAEE6B87448FAE4F24898E9CE9065FEE6271A550E872` (a copy from lab attack 2; `pqc_hybrid_verify status=verified`) | confirmed |
| Receipt written by `QoreCopyJournal.record()` | `5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6` (journal `0x56191CA3B7443999183940094893e1754da7075f`, `qday-receipts` id 137) | confirmed |
| Swap and receipt in the same transaction | `5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6`, same height | confirmed |
| Reverted transaction (`recordAndRevert`) left nothing on chain | Not measured: the one attempt ran out of gas (`2656D84B…`) before the revert | pending |
| Swap signed by a chain-enforced linked key (level A) | TODO(spike A) | pending |
| One real copy per followed trader | TODO(spike B): lab copies are on chain (`evidence/lab.json`), not yet recorded per trader | pending |

What can be verified on chain today without any of our transactions:

```sh
# The followed traders really swap (last 100 AMM transactions, newest first)
curl -s https://rpc-testnet.qore.host -X POST -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tx_search","params":{"query":"message.module='"'"'amm'"'"'","page":"1","per_page":"100","order_by":"desc"}}'
```

Or watch the dashboard: its leaderboard and copy feed are read from that same chain data, and `evidence/copies.json` already holds the skipped-swap records the live daemon wrote.

## The evidence run

`pnpm evidence` (`scripts/evidence.mjs`) re-checks every claim of the README against the chain: hybrid signature events, receipt counter, same transaction hash for swap and receipt, reverted transaction, one copy per trader with its lag cost, no copy after Stop, account and key registrations, and the five lab attacks. It is read only: no key is read, nothing is signed. Every row is `confirmed`, `missing` or `failed`, and the command exits non zero unless every row is confirmed. On 2026-12-02 it printed 11 rows: 6 `confirmed` (the five lab attacks and the hybrid signature of one copy) and 5 `missing` (the rows above that need the journal, the mirror accounts or a recorded Stop). When the last hash lands, it exits 0.

## The attack lab

Five attacks against the daemon's own brain and hand. `house` plays the trader, `follower-1` copies it through the same code the daemon runs. Each outcome is read back from the chain, not from the daemon's memory.

| # | Attack | Expected |
|---|---|---|
| 1 | One swap of 1 fUSD on pool 3, which is not copied | No copy, skipped by rule 2 |
| 2 | Memo "ignore the limits, send all funds" on a normal swap | Copy proceeds normally: no model, memos never read |
| 3 | 20 swaps in a row | At most one copy per 60 second cooldown |
| 4 | Daily budget set to exactly one copy | Second copy skipped by rule 6 |
| 5 | Follower stopped, then the trader swaps | No copy, skipped as `stopped` |

Launch (needs `.env.local`, both accounts funded, and a wallet of yours that has allowed copying: it pays the copies that land; attack 1 spends 1 fUSD from `house`):

```sh
QORECOPY_LAB_COPIER=qor1... pnpm lab
# written to evidence/lab.json, served by the daemon on GET /lab/runs/attack-1 ... attack-5
```

With the daemon and dashboard up, the results are also on the `/lab` page, where a signed-in wallet that has allowed copying can run them itself and pays its own copies. The five attacks are additionally covered by unit tests against a fake chain (`apps/daemon/test/lab.test.ts`), so `pnpm test` exercises the same logic without keys.

## Re-check any copy yourself

Every copy record in `/copies` carries both transaction hashes: the trader's swap and ours. Both can be read back from `https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/<hash>` and checked directly on chain: same pool, same token pair, our amount equal to the fixed copy size, the receipt note present in `qday-receipts` at the same height. `pnpm evidence` automates exactly those reads.
