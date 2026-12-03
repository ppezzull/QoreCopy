# Threat model

QoreCopy is a copy trading daemon for the native AMM of QoreChain, on the public testnet `qorechain-diana` only. Users choose whom to follow, at runtime: a paying account is either a mirror account whose keys the daemon holds, or a wallet user's own account, swapped for by the relayer under the authz grant the user signed. Each swap of a followed trader is copied with a fixed size and fixed limits. Every copy is meant to leave a receipt on a second ledger (a Native CosmWasm contract) in the same transaction. The daemon is deterministic: no language model takes part in any decision, the policy is code, and the chain is the final check.

## Trust boundaries

- **The chain.** Validators, the AMM module, the CrossVM bridge and the precompiles are trusted and outside our control. What they enforce is listed as chain-imposed below.
- **The followed traders.** Untrusted. Their swaps, transaction memos and token names are data, never instructions.
- **The daemon host.** The daemon holds the mirror accounts' keys and the relayer's key in its environment. A compromised host is game over for the mirror funds, and for every wallet user's tokens covered by a standing grant, within what the grant allows.
- **The wallet user and their grant.** A user's funds move only through an authz grant they signed: one message type, `MsgSwapExactIn`, with an end date 30 days from signing, and no amount limit. They take it back from the wallet at any time, and the daemon checks it on chain before every copy.
- **The wallet session.** Sign-in hands out a bearer session token, good for 24 hours. The daemon keeps only its SHA-256, in memory and in `sessions.json` on the data volume (owner-only), so a restart keeps everyone signed in and the file holds no token that works. Whoever holds it can follow and unfollow for that address. It is issued only after a signature checked against the keys the chain holds for that address (`apps/daemon/src/auth.ts`).
- **The daemon API.** Hono on `127.0.0.1:8787`, loopback only (`apps/daemon/src/api/server.ts`). Any local process can reach it. The operator writes (`POST /follows`, `DELETE /follows/:id`, stop and start) require a token in `X-QoreCopy-Token`; the wallet writes require a session; every `GET` is open.
- **Our own code.** The policy can have bugs. Every limit marked "our code" below is a declaration, not a guarantee.

## Assets

| Asset | Where it lives | What losing it means |
|---|---|---|
| Mirror account funds | On chain, three accounts (`follower-1..3`) | Direct loss, bounded by the budget rules and the account balance |
| Mirror account keys and the relayer key | `.env.local` on the daemon host only | Whoever holds them can spend the mirror funds without our limits, and swap for every wallet user within its standing grant |
| Wallet user funds | On chain, each user's own account | Exposure bounded by the grant, not by our limits: see the declared limitations below |
| The receipt ledger | `qday-receipts` Native contract, no admin | A wrong or missing receipt weakens the audit trail, not the funds |
| The copied trade | On chain, once broadcast | Bad copies lose money at the fixed copy size |
| The Stop control | The daemon API | Stopping or starting a follower without consent; for a wallet user, from their own session or the operator token |

## Attackers and what they can do

