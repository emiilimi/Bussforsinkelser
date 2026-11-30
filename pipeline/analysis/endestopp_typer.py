"""Steg 2 av endestopp-analysen: del turene etter Enturs linjetype og skriv
tabellene i docs/endestopp-slakk.md.

Forutsetter i arbeidsmappa:
  endslack_k.parquet   fra pipeline/analysis/endestopp_slakk.py
  entur_lines.parquet  Enturs linjeregister. Lages slik (én spørring):
      curl -s -X POST https://api.entur.io/journey-planner/v3/graphql \
        -H "Content-Type: application/json" -H "ET-Client-Name: emiliemoldestad-sentur" \
        -d '{"query":"{ lines { id publicCode name transportMode transportSubmode authority { name } } }"}' \
        -o entur_lines.json
    og deretter json → parquet (kolonner id, code, name, mode, sub, auth).

Hvorfor Enturs register og ikke vår vehicle_mode: SIRI-dataene merker Oslo-
trikken, Bybanen, T-banen, mange tog og 41 båt-/fergelinjer som «bus», og
«flybuss» kan ikke utledes av at endestoppet er en flyplass (Skyss 23 og
Ruter 4xx er vanlige ruter). Entur skiller airportLinkBus / expressBus /
nationalCoach / localBus.
"""
import duckdb,sys
c=duckdb.connect()
c.sql("""CREATE VIEW k AS SELECT k.*, el.code, el.name ename, el.auth, el.sub,
  CASE el.sub WHEN 'airportLinkBus' THEN 'flybuss' WHEN 'expressBus' THEN 'ekspressbuss'
       WHEN 'nationalCoach' THEN 'langdistanse' WHEN 'internationalCoach' THEN 'langdistanse' ELSE 'vanlig buss' END kat
 FROM 'endslack_k.parquet' k JOIN 'entur_lines.parquet' el ON el.id=k.line_ref
 WHERE k.not_ring AND abs(k.d_last)<120 AND el.mode IN ('bus','coach')""")
def nf(x,d=1):
    return "–" if x is None else (f"{x:.{d}f}".replace(".",","))
def pct(x,d=1): return "–" if x is None else nf(100*x,d)+" %"
out=[]
def P(s=""): out.append(s)
B="CASE WHEN dur<40 THEN 'under 40 min' WHEN dur<60 THEN '40–60' WHEN dur<90 THEN '60–90' WHEN dur<150 THEN '90–150' ELSE '150+' END"
O="CASE WHEN dur<40 THEN 1 WHEN dur<60 THEN 2 WHEN dur<90 THEN 3 WHEN dur<150 THEN 4 ELSE 5 END"
tot=c.sql("SELECT count(*), count(DISTINCT line_ref) FROM k").fetchone()
P(f"TOTAL|{tot[0]}|{tot[1]}")
P("### Vanlige busser etter planlagt lengde\n")
P("| Planlagt tid | Turer | Linjer | Median forsinkelse | P95 | Før rutetid | > 5 min | **> 12 min** | > max(12 min, 10 %) | Hentet inn ≥ 5 min på siste ledd |")
P("|---|---|---|---|---|---|---|---|---|---|")
for r in c.sql(f"""SELECT {B}, count(*), count(DISTINCT line_ref), median(d_last), quantile_cont(d_last,0.95), avg((d_last<=0)::INT), avg((d_last>5)::INT),
  avg((d_last>12)::INT), avg((d_last>greatest(12,0.1*dur))::INT), avg((d_pen-d_last>=5)::INT) FILTER (WHERE d_pen IS NOT NULL AND abs(d_pen)<120)
  FROM k WHERE kat='vanlig buss' GROUP BY 1,{O} ORDER BY {O}""").fetchall():
    P(f"| {r[0]} | {r[1]:,} | {r[2]:,} | {nf(r[3])} | {nf(r[4])} | {pct(r[5],0)} | {pct(r[6],0)} | **{pct(r[7])}** | {pct(r[8])} | {pct(r[9],0)} |".replace(",", " ",0))
