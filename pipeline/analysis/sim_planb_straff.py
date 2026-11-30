import json, sys, statistics as st
L=[json.loads(l) for l in open(sys.argv[1],encoding="utf-8")]
def dlm(r): h,m=r["time"].split(":"); return int(h)*60+int(m)
def hm(m): return f"{int(m)//60:02d}:{int(m)%60:02d}"
def cands(r):
    return [dict(dep=row["dep"],arr=row["arr"],p=row["on_time"],miss=row.get("miss") or 0.0,dur=row["arr"]-row["dep"],k=row["key"],lab=row["label"])
            for row in r["rows"] if row.get("n",0)>=5 and row.get("on_time") is not None]
def pick(cs,dl,R):
    ok=[c for c in cs if c["p"]>=0.6]
    if not ok: return None
    return min(ok,key=lambda c:(max(0,dl-c["dep"])+60*(1-c["p"])+R(c)*c["miss"],-c["dep"]))
def run(name,frac,guard,tripdur=False,show=False):
    ch=[]
    for r in L:
        dl=dlm(r); cs=cands(r)
        if not cs: continue
        T=st.median(c["dur"] for c in cs)
        a=pick(cs,dl,lambda c:3)
        b=pick(cs,dl,lambda c:max(3,frac*(T if tripdur else c["dur"])))
        if guard and a and b and b["p"]<a["p"]: b=a
        if a and b and a is not b: ch.append((r,a,b))
    if not ch: print(f"{name:40} 0"); return
    print(f"{name:40} {len(ch):3} endret | avreise {st.mean(a['dep']-b['dep'] for _,a,b in ch):4.1f} min tidligere (maks {max(a['dep']-b['dep'] for _,a,b in ch)})"
          f" | fremme i tide {st.mean(a['p'] for _,a,_ in ch):.2f}→{st.mean(b['p'] for *_,b in ch):.2f}"
          f" | bytte ryker {st.mean(a['miss'] for _,a,_ in ch):.2f}→{st.mean(b['miss'] for *_,b in ch):.2f}"
          f" | verre i tide: {sum(b['p']<a['p'] for _,a,b in ch)}")
    if show:
        for r,a,b in ch:
            print(f"     {r['id']:15} frist {r['time']}  {hm(a['dep'])} {a['lab'][:22]:22} (i tide {a['p']:.2f}, ryker {a['miss']:.0%})  →  {hm(b['dep'])} {b['lab'][:22]:22} (i tide {b['p']:.2f}, ryker {b['miss']:.0%})")
for f in (0.15,0.20,0.25):
    run(f"{int(f*100)} % av forslagets reisetid",f,False)
    run(f"{int(f*100)} % + vern",f,True,show=(f==0.20))
    run(f"{int(f*100)} % av reisens typiske tid + vern",f,True,tripdur=True)
