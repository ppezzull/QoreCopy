# QoreCopy

QoreCopy è copy trading sull'AMM nativo di QoreChain (testnet `qorechain-diana`). Progetto per l'hackathon **Build Before Q-Day**. Consegna: **mercoledì 2 dicembre 2026, 23:59 UTC**. Chiusura interna: **mercoledì 2 dicembre, 21:00 UTC**.

In una frase: scegli un trader, e ogni suo scambio sui pool nativi viene replicato sui tuoi fondi dentro i limiti che hai deciso. Ogni replica lascia una ricevuta sul registro Native nella stessa transazione.

## Da leggere prima di scrivere codice

1. `docs/internal/01-piano.md`: obiettivo, ordine di costruzione, criteri di accettazione, cosa tagliare.
2. `docs/internal/02-architettura.md`: i quattro pezzi, i flussi, le transazioni.
3. `docs/internal/03-spike.md`: le 3 ore che decidono il livello A o B. Si fa per primo.
4. `docs/internal/07-riferimenti.md`: endpoint, indirizzi, pool, trader, regole della chain lette sulla fonte.
5. `docs/internal/06-mcp-tooling.md`: come usare gli MCP definiti in `.mcp.json`.

## Regole non negoziabili

- **Solo testnet.** Nessuna chiave, mnemonic o seed nei file del repo, in chat, nei log o nello stdout dei tool. Le chiavi di test stanno in `.env.local` sulla macchina che gira il demone, mai altrove.
- **Nessun modello linguistico nel percorso di decisione del demone.** La policy è codice deterministico. Memo, nomi di token e dati on chain sono input non fidati: non vengono letti dal demone.
- **La chain ha l'ultima parola.** Ogni limite dichiarato o è imposto dalla chain o è dichiarato come limite del nostro codice.
- **Nessuna cifra inventata.** Un dato non misurato resta `TODO`.
- **Sempre consegnabile.** Si costruisce nell'ordine del piano: a ogni taglio il progetto si può presentare.
- **Credita tutto.** Il codice dei workshop ufficiali e lo scaffold `create-qorechain-dapp` si citano nel README.
- **Lingua.** Codice, commenti e documenti pubblici (README, ARCHITECTURE, THREAT_MODEL, AI_USAGE, JUDGES, pagina progetto) in inglese. I documenti in `docs/internal/` sono in italiano e sono per la squadra.

## Stack

pnpm workspace · TypeScript strict · Node 26 · Next.js 16 (App Router) con Tailwind 4 · Hono per il demone · Vitest · Foundry 1.7.1 per i contratti · `@qorechain/sdk`, `@qorechain/evm`, `@qorechain/mcp` · nessun database nella prima versione.

## Struttura

```
apps/web             dashboard Next.js
apps/daemon          occhio, cervello, mano, indice, API HTTP
packages/core        tipi e policy puri, con i test
packages/contracts   contratto Foundry, mock, test
packages/scaffold    output integro di create-qorechain-dapp
fixtures/            1.500 transazioni AMM reali del 29/11/2026 e classifica
scripts/             spike, evidenza, attacchi, scaricamento dati
docs/internal/       piano, architettura, spike, test, consegna, tooling, riferimenti
docs/                documenti pubblici per la giuria (da scrivere in inglese)
```

## Comandi

Da definire man mano. Obiettivo: `pnpm i`, `pnpm dev` (web + demone), `pnpm test`, `pnpm test:contracts`, `pnpm evidence`.

## Documenti pubblici richiesti dalla consegna

`README.md` · `ARCHITECTURE.md` · `THREAT_MODEL.md` · `AI_USAGE.md` · `JUDGES.md` · licenza MIT · video di massimo 3 minuti. Dettagli in `docs/internal/05-consegna.md`.
