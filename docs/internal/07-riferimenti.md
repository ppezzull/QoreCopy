# Riferimenti letti sulla fonte

Tutto ciò che segue è stato letto il 29/11/2026 sui documenti ufficiali o direttamente dalla testnet. Ciò che non è stato verificato è marcato.

## Endpoint della testnet

| Cosa | Indirizzo |
|---|---|
| Chain | `qorechain-diana`, EVM chain id 9800 |
| RPC consensus | `https://rpc-testnet.qore.host` (WebSocket `/websocket`) |
| REST | `https://api-testnet.qore.host` |
| EVM JSON-RPC | `https://evm-testnet.qore.host` |
| EVM WebSocket | `wss://evm-ws-testnet.qore.host` |
| Secondo nodo, stesso operatore | stessi nomi con `-testnet-2` |
| Faucet | `https://dashboard.qorechain.io/faucet`, 100 QOR ogni 24 ore per account, più fUSD, fETH, fBTC |
| Sito della festa | `https://build.qorechain.io` |

Le richieste REST e RPC accettano `Access-Control-Allow-Origin: *` dal 28 novembre.

## AMM nativo

Parametri letti: commissione 30 punti base, quota protocollo 10, impatto massimo per swap 5% (500 punti base), costo di creazione pool 100 QOR.

| Pool | Coppia | Indirizzo del token |
|---|---|---|
| 1 | fETH / QOR | `erc20:0x02292293c13880a26242690eb70a0e42B8E91c28` |
| 2 | fUSD / QOR | `erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA` |
| 3 | fETH / fUSD | |
| 4 | fBTC / QOR | `erc20:0x4604e7E45b2ecdbfbDc157103f5B2b62cb16451A` |
| 5 | fBTC / fUSD | |
| 6 | QWAKK / QOR | `erc20:0xa5b3c3Fb92E2E89555F9909b9004C65F3542eE23` |
| 7 | Quantum Cat / QOR | `erc20:0x36a4D630898e22dedD8eF5978FC8C527D1698456` |

Decimali: QOR 6, fUSD 6, fETH 18, fBTC 8. QWAKK e Quantum Cat: da leggere dal contratto.

| Lettura | Percorso |
|---|---|
| Pool | `GET /qorechain/amm/v1/pools`, `/pools/{id}` |
| Preventivo | `GET /qorechain/amm/v1/quote/exact_in?pool_id=&denom_in=&amount_in=` restituisce `amount_out`, `fee`, `impact_bps` |
| Parametri | `GET /qorechain/amm/v1/params` |

Evento `amm_swap`: `pool_id`, `sender`, `denom_in`, `denom_out`, `amount_in`, `amount_out`, `fee_bps`, `protocol_fee`, `protocol_fee_bps`, `msg_index`. Altri eventi: `amm_liquidity_added`, `amm_liquidity_removed`, `amm_pool_created`.

Ricerca delle transazioni: `tx_search` sull'RPC consensus con `query: "message.module='amm'"`, virgolette singole, al massimo 100 per pagina e 15 pagine. Il 29/11: 1.500 transazioni, 1.466 swap, 94 indirizzi.

Sottoscrizione in tempo reale: `{"method":"subscribe","params":{"query":"tm.event='Tx'"}}`.

Messaggio di swap nell'SDK, dall'esempio nella FAQ: `msg.amm.swapExactIn({ sender, poolId, tokenIn: { denom, amount }, denomOut, minOut })`.

## I tre trader da seguire

| Indirizzo | Swap | Per giorno | Volume in QOR | Ultimo swap al 29/11 |
|---|---|---|---|---|
| `qor1q8xqrzhty03vh3nwspt9g0m42s942mnd8wx48k` | 368 in 9 giorni | 41 | circa 1,06 milioni | 321 minuti prima della lettura |
| `qor155tcurt9e5hz03524m0tn2z4z2uh7wvtctf5rt` | 275 in 3,7 giorni | 74 | circa 1,02 milioni | 118 minuti |
| `qor1sad98a2ype72mpfcgqzkpwf0r5wyctjvcgnaft` | 204 | 16 | circa 2,76 milioni | 424 minuti |

Sono bot: raffiche con circa 18 secondi tra uno swap e il successivo, taglia mediana tra 95 e 520 QOR. Identità non nota.

## Cross-VM

