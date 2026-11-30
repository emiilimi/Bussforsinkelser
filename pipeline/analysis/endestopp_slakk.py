"""Antagelser (Emilie 30.11): (1) lange ruter / flybusser / ekspress har mer
slakk og blir sjeldnere forsinket ved endestoppet; (2) det er lagt inn
uforholdsmessig mye tid mellom nest siste og siste stopp.

Resultater og tolkning: docs/endestopp-slakk.md. Kjøring (~15 min, 4 uker):
  PARQUET_DIR=../Bussforsinkelser/data/reise-parquet python pipeline/analysis/endestopp_slakk.py <tmp-mappe>
Skriver endslack_k.parquet (én rad per tur) for videre spørringer. NB: tabellene
her tar med togoperatører og T-banen som er merket «bus» i dataene (VYG, GOA,
SJN, FLT, RUT:Line:1–5); dokumentets tall er regnet uten dem.
"""
import duckdb, sys, os
P=os.path.join(os.environ.get("PARQUET_DIR","data/reise-parquet"), os.environ.get("WEEKS","2026-W4[5-8]")+"-by-line.parquet").replace("\\","/")
c=duckdb.connect()
c.sql(f"SET memory_limit='6GB'; SET temp_directory='{sys.argv[1] if len(sys.argv)>1 else ".duckdb_tmp"}'")
c.sql(f"""
CREATE TABLE j AS
WITH x AS (
  SELECT date, service_journey_id sj, line_ref, vehicle_mode vmode, stop_sequence seq, stop_ref, stop_name,
         coalesce(aimed_arrival, aimed_departure) a_arr, coalesce(aimed_departure, aimed_arrival) a_dep,
         delay_arrival_min d_arr, delay_departure_min d_dep,
         row_number() OVER (PARTITION BY date, service_journey_id ORDER BY stop_sequence DESC) rn_desc,
         row_number() OVER (PARTITION BY date, service_journey_id ORDER BY stop_sequence) rn_asc
  FROM '{P}'
  WHERE vehicle_mode IN ('bus','coach') AND line_ref NOT LIKE 'AVI%'
)
SELECT date, sj, any_value(line_ref) line_ref,
  max(CASE WHEN rn_asc=1 THEN a_dep END) first_dep,
  max(CASE WHEN rn_asc=1 THEN stop_ref END) first_stop,
  max(CASE WHEN rn_desc=1 THEN a_arr END) last_arr,
  max(CASE WHEN rn_desc=1 THEN stop_ref END) last_stop,
  max(CASE WHEN rn_desc=1 THEN stop_name END) last_name,
  max(CASE WHEN rn_desc=1 THEN d_arr END) d_last,
  max(CASE WHEN rn_desc=2 THEN a_dep END) pen_dep,
  max(CASE WHEN rn_desc=2 THEN coalesce(d_dep,d_arr) END) d_pen,
  max(CASE WHEN rn_desc=2 THEN stop_name END) pen_name,
  count(*) nstops
FROM x GROUP BY date, sj
""")
def mins(col): return f"(CAST(split_part({col},':',1) AS INT)*60+CAST(split_part({col},':',2) AS INT))"
c.sql(f"""CREATE TABLE k AS SELECT *,
  ({mins('last_arr')}-{mins('first_dep')}+1440)%1440 dur,
  ({mins('last_arr')}-{mins('pen_dep')}+1440)%1440 seg_last,
  (last_name ILIKE '%lufthavn%' OR last_name ILIKE '%flyplass%' OR last_name ILIKE '%Torp%') to_airport,
  (first_stop IS DISTINCT FROM last_stop) not_ring
FROM j WHERE d_last IS NOT NULL AND first_dep IS NOT NULL AND last_arr IS NOT NULL AND nstops>=3""")
print(c.sql("SELECT count(*) journeys, count(DISTINCT line_ref) lines FROM k WHERE not_ring").fetchall())
print("\n1) Forsinkelse ved ENDESTOPP etter planlagt reisetid (hele turen)")
print(c.sql("""SELECT CASE WHEN dur<20 THEN 'a <20' WHEN dur<40 THEN 'b 20-40' WHEN dur<60 THEN 'c 40-60' WHEN dur<90 THEN 'd 60-90'
   WHEN dur<150 THEN 'e 90-150' ELSE 'f 150+' END tid, count(*) n,
 round(median(d_last),1) median, round(quantile_cont(d_last,0.8),1) p80, round(quantile_cont(d_last,0.95),1) p95,
 round(avg((d_last<=3)::INT),3) innen3, round(avg((d_last<=0)::INT),3) foer_rute, round(avg((d_last>10)::INT),3) over10,
 round(median(d_pen),1) med_nestsiste
FROM k WHERE not_ring AND abs(d_last)<120 GROUP BY 1 ORDER BY 1""").fetchall())
print("\n2) Flybusser (endestopp lufthavn) mot andre, samme lengde")
print(c.sql("""SELECT to_airport, CASE WHEN dur<40 THEN 'a <40' WHEN dur<90 THEN 'b 40-90' ELSE 'c 90+' END tid, count(*) n, count(DISTINCT line_ref) linjer,
 round(median(d_last),1) median, round(quantile_cont(d_last,0.8),1) p80, round(quantile_cont(d_last,0.95),1) p95, round(avg((d_last<=3)::INT),3) innen3, round(avg((d_last>10)::INT),3) over10,
 round(median(seg_last),1) siste_ledd_min, round(median(d_pen - d_last),1) hentet_inn_siste_ledd
FROM k WHERE not_ring AND abs(d_last)<120 GROUP BY 1,2 ORDER BY 2,1""").fetchall())
print("\n3) Hentet inn på siste ledd (forsinkelse nest siste − siste), etter lengde")
print(c.sql("""SELECT CASE WHEN dur<40 THEN 'a <40' WHEN dur<90 THEN 'b 40-90' WHEN dur<150 THEN 'c 90-150' ELSE 'd 150+' END tid, count(*) n,
 round(median(d_pen-d_last),1) median_hentet, round(quantile_cont(d_pen-d_last,0.8),1) p80_hentet,
 round(avg((d_pen-d_last>=5)::INT),3) andel_5plus, round(median(seg_last),1) siste_ledd_planlagt
FROM k WHERE not_ring AND d_pen IS NOT NULL AND abs(d_last)<120 AND abs(d_pen)<120 GROUP BY 1 ORDER BY 1""").fetchall())
print("\n4) Linjer med mest innlagt tid på siste ledd (median hentet inn, minst 100 turer)")
for r in c.sql("""SELECT line_ref, any_value(pen_name)||' → '||any_value(last_name) strekning, count(*) n, round(median(dur)) tid,
 round(median(seg_last),1) siste_ledd, round(median(d_pen),1) nestsiste, round(median(d_last),1) siste, round(median(d_pen-d_last),1) hentet,
 round(avg((d_last<-3)::INT),2) tidlig3
FROM k WHERE not_ring AND d_pen IS NOT NULL AND abs(d_last)<120 AND abs(d_pen)<120
GROUP BY line_ref, pen_name, last_name HAVING count(*)>=100 ORDER BY median(d_pen-d_last) DESC LIMIT 25""").fetchall(): print(r)
print("\n5) Sogndal (endestopp)")
for r in c.sql("""SELECT line_ref, pen_name||' → '||last_name, count(*) n, round(median(dur)) tid, round(median(seg_last),1) siste_ledd,
 round(median(d_pen),1) nestsiste, round(median(d_last),1) siste, round(median(d_pen-d_last),1) hentet
FROM k WHERE last_name ILIKE '%Sogndal%' GROUP BY 1,2 HAVING count(*)>=10 ORDER BY 3 DESC LIMIT 10""").fetchall(): print(r)
c.sql("COPY k TO 'endslack_k.parquet'")
