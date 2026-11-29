# QoreCopy, architettura

## In una frase

Scegli un trader, e ogni suo scambio sui pool nativi viene replicato sui tuoi fondi dentro i limiti che hai deciso. Ogni replica lascia una ricevuta sul registro Native nella stessa transazione.

## I quattro pezzi

```mermaid
flowchart LR
    L[Trader sul pool nativo] -->|amm_swap on chain| O[Occhio]
    O --> C[Cervello]
    C -->|fuori regola: salta| S[Registrato come saltato]
    C -->|in regola| M[Mano]
    M -->|swap + ricevuta, stessa transazione| CH[Chain]
    CH --> N[Registro Native]
    I[Indice] -->|storia della chain| API
    CH -->|eventi| I
    API --> W[Vetrina]
    W -->|Ferma| C
```

Il demone è deterministico. Nessun modello linguistico decide se copiare: lo swap del trader è già l'ordine, le regole sono codice, la chain è l'ultimo controllo.

## Transazioni

**Replica (livello B).** Un conto Cosmos firmato ibrido, due messaggi:

1. `MsgSwapExactIn`: pool, token in uscita, importo fisso, minimo di uscita letto dal preventivo.
2. `MsgCrossVMCall` verso il contratto `QoreCopyJournal` sull'EVM, `async` falso, con calldata di `record(note)`. Il contratto chiama il bridge `0x…0901` che scrive su `qday-receipts`.

Una transazione Cosmos è atomica sui suoi messaggi: se la ricevuta non si scrive, lo swap si annulla.

**Replica (livello A).** Gli stessi due messaggi, firmati dalla chiave collegata dell'agente e trasmessi da un relayer. Da verificare nello spike se la chiave collegata può firmare questi messaggi.

**Ferma.** Il demone spegne la coppia follower-trader, scrive un'ultima ricevuta `qc|stop|<trader>` e, al livello A, revoca la chiave collegata.

## Il contratto

`QoreCopyJournal.sol`, Solidity 0.8.24 o successiva, senza owner e senza upgrade.

```solidity
function record(string calldata note) external returns (bytes memory reply) {
    _checkNote(bytes(note));                       // 1–140 stampabili, niente " né \
    records += 1;
    bytes memory payload = bytes(string.concat('{"record":{"note":"', note, '"}}'));
    (bool ok, bytes memory ret) = BRIDGE.call(
        abi.encodeWithSignature("executeCrossVMCall(uint8,string,bytes)", 1, RECEIPTS, payload));
    if (!ok) revert BridgeCallFailed(ret);         // il lato Native ha rifiutato: tutto annullato
    if (ret.length == 0) revert BridgeNotActive(); // precompilato assente: mai un successo vuoto
    reply = _decodeReply(ret);
    emit Recorded(records, msg.sender, note, reply);
}

function recordAndRevert(string calldata note) external { record(note); revert Undone(); }
```

- `msg.sender` è l'indirizzo `0x` del follower: stessi 20 byte del suo `qor1`, così la vetrina abbina ricevute e copie.
- `recordAndRevert` esiste per la prova: la ricevuta scritta e poi annullata insieme allo swap.
- Il bridge si chiama con `call`, mai `staticcall`: rifiuta le chiamate statiche.
- Modello: `workshop-3/02-cross-vm/evm/src/CrossVmCheckout.sol`, con il test `test_noteCannotInjectJson`.

## La ricevuta

La nota ha al massimo 140 caratteri stampabili. Formato stabile, decifrabile dalla vetrina:

```
qc1|t:<primi 10 del trader>|p:<pool>|a:<tokenIn*>:importo:tokenOut*:importo|h:<primi 8 dell'hash del trader>
```

Esempio: `qc1|t:qor1q8xqrz|p:2|a:QOR:500000:fUSD:268|h:55EF8E91`. Da verificare la lunghezza con i nomi dei token più lunghi.

## Il Cervello

Input: evento `amm_swap` del trader, stato del follower, preventivo fresco. Regole in ordine, la prima che scatta salta la copia:

