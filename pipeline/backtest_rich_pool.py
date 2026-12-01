"""
backtest_rich_pool.py — er «rikere pool» virkelig dårligere enn nærmeste avgang?

Metodesiden sier at en pool med ALLE naboavganger i ±60 min ga Brier 0,0554
mot 0,0546 for «nærmeste avgang per dag» (juli 2026). Tallet var ikke testet
for tilfeldighet, og skriptet som ga det ble ikke lagret. Dette gjenskaper
sammenligningen på dagens data og gir et PARET bootstrap-intervall for
forskjellen (samme overgangspar, samme måldager; vi trekker overgangspar med
tilbakelegging, fordi dagene innen et par henger sammen).

Overgangspar og mål som i backtest_transfer.py / backtest_marginal.py:
hverdager, planlagt gap 2–10 min, made(d) = faktisk gap på egen avgang >= BUFFER.
For hver måldag d, estimert fra ALLE ANDRE dager:
  nearest = andel av sammenlignbare dager som rakk det (dagens kode: nærmeste
            ankomst og nærmeste avgang innen ±60 min, én observasjon per dag)
  rich    = andel av alle naboankomster i ±60 min, hver paret med avgangen som
            er like langt forskjøvet fra din avgang (rekonstruksjon — juli-
            definisjonen er ikke dokumentert)

    PARQUET_DIR=../Bussforsinkelser/data/reise-parquet \
    DATABASE_PATH=../Bussforsinkelser/data/reise.db BT_SEED=42 python pipeline/backtest_rich_pool.py
"""
import os
import sqlite3
import time
from collections import defaultdict
from pathlib import Path

import duckdb
import numpy as np

ROOT = Path(__file__).resolve().parent.parent
PARQUET_DIR = Path(os.environ.get("PARQUET_DIR", ROOT / "data" / "reise-parquet"))
DB_PATH = Path(os.environ.get("DATABASE_PATH", ROOT / "data" / "reise.db"))
BUFFER = float(os.environ.get("BT_BUFFER", "3"))
MAX_PAIRS = int(os.environ.get("BT_MAX_PAIRS", "6000"))
SEED = int(os.environ.get("BT_SEED", "42"))
N_BOOT = 2000

hub_names = ["Bergen busstasjon", "Lagunen terminal", "Åsane terminal", "Nesttun terminal",
             "Birkelandsskiftet terminal", "Festplassen", "Jernbaneveien", "Sandnes bussterminal Ruten",
             "Kannik", "Prostneset", "Fredrikstad bussterminal", "Olav Kyrres gate",
             "Jernbanetorget", "Nationaltheatret", "Storo", "Helsfyr", "Lysaker stasjon"]

t0 = time.time()
db = sqlite3.connect(str(DB_PATH))
sps = [r[0] for r in db.execute(
    f"SELECT DISTINCT stop_place_ref FROM stop_coords WHERE stop_place_name IN ({','.join('?' * len(hub_names))})",
    hub_names).fetchall() if r[0]]
quays = db.execute(
    f"SELECT stop_ref, stop_place_ref FROM stop_coords WHERE stop_place_ref IN ({','.join('?' * len(sps))})", sps).fetchall()
c = duckdb.connect()
c.execute("SET memory_limit='5GB'")
c.execute("CREATE TABLE q (stop_ref VARCHAR, sp VARCHAR)")
c.executemany("INSERT INTO q VALUES (?, ?)", quays)
files = sorted(p.as_posix() for p in PARQUET_DIR.glob("*-by-stop.parquet"))
c.execute(f"""
  CREATE TABLE o AS
  SELECT o.date, o.line_ref, o.stop_ref, q.sp, o.direction_ref,
         CAST(substr(o.aimed_arrival,1,2) AS INT)*60 + CAST(substr(o.aimed_arrival,4,2) AS INT) AS ta,
         CAST(substr(o.aimed_departure,1,2) AS INT)*60 + CAST(substr(o.aimed_departure,4,2) AS INT) AS td,
         o.delay_arrival_min AS da, o.delay_departure_min AS dd
  FROM read_parquet({files}) o JOIN q USING (stop_ref)
  WHERE o.day_type = 'weekday'
    AND abs(COALESCE(o.delay_arrival_min, 0)) <= 120 AND abs(COALESCE(o.delay_departure_min, 0)) <= 120
""")
c.execute("""CREATE TABLE arr AS SELECT date, line_ref, stop_ref, sp, direction_ref, ta, AVG(da) AS da
             FROM o WHERE ta IS NOT NULL AND da IS NOT NULL GROUP BY ALL""")
