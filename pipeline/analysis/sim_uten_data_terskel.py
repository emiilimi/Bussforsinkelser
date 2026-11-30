import json, sys, statistics as st
exec(open(sys.argv[2],encoding="utf-8").read().split("RULES={")[0])
def run(name, frac, slackmin=12, minmin=0):
    v=[]; ex=[]
    for r in L:
        dl=dlm(r); cs=cands(r)
        if len(cs)<2: continue
        T=st.median(c["D"] for c in cs)
        for m in cs:
            others=[c for c in cs if c is not m]
            base=pick(others,dl,lambda c:c["p"])
            b=base
            if base and dl-m["arr"]>=slackmin and m["dep"]-base["dep"]>=max(minmin,frac*T): b=m
            if b: v.append((b is m,b["p"],(b["dep"]-base["dep"]) if base else 0, base["p"] if base else None))
            if b is m: ex.append((r["id"],T,m["dep"]-base["dep"],base["p"],m["p"]))
    sel=[x for x in v if x[0]]
    worse=sum(1 for x in sel if x[1]<x[3])
    print(f"{name:36} valgt {len(sel):3} ({len(sel)/len(v):4.1%}) | totalt holder {st.mean(x[1] for x in v):.3f} | når valgt: holder {st.mean(x[1] for x in sel):.2f} (mot {st.mean(x[3] for x in sel):.2f} for alternativet), under 0,6 {sum(x[1]<0.6 for x in sel)/len(sel):3.0%}, oftere for sent {worse/len(sel):3.0%}, senere avreise snitt {st.mean(x[2] for x in sel):4.1f} / median {st.median(x[2] for x in sel):.0f} min")
    return ex
for f in (0.0,0.05,0.10,0.20):
    run(f"≥12 min luft, ≥{int(f*100)} % senere",f)
run("≥12 min luft, ≥max(5 min,10 %)",0.10,minmin=5)
run("≥15 min luft, ≥10 % senere",0.10,slackmin=15)
run("≥20 min luft, ≥10 % senere",0.10,slackmin=20)
Ts=[st.median(c["D"] for c in cands(r)) for r in L if len(cands(r))>=2]
print("typisk reisetid: median",st.median(Ts),"p10",sorted(Ts)[len(Ts)//10],"p90",sorted(Ts)[9*len(Ts)//10])
