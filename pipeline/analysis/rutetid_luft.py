"""Hvor ofte holder rutetiden, som funksjon av slakk/reisetid? (forslag MED data)"""
import json, sys, statistics as st
L=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")]
pts=[]
for r in L:
    h,m=r["time"].split(":"); dl=int(h)*60+int(m)
    for row in r["rows"]:
        if row.get("n",0)<5 or not row["legs"] or not all(l["data"] for l in row["legs"]): continue
        D=row["arr"]-row["dep"]; s=dl-row["arr"]
        if s<0 or D<=0: continue
        pts.append((s,D,row["on_time"],len(row["legs"])))
print(len(pts),"forslag med data, ankomst før fristen etter rutetiden")
def bucket(name,key,edges):
    print(f"\n{name}")
    for lo,hi in zip(edges,edges[1:]):
        g=[p for p in pts if lo<=key(p)<hi]
        if g: print(f"  [{lo:>5},{hi:>5}) n={len(g):4}  holder snitt {st.mean(x[2] for x in g):.2f}  andel <0.8: {sum(x[2]<0.8 for x in g)/len(g):.2f}")
bucket("slakk (min)",lambda p:p[0],[0,1,2,3,5,8,12,20,40,999])
bucket("slakk/reisetid",lambda p:p[0]/p[1],[0,0.02,0.05,0.1,0.15,0.2,0.3,0.5,99])
for nl in (1,2,3):
    print(f"\n{nl} legg:"); 
    for lo,hi in [(0,0.05),(0.05,0.1),(0.1,0.2),(0.2,99)]:
        g=[p for p in pts if p[3]==nl and lo<=p[0]/p[1]<hi]
        if g: print(f"  s/D [{lo},{hi}) n={len(g):4} holder {st.mean(x[2] for x in g):.2f}")