c.execute("""CREATE TABLE dep AS SELECT date, line_ref, stop_ref, sp, direction_ref, td, AVG(dd) AS dd
             FROM o WHERE td IS NOT NULL AND dd IS NOT NULL GROUP BY ALL""")
c.execute("""
  CREATE TABLE pairs AS
  WITH a AS (SELECT line_ref AS la, stop_ref AS qa, sp, direction_ref AS ra, ta FROM arr GROUP BY ALL HAVING COUNT(*) >= 10),
       b AS (SELECT line_ref AS lb, stop_ref AS qb, sp, direction_ref AS rb, td AS tb FROM dep GROUP BY ALL HAVING COUNT(*) >= 10)
  SELECT a.*, b.lb, b.qb, b.rb, b.tb, b.tb - a.ta AS g0
  FROM a JOIN b USING (sp) WHERE a.la <> b.lb AND b.tb - a.ta BETWEEN 2 AND 10
""")
c.execute(f"CREATE TABLE p AS SELECT * FROM pairs USING SAMPLE {MAX_PAIRS} ROWS (reservoir, {SEED})")
c.execute("ALTER TABLE p ADD COLUMN pid INTEGER")
c.execute("UPDATE p SET pid = rowid")
print(f"{len(files)} ukefiler, {c.execute('SELECT COUNT(*) FROM p').fetchone()[0]} overgangspar, {time.time()-t0:.0f}s", flush=True)
c.execute("""
  CREATE TABLE own AS
  SELECT p.pid, a.date, (p.tb + d.dd) - (p.ta + a.da) AS gap
  FROM p
  JOIN arr a ON a.line_ref = p.la AND a.stop_ref = p.qa AND a.direction_ref IS NOT DISTINCT FROM p.ra AND a.ta = p.ta
  JOIN dep d ON d.line_ref = p.lb AND d.stop_ref = p.qb AND d.direction_ref IS NOT DISTINCT FROM p.rb AND d.td = p.tb AND d.date = a.date
""")
c.execute("""
  CREATE TABLE an_all AS
  SELECT p.pid, a.date, a.ta - p.ta AS shift, a.da FROM p
  JOIN arr a ON a.line_ref = p.la AND a.stop_ref = p.qa AND a.direction_ref IS NOT DISTINCT FROM p.ra
   AND a.ta BETWEEN p.ta - 60 AND p.ta + 60
""")
c.execute("""
  CREATE TABLE dn_all AS
  SELECT p.pid, d.date, d.td - p.tb AS shift, d.dd FROM p
  JOIN dep d ON d.line_ref = p.lb AND d.stop_ref = p.qb AND d.direction_ref IS NOT DISTINCT FROM p.rb
   AND d.td BETWEEN p.tb - 60 AND p.tb + 60
""")
# nearest: nærmeste ankomst og nærmeste avgang per dag (som backtest_marginal/appen)
c.execute("""
  CREATE TABLE nearest AS
  WITH an AS (SELECT * FROM an_all QUALIFY ROW_NUMBER() OVER (PARTITION BY pid, date ORDER BY abs(shift)) = 1),
       dn AS (SELECT * FROM dn_all QUALIFY ROW_NUMBER() OVER (PARTITION BY pid, date ORDER BY abs(shift)) = 1)
  SELECT an.pid, an.date, p.g0 + dn.dd - an.da AS gap FROM an JOIN dn USING (pid, date) JOIN p USING (pid)
""")
# rich: hver naboankomst paret med avgangen som er nærmest like mye forskjøvet
c.execute("""
  CREATE TABLE rich AS
  SELECT an.pid, an.date, p.g0 + dn.dd - an.da AS gap
  FROM an_all an JOIN dn_all dn ON dn.pid = an.pid AND dn.date = an.date AND abs(dn.shift - an.shift) <= 5
  JOIN p ON p.pid = an.pid
  QUALIFY ROW_NUMBER() OVER (PARTITION BY an.pid, an.date, an.shift ORDER BY abs(dn.shift - an.shift)) = 1
""")
print("obs per par og dag: nearest %.1f, rich %.1f   (%.0fs)" % (
    c.execute("SELECT COUNT(*) / COUNT(DISTINCT (pid, date)) FROM nearest").fetchone()[0],
    c.execute("SELECT COUNT(*) / COUNT(DISTINCT (pid, date)) FROM rich").fetchone()[0], time.time() - t0), flush=True)


