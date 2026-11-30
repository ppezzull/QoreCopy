# Vetrina: piano di lavoro per Manuel

*Scritto il 30/11/2026 dalla sessione `qorecopy`. Squadra di due: ppezz fa il backend (demone, contratto, evidenza, documenti pubblici), Manuel fa frontend e presentazione (vetrina, design system, testi, video, copertina, pagina progetto). Questo documento è il contratto tra i due.*

## 1. Perimetro

| | Di Manuel | Del backend |
|---|---|---|
| Cartelle | `apps/web` (tranne `apps/web/src/app/api/`, il proxy del token) | `apps/daemon`, `packages/core`, `packages/contracts`, `scripts/`, `config/`, `evidence/` |
| Documenti | Copertina 16:9 (almeno 1200×675, massimo 5 MB), video di massimo 3 minuti, testi della pagina progetto | `README.md`, `ARCHITECTURE.md`, `THREAT_MODEL.md`, `AI_USAGE.md`, `JUDGES.md` |

- La vetrina parla solo con l'API del demone. Se serve un dato che l'API non dà, si chiede al backend (vedi par. 8): non si leggono file né la chain dal browser.
- I testi in inglese della vetrina li abbozza il backend (par. 9), Manuel li corregge.

## 2. Regole

- Testi in inglese, chiari per un giudice che ha dieci minuti. Niente em dash, niente aggettivi promozionali (robust, seamless, cutting-edge).
- Nessun numero inventato: ciò che non è misurato non si mostra, oppure si mostra come "not yet measured".
- Solo testnet, detto una volta (c'è già nel footer).
- Nessuna chiave nel browser: `QORECOPY_TOKEN` resta sul server, usato solo dal proxy.
- Niente modelli linguistici nella vetrina.
- Accessibilità: stato mai solo con il colore, tabelle leggibili da schermo stretto, pagina corrente segnata nella navigazione.

## 3. Stato di partenza (letto dal codice, mai renderizzato)

Cinque pagine, tutte in inglese, tutte già collegate all'API vera: `/`, `/leaders/[address]`, `/copies`, `/lab`, `/how`. Circa 1.400 righe in `apps/web/src`.

- **Palette:** deliberata e coerente ("Night-ledger": fondo `#0e1322`, pannelli `#171d33`, oro `#e6b954`, verde menta per ciò che è riuscito, ruggine per ciò che è saltato). Cinque classi condivise in `globals.css`: `.panel`, `.data`, `.tables`, `.badge`, `.receipt`.
- **Baseline, non design:** tipografia (solo font di sistema), bottoni, titoli, spaziatura sono utility Tailwind inline. Il bottone Ferma è definito dentro `follower-card.tsx`, lo stile dei link è ripetuto in cinque punti. Niente favicon, niente immagine Open Graph, niente `loading.tsx`, `error.tsx`, `not-found.tsx`.
- **Primi screenshot del 30/11 alle 22:51** (demone live, dati veri): `docs/screenshots/baseline-home-desktop.png` e `baseline-home-mobile.png`. Le pagine renderizzano con i dati della chain; su mobile le tabelle escono dallo schermo.

## 4. Il contratto: API del demone

Hono su `http://127.0.0.1:8787`. I `GET` sono aperti, i `POST` vogliono `X-QoreCopy-Token` (li chiama solo il proxy in `apps/web/src/app/api/followers/[id]/[action]/route.ts`).

| Endpoint | Cosa dà |
|---|---|
| `GET /health` | `blockHeight`, `watching` (`live`, `polling`, `down`), `level` (`A` o `B`) |
| `GET /leaders` | classifica, con `followed` true per i tre trader seguiti |
| `GET /leaders/:address/swaps` | ultimi 50 swap del trader, più recenti prima |
| `GET /followers` | un record per trader seguito: `id`, `trader`, `account` (il conto mirror), `stopped`, `budgetDailyUqor`, `spentTodayUqor`, `remainingTodayUqor`, `copies`, `skipped`, `lastCopyAt` |
| `POST /followers/:id/stop` e `/start` | ferma e riavvia un follower, restituisce il follower aggiornato |
| `GET /copies` | cosa il demone ha fatto di ogni swap dei trader, più recenti prima, al massimo 500 |
| `GET /copies/stream` | SSE: `health`, `copy`, `skip`, `failed`, `follower` |
| `GET /lab/runs/:id` | esito di un attacco, `id` da `attack-1` a `attack-5`, `run: null` se non ancora lanciato |

Le forme esatte sono le interfacce in `apps/daemon/src/api/app.ts` (`HealthView`, `LeaderView`, `SwapView`, `FollowerView`, `CopyView`, `LabRunView`). I tipi in `apps/web/src/lib/types.ts` sono copiati a mano: tre campi non coincidono (`Copy.id` e `poolId` sono numeri nell'API, stringhe nel web).

Un record di `copies` in breve: `followerId`, `traderTxHash`, `poolId`, `tokenIn`, `tokenOut`, importi del trader, `copyAmountIn`, `minOut`, `copyAmountOut`, `lagBps`, `status` (`copied`, `skipped`, `failed`), `rule` (da 1 a 8 quando è saltato), `reason`, `txHash` (la nostra transazione), `receiptNote`, `at`.

Cosa mostra oggi un `copied`: finché il journal non è deployato, `receiptNote` è scritto ma la ricevuta non è sulla chain. Il backend avvisa quando cambia.

## 5. Come si avvia

```bash
pnpm i
pnpm build --filter ./apps/web          # o: pnpm typecheck --filter ./apps/web
```

Vetrina da sola, contro il demone di ppezz (sola lettura, i pulsanti Ferma non funzionano): chiedere l'indirizzo a ppezz, poi da `apps/web`:

```bash
QORECOPY_API=<indirizzo> pnpm dev       # porta 3000
```

Tutto in locale, con Ferma funzionante: servono `.env.local` nella radice (le chiavi dei conti di test, solo sulla macchina di chi li ha) e un token qualsiasi scelto da chi avvia:

```bash
QORECOPY_TOKEN=<token> node --env-file=.env.local apps/daemon/src/main.ts      # demone, porta 8787
cd apps/web && QORECOPY_TOKEN=<token> pnpm dev                                # vetrina, porta 3000
```

Lo stream live dal browser funziona solo se la pagina è servita da `localhost` o `127.0.0.1`: il demone accetta il cross-origin solo da lì.

## 6. Cosa c'è da fare, in ordine

**P0, prima di tutto**

1. Guardare le cinque pagine e fare gli screenshot (strumento consigliato: `chrome-devtools` dell'MCP, con il `pageId` numerico).
2. Bug: la tabella degli swap del trader (`leaders/[address]/page.tsx`, righe 87-90) usa i denom grezzi (`erc20:0x...`) al posto dei nomi dei token e scala male fBTC (8 decimali) e fETH (18). L'API dà già `tokenIn` e `tokenOut`: usarli.
3. Bug: l'etichetta "Last tx" nella classifica linka "history" e non mostra l'ultima transazione.
4. Bug (visto nello screenshot mobile): errore di hydration sulla home in dev, "Hydration failed because the server rendered HTML didn't match the client". I tempi relativi sono calcolati con `Date.now()` al render (`fmtAgo` in `lib/format.ts`): calcolarli solo sul client.
5. Mobile (visto nello screenshot): le tabelle escono dallo schermo (la home è larga 753 px a 390), la navigazione va a capo e la pillola di stato finisce fuori. Servono lo scroll orizzontale delle tabelle e un'intestazione pensata per 390 px.
6. Colonna "Swaps/day": sovrastima chi ha una finestra di storia corta nell'indice (nel primo screenshot 6.350 al giorno per un trader con 635 swap). Mostrare "negli ultimi N ore" oppure toglierla finché il backend non la ricalcola.

**P1, design system** (in `globals.css` e in componenti)

4. Tipografia: scegliere font display e font per i dati (anche da `next/font`, con file locali).
5. Componenti: bottone, titolo di sezione, link, badge, tabella con scroll orizzontale, stato vuoto, scheletro di caricamento, pagina di errore e 404.
6. Favicon, immagine Open Graph, `<title>` per ogni pagina.

**P1, ciò che serve al video** (sceneggiatura in `05-consegna.md`)

7. Home: la classifica dei **tre** trader seguiti (oggi mostra i primi dieci di tutti), i numeri letti dalla chain.
8. Flusso repliche: una copia con il suo hash, la sua ricevuta e il costo del ritardo. Oggi `traderTxHash`, `minOut` e `copyAmountOut` non sono mostrati: aggiungerli rende leggibile "il trader ha fatto X, noi abbiamo fatto Y".
9. Laboratorio: i cinque attacchi con esito e link on chain (già fatto: compariranno da soli quando il backend lancia `pnpm lab`).
10. Pagina "How": l'architettura in un disegno leggibile (oggi box CSS), sei passi, otto regole.

**P2, se resta tempo**

11. Un solo `EventSource` per pagina invece di tre in home.
12. Costo del ritardo medio ricalcolato anche sulle righe che arrivano live.
13. Pagina del trader: budget e stato aggiornati via SSE (l'evento `follower` c'è già), non solo al reload.
14. Tempi relativi che scorrono, stato di caricamento, 404 per un indirizzo sconosciuto.

**Fuori perimetro**: il pulsante "Segui" per un trader nuovo. Al livello B ogni follower ha un conto mirror da finanziare: non si può creare dalla UI. La pagina lo dice oggi in modo onesto.

## 7. Accettazione per pagina

| Pagina | Done quando |
|---|---|
| `/` | Stato vivo in alto, i tre trader con swap, volume, ultimo swap, ultime otto repliche, costo del ritardo medio. Si capisce in dieci secondi cosa fa QoreCopy |
| `/leaders/[address]` | Riepilogo del trader, budget usato e residuo, bottone Ferma o Riavvia, ultimi swap leggibili con i nomi dei token |
| `/copies` | Flusso live: per ogni riga trader, pool, importi, stato, nostra transazione, ricevuta o regola che ha saltato |
| `/lab` | Cinque attacchi: cosa, atteso, chi lo ferma, esito reale, link on chain |
| `/how` | Spiegazione statica per la giuria: problema, sei passi, disegno dell'architettura, otto regole, limiti |

Per tutte: `pnpm build --filter ./apps/web` verde, nessun errore in console, leggibile a 390 px di larghezza.

## 8. Cosa serve dal backend

Chiedere su GitHub con una issue etichettata `api`, o a ppezz. Oggi aperti:

- Nessun deploy per ora (decisione del 30/11 sera): la vetrina si sviluppa in locale. Senza chiavi si può puntare `QORECOPY_API` al demone di ppezz sulla sua macchina, via Tailscale, chiedendo l'indirizzo.
- Il journal deployato, perché le copie abbiano una ricevuta sulla chain.
- `evidence/lab.json` con i cinque attacchi lanciati (dopo il faucet).
- Un `pnpm lab` lanciato e le repliche reali accumulate, per il video.

## 9. Testi da cambiare (bozza del backend, da correggere)

| Dove | Oggi | Proposta |
|---|---|---|
| `components/down.tsx` | "Start it on 127.0.0.1:8787 and reload this page" | "The daemon is not running. Data comes back as soon as it is." |
| `leaders/[address]/page.tsx` | "add this address to the daemon's follow list; the controls appear here once a follower exists" | "QoreCopy copies only the traders it was set up with, each from its own funded account. This one is not on the list." |
| `how/page.tsx` | "Decimals for QWAKK and Quantum Cat still need to be read from their contracts" | Togliere: i decimali sono nel file di configurazione (6 per entrambi) |
| `/how`, sezione livelli | "Level A unverified" | Tenere finché lo spike A non è chiuso; il backend consegna la frase finale |

## 10. Calendario

| Quando | Cosa |
|---|---|
| Lunedì 30 | Screenshot, design system, P0 e P1 chiusi in un primo giro |
| Martedì 1 | Pagine finita sul design nuovo, testi, pagine `/how` e `/lab` pronte per le riprese |
| Mercoledì 2, mattina | Video sull'app che gira (massimo 3 minuti), copertina, pagina progetto |
| Mercoledì 2, 21:00 UTC | Chiusura interna (la consegna è alle 23:59 UTC) |

Il video si gira sull'app che gira. La scena "house fa uno swap e la replica arriva" richiede i conti finanziati: se il faucet non arriva in tempo, si mostra il flusso accumulato e il laboratorio, come già previsto in `05-consegna.md`.
