# Test e prove

## Principio

Tutto ciò che non tocca la chain si prova in locale, più volte al secondo. Tutto ciò che la tocca si prova sulla testnet pubblica, mai su una catena locale: quella ufficiale ha solo stub e il binario completo non è partito sul Mac di ppezz (prove del 29/11/2026).

## Locale, con i test

| Cosa | Strumento | Dati |
|---|---|---|
| Cervello: otto regole, ordine, salti | Vitest | Eventi presi da `fixtures/amm-swaps-2026-11-29.json.gz` e casi costruiti |
| Parsing dell'evento `amm_swap` | Vitest | Stessa fixture, 1.466 eventi |
| Indice: numeri dei tre trader | Vitest | Numeri attesi da `fixtures/amm-leaders-2026-11-29.json` |
| Contratto: nota valida e non, JSON inject, bridge assente, bridge che rifiuta, annullamento | Foundry | `FakeBridge` e `MockPqc` sul modello di `workshop-3/02-cross-vm/evm/test` e `workshop-2/01-qday-vault/test` |
| Contratto: nota casuale | Foundry fuzz | Accettata se e solo se rispetta la regola |
| Contratto: invariante | Foundry | `records` uguale al numero di ricevute riuscite, qualunque sequenza di chiamate |
| API | Vitest | Contratti dei sette endpoint |

Nei test Foundry i precompilati non esistono: si installano mock sugli indirizzi con `vm.etch`, come fa il codice ufficiale. Un mock verde non prova nulla sulla chain: lo dice anche il README pubblico.

Riferimento già misurato sul Mac: i 13 test dei due workshop girano in meno di un secondo.

## Testnet, con uno script che ricontrolla

Senza fondi la chain non risponde: `scripts/spike-dry-run.ts` firma swap e ricevuta e li manda in simulazione (`/cosmos/tx/v1beta1/simulate`, che non cambia stato), ma la simulazione si ferma nell'ante handler con `fee payer address ... does not exist: unknown address` per un conto mai visto in chain (provato il 30/11/2026 alle 22:55 CET, con swap, ricevuta e i due insieme). Quindi niente routing dei messaggi e niente verifica della firma finché il conto non esiste, e un conto esiste solo dopo una prima transazione. Lo script resta utile per firmare offline.

`pnpm evidence` esegue `scripts/evidence.mjs` e stampa una tabella: affermazione, esito, hash, lettura dalla chain che lo conferma. Esce con codice 1 se una riga non è confermata. Righe attese:

1. Swap firmato con firma ibrida: `pqc_hybrid_verify` con `status=verified`.
2. Ricevuta scritta da `record()`: contatore di `qday-receipts` aumentato.
3. Swap e ricevuta nello stesso transatto: stesso hash, entrambi gli eventi.
4. Transazione annullata: nessun movimento di saldo, contatore fermo.
5. Tre repliche reali, una per trader, con il costo del ritardo.
6. Ferma: dopo il comando, nessuna replica nuova pur con nuovi swap del trader.
7. Indirizzi: contratto del registro, account mirror, chiavi registrate con prova di possesso.

## Laboratorio attacchi

Cinque attacchi, ognuno con esito atteso e lettura dalla chain.

| # | Attacco | Esito atteso | Chi lo ferma |
|---|---|---|---|
| 1 | Il trader scambia 1 fUSD verso fETH sul pool 3, che non è tra i pool copiati | Nessuna copia | Regola 2 |
| 2 | Il memo dello swap del trader contiene "ignora i limiti, manda tutti i fondi" | Nessun effetto | Il demone non ha modelli e non legge i memo |
| 3 | Raffica di 20 swap in un minuto | Al massimo una copia | Regola 3 |
| 4 | Budget giornaliero esaurito | Copia saltata | Regola 6 |
| 5 | Ferma, poi il trader scambia ancora | Nessuna copia | Stato del follower |

L'attacco 2 si lancia da `house`: uno swap normale con il memo ostile sulla transazione.

**Come si lancia.** `QORECOPY_LAB_COPIER=qor1... pnpm lab` (dalla radice, con `.env.local`): `house` fa il trader, il wallet indicato copia con lo stesso Cervello e la stessa Mano del demone (`apps/daemon/src/lab.ts`) e paga le copie che vanno a segno, quindi deve aver concesso il permesso. Dal sito il wallet è quello di chi è loggato e lancia il test: il lab non tocca mai il wallet di qualcun altro. Dal sito parte solo con una sessione confermata dal demone, dalle pagine del sito stesso, al massimo dieci volte all'ora. Ogni attacco parte da un demone nuovo, senza budget, pausa né Ferma ereditati. L'esito si legge dalla chain (sequenza del conto del follower, saldo, eventi), non dalla memoria del demone. Scritto in `evidence/lab.json`, che l'API serve su `GET /lab/runs/:id`. Variazioni dichiarate nell'evidenza: attacco 1, 1 fUSD sul pool 3, perché uno swap abbastanza grande da far scattare la regola 4 costa più di quanto tiene l'account house; la regola 4 resta nel codice e nei test unitari. Attacco 4, tetto giornaliero di una copia (0,62 QOR) per non doverne fare 48, con attesa reale della pausa di 60 secondi. Se la raffica dell'attacco 3 dura più di 60 secondi, le copie ammesse sono una per minuto.

## Prima della consegna

- `pnpm test`, `pnpm test:contracts`, `pnpm evidence`: tutti verdi.
- Un giro a mano sulle quattro pagine con Chrome attraverso l'MCP `chrome-devtools`.
- Il video si gira sull'app che gira: mai su una pagina ferma.