def by_day(table):
    out = defaultdict(lambda: defaultdict(lambda: [0, 0]))  # pid -> date -> [made, n]
    for pid, d, made, n in c.execute(
            f"SELECT pid, date, SUM((gap >= {BUFFER})::INT), COUNT(*) FROM {table} GROUP BY 1, 2").fetchall():
        out[pid][d] = [made, n]
    return out


own = defaultdict(dict)
for pid, d, g in c.execute("SELECT pid, date, gap FROM own").fetchall():
    own[pid][d] = 1.0 if g >= BUFFER else 0.0
near, rich = by_day("nearest"), by_day("rich")

# Per par: summen av kvadrerte feil for hver estimator over måldagene
rows = []  # (pid, n_targets, sse_near, sse_rich)
for pid, od in own.items():
    nd, rd = near.get(pid), rich.get(pid)
    if not nd or not rd or len(od) < 4:
        continue
    nm, nn = sum(v[0] for v in nd.values()), sum(v[1] for v in nd.values())
    rm, rn = sum(v[0] for v in rd.values()), sum(v[1] for v in rd.values())
    s_near = s_rich = 0.0
    k = 0
    for d, y in od.items():
        a, b = nd.get(d, [0, 0])
        a2, b2 = rd.get(d, [0, 0])
        if nn - b == 0 or rn - b2 == 0:
            continue
        s_near += ((nm - a) / (nn - b) - y) ** 2
        s_rich += ((rm - a2) / (rn - b2) - y) ** 2
        k += 1
    if k:
        rows.append((pid, k, s_near, s_rich))

R = np.array([r[1:] for r in rows])
n_t = R[:, 0].sum()
b_near, b_rich = R[:, 1].sum() / n_t, R[:, 2].sum() / n_t
rng = np.random.default_rng(SEED)
diffs = np.empty(N_BOOT)
for i in range(N_BOOT):
    s = R[rng.integers(0, len(R), len(R))]
    diffs[i] = (s[:, 2].sum() - s[:, 1].sum()) / s[:, 0].sum()
lo, hi = np.percentile(diffs, [2.5, 97.5])
share_worse = float(np.mean(diffs > 0))
print(f"\n{len(rows)} overgangspar, {int(n_t)} måldager (seed {SEED}, buffer {BUFFER:g} min)")
print(f"  Brier nearest (dagens) {b_near:.4f}")
print(f"  Brier rich             {b_rich:.4f}")
print(f"  rich - nearest         {b_rich - b_near:+.4f}   95 % bootstrap-intervall [{lo:+.4f}, {hi:+.4f}]")
print(f"  andel trekninger der rich er dårligere: {share_worse:.1%}")
print(f"ferdig på {time.time()-t0:.0f}s")