| Cosa | Valore |
|---|---|
| Bridge EVM → Native | `0x0000000000000000000000000000000000000901`, `executeCrossVMCall(uint8 targetVM, string targetContract, bytes payload)`, `targetVM` 1 per Native |
| Ricevute Native | `qor1xjayq5ev55tkzpml9klxwyshr7gdrha0nurha9jhm0f0gdckksgs3gltw8`, code id 865, senza admin, chiamabile da chiunque |
| Messaggi del registro | `{"record":{"note":"…"}}`, `{"fail":{}}`; interrogazioni `{"count":{}}`, `{"receipt":{"id":N}}`, `{"latest":{"limit":N}}` |
| Nota | Da 1 a 140 caratteri stampabili, senza `"` né `\` |
| Allowlist | `GET /qorechain/crossvm/v1/params`, campo `bridge_allowed_targets`: 5 contratti CosmWasm più il programma di sistema SVM |
| `MsgCrossVMCall` | `/qorechain.crossvm.v1.MsgCrossVMCall`: `sender`, `target_vm` (`evm`, `cosmwasm`, `svm`), `target_contract`, `payload`, `async` (falso di default: sincrono, un fallimento annulla la transazione) |

Nel client SDK: `createCrossVMClient(tx).call({ targetVm: "evm", targetContract, evm: { abi, functionName, args } })`.

**Non verificato nei documenti:** "Native account to EVM contract. Not yet tested against the live network". È il passo C dello spike.

## Precompilati attivi in testnet

| Indirizzo | Cosa |
|---|---|
| `0x…0901` | Bridge cross-VM |
| `0x…0a01` | `pqcVerify(bytes pubkey, bytes signature, bytes message)` |
| `0x…0a02` | `pqcKeyStatus(address)` restituisce `registered, algorithmId, pubkey, possessionProven` |
| `0x…0c01` | Parametri PRISM |

Su mainnet nessuno. Un indirizzo di precompilato inattivo risponde con successo e dati vuoti: trattare il vuoto come errore. Negli indirizzi in Solidity tutto minuscolo.

## Finestra EVM

Si apre con messaggio firmato ibrido. Campi: blocchi da 1 a 17.280, transazioni da 1 a 1.000, tetto di valore, `native_only`, `allowed_targets` (fino a 16 indirizzi, rifiuta la creazione di contratti). Il deploy richiede una finestra non scoped. Dall'apertura avanza il nonce: le transazioni vanno firmate dopo.

## Chiavi collegate

Permessi: `all`, `send`, `delegate`, `withdraw`, `vote`, `evm`, `wasm`, `svm`, `amm`, `ibc`, `deploy`. Una chiave con soli permessi senza valore non ha bisogno di regola. Scadenza massima 30 giorni. Massimo 10 chiavi e 5 regole per conto. Due messaggi documentati per agire: `MsgExecuteCosmos` (bonifico) e `MsgExecuteEVM`. Regole di spesa: `daily_limit`, `per_tx_limit`, `allowed_denoms`, `denom_limits`, `allowed_evm_calls`.

**Non documentato:** come una chiave collegata esercita `amm` o gli altri permessi senza valore.

Gestione delle chiavi, chiavi collegate, regole e finestre: QoreX le rifiuta a un sito. Si fanno dalla UI del wallet o con un account nostro via SDK.

## Codice ufficiale di partenza

| Dove | Cosa |
|---|---|
| `workshop-2/01-qday-vault` | Vault con `pqcVerify`, test con `MockPqc`, script `window.ts` |
| `workshop-2/02-pq-agent` | `agent.mjs`: `init`, `owner-init`, `register`, `link`, `rules`, `pay`, `revoke` |
| `workshop-2/03-mcp` | Server MCP |
| `workshop-3/02-cross-vm` | `CrossVmCheckout.sol`, test con `FakeBridge`, `scripts/window.ts`, `scripts/xvm.ts`, comando `pnpm forge-std`, `pnpm window:scoped`, `pnpm deploy:testnet`, `pnpm xvm checkout` |
| `create-qorechain-dapp` 0.14.0 | `npx create-qorechain-dapp <nome> --template fullstack-web --network testnet --package-manager pnpm --yes` |

## Kit e versioni

`@qorechain/sdk` 0.14.0 · `@qorechain/evm` 0.14.0 · `@qorechain/pqc` 0.2.3 · `@qorechain/qoresign` 0.2.0 · `@qorechain/mcp` 0.1.1 · `@qorechain/wallet-adapter` 0.6.0 · `@qorechain/qorex-types` 0.1.0 · `@qorechain/qorex-rainbowkit` 0.1.0 · `create-qorechain-dapp` 0.14.0.

Firma ML-DSA-87 in JavaScript con `@qorechain/pqc`: circa 9 ms per firma e 2 ms per verifica su un Apple M5 (10 misure).

## Misure

- Blocco di circa 1,3 secondi in testnet.
- Commissione vista su una transazione AMM: 47.259 uqor (circa 0,047 QOR).
- Massimo 16.384 byte di input per i precompilati con stato.

## Documenti

- Documentazione: `https://docs.qorechain.io` (ogni pagina si legge in markdown aggiungendo `.md`)
- Regole: `https://build.qorechain.io/rules` · Premi: `/prizes` · FAQ: `/faq`
- Repository: `https://github.com/qorechain/build-before-qday`
- Analisi complete nel vault: `28-hackathons/2026/qorechain-build-before-q-day/` (`qorechain-ricerca.md`, `qorechain-proposte.md`, `qorechain-locale.md`)