P("\n### Flybuss, ekspressbuss og langdistanse mot vanlige busser av samme lengde\n")
P("| Planlagt tid | Type | Turer | Linjer | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt (median) | Hentet inn på siste ledd (median) |")
P("|---|---|---|---|---|---|---|---|---|---|")
B2="CASE WHEN dur<40 THEN 'under 40 min' WHEN dur<90 THEN '40–90' ELSE '90+' END"
O2="CASE WHEN dur<40 THEN 1 WHEN dur<90 THEN 2 ELSE 3 END"
for r in c.sql(f"""SELECT {B2}, kat, count(*), count(DISTINCT line_ref), median(d_last), quantile_cont(d_last,0.95), avg((d_last<=0)::INT), avg((d_last>12)::INT), median(seg_last),
  median(d_pen-d_last) FILTER (WHERE d_pen IS NOT NULL AND abs(d_pen)<120)
  FROM k GROUP BY 1,2,{O2} ORDER BY {O2}, CASE kat WHEN 'vanlig buss' THEN 0 WHEN 'flybuss' THEN 1 WHEN 'ekspressbuss' THEN 2 ELSE 3 END""").fetchall():
    P(f"| {r[0]} | {'**'+r[1]+'**' if r[1]!='vanlig buss' else r[1]} | {r[2]} | {r[3]} | {nf(r[4])} | {nf(r[5])} | {pct(r[6],0)} | {pct(r[7])} | {nf(r[8],0)} min | {nf(r[9])} min |")
def table(title, where, having="count(*)>=1", limit=200):
    rows=c.sql(f"""SELECT line_ref, any_value(code), any_value(ename), any_value(auth), count(*), median(dur), median(d_last), quantile_cont(d_last,0.95),
      avg((d_last<=0)::INT), avg((d_last>12)::INT), median(seg_last), median(d_pen-d_last) FILTER (WHERE d_pen IS NOT NULL AND abs(d_pen)<120), any_value(sub)
      FROM k WHERE {where} GROUP BY 1 HAVING {having} ORDER BY 5 DESC LIMIT {limit}""").fetchall()
    P(f"\n### {title} ({len(rows)} linjer)\n")
    P("| Linje | Kode | Navn (Entur) | Operatør | Entur-undertype | Turer | Planlagt tid | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt | Hentet inn siste ledd |")
    P("|---|---|---|---|---|---|---|---|---|---|---|---|---|")
    for r in rows:
        P(f"| `{r[0]}` | {r[1] or ''} | {(r[2] or '').strip()} | {r[3] or ''} | {r[12]} | {r[4]} | {nf(r[5],0)} | {nf(r[6])} | {nf(r[7])} | {pct(r[8],0)} | {pct(r[9])} | {nf(r[10],0)} | {nf(r[11])} |")
table("Flybusser (Entur: airportLinkBus)","kat='flybuss'")
table("Ekspressbusser (Entur: expressBus)","kat='ekspressbuss'")
table("Langdistanse (Entur: nationalCoach / internationalCoach)","kat='langdistanse'")
table("Lange vanlige bussruter (median planlagt tid ≥ 90 min, minst 50 turer)","kat='vanlig buss'","median(dur)>=90 AND count(*)>=50")
P("\n### Siste ledd: mest innlagt tid (alle bussruter, minst 100 turer per strekning)\n")
P("| Linje | Kode | Strekning | Turer | Planlagt tid hele turen | Siste ledd planlagt | Forsinkelse nest siste | Forsinkelse siste | Hentet inn | > 3 min tidlig |")
P("|---|---|---|---|---|---|---|---|---|---|")
for r in c.sql("""SELECT line_ref, any_value(code), pen_name||' → '||last_name, count(*), median(dur), median(seg_last), median(d_pen), median(d_last), median(d_pen-d_last), avg((d_last<-3)::INT)
  FROM k WHERE d_pen IS NOT NULL AND abs(d_pen)<120 GROUP BY line_ref, pen_name, last_name HAVING count(*)>=100 ORDER BY median(d_pen-d_last) DESC LIMIT 15""").fetchall():
    P(f"| `{r[0]}` | {r[1] or ''} | {r[2]} | {r[3]} | {nf(r[4],0)} | {nf(r[5],0)} | {nf(r[6])} | {nf(r[7])} | {nf(r[8])} | {pct(r[9],0)} |")
x=c.sql("SELECT count(*), avg((d_last>12)::INT), avg((d_last<=0)::INT) FROM k WHERE kat='langdistanse'").fetchone()
P(f"\nLANGDIST|{x[0]}|{x[1]:.3f}|{x[2]:.3f}")
open("endslack_tables2.md","w",encoding="utf-8").write("\n".join(out))
