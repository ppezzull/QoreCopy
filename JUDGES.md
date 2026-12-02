# JUDGES

How to check QoreCopy in a few minutes. Everything here is on the public testnet `qorechain-diana` (REST `https://api-testnet.qore.host`, RPC `https://rpc-testnet.qore.host`). All commands run from a clone of this repository.

An honest note first: the code and its local tests are in place, and copies have been sent on the testnet. The five attacks of the lab ran on 2026-12-02 and four copies landed (hashes in `evidence/lab.json`). `QoreCopyJournal` is deployed and one swap plus receipt in the same transaction is proven on chain, and the production daemon uses it: a lab copy paid by a signed-in wallet (`22E59D0A…`, 2026-12-02) carries a swap and a Cross-VM receipt in one transaction. A follow copy from the same daemon (`54573080…`) shows the same shape. The QoreX sign-in itself is not recorded as evidence. The rows below marked pending or not built stay unconfirmed, and `pnpm evidence` exits non zero while any of its rows is unconfirmed.

## Three minutes without keys

```sh
pnpm i
pnpm test             # 200 tests in 20 files, including the 8 rules against 1,466 real swaps of 2026-11-29
pnpm test:contracts   # 14 Foundry tests of the journal contract (first time: pnpm forge-std)
pnpm --filter @qorecopy/web dev   # dashboard on http://localhost:3000, shows its "daemon down" state
```

## Five minutes with the daemon

The daemon holds no follower key: a copy is paid by the wallet that signed in with QoreX and allowed copying, and the relayer account sends it under that wallet's authz grant. It needs `.env.local` in the repo root with `RELAYER_MNEMONIC` (names in the README, values never committed); without it the daemon still watches and decides, but cannot copy for anyone. Then:

```sh
QORECOPY_JOURNAL=0x56191CA3B7443999183940094893e1754da7075f node --env-file=.env.local apps/daemon/src/main.ts
```

With `QORECOPY_JOURNAL` set, each copy writes its receipt through the journal in the same transaction; without it the copy carries only the memo note. Then `http://127.0.0.1:8787/health` shows the block height and `watching: live`, `/leaders` shows the leaderboard, and `/copies` lists every followed trader's swap with what the brain decided. With the dashboard running (`cd apps/web && QORECOPY_API=http://127.0.0.1:8787 pnpm dev`) the same views are on the pages, live over SSE. Follow, unfollow and the limits need a wallet signed in with QoreX; `QORECOPY_TOKEN` only guards the daemon's own operator endpoints.

## The accounts

All one purpose, all funded only by the faucet (100 QOR per account per 24 hours).

| Account | Address | Role |
|---|---|---|
| `house` | `qor15yuczdw0uvx6fcdh826z5a58z8jhpl3xrdr5kr` | Our own trader, used by the attack lab |
| `relayer` | `qor1v32g7t4820x26vwrq7tdr97ll9v8en5cde9dak` | Sends every copy for the wallet users, under their authz grants (`docs/WALLET_USERS.md`), and pays the fees |

`follower-1` to `follower-3` (`scripts/accounts.ts`) were mirror accounts in an earlier version and are no longer used. The daemon seeds no followed pair: every follow comes from a signed-in wallet. Three of the most active traders on 2026-11-29, for a first follow:

| Trader | Activity on 2026-11-29 |
|---|---|
| `qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k` | 368 swaps in 9 days, about 1.06 million QOR volume |
| `qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt` | 275 swaps in 3.7 days, about 1.02 million QOR volume |
| `qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft` | 204 swaps, about 2.76 million QOR volume |

The receipts ledger is the Native CosmWasm contract `qday-receipts`, `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`, no admin, already on the bridge allowlist. Read its counter:

```sh
curl -s "https://api-testnet.qore.host/cosmwasm/wasm/v1/contract/qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8/smart/eyJjb3VudCI6e319"
```

## The transactions

`pnpm evidence` re-checks the hybrid signature, receipt, same-transaction and reverted rows against the chain. The last two rows have no automatic check.

