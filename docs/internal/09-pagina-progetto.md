# Pagina progetto su build.qorechain.io

Scritto il 30/11/2026. Testi da incollare nel form "New project". I blocchi in inglese si copiano così come sono. Copertina, video e demo restano vuoti fino a quando esistono.

## Prima di creare

- Categoria: **Post-Quantum AI Agents**, dove il progetto già è (decisione di ppezz del 30/11: non si passa a Cross-VM, il cui premio è ancora da annunciare). Requisiti letti su `build.qorechain.io/prizes` il 1/12/2026: "Build an autonomous agent with spending and access limits enforced on chain"; finestra EVM scoped; limiti per transazione, valore, durata e target; regole di spesa dello smart account; messaggi autenticati. Come li serve QoreCopy: tabella in `05-consegna.md`. Il demone non ha un modello linguistico.
- Premio regionale: **Italy**.
- AI-Native: sì. `AI_USAGE.md` è nel repo.
- Quantum Campus: no.

## Campi

**Name:** QoreCopy

**Tagline:**

```
Copy trading on QoreChain's native AMM. Every copied swap leaves a receipt on a second ledger, in the same transaction.
```

**Description:**

```
Following a trader by hand means watching blocks and placing each swap yourself. You are late, the price has moved, nothing caps what you spend, and nothing ties your trade to theirs.

QoreCopy copies the traders its users choose on the native AMM of qorechain-diana; three are followed as examples. A user signs in with the QoreX wallet and keeps their own keys. A deterministic daemon decides, for each swap of a followed trader, whether to copy it inside fixed limits: copy size, daily cap, cooldown, pool allowlist, price impact and slippage. A copy is one Cosmos transaction. The same transaction calls QoreCopyJournal, an EVM contract, which writes a receipt on the Native qday-receipts contract through the Cross-VM bridge. From the dashboard a user follows and unfollows traders, sees the leaderboard and each decision, and stops and restarts a copy.

Today the watcher, the rules, the leaderboard and the API run against the public testnet, and the five attack tests of the lab have been run on it (evidence/lab.json). The journal contract is deployed on the testnet, and one transaction with a swap and a receipt written through the Cross-VM bridge has landed on chain. The production daemon uses the journal: a copy paid by a signed-in wallet (22E59D0ADDECE6D20BD8BC38DBDB312CC8203296F040BC81D7DC0C939175AA44) carries the swap and the Cross-VM receipt in one transaction, plus a receipt note in the memo. The authz grant and a copy under it are proven on chain; the QoreX sign-in itself is not recorded as evidence. Four copies have landed on the testnet during the lab, and one of them, C58DC93125E4476C6FFFBAEE6B87448FAE4F24898E9CE9065FEE6271A550E872, carries a verified hybrid signature (`pqc_hybrid_verify`). The receipt is not proven yet.
```

**How it's made:**

```
Four pieces. The eye subscribes to new transactions with @qorechain/sdk and filters the AMM swaps of the followed traders in its own code. The brain applies eight rules in pure TypeScript, with no model in the decision path. The hand signs each copy with a hybrid ML-DSA-87 signature and broadcasts it. The index rebuilds the trader leaderboard from chain history. A Hono API and a Next.js dashboard read that state. Writes go through the web app only: sign-in, follow, unfollow, stop and start. A user signs in with the QoreX wallet, and the daemon checks the signature with @qorechain/qoresign against the keys the chain holds for that address. The user then signs one authz grant for MsgSwapExactIn. To copy, a relayer account broadcasts MsgExec around a swap whose sender is the user and pays the fee, and the daemon checks the grant on chain before every copy. Each copy carries a receipt note in its memo, which the daemon reads back after a restart to rebuild the day's budgets.

The second receipt path is QoreCopyJournal.sol, deployed on the testnet. It calls the Cross-VM precompile, which calls the approved Native receipts contract in the same transaction. The production daemon uses it: before each copy it renews the signer's EVM window, and a copy that still cannot carry its receipt fails instead of going out without one. The daemon enforces the limits in its own code: the chain adds only its price-impact cap and the minimum output. The authz grant names one message type and has no amount limit. A key whose limits the chain enforces was considered and is not built.

Kits in the repo: @qorechain/sdk 0.14.0, @qorechain/evm 0.14.0, @qorechain/qoresign 0.2.0, and the create-qorechain-dapp 0.14.0 scaffold. A lab of five attacks ran on the testnet. Contracts are Foundry. Tests are Vitest and forge test. The build used the official QoreChain MCP server for chain reads. What the chain has and has not accepted is recorded in JUDGES.md. How the code was written with AI tools is in AI_USAGE.md.
```

**Public GitHub repository:** `https://github.com/ppezzull/QoreCopy`

**Cover image:** già caricata (`cover.png`). **Video:** vuoto fino a quando esiste. **Demo:** vuoto, o l'indirizzo del sito pubblicato su Dokploy se è raggiungibile.

**Testnet addresses** (il form ne accetta cinque; i tre trader seguiti restano fuori):

```
qor15yuczdw0uvx6fcdh826z5a58z8jhpl3xrdr5kr
qor1m87h2s68pk0uh2v4txd0zhasat554j8pk9r74l
qor18a7vq22m43het5l5lg25cum98xv3jrut6wyy30
qor1y6lj4cyyhpuke04eahk93lvycxkzkgfmx7x40y
qor1v32g7t4820x26vwrq7tdr97ll9v8en5cde9dak
```

Sono house, i tre conti mirror e il relayer. Stessi indirizzi di `JUDGES.md`.

## Kit da spuntare

- QoreChain SDK, TypeScript
- create-qorechain-dapp, TypeScript (CLI)
- MCP + qore CLI, TypeScript (Node.js server)

- QoreSign, TypeScript (`@qorechain/qoresign` 0.2.0, usato dal demone per verificare l'accesso con QoreX)

`@qorechain/pqc` arriva attraverso l'SDK e non è una dipendenza diretta. Wallet adapter e gli altri kit non si spuntano. Il sito verifica i file di dipendenza del repo.

## Feature di rete da spuntare

- Hybrid ML-DSA-87 transactions
- PQC key registration with proof of possession
- EVM window (incl. scoped)
- AMM pools
- Test tokens fUSD, fETH, fBTC
- Cross-VM, EVM to Native
- Approved Native contracts
- MCP server or qore CLI

Il lab ha già transazioni sulla chain: firma ibrida, AMM pools e fUSD/fETH/fBTC dovrebbero risultare verificate (da controllare sulla pagina dopo l'invio). Registrazione della chiave, finestra EVM, Cross-VM e Approved Native contracts non sono ancora visibili sulla chain, perché il journal non è deployato (`journal: null` in `config/testnet.json`): restano non verificate. Se non si vuole spuntare ciò che non è provato, togliere quelle quattro voci.