| # | Regola | Perché | Valore di partenza |
|---|---|---|---|
| 1 | Il trader è nell'elenco e non è fermo | Solo chi hai scelto | config |
| 2 | Il pool è tra i consentiti | Liquidità e token conosciuti | 2, 4, 6, 7 |
| 3 | Passati 60 secondi dall'ultima copia dello stesso trader | Le raffiche non svuotano il budget | 60 s |
| 4 | Lo swap del trader non supera l'1% della riserva del pool | Chi sputa nel piatto non trascina i follower | 1% |
| 5 | Il follower ha il token in entrata | Altrimenti lo swap fallirebbe | saldo |
| 6 | Taglia + commissione sta nel tetto giornaliero | Budget | 30 QOR al giorno |
| 7 | Il preventivo dà un'uscita superiore a zero e impatto inferiore al 2% | La chain taglia al 5%, noi prima | 2% |
| 8 | Minimo di uscita = preventivo meno la tolleranza | Slippage | 1% |

Taglia fissa: 0,5 QOR per copia. La tolerance e la taglia stanno nel file di config, non nel codice.

**Costo del ritardo.** Per ogni copia: `prezzo nostro / prezzo del trader − 1`, in punti base. Mostrato a schermo e nell'evidenza. È una misura onesta di quanto costa copiare.

## L'Indice

All'avvio scarica la storia con `tx_search` (`message.module='amm'`, 100 per pagina) e ricostruisce in memoria la classifica: swap, volume in QOR, acquisti e vendite, ultimo swap, coppie, andate e ritorno. In vivo si aggiorna dagli eventi. Nessun database: al riavvio ricostruisce dalla chain in pochi secondi. Lo script `scripts/amm-leaders.py` è il riferimento dei numeri attesi.

## L'Occhio

WebSocket del nodo consensus, `subscribe` con `tm.event='Tx'`, filtro lato nostro per mittente nell'elenco. Riserva: polling di `tx_search` ogni 10 secondi. Da misurare nello spike la latenza tra il blocco e l'evento ricevuto.

## API del demone

Hono su `127.0.0.1:8787`. `POST` protetto da token in `X-QoreCopy-Token`.

| Endpoint | Cosa restituisce |
|---|---|
| `GET /health` | altezza del blocco, stato dell'Occhio, livello A o B |
| `GET /leaders` | classifica con i numeri dell'Indice |
| `GET /leaders/:address/swaps` | ultimi 50 swap del trader |
| `GET /followers` | follower, budget usato e residuo, stato |
| `POST /followers/:id/stop` · `/start` | Ferma e riavvia |
| `GET /copies` | repliche con hash, ricevuta, costo del ritardo |
| `GET /copies/stream` | eventi in tempo reale (SSE) |
| `GET /lab/runs/:id` | esito di un attacco del laboratorio |

## Vetrina

Next.js 16, lettura dall'API lato server, aggiornamento con SSE.

| Pagina | Contenuto |
|---|---|
| `/` | Stato vivo, classifica dei tre trader, repliche recenti, costo del ritardo medio |
| `/leaders/[address]` | Storico dal vivo, pulsanti Segui e Ferma, budget |
| `/copies` | Flusso delle repliche: trader, pool, importi, hash, ricevuta |
| `/lab` | Gli attacchi e il loro esito, con i link on chain |
| `/how` | Spiegazione statica per la giuria, in inglese |

## Config

`config/testnet.json`: chain id, endpoint, pool consentiti con i decimali dei token, trader, indirizzo del registro e del contratto, regole del Cervello. `config/local.json` per i test con fixture. Nessun `if` sulla rete nel codice.

## Account di testnet

Tutti monouso, tutti da creare con lo script `scripts/accounts.mjs`.

| Account | Uso |
|---|---|
| `house` | Il nostro trader, per la parte recitata del video |
| `follower-1`, `follower-2`, `follower-3` | Un account mirror per ciascun trader seguito |
| `relayer` | Solo livello A: paga le commissioni delle richieste dell'agente |

Faucet: 100 QOR ogni 24 ore per account. Le chiavi stanno in `.env.local` sulla macchina del demone.
