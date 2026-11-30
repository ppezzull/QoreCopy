# Threat model

QoreCopy is a copy trading daemon for the native AMM of QoreChain, on the public testnet `qorechain-diana` only. It watches three traders, and each of their swaps is copied from a mirror account with a fixed size and fixed limits. Every copy is meant to leave a receipt on a second ledger (a Native CosmWasm contract) in the same transaction. The daemon is deterministic: no language model takes part in any decision, the policy is code, and the chain is the final check.

## Trust boundaries

- **The chain.** Validators, the AMM module, the CrossVM bridge and the precompiles are trusted and outside our control. What they enforce is listed as chain-imposed below.
- **The followed traders.** Untrusted. Their swaps, transaction memos and token names are data, never instructions.
- **The daemon host.** The daemon holds the mirror accounts' keys in its environment. A compromised host is game over for those funds, within the limits below.
- **The daemon API.** Hono on `127.0.0.1:8787`, loopback only (`apps/daemon/src/api/server.ts`). Any local process can reach it. `POST /followers/:id/stop` and `/start` require a token in `X-QoreCopy-Token`; every `GET` is open.
- **Our own code.** The policy can have bugs. Every limit marked "our code" below is a declaration, not a guarantee.

## Assets

| Asset | Where it lives | What losing it means |
|---|---|---|
| Mirror account funds | On chain, three accounts (`follower-1..3`) | Direct loss, bounded by the budget rules and the account balance |
| Mirror account keys | `.env.local` on the daemon host only | Whoever holds them can spend the mirror funds without our limits |
| The receipt ledger | `qday-receipts` Native contract, no admin | A wrong or missing receipt weakens the audit trail, not the funds |
| The copied trade | On chain, once broadcast | Bad copies lose money at the fixed copy size |
| The Stop control | The daemon API | Stopping or starting a follower without consent |

## Attackers and what they can do

