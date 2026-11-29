# Classifica dei trader sui pool AMM nativi della testnet QoreChain.
# Input: il file prodotto da amm-fetch.py (passato come primo argomento, default ../fixtures/amm-swaps-2026-11-29.json.gz).
# Uso: gunzip -c ../fixtures/amm-swaps-2026-11-29.json.gz > txs.json && python3 amm-leaders.py txs.json
#       (scrive leaders.json accanto e stampa la classifica). Base per la classifica di Mirror.
import json, collections, re, glob, os, html, sys
import gzip
_arg = sys.argv[1] if len(sys.argv) > 1 else None
txs = json.load(gzip.open(_arg, 'rt') if _arg and _arg.endswith('.gz') else open(_arg or 'txs.json'))
KNOWN = {"uqor": 1e6, "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA": 1e6,
         "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28": 1e18, "erc20:0x4604e7E45b2ecdbfbDc157103f5B2b62cb16451A": 1e8}
NM = {"uqor": "QOR", "erc20:0x97143B771D34ddb9130b807b135Ae675A5a963CA": "fUSD",
      "erc20:0x02292293c13880a26242690eb70a0e42B8E91c28": "fETH", "erc20:0x4604e7E45b2ecdbfbDc157103f5B2b62cb16451A": "fBTC"}
NOW = 10972910
dec = lambda d: KNOWN.get(d, 1e18)
nm = lambda d: NM.get(d, "T:" + d[-6:])
S = collections.defaultdict(lambda: dict(swaps=[], liq=0, created=0))
for x in txs:
    for e in x["tx_result"].get("events", []):
        a = {k["key"]: k["value"] for k in e["attributes"]}
        if e["type"] == "amm_swap":
            S[a["sender"]]["swaps"].append((int(x["height"]), a["pool_id"], nm(a["denom_in"]), nm(a["denom_out"]),
                                            int(a["amount_in"]) / dec(a["denom_in"]), int(a["amount_out"]) / dec(a["denom_out"]), x["hash"]))
        elif e["type"] == "amm_liquidity_added": S[a["sender"]]["liq"] += 1
        elif e["type"] == "amm_pool_created": S[a["sender"]]["created"] += 1
# prezzo mediano in QOR di ogni token, letto dagli swap stessi (per pool)
px = collections.defaultdict(list)
for s in S.values():
    for _, p, ti, to, ai, ao, _ in s["swaps"]:
        if ti == "QOR" and ao > 0: px[(p, to)].append(ai / ao)
        elif to == "QOR" and ai > 0: px[(p, ti)].append(ai / ao)
med = {k: sorted(v)[len(v) // 2] for k, v in px.items()}
qor = lambda t, p, amt: amt if t == "QOR" else amt * med.get((p, t), 0)
rows = []
for a, s in S.items():
    sw = s["swaps"]
    if not sw: continue
    vol = sum(qor(t, p, x) + qor(u, p, y) for _, p, t, u, x, y, _ in sw)
    rt = sum(1 for i, z in enumerate(sw) for w in sw[i + 1:i + 6] if w[1] == z[1] and w[2] == z[3] and w[3] == z[2])
    days = max((NOW - sw[0][0]) * 1.3 / 86400, 0.1)
    rows.append(dict(addr=a, n=len(sw), volQOR=round(vol), inQOR=sum(z[2] == "QOR" for z in sw), roundtrips=rt, liq=s["liq"], createdPools=s["created"],
                     pools=dict(collections.Counter(z[1] for z in sw).most_common()), pairs=dict(collections.Counter(z[2] + ">" + z[3] for z in sw).most_common(4)),
                     lastSwapMinAgo=round((NOW - sw[-1][0]) * 1.3 / 60), spanDays=round(days, 1), swapsPerDay=round(len(sw) / days, 1),
                     lastTx=sw[-1][6]))
rows.sort(key=lambda r: -r["n"])
json.dump(rows, open('leaders.json', 'w'), indent=1)
for r in rows[:12]:
    print(f"{r['addr']} swaps={r['n']} volQOR={r['volQOR']:,} compraQOR={r['inQOR']} vendeQOR={r['n']-r['inQOR']} andataRitorno={r['roundtrips']} lp={r['liq']} poolCreati={r['createdPools']}")
    print(f"   pools={r['pools']} coppie={r['pairs']} | ultimo swap {r['lastSwapMinAgo']} min fa | finestra {r['spanDays']} g | {r['swapsPerDay']} swap/g")
# identità: indirizzo o ultimo hash citati nelle pagine progetto o nel feed
strip = lambda s: html.unescape(re.sub(r"\s+", " ", re.sub(r"(?s)<[^>]+>", " ", s)))
txt = {os.path.basename(f)[:-5]: strip(open(f).read()) for f in glob.glob('/tmp/qore-research/p/*.html')}
feed = strip(open('/tmp/qore-research/site/feed.html').read()) if os.path.exists('/tmp/qore-research/site/feed.html') else ""
print("\nidentità:")
for r in rows[:16]:
    hits = [k for k, t in txt.items() if re.search(re.escape(r["addr"]), t, re.I)]
    print(" ", r["addr"][:16], "pagina progetto:", hits[:3] or "-", "| ultimo tx nel feed:", r["lastTx"].lower() in feed.lower())