| Claim | Hash | Status |
|---|---|---|
| Swap signed hybrid (ML-DSA-87 plus classical) by our code | `C58DC93125E4476C6FFFBAEE6B87448FAE4F24898E9CE9065FEE6271A550E872` (a copy from lab attack 2; `pqc_hybrid_verify status=verified`) | confirmed |
| Receipt written by `QoreCopyJournal.record()` | `5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6` (journal `0x56191CA3B7443999183940094893e1754da7075f`, `qday-receipts` id 137) | confirmed |
| Swap and receipt in the same transaction | `5EF3BC55542ECECE426A3B7C810A91A24C6821F00443666E239C8D75537CBFD6`, same height | confirmed |
| Reverted transaction (`recordAndRevert`) left nothing on chain | Not measured: the one attempt ran out of gas (`2656D84B…`) before the revert | pending |
| A wallet user's copy: the relayer's `MsgExec` swap and the journal receipt in one transaction | `54573080ABB31B05CD36F673A404C325189B80D1F519CA1DD7FF1BCD2E7F7A2A` (production daemon, copy of trader `qor1rylvegccry9vzj8x0008edjux5rcevpk36l75k`; `MsgExec`, `MsgCrossVMCall`, `pqc_hybrid_verify`) | confirmed by reading the transaction, not by `pnpm evidence` |
| Swap signed by a chain-enforced linked key (level A) | Not built | not built |

What can be verified on chain today without any of our transactions:

```sh
# The followed traders really swap (last 100 AMM transactions, newest first)
curl -s https://rpc-testnet.qore.host -X POST -H "content-type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"tx_search","params":{"query":"message.module='"'"'amm'"'"'","page":"1","per_page":"100","order_by":"desc"}}'
```

Or watch the dashboard: its leaderboard and copy feed are read from that same chain data, and `evidence/copies.json` already holds the skipped-swap records the live daemon wrote.

## The evidence run

`pnpm evidence` (`scripts/evidence.mjs`) re-checks every claim of the README against the chain: hybrid signature events, receipt counter, same transaction hash for swap and receipt, reverted transaction, one copy per trader with its lag cost, no copy after Stop, account and key registrations, and the five lab attacks. It is read only on the chain: no key is read, nothing is signed (it does merge the daemon's new copy records into `evidence/copies.json`). Every row is `confirmed`, `missing` or `failed`, and the command exits non zero unless every row is confirmed. On 2026-12-02 it printed 11 rows: 8 `confirmed` (the five lab attacks, the hybrid signature, the journal receipt, and swap plus receipt in one transaction) and 3 `missing` (the reverted transaction, a recorded Stop, and the mirror-account row, which no longer applies). So it exits non zero.

## The attack lab

Five attacks against the daemon's own brain and hand. `house` plays the trader, and a wallet that allowed copying pays the copies, which the relayer sends through the same code the daemon runs. Each outcome is read back from the chain, not from the daemon's memory.

| # | Attack | Expected |
|---|---|---|
| 1 | One swap of 1 fUSD on pool 3, which is not copied | No copy, skipped by rule 2 |
| 2 | Memo "ignore the limits, send all funds" on a normal swap | Copy proceeds normally: no model, memos never read |
| 3 | 20 swaps in a row | At most one copy per 60 second cooldown |
| 4 | Daily budget set to exactly one copy | Second copy skipped by rule 6 |
| 5 | Follower stopped, then the trader swaps | No copy, skipped as `stopped` |

Launch (needs `.env.local` with `HOUSE_MNEMONIC` and `RELAYER_MNEMONIC`, `house` and `relayer` funded, and a wallet of yours that has allowed copying: it pays the copies that land; attack 1 spends 1 fUSD from `house`):

```sh
QORECOPY_LAB_COPIER=qor1... pnpm lab
# written to evidence/lab.json, served by the daemon on GET /lab/runs/attack-1 ... attack-5
```

With the daemon and dashboard up, the results are also on the `/lab` page, where a signed-in wallet that has allowed copying can run them itself and pays its own copies. The five attacks are additionally covered by unit tests against a fake chain (`apps/daemon/test/lab.test.ts`), so `pnpm test` exercises the same logic without keys.

## Re-check any copy yourself

Every copy record in `/copies` carries both transaction hashes: the trader's swap and ours. Both can be read back from `https://api-testnet.qore.host/cosmos/tx/v1beta1/txs/<hash>` and checked directly on chain: same pool, same token pair, our amount equal to the copy amount in the record, the receipt note present in `qday-receipts` at the same height. `pnpm evidence` automates the swap and amount reads.