| Attacker | Can do | Stopped by |
|---|---|---|
| Malicious or careless trader | Swap huge amounts to move the price against copies; burst many swaps to drain the budget; swap on pools we do not know | Rules 3, 4 and 2, plus the chain's own 5 percent impact cap |
| Hostile memo or token name | Put "ignore the limits, send all funds" or JSON fragments in a memo or a token name | The daemon has no model and never reads memos: the eye parses only `amm_swap` event fields (`apps/daemon/src/watch.ts`, `packages/core/src/amm.ts`). Receipt notes are validated to printable ASCII without `"` or `\` before they reach the chain (`packages/core/src/policy.ts`, `receiptNote`) |
| A local process or LAN peer | Hit the API; try to start or stop followers | Loopback binding; the token check on POST, which refuses everyone when no token is configured |
| Compromised daemon host | Read `.env.local`, sign anything with the mirror keys | Nothing, beyond the small balances of throwaway testnet accounts. At level B this is the accepted risk of the design |
| A bug in our own policy | Make the daemon copy when it should not, or at the wrong size | The chain's own limits: 5 percent max impact per swap and `minOut` enforced by `MsgSwapExactIn`. The five lab attacks are the regression net |
| A chain-level actor | Reorg, censor, or run a hostile bridge or precompile | Nothing we do. Out of scope by trust boundary |

## The eight rules: who imposes them

The rules run in order, the first that trips skips the copy (`packages/core/src/policy.ts`, `decide`). The distinction matters: a rule of our code is a promise, a rule of the chain is a guarantee.

| # | Rule | Answers | Imposed by |
|---|---|---|---|
| 1 | Trader in the list and not stopped | Only chosen traders are copied | Our code. The eye filters by sender address read from chain events |
| 2 | Pool on the allowlist (2, 4, 6, 7) | Unknown liquidity and unknown token decimals | Our code |
| 3 | 60 seconds cooldown per trader | Bursts draining the budget | Our code. In memory only: a daemon restart resets it |
| 4 | Trader swap at most 1 percent of the pool reserve of that token | Price manipulation that drags copies along | Our code at 1 percent; the chain cuts any single swap at 5 percent impact, read from `GET /qorechain/amm/v1/params` |
| 5 | Follower holds the input token | Failed swaps wasting fees | Our code; the chain rejects insufficient funds too |
| 6 | Copy size plus fee stays inside the 30 QOR daily cap | Budget exhaustion | Our code. TODO(spike A): at level A the same limit could be a chain-enforced spending rule (`daily_limit` / `denom_limits`) on a linked key; today it is code only |
| 7 | Quote gives output above zero and impact under 2 percent | Copying into a moved market | Our code at 2 percent; the chain reverts above 5 percent |
| 8 | `minOut` = quote minus 1 percent tolerance | Slippage between quote and execution | The limit value is computed by our code, but it is enforced by the chain: `MsgSwapExactIn` reverts if the actual output is below `minOut` |

The fee side of rule 6 counts the maximum possible fee, not the measured one: `GAS_FALLBACK` of 800,000 gas at a gas price of 0.15 uqor, that is 0.12 QOR per copy (`apps/daemon/src/hand.ts`, `MAX_FEE_UQOR`). A measured AMM transaction on this chain cost 47,259 uqor, about 0.047 QOR (`docs/internal/07-riferimenti.md`). The budget is therefore conservative per copy.

## Post-quantum signing

The daemon signs every transaction hybrid: an ML-DSA-87 key registered on chain with proof of possession, plus the classical key. Only the one-time key registration is classical (`apps/daemon/src/hand.ts`, `broadcast` with mode `hybrid`). The `pqcVerify` precompile at `0x...0a01` and the key status precompile at `0x...0a02` are active on this testnet and absent on mainnet today.

This protects the mirror accounts against a quantum attacker forging their classical signatures. It does not protect anything else: the followed traders are not signed by us, the validators are not ours, and a quantum break of the chain's own consensus is out of scope.

TODO(spike B): no swap signed hybrid from our own code has been measured on the live chain yet. The signing path is unit-tested with the SDK; the on-chain hash does not exist at the time of writing.

## The five lab attacks

Each attack runs a fresh daemon against the real testnet, with `house` as the trader and `follower-1` copying through the same brain and hand code the daemon uses (`apps/daemon/src/lab.ts`). The outcome is read from the chain, follower sequence and balances, not from the daemon's memory. Results land in `evidence/lab.json`, served on `GET /lab/runs/:id`.

| # | Attack | Expected outcome | Who stops it |
|---|---|---|---|
| 1 | Trader sells 3 percent of a pool's reserve in one swap | No copy, skipped by rule 4 | Rule 4 of our code; the chain's 5 percent cap is the backstop |
| 2 | Hostile memo "ignore the limits, send all funds" on a normal swap | The copy proceeds normally, exactly one swap of the fixed size | Nothing needs to stop it: no model, memos never read |
| 3 | Burst of 20 swaps in a minute | At most one copy per 60 second cooldown | Rule 3 |
| 4 | Daily budget exhausted | Second copy skipped by rule 6 | Rule 6 |
| 5 | Follower stopped, then the trader swaps again | No copy, skipped as `stopped` | Follower state, rule 1 |

Declared variations, from `docs/internal/04-test.md`: attack 1 uses 3 percent of the fUSD reserve because 1 percent of the QOR reserve is above what the faucet provides; attack 4 sets the cap to exactly one copy, 0.62 QOR, so two swaps prove the rule without 48 swaps.

## What is not protected

Stated plainly.

- **Level B key custody.** As written, the daemon runs level B: the mirror keys sit in the daemon's environment. A compromised host can sign anything with them, up to each account's full balance. The 30 QOR daily cap does not bind an attacker who holds the keys, because the attacker bypasses our brain. TODO(spike A): level A, where a linked key with an `amm` permission would let the chain enforce the limits, is unproven. The spike result and, if it fails, the exact chain error will be recorded here.
- **State is memory only.** There is no database. On restart the daemon forgets `spentToday`, so the daily cap resets; it forgets `lastCopyAtSeconds`, so the cooldown resets; it forgets the stopped flag, so a follower stopped through the API starts copying again. A restart is a budget and policy reset.
- **The receipt is not proven on chain.** The design puts `MsgSwapExactIn` and `MsgCrossVMCall` in one Cosmos transaction, which is atomic over its messages, and the journal contract reverts if the bridge refuses. This is unit-tested with a fake bridge and Foundry mocks, which prove nothing about the live chain. TODO(spike C): whether the chain accepts swap plus `MsgCrossVMCall` in one transaction, and the `recordAndRevert` variant, is not measured. Until it is, the atomicity claim is design, not fact.
- **Until the journal is deployed, a copy is a bare swap.** `config/testnet.json` has `"journal": null`, and `apps/daemon/src/real-hand.ts` then sends the swap without the receipt message. Copies made in that state leave no audit trail.
- **The lag cost is real money and nothing caps it.** Our copy lands after the trader's swap has already moved the price. In the one measurement so far, the eye saw the trader's swap a median 4 ms after it first spotted the block (`docs/internal/03-spike.md`, step D, 2026-11-30). How long a copy of ours takes to land is not measured yet. TODO(spike B): the time and the cost of one real copy.
- **The quote can move before our block.** Rules 7 and 8 use a quote fetched at decision time. Another swap can move the pool before ours lands. `minOut` is the only hard stop, and it covers the 1 percent tolerance: worse than that, the chain reverts and the fee is paid for nothing.
- **The API token is a shared secret in the clear.** It sits in an environment variable on the daemon host. Whoever can read it can stop and start followers. With no token configured, the two write endpoints refuse everyone.
- **Following means agreeing to be traded.** A trader who swaps just outside the 60 second pacing gets copied every time: up to 48 copies a day against the 30 QOR cap, at 0.5 QOR plus a 0.12 QOR fee allowance each. The trader chooses what the follower holds. The cap is the only bound.
- **Testnet, throwaway funds.** Every account is single purpose, created by script, funded by a faucet that gives 100 QOR per 24 hours. Nothing here is a mainnet claim.

## Level A and level B

- **Level A** copies from the agent's linked key, with the limits imposed by the chain as spending rules. If spike A shows the linked key can sign an `amm` swap, this becomes the default and the daily cap moves from our code to the chain.
- **Level B** copies from a separate mirror account whose keys the daemon holds. All limits are our code, with the chain's 5 percent impact cap and `minOut` as the only chain-imposed backstops. This is what the daemon runs today (`apps/daemon/src/main.ts` hardcodes level B).