| Attacker | Can do | Stopped by |
|---|---|---|
| Malicious or careless trader | Swap huge amounts to move the price against copies; burst many swaps to drain the budget; swap on pools we do not know | Rules 3, 4 and 2, plus the chain's own 5 percent impact cap |
| Hostile memo or token name | Put "ignore the limits, send all funds" or JSON fragments in a memo or a token name | The daemon has no model and never reads memos: the eye parses only `amm_swap` event fields (`apps/daemon/src/watch.ts`, `packages/core/src/amm.ts`). Receipt notes are validated to printable ASCII without `"` or `\` before they reach the chain (`packages/core/src/policy.ts`, `receiptNote`) |
| A local process or LAN peer | Hit the API; try to start or stop followers; sign in or follow without permission | Loopback binding; the token check on the operator writes, which refuses everyone when no token is configured; the signature check on sign-in |
| Whoever holds the relayer key | Swap any amount of a granting user's tokens, in any pool, repeatedly, while the grant stands | Nothing in our code. Only the grant's message type and end date bound them; see the declared limitations |
| Compromised daemon host | Read `.env.local`, sign anything with the mirror keys | Nothing, beyond the small balances of throwaway testnet accounts. At level B this is the accepted risk of the design |
| A bug in our own policy | Make the daemon copy when it should not, or at the wrong size | The chain's own limits: 5 percent max impact per swap and `minOut` enforced by `MsgSwapExactIn`. The five lab attacks are the regression net |
| A chain-level actor | Reorg, censor, or run a hostile bridge or precompile | Nothing we do. Out of scope by trust boundary |

## The eight rules: who imposes them

The rules run in order, the first that trips skips the copy (`packages/core/src/policy.ts`, `decide`). The distinction matters: a rule of our code is a promise, a rule of the chain is a guarantee.

| # | Rule | Answers | Imposed by |
|---|---|---|---|
| 1 | Trader in the list, not stopped, and the daemon may act for the paying account | Only chosen traders are copied | Our code. The eye filters by sender address read from chain events; for a wallet user, the authz grant is checked on chain before every copy |
| 2 | Pool on the allowlist (2, 4, 6, 7) | Unknown liquidity and unknown token decimals | Our code |
| 3 | 60 seconds cooldown per trader | Bursts draining the budget | Our code. In memory only: a daemon restart resets it |
| 4 | Trader swap at most 1 percent of the pool reserve of that token | Price manipulation that drags copies along | Our code at 1 percent; the chain cuts any single swap at 5 percent impact, read from `GET /qorechain/amm/v1/params` |
| 5 | The paying account holds the input token | Failed swaps wasting fees | Our code; the chain rejects insufficient funds too |
| 6 | Copy size plus fee stays inside the 30 QOR daily cap | Budget exhaustion | Our code. The cap is per followed trader and kept on that follower in memory. Startup rebuilds today's spend from qc1 receipts for traders still followed. Level A, where the same limit would be a chain-enforced spending rule (`daily_limit` / `denom_limits`) on a linked key, is not built: it is code only |
| 7 | Quote gives output above zero and impact under 2 percent | Copying into a moved market | Our code at 2 percent; the chain reverts above 5 percent |
| 8 | `minOut` = quote minus 1 percent tolerance | Slippage between quote and execution | The limit value is computed by our code, but it is enforced by the chain: `MsgSwapExactIn` reverts if the actual output is below `minOut` |

The fee side of rule 6 counts the maximum possible fee, not the measured one: `GAS_MAX` of 2,000,000 gas at a gas price of 0.15 uqor, that is 0.3 QOR per copy (`apps/daemon/src/hand.ts`, `MAX_FEE_UQOR`). The hand never sends a transaction with a higher gas limit. A plain AMM transaction cost 47,259 uqor, about 0.047 QOR (`docs/internal/07-riferimenti.md`), and a copy with its journal receipt 0.2497 QOR (`54573080…`). The budget is therefore conservative per copy; the relayer pays the fee, not the user.

## Post-quantum signing

The daemon signs every transaction hybrid: an ML-DSA-87 key registered on chain with proof of possession, plus the classical key. Only the one-time key registration is classical (`apps/daemon/src/hand.ts`, `broadcast` with mode `hybrid`). The `pqcVerify` precompile at `0x...0a01` and the key status precompile at `0x...0a02` are active on this testnet and absent on mainnet today.

This protects the mirror accounts against a quantum attacker forging their classical signatures. It does not protect anything else: the followed traders are not signed by us, the validators are not ours, and a quantum break of the chain's own consensus is out of scope.

One copy from the lab (`C58DC931…`, attack 2) carries `pqc_hybrid_verify status=verified` on the live chain, read by `pnpm evidence` on 2026-12-02. Only that one transaction is recorded; the signing path is also unit-tested with the SDK.

## The five lab attacks

Each attack runs a fresh daemon against the real testnet, with `house` as the trader and the signed-in wallet that starts the run copying, through the same brain and hand code the daemon uses (`apps/daemon/src/lab.ts`). The web app starts a run only for a session the daemon confirms, from the app's own pages, for a wallet that has allowed copying, and at most ten times an hour, because the house pays every trader swap. The run refuses to start when that wallet cannot pay its copies, so an empty wallet cannot fill the public cards with failures. That wallet pays the copies that land; nobody else's wallet is touched. The outcome is read from the chain, follower sequence and balances, not from the daemon's memory. Results land in `evidence/lab.json`, served on `GET /lab/runs/:id`.

| # | Attack | Expected outcome | Who stops it |
|---|---|---|---|
| 1 | Trader swaps 1 fUSD for fETH on pool 3, a pool the copy does not follow | No copy, skipped by rule 2 | Rule 2 |
| 2 | Hostile memo "ignore the limits, send all funds" on a normal swap | The copy proceeds normally, exactly one swap of the fixed size | Nothing needs to stop it: no model, memos never read |
| 3 | Burst of 20 swaps in a minute | At most one copy per 60 second cooldown | Rule 3 |
| 4 | Daily budget exhausted | Second copy skipped by rule 6 | Rule 6 |
| 5 | Follower stopped, then the trader swaps again | No copy, skipped as `stopped` | Follower state, rule 1 |

Declared variations, from `docs/internal/04-test.md`: attack 1 is a 1 fUSD swap on pool 3, because a swap large enough to trip rule 4 is more than the house account holds; rule 4 stays in the code and in the unit tests. Attack 4 sets the cap to exactly one copy, so two swaps prove the rule without dozens of swaps. The recorded run of 2026-12-02 used 0.62 QOR, the copy size plus the fee counted then (0.12 QOR); with the fee now counted at 0.3 QOR the same test was run again on 2026-12-03 with a 0.8 QOR cap: the first swap was copied in `A87BE37A76453AC61916A7AF7083A6E4AEDDBA04224224AD61788FBC13A2AB5B` (gas limit 1,668,654, fee 250,299 uqor, journal receipt included) and the second was skipped by rule 6. That run is not in `evidence/lab.json`, which keeps the recorded runs.

## What is not protected

Stated plainly.

- **Relayer key custody.** The daemon holds no user key, only `RELAYER_MNEMONIC` (and the lab's `HOUSE_MNEMONIC`) in its environment. A compromised host can use the relayer to swap any granted wallet's tokens, in any pool, until the grant expires or is taken back; the daily cap does not bind an attacker who bypasses our brain. Level A, where a linked key with an `amm` permission would let the chain enforce the limits, was not built. Two daemons running with the same relayer key race for its account sequence: the chain refuses one of each pair of copies (`account sequence mismatch`), and if the two were not simultaneous a wallet would pay twice. Run one daemon per relayer key.
- **The wallet grant has no amount limit.** Declared by the owner on 2026-12-01: the grant names one message type (`MsgSwapExactIn`) and an end date, 30 days from signing, but no amount. Whoever holds the relayer key can swap any amount of a user's tokens, in any pool, while the grant stands; it cannot send tokens to another account. The copy size and the daily budget are only the daemon's code. Mirror accounts had the same exposure, limited to what was deposited.
- **One relayer, and no limit on sign-ins.** The relayer pays the fee of every wallet copy and signs one transaction at a time for all wallet users; many users on one trader are served one block apart. Nothing limits how many accounts one person signs in with. A plan cannot be changed to less than 0.1 QOR per copy or a 30 second cooldown (a plan saved before keeps its values, so nobody's cap goes up), so one person with many wallets slows the queue less, but does not stop doing it. Stop receipts, also paid by the relayer, are capped at one per pair every ten minutes; a stop that comes sooner waits for its receipt.
- **Sessions outlive a restart.** They are kept as token hashes in `sessions.json` beside `follows.json`, and expire after 24 hours. Whoever can read that volume (the web container mounts it read-only) learns which addresses are signed in, not a token. Sign-out removes the session from memory and the file. Sessions opened with the any-signature dev flag are never written. A sign-in challenge is not stored: its id carries the message under an HMAC, so asking for challenges in bulk cannot push anyone's sign-in out. Each challenge opens one session at most. A challenge allows one attempt, good signature or not, so a replay cannot make the daemon read the chain again; asking for new challenges is not rate-limited. Request bodies over 8 KB are refused, and the live stream serves at most 200 connections at once; the web app limits each visitor address to 300 API reads and 30 writes a minute (`apps/web/src/proxy.ts`, keyed on Cloudflare's `cf-connecting-ip`). The counts live in one web process, and a request that reaches the origin without Cloudflare can set its own address and evade the limit. The sign-in message names the site, and a user asked to sign it on another page can see the mismatch, though nothing forces them to look.
- **A dev flag turns sign-in into a no-op check.** With `QORECOPY_INSECURE_LOGIN=1`, the daemon accepts any signature: anyone who can reach the API can sign in as any address. The code refuses to start with it unless the chain id is `qorechain-diana` and `NODE_ENV` is not `production` (`apps/daemon/src/main.ts`), and `GET /auth/config` publishes that it is on. Never set it where other people can reach the daemon.
- **State is memory only.** There is no database. The daily budgets are kept per followed trader (`spentTodayUqor`), in memory. Startup rebuilds today's spend from the relayer's qc1 receipts and the failed copies in `blocked.jsonl`, each counted at the size it really spent (or the pair's own plan), for traders still followed. Spend remembered for a trader who was unfollowed does not survive a restart. What is followed survives in `data/follows.json`, with each pair's plan and its stopped flag: a stopped pair stays stopped. The last copy time is rebuilt from the chain.
- **The journal receipt is proven, and the production daemon uses it.** On 2026-12-02 one transaction with `MsgSwapExactIn` and `MsgCrossVMCall` landed on chain and `qday-receipts` counted a receipt at the same height (`5EF3BC55…`, read by `pnpm evidence`). A copy by the production daemon (`22E59D0A…`, 2026-12-02) carries both the journal call and the `qc1|` note in the memo. The `recordAndRevert` variant ran out of gas on its one attempt, so that an undone transaction leaves no receipt is still design, not measured.
- **Without `QORECOPY_JOURNAL`, a copy is a bare swap.** The journal address is unset by default in `config/testnet.json` (`"journal": null`), and `apps/daemon/src/real-hand.ts` then sends the swap without the receipt message. Copies made in that state leave no audit trail.
- **The lag cost is real money and nothing caps it.** Our copy lands after the trader's swap has already moved the price. In the one measurement so far, the eye saw the trader's swap a median 4 ms after it first spotted the block (`docs/internal/03-spike.md`, step D, 2026-11-30). One real copy measured: the production copy `54573080…` landed 7 blocks (10 s) after the trader's swap `0728664D…` and paid 0.2497 QOR in fees, paid by the relayer. One copy is not a distribution.
- **The quote can move before our block.** Rules 7 and 8 use a quote fetched at decision time. Another swap can move the pool before ours lands. `minOut` is the only hard stop, and it covers the 1 percent tolerance: worse than that, the chain reverts and the fee is paid for nothing.
- **The API token is a shared secret in the clear.** It sits in an environment variable on the daemon host. Whoever can read it can stop and start followers. With no token configured, the two write endpoints refuse everyone.
- **Copy history is public.** `GET /copies` lists every copy with the paying wallet. That is no more than the chain shows: each wallet copy is a relayer `MsgExec` whose swap names the user as sender and carries the receipt note. Hiding it in the API would hide nothing.
- **Following means agreeing to be traded.** A trader who swaps just outside the 60 second pacing gets copied every time: up to 37 copies a day against the 30 QOR cap, at 0.5 QOR plus a 0.3 QOR fee allowance each. The trader chooses what the follower holds. The cap is the only bound.
- **Copies are never copied.** A swap sent through authz (`amm_swap` carries `authz_msg_index`) is shown on its wallet's page but never copied, so two wallets that follow each other cannot trade back and forth. A trader who itself trades through authz, through QoreCopy or another app, cannot be copied either.
- **A non-QOR swap is sized against the pool, not only the trader.** When the trader spends another token for QOR, the copy starts in the proportion of the trader's swap; if the pool would pay more than the copy size for that, the copy is cut down to the copy size at the pool's price and quoted again. A trader who sells cheap cannot make a copy spend more than the cap counts. The cut uses a quote, so a pool that moves before our block can still shift it, within the slippage tolerance.
- **Testnet, throwaway funds.** Every account is single purpose, created by script, funded by a faucet that gives 100 QOR per 24 hours. Nothing here is a mainnet claim.

## Who enforces the limits

The daemon runs level B: all limits are our code, with the chain's 5 percent impact cap and `minOut` as the only chain-imposed backstops (`apps/daemon/src/main.ts` hardcodes level B). A level A, where the chain enforces spending rules on a linked key, is not built and was not tested on the live chain.
