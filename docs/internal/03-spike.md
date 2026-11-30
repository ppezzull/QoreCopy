# Spike, 3 ore

Obiettivo: chiudere i tre punti non provati prima di scrivere il resto. Alla fine di ogni passo si scrive qui l'esito con l'hash della transazione. Se un passo fallisce, si passa al ripiego indicato e si va avanti: lo spike non si allunga oltre le 3 ore.

Materiale di partenza:

```bash
git clone https://github.com/qorechain/build-before-qday.git /tmp/build-before-qday
cd /tmp/build-before-qday/workshop-3/02-cross-vm/evm && pnpm install && pnpm forge-std && forge test
cd ../../../workshop-2/02-pq-agent && npm install && node agent.mjs help
```

## Passo A: la chiave collegata firma uno swap? (45 minuti)

```bash
cd /tmp/build-before-qday/workshop-2/02-pq-agent
node agent.mjs init && node agent.mjs owner-init && node agent.mjs whoami
# faucet per le due address, poi:
node agent.mjs register owner && node agent.mjs register gas
node agent.mjs link 1 3 && node agent.mjs rules
```

1. Rifare il collegamento con il permesso `amm` al posto di `send`, seguendo `docs.qorechain.io/developer-guide/account-abstraction` (regola di spesa con `denom_limits`).
2. Costruire un `MsgSwapExactIn` firmato dalla chiave dell'agente e trasmesso dal wallet del gas.
3. Controllare sulla chain: evento `amm_swap` con mittente uguale all'owner.

| Esito | Cosa significa |
|---|---|
| Lo swap passa | **Livello A.** I limiti li impone la chain |
| La chain rifiuta o il messaggio non esiste | **Livello B.** Scrivere qui l'errore esatto: va nel threat model |

## Passo B: swap con firma ibrida da uno script nostro (45 minuti)

`scripts/spike-swap.mjs`: account derivato da mnemonic di testnet, chiave ML-DSA-87 registrata con prova di possesso, preventivo da `GET /qorechain/amm/v1/quote/exact_in`, poi swap sul pool 2 di 0,5 QOR verso fUSD con minimo di uscita.

```ts
// Costruttore del messaggio come nell'esempio della FAQ del sito; l'import esatto si legge nell'SDK installato.
const swap = msg.amm.swapExactIn({
  sender: account.cosmos, poolId: 2n,
  tokenIn: { denom: "uqor", amount: "500000" },
  denomOut: "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA",
  minOut: minOutFromQuote,
});
```

Superato quando: hash della transazione, evento `amm_swap`, saldo fUSD aumentato. Segnare la commissione pagata: serve per il budget.

## Passo C: ricevuta nello stesso transatto dello swap (60 minuti)

1. Deploy di `QoreCopyJournal.sol` su diana. Finestra non scoped per il deploy, poi finestra scoped con `allowed_targets` sul contratto (modello: `pnpm window:scoped` e `pnpm deploy:testnet` del workshop-3).
2. Chiamare `record()` da solo. Superato quando `GET /cosmwasm/wasm/v1/contract/qor1xjay…/smart/<base64 di {"count":{}}>` aumenta di uno.
3. **Il punto decisivo:** una transazione con `MsgSwapExactIn` più `MsgCrossVMCall` verso `record()`. I documenti dichiarano questa direzione "not yet tested against the live network". Superato quando nello stesso hash ci sono l'evento `amm_swap` e la ricevuta.
4. Variante con `recordAndRevert()`: la transazione fallisce, il saldo non cambia, nessuna ricevuta nuova.

| Esito | Cosa significa |
|---|---|
| Punto 3 riuscito | Architettura come da piano: atomicità dimostrata |
| `MsgCrossVMCall` rifiutato da un conto | Ripiego 1: due transazioni separate, dichiarato. Ripiego 2: chiamare il registro dall'EVM con la finestra scoped, subito dopo lo swap |

## Passo D: l'Occhio vede uno swap (30 minuti)

`scripts/spike-watch.mjs`: WebSocket `wss://rpc-testnet.qore.host/websocket`, `{"method":"subscribe","params":{"query":"tm.event='Tx'"}}`. Con il demone in ascolto, mandare lo swap del passo B e misurare i millisecondi tra il blocco e l'evento ricevuto.

Superato quando: l'evento arriva in meno di 5 secondi e il mittente è letto dall'attributo `sender` di `amm_swap`.

## Esito

Compilare a fine spike.

| Passo | Esito | Hash | Note |
|---|---|---|---|
| A | TODO | | |
| B | TODO | | |
| C | TODO | | |
| D | Passato: l'evento arriva in meno di 5 secondi e il mittente è letto dall'attributo `sender` di `amm_swap` | | WebSocket live (`subscribe` con `tm.event='Tx'`, filtro mittente lato nostro): 10 swap del trader `qor1sad98a2y…` in raffica, mediana 1.657 ms e massimo 1.715 ms dall'ora del blocco (header del blocco letto via RPC `block`, risoluzione al millisecondo), mediana 4 ms e massimo 13 ms dal primo avvistamento del blocco da parte nostra; misurato il 30/11/2026 alle 05:53 UTC. Ripiego `tx_search` provato con un poll diretto: 100 tx AMM in pagina 1 di 1.926 totali, ultimo swap del trader a 0 minuti. Swap nostro del passo B: TODO |

**Livello scelto:** TODO. **Ripiegamenti attivi:** TODO.
