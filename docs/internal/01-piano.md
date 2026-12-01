# QoreCopy, piano di implementazione

*Scritto da pezbrain il 29/11/2026 per la sessione `qorecopy`. Sorgenti: ricerche nel vault `obsidian-ppezz-brain`, cartella `28-hackathons/2026/qorechain-build-before-q-day/`.*

> **Aggiornamento del 30/11/2026, ppezz:** la squadra è di due, ppezz e Manuel Di Paolo. I passi 10, 11 e 14 sono tutti di Manuel; i testi in inglese della vetrina li abbozza la sessione `qorecopy` e Manuel li corregge. Le tabelle sotto restano come scritte il 29/11.

> **Aggiornamento del 1/12/2026:** la categoria resta **Post-Quantum AI Agents** (decisione di ppezz del 30/11). Requisiti letti su `build.qorechain.io/prizes`: finestra EVM scoped; limiti per transazione, valore, durata e target; regole di spesa dello smart account; messaggi autenticati. Cross-VM non vale più come categoria. Il passo 9 comprende anche Segui e Smetti a runtime: sceglie l'utente chi seguire, i tre trader del piano sono esempi (specificazione: `qorechain-req-scelta-trader.md` nel vault). Il passo 1, lo spike, decide se il livello A esiste: è ciò che porta i limiti sulla chain.

