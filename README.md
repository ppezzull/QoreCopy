# QoreCopy

Copy trading sull'AMM nativo di QoreChain. Progetto per l'hackathon **Build Before Q-Day** (consegna 2 dicembre 2026, 23:59 UTC).

Scegli un trader, e ogni suo scambio sui pool nativi viene replicato sui tuoi fondi dentro i limiti che hai deciso. Ogni replica lascia una ricevuta sul registro Native nella stessa transazione.

**Stato:** pianificazione. Il codice arriva con l'ordine di costruzione in `docs/internal/01-piano.md`. Questo README sarà sostituito da quello pubblico in inglese.

## Documenti

| File | Per chi | Cosa |
|---|---|---|
| `CLAUDE.md` | La sessione che implementa | Regole, struttura, ordine di lettura |
| `docs/internal/01-piano.md` | Squadra | Obiettivo, passi con accettazione, calendario, rischi |
| `docs/internal/02-architettura.md` | Squadra | I quattro pezzi, le transazioni, il contratto, la API |
| `docs/internal/03-spike.md` | ppezz | Le tre ore che decidono livello A o B |
| `docs/internal/04-test.md` | Squadra | Test locali, evidenza sulla testnet, laboratorio attacchi |
| `docs/internal/05-consegna.md` | Squadra | Lista di controllo, rubrica, documenti pubblici, video |
| `docs/internal/06-mcp-tooling.md` | Squadra | I tre server MCP e il tooling |
| `docs/internal/07-riferimenti.md` | Tutti | Endpoint, indirizzi, pool, trader, regole della chain |

## Dati

- `fixtures/amm-swaps-2026-11-29.json.gz`: 1.500 transazioni AMM della testnet, scaricate il 29/11/2026.
- `fixtures/amm-leaders-2026-11-29.json`: la classifica calcolata da quei dati.
- `scripts/amm-fetch.py`, `scripts/amm-leaders.py`: riscaricano e ricalcolano.

## Licenza

MIT, come richiesto dalla consegna.
