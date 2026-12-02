# MCP e tooling di sviluppo

I server MCP sono in `.mcp.json.example` (tracciato): copialo in `.mcp.json` (ignorato da git, contiene il token di `edits`). Claude Code li propone al primo avvio nella cartella. Oltre ai tre sotto c'è `edits`, server locale per montare il video. Versioni e opzioni verificate il 29/11/2026.

## I tre server

| Nome | Pacchetto | Versione | A cosa serve |
|---|---|---|---|
| `next-devtools` | `next-devtools-mcp` | 0.4.2 | Errori, rotte, log e compilazione dell'app Next.js mentre gira |
| `chrome-devtools` | `chrome-devtools-mcp` | 1.14.0 | Aprire, cliccare e fotografare le pagine in un Chrome vero |
| `qorechain` | `@qorechain/mcp` | 0.1.1 | Leggere la chain: blocchi, transazioni, conti, stato della firma ibrida, simulazione |

### `next-devtools`

Da Next.js 16 in poi il server di sviluppo espone `/_next/mcp`. Il connettore lo trova da solo se `pnpm dev` gira. Strumenti: `nextjs_index`, `nextjs_call`, `nextjs_docs`, `browser_eval`. Attraverso `nextjs_call`: `get_errors`, `get_logs`, `get_routes`, `get_compilation_issues`, `compile_route`, `get_project_metadata`, `get_page_metadata`.

```json
{ "command": "npx", "args": ["-y", "next-devtools-mcp@latest"] }
```

Uso tipico: dopo una modifica, `compile_route` sulla rotta toccata invece di un `next build` completo; `get_errors` con la pagina aperta in Chrome.

### `chrome-devtools`

Si aggancia al Chrome di debug lanciato con la CLI di casa `chrome-dev`, porta **9225**. Le porte 9223 e 9224 sono occupate da altre sessioni.

```bash
chrome-dev 9225        # avvia l'istanza colorata
chrome-dev status      # per controllare
```

```json
{ "command": "npx",
  "args": ["-y", "chrome-devtools-mcp@latest", "--browserUrl", "http://127.0.0.1:9225",
           "--no-usage-statistics", "--categoryPerformance", "false", "--redactNetworkHeaders"] }
```

Perché queste opzioni:

- `--browserUrl http://127.0.0.1:9225`: scrivere `127.0.0.1`, non `localhost`. L'MCP `chrome-owa` di casa non si collega proprio per `::1` contro `127.0.0.1`.
- `--no-usage-statistics`: niente statistiche d'uso.
- `--categoryPerformance false`: gli strumenti di performance possono mandare gli URL delle tracce all'API CrUX di Google. Non servono.
- `--redactNetworkHeaders`: gli header sensibili non tornano al modello.

Il pacchetto espone solo strumenti: non serve per il video. Le riprese si fanno con la CLI di casa.

### `qorechain`

Server ufficiale, **sola lettura**: "They never sign or broadcast". Quattordici strumenti: blocchi, transazioni, conti, validatori, stato della firma ibrida, simulazione. Rete di default testnet.

```json
{ "command": "npx", "args": ["-y", "@qorechain/mcp"] }
```

Uso tipico: "does transaction X carry a valid ML-DSA-87 layer?", "what is the latest block on testnet?". Non si usa mai per firmare.

## Tooling sulla macchina

Verificati il 29/11/2026.

| Strumento | Versione | Note |
|---|---|---|
| Node | 26.13.1 | |
| pnpm | 12.18.0 | |
| Foundry (`forge`, `cast`, `anvil`) | 1.7.1 | `forge install --no-git foundry-rs/forge-std` nelle cartelle dei workshop |
| Docker | 29.9.3 | Non serve per QoreCopy. Lo stack locale di Supabase è già in esecuzione |
| Chrome | 158 | CLI `chrome-dev` su `/opt/homebrew/bin` |
| Rust | 1.95 | Non serve, salvo compilare il contratto Native |

**Non serve una catena locale.** La build pubblica del nodo ha keeper stub e il binario completo non è partito sul Mac. La chain è la testnet pubblica.

## Regole d'uso degli MCP

- Gli MCP leggono e navigano. L'unico che firma è il demone, con le chiavi in `.env.local`.
- Nessuna chiave negli input degli strumenti: finirebbe nel transcript.
- Con Chrome si apre solo `localhost` e l'esploratore della testnet.
