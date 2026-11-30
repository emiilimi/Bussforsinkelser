"""I: hvordan skal et forslag UTEN data konkurrere? Maskeringstest.
Hvert forslag med full data later etter tur som om det manglet data; regelen
velger, og valget måles mot de faktiske tallene (on_time) for det valgte."""
import json, sys, statistics as st, math
L=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")]
def dlm(r): h,m=r["time"].split(":"); return int(h)*60+int(m)
def cands(r):
    out=[]
    for row in r["rows"]:
        if row.get("n",0)<5 or not row["legs"] or not all(l["data"] for l in row["legs"]): continue
        out.append(dict(dep=row["dep"],arr=row["arr"],p=row["on_time"],miss=row.get("miss") or 0,D=max(1,row["arr"]-row["dep"]),k=row["key"]))
    return out
# Prior per region utelatt (leave-one-region-out), tabell over slakk i minutter
EDGES=[0,1,3,5,8,12,20,40,10**9]
def fit(trips):
    acc={i:[] for i in range(len(EDGES)-1)}
    for r in trips:
        dl=dlm(r)
        for c in cands(r):
            s=dl-c["arr"]
            if s<0: continue
            for i,(lo,hi) in enumerate(zip(EDGES,EDGES[1:])):
                if lo<=s<hi: acc[i].append(c["p"])
    return [st.mean(v) if v else 0.5 for v in acc.values()]
def prior(tab,s):
    if s<0: return 0.0
    for i,(lo,hi) in enumerate(zip(EDGES,EDGES[1:])):
        if lo<=s<hi: return tab[i]
regions=sorted({r["region"] for r in L})
tabs={g:fit([r for r in L if r["region"]!=g]) for g in regions}
print("prior (alle):",[round(x,2) for x in fit(L)])
def pick(cs,dl,pm):  # pm: p brukt for rangering
    ok=[c for c in cs if pm(c)>=0.6]
    if not ok: return None
    return min(ok,key=lambda c:(max(0,dl-c["dep"])+60*(1-pm(c))+3*c["miss"],-c["dep"]))
RULES={
 "ren (b): rutetid = alltid":  lambda c,m,dl,tab: (1.0 if c["arr"]<=dl else 0.0) if c is m else c["p"],
 "lag (nå): uten data bare om ingen andre": None,
 "prior fra slakk":           lambda c,m,dl,tab: prior(tab,dl-c["arr"]) if c is m else c["p"],
 "prior, maks 0,9":           lambda c,m,dl,tab: min(0.9,prior(tab,dl-c["arr"])) if c is m else c["p"],
 "orakel (sanne tall)":       lambda c,m,dl,tab: c["p"],
}
res={k:[] for k in RULES}
for r in L:
    dl=dlm(r); cs=cands(r); tab=tabs[r["region"]]
    if len(cs)<2: continue
    for m in cs:
        for name,f in RULES.items():
            if f is None:
                others=[c for c in cs if c is not m]
                b=pick(others,dl,lambda c:c["p"])
            else:
                b=pick(cs,dl,lambda c,f=f,m=m:f(c,m,dl,tab))
            if b: res[name].append((b is m, b["p"], dl-b["dep"]))
print(f"\n{'regel':42} {'valg':>5} {'valgte udata':>12} {'faktisk holder':>14} {'under 0,6':>9} {'avreise før frist':>17}")
for name,v in res.items():
    print(f"{name:42} {len(v):5} {sum(x[0] for x in v)/len(v):12.1%} {st.mean(x[1] for x in v):14.3f} {sum(x[1]<0.6 for x in v)/len(v):9.1%} {st.mean(x[2] for x in v):14.1f} min")
# Bare tilfellene der det maskerte forslaget faktisk ble valgt: hvor godt holdt det?
for name in ("ren (b): rutetid = alltid","prior fra slakk","prior, maks 0,9"):
    v=[x for x in res[name] if x[0]]
    print(f"  {name}: når uten-data-forslaget velges holder det faktisk {st.mean(x[1] for x in v):.2f}, under 0,6: {sum(x[1]<0.6 for x in v)/len(v):.0%} (n={len(v)})")
