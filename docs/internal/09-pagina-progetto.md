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

Today the watcher, the rules, the leaderboard and the API run against the public testnet. The journal is written and tested, and not yet deployed. No copy has been sent, because the mirror accounts are still unfunded. Transaction hashes will be added here once they exist.
```

**How it's made:**

```
Four pieces. The eye subscribes to new transactions with @qorechain/sdk and filters the AMM swaps of the followed traders in its own code. The brain applies eight rules in pure TypeScript, with no model in the decision path. The hand signs each copy with a hybrid ML-DSA-87 signature and broadcasts it. The index rebuilds the trader leaderboard from chain history. A Hono API and a Next.js dashboard read that state. Writes go through the web app only: sign-in, follow, unfollow, stop and start. The daemon checks each sign-in signature against the keys the chain holds for that address.

The receipt path is QoreCopyJournal.sol. It calls the Cross-VM precompile, which calls the approved Native receipts contract in the same transaction. The daemon runs at level B: it holds the mirror account keys and enforces the limits in its own code. Level A, a linked key whose limits the chain enforces, is written and not yet proven on chain.

Kits in the repo: @qorechain/sdk 0.14.0, @qorechain/evm 0.14.0, and the create-qorechain-dapp 0.14.0 scaffold. Contracts are Foundry. Tests are Vitest and forge test. The build used the official QoreChain MCP server for chain reads. What the chain has and has not accepted is recorded in JUDGES.md. How the code was written with AI tools is in AI_USAGE.md.
```

**Public GitHub repository:** `https://github.com/ppezzull/QoreCopy`

**Video, Demo, Cover image:** vuoti.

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

`@qorechain/pqc` arriva attraverso l'SDK e non è una dipendenza diretta. QoreSign, wallet adapter e gli altri kit non si spuntano. Il sito verifica i file di dipendenza del repo.

## Feature di rete da spuntare

- Hybrid ML-DSA-87 transactions
- PQC key registration with proof of possession
- EVM window (incl. scoped)
- AMM pools
- Test tokens fUSD, fETH, fBTC
- Cross-VM, EVM to Native
- Approved Native contracts
- MCP server or qore CLI

Firma ibrida, registrazione della chiave, finestra EVM e Cross-VM sono nel codice e non ancora visibili sulla chain. Restano non verificate finché i conti non hanno fondi e il journal non è deployato.
