#!/usr/bin/env python3
"""Scarica tutte le transazioni AMM della testnet QoreChain (CometBFT tx_search) in un file JSON.
Uso: python3 amm-fetch.py out.json      (poi: amm-leaders.py per la classifica)
Query: message.module='amm'. Il 29/11/2026 ha restituito 1.500 transazioni in 15 pagine da 100."""
import json, sys, urllib.request, concurrent.futures as cf
RPC = "https://rpc-testnet.qore.host"
def page(p):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tx_search", "params": {
        "query": "message.module='amm'", "page": str(p), "per_page": "100", "order_by": "asc"}}).encode()
    req = urllib.request.Request(RPC, data=body, headers={"content-type": "application/json", "User-Agent": "Mozilla/5.0"})
    return p, json.load(urllib.request.urlopen(req, timeout=120))
def main(out):
    _, first = page(1)
    total = int(first["result"]["total_count"]); pages = min((total + 99) // 100, 100)
    txs = list(first["result"]["txs"])
    with cf.ThreadPoolExecutor(6) as ex:
        for _, d in ex.map(page, range(2, pages + 1)):
            txs += d["result"]["txs"]
    json.dump(txs, open(out, "w"))
    print("txs:", len(txs), "di", total, "->", out)
if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else "txs.json")