> **Decisioni del 1/12/2026 (ppezz):**
> - Il tetto giornaliero è per conto che paga, non per trader seguito: vale per gli account mirror e per chi accede con il wallet.
> - Il grant authz resta senza limite d'importo e lo si dichiara nel threat model.
> - "Authenticated messaging" è come lo pubblica il sito (accesso con QoreX verificato dal demone e grant firmato dall'utente): non si firmano ML-DSA-87 anche i singoli comandi.
> - Il gas delle copie dei wallet user lo paga il relayer e per ppezz va bene così (1/12, dopo la scelta precedente). Un fee grant dall'utente verso il relayer, con limite di spesa e scadenza, resta un'opzione facoltativa e non è in questa consegna. Sulla testnet i moduli sono attivi (1/12: 374 transazioni con authz, 54 con feegrant); non è misurato che un fee grant funzioni insieme a `MsgExec` né che QoreX lo firmi.
> - Nessuna commissione a favore della piattaforma in questa consegna.

## Obiettivo verificabile

Mercoledì 2 dicembre 2026 alle 21:00 UTC il repository pubblico contiene un demone che, su testnet, replica in tempo reale gli swap di tre trader reali dell'AMM nativo di QoreChain, ognuno con una ricevuta sul registro Native nella stessa transazione, una vetrina che mostra classifica, repliche e pulsante Ferma, un video di massimo 3 minuti e i documenti per la giuria.

## Cosa si costruisce

| Pezzo | Cartella | Cosa fa | Fa parte della consegna |
|---|---|---|---|
| Mano | `apps/daemon/src/hand` | Firma e manda swap con firma ibrida e minimo di uscita | Sì |
| Registro | `packages/contracts` | Contratto EVM che scrive la ricevuta Native. È ciò che mette QoreCopy in Cross-VM | Sì |
| Occhio | `apps/daemon/src/watch` | Ascolta la chain e prende gli swap dei tre trader | Sì |
| Cervello | `packages/core/src/policy` | Regole deterministiche: taglia, preventivo, impatto, budget, pausa tra copie | Sì |
| Indice | `apps/daemon/src/index` | Classifica dei trader dalla storia della chain | Sì |
| API | `apps/daemon/src/api` | HTTP su `127.0.0.1:8787` per la vetrina | Sì |
| Vetrina | `apps/web` | Classifica, pagina del trader, flusso repliche, Ferma, laboratorio attacchi | Sì |
| Evidenza | `scripts/evidence.mjs` | Ricontrolla sulla chain ogni affermazione del README | Sì |
| Scaffold | `packages/scaffold` | Output integro di `create-qorechain-dapp`, accreditato | Sì |
| Taglia proporzionale | | | No |
| PnL dei trader | | | No |
| Più pool fuori dai consentiti | | | No |
| Spiegazioni con un modello linguistico | | | Solo se resta tempo, e sempre fuori dal demone |

## Ordine di costruzione

Ogni passo lascia il progetto consegnabile. Il segno ✂ marca dove si taglia se il tempo manca.

| # | Passo | Accettazione (si vede, non si presume) | Ore stimate | Chi |
|---|---|---|---|---|
| 0 | Repo: workspace, `packages/core` con test sulle fixture, `.mcp.json`, scaffold | `pnpm i` e `pnpm test` verdi. Il test legge `fixtures/amm-swaps-2026-11-29.json.gz` e conta 1.466 swap | 1–2 | ppezz |
| 1 | Spike | Esito scritto in `docs/internal/03-spike.md`: livello A o B, swap firmato, ricevuta nello stesso transatto | 3 | ppezz |
| 2 | Mano | Uno swap reale su diana con minimo di uscita letto dal preventivo. Hash salvato | 3–5 | ppezz |
| 3 | Registro | Test Foundry verdi; contratto deployato su diana; una ricevuta scritta da `record()` | 4–6 | ppezz |
| 4 | Swap + ricevuta nello stesso transatto | Un transatto con `MsgSwapExactIn` e `MsgCrossVMCall`: swap riuscito e ricevuta su Native. Variante con il registro che reverta: nessuno swap | 3–5 | ppezz |
| 5 | Cervello | `packages/core`: test su taglia, impatto, budget giornaliero, pausa tra copie, token mancanti | 3–4 | ppezz |
| 6 | Indice | `GET /leaders` restituisce i tre trader con gli stessi numeri della fixture del 29/11 | 3–4 | ppezz |
| 7 | Occhio | Il demone vede uno swap del trader su diana entro 5 secondi | 3–5 | ppezz |
| 8 | Ciclo completo | Le repliche dei tre trader compaiono nel flusso con hash e ricevuta | 3–4 | ppezz |
| 9 | API + Ferma | I cinque endpoint rispondono; Ferma blocca le repliche | 2–3 | ppezz |
| 10 | Vetrina | Le quattro pagine leggono dall'API del demone | 10–14 | Manuel |
| 11 | Design e testi | Sistema visivo, testi in inglese, pagina "How it works" | 8–10 | Shimul |
| 12 | Attacchi ed evidenza | `pnpm evidence` verde; laboratorio con 5 attacchi e il loro esito | 4–5 | ppezz |
| 13 | Documenti pubblici | README, ARCHITECTURE, THREAT_MODEL, AI_USAGE, JUDGES | 4 | ppezz + Shimul |
| 14 | Video | Massimo 3 minuti, girato sull'app che gira | 8 | Manuel |
| 15 | Pagina progetto e consegna | Tutti i punti di `05-consegna.md` spuntati entro le 21:00 UTC | 2 | Shimul |

Totale lato ppezz: 41–58 ore. Se le ore disponibili sono meno, si taglia in quest'ordine: il passo 12 si riduce a `pnpm evidence` e due attacchi; il passo 10 si riduce a classifica e flusso repliche; ✂ il passo 11 si riduce a testi. Non si tagliano mai i passi da 1 a 4 e da 8 a 9.

## Calendario

| Quando | ppezz | Manuel | Shimul |
|---|---|---|---|
| Domenica 29 sera | Passi 0 e 1. Registrazione su build.qorechain.io | Registrazione | Registrazione |
| Lunedì 30 | Passi 2, 3, 4, 5 | Vetrina: scheletro, classifica | Design system, flussi, testi |
| Martedì 1 | Passi 6, 7, 8, 9, deploy | Pagina trader, flusso repliche, Ferma. Sceneggiatura | README, pagina progetto, copertina |
| Mercoledì 2 | Passi 12, 13. Chiusura alle 21:00 UTC | Video | Thread, JUDGES.md, controllo consegna |

**Registrazione.** Ogni membro completa da solo i quattro passi (GitHub, X, QoreX su testnet collegati). Un membro non registrato fa scartare la squadra ai controlli.

## Livello A e livello B

- **Livello A:** la chiave dell'agente è collegata all'account del follower con permesso `amm` e regole di spesa. I limiti li impone la chain.
- **Livello B:** il follower finanzia un account mirror separato con soltanto ciò che è disposto a perdere. Il demone tiene le chiavi di quell'account. Il budget è il limite per costruzione.

Lo spike decide. Il livello B è la strada di ripiego e va dichiarato nel threat model.

## Rischi e cosa fare

| Rischio | Segnale | Risposta |
|---|---|---|
| La chiave collegata non firma lo swap | Spike, passo A | Livello B |
| `MsgCrossVMCall` verso l'EVM non funziona da un account | Spike, passo C | Due transazioni separate e dichiarato; oppure il registro si chiama dalla finestra EVM scoped |
| I tre trader smettono di scambiare | Nessuno swap per 6 ore | Seguire anche il nostro trader di casa; chiedere su Discord |
| Il faucet non basta | Budget esaurito prima di sera | Taglia 0,5 QOR, tetto giornaliero 30 QOR, una copia per trader ogni 60 secondi |
| Il faucet eroga una volta ogni 24 ore per account | | Tre account mirror, uno per trader |
| La vetrina mangia il tempo dei contratti | | Manuel e Shimul non toccano il backend e viceversa |
| Il premio Cross-VM resta da annunciare | Pagina Prizes | Si resta comunque in Cross-VM; la categoria si cambia solo se il form lo consente e il premio è nullo |
