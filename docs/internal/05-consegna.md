# Consegna all'hackathon

Tutto quello che segue viene dal sito ufficiale, letto il 29/11/2026. "The rules, prizes and dates are not final": si ricontrolla `build.qorechain.io/rules` e `/prizes` il giorno della consegna.

## Date

| Quando | Cosa |
|---|---|
| Mercoledì 2 dicembre 2026, **23:59 UTC** | Consegna. Nessun pulsante: alla deadline il progetto diventa di sola lettura |
| 3–5 dicembre | Controlli: repo, licenza, README, copertina, video, indirizzi, squadra, iscrizioni, kit rilevati |
| 6–15 dicembre | Giuria e voto People's Choice |
| 16 dicembre | Vincitori, live demo show |

**Chiusura interna: mercoledì 2 dicembre, 21:00 UTC**, tre ore di margine.

## Lista di controllo

- [ ] Ogni membro registrato con GitHub, account X e QoreX su testnet collegati. Squadra di due dal 30/11: ppezz, Manuel Di Paolo (Shimul fuori: toglierlo anche dalla pagina progetto)
- [ ] Progetto creato su build.qorechain.io, categoria **Post-Quantum AI Agents** (decisione di ppezz del 30/11), Paese **Italy**
- [ ] GitHub App "QoreChain Build" installata sul repository da My space
- [ ] Repository pubblica con licenza **MIT** e file di licenza
- [ ] README in inglese
- [ ] Copertina 16:9, almeno 1200×675, JPG, PNG o WebP, massimo 5 MB
- [ ] Video di massimo 3 minuti
- [ ] Almeno un indirizzo `qor1…` di testnet nella pagina progetto (tutti quelli che il progetto usa)
- [ ] `AI_USAGE.md` nel repository e opzione AI-native spuntata
- [ ] Solo kit e feature davvero nel codice spuntati sulla pagina progetto
- [ ] Nessun segreto nella storia del repository

## La rubrica e come la si serve

Unica per tutte le categorie.

| Criterio | Peso | Come QoreCopy lo serve |
|---|---|---|
| Funziona come descritto | 25% | `pnpm evidence` verde, `JUDGES.md` con la verifica in tre minuti, il video sull'app viva |
| Uso della tech QoreChain, verificato in repo e on chain | 25% | Si punta a 6 o più feature verificate: transazioni ibride, chiave con prova di possesso, pool AMM, Cross-VM, finestra EVM, token di test |
| Correttezza e sicurezza post-quantum | 20% | Firma ibrida su ogni transazione, minimo di uscita, atomicità swap-ricevuta, threat model onesto |
| Originalità | 15% | Primo copy trading della festa, nessuno tra 242 progetti; costo del ritardo; tre trader reali |
| Chiarezza, UX, documentazione | 15% | Vetrina di Manuel e Shimul, documenti in inglese |

Categoria **Post-Quantum AI Agents**, letta su `build.qorechain.io/prizes` il 1/12/2026: "Build an autonomous agent with spending and access limits enforced on chain". Requisiti principali: finestra EVM scoped; limiti per transazione, valore, durata e target; regole di spesa dello smart account; messaggi autenticati. Come QoreCopy li serve:

| Requisito | Oggi | Con il livello A |
|---|---|---|
| Limiti di spesa e accesso imposti dalla chain | Solo nel nostro codice | Imposti dalla chain |
| Finestra EVM scoped | Non mostrata, registro non deployato | Limitata al solo contratto del registro |
| Limiti per transazione, valore, durata e target | Nel nostro codice | Regole di spesa e permessi sulla chain |
| Regole di spesa dello smart account | No | Chiave collegata con regole sulla chain |
| Messaggi autenticati | Accesso con QoreX verificato dal demone e grant firmato dall'utente (`docs/WALLET_USERS.md`) | Lo stesso |

Il passo A dello spike decide se il livello A esiste. Finché nessuna riga è misurata sulla chain, resta dichiarata e non verificata. `QoreCopyJournal` verso `qday-receipts` resta nel progetto: un contratto EVM che chiama in modo atomico un contratto Native approvato.

## Documenti pubblici, in inglese

| File | Contenuto minimo |
|---|---|
| `README.md` | Il problema, la frase, lo screenshot, come provarlo in tre minuti, l'architettura in un disegno, i kit usati con la versione, i crediti ai workshop e allo scaffold, i limiti dichiarati |
| `ARCHITECTURE.md` | I quattro pezzi, le due transazioni, il diagramma, il config, livello A o B e perché |
| `THREAT_MODEL.md` | Attaccanti, asset, le cinque prove di `04-test.md`, cosa protegge la chain, cosa protegge il nostro codice, cosa non è protetto |
| `AI_USAGE.md` | Flusso di lavoro con gli agenti, cosa hanno generato, cosa ha deciso e verificato l'umano, gli errori che hanno fatto |
| `JUDGES.md` | Sito, account, hash delle transazioni, comandi per ricontrollare, come lanciare gli attacchi |

**Crediti obbligatori.** Il codice di `qorechain/build-before-qday` (workshop 2 e 3) e lo scaffold `create-qorechain-dapp@0.14.0` vanno citati nel README, con la cartella in cui si trovano.

## Pagina progetto

Testi pronti da incollare, indirizzi, kit e feature: `docs/internal/09-pagina-progetto.md`. Categoria Post-Quantum AI Agents, Paese Italy.

## Video, massimo 3 minuti

| Minuto | Si vede |
|---|---|
| 0:00–0:20 | Il problema in una frase: seguire un trader a mano è lento e senza limiti |
| 0:20–0:45 | La classifica dei tre trader reali, con i numeri letti dalla chain |
| 0:45–1:20 | `house` fa uno swap. La replica arriva con il suo hash e la sua ricevuta |
| 1:20–2:00 | Il laboratorio: swap enorme, memo ostile, raffica, budget, Ferma |
| 2:00–2:30 | L'architettura in un disegno: due messaggi, una transazione, una ricevuta |
| 2:30–3:00 | Il flusso delle repliche reali accumulate, con il costo del ritardo |

Le riprese vanno fatte sull'app che gira. I tre trader sono bot e non si dirigono: la parte reale è il flusso accumulato, non una replica aspettata in diretta.

## Premi in gioco

| Premio | Valore | Com'è deciso |
|---|---|---|
| Post-Quantum AI Agents | 1.500 e 750 USD | Giuria, i due migliori della categoria |
| Cross-VM | Da annunciare il 1/12 | Giuria, i migliori della categoria (9 progetti al 29/11) |
| Top-Quality | 7 × 250 USD | Almeno 70/100, nessun altro premio |
| Regional Europa | 200 USD | Miglior progetto europeo senza altri premi |
| People's Choice | 500 / 300 / 200 USD | Voto della community con QoreX su mainnet, 6–15 dicembre |
| Best AI-Native | 500 USD | Il più forte uso documentato dell'AI (175 progetti concorrono) |

Vietata la manipolazione del voto. People's Choice si cerca con un video e un post onesti, non con account multipli.

## Dopo la consegna

- 3–5 dicembre: controllare la pagina progetto ogni giorno per richieste della giuria (48 ore per rispondere).
- Aggiornare la nota dell'evento nel vault: `28-hackathons/2026/qorechain-build-before-q-day`.
