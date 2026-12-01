"""Forsinkelse etter linjetype og lengde -> client/src/lib/type-delay.ts.

Brukes for legg der vi ikke har historikk for linja (docs/forenkling.md M1,
Emilie 30.11): i stedet for rutetiden («alltid presis») får legget den målte
fordelingen for linjer av samme type og omtrent samme lengde.

Grunnlag: endestopp-analysen (endestopp_slakk.py, én rad per tur 2.–29.11.2026)
koblet til Enturs linjeregister (endestopp_typer.py forklarer hvorfor registeret
og ikke vår vehicle_mode). Forsinkelsen er avgangsforsinkelsen ved NEST SISTE
stopp (d_pen), ikke ved endestoppet: endestoppet har ofte slakk i ruta, og et
legg går som regel av underveis. Turer på ringlinjer og |forsinkelse| >= 120
min er tatt ut, som i resten av analysen.

  cd data/analysis && python ../../pipeline/analysis/type_delay_table.py
"""
import sys
from pathlib import Path

import duckdb

OUT = Path(__file__).resolve().parents[2] / "client" / "src" / "lib" / "type-delay.ts"
LEVELS = [0.025 + 0.05 * i for i in range(20)]
MIN_TRIPS = 300   # færre turer i en celle -> slå sammen lengdene for typen

GROUP = """CASE
  WHEN el.mode = 'bus' AND el.sub = 'airportLinkBus' THEN 'airportBus'
  WHEN el.mode = 'bus' AND el.sub = 'expressBus' THEN 'expressBus'
  WHEN el.mode = 'coach' THEN 'coach'
  WHEN el.mode = 'bus' THEN 'bus'
  WHEN el.mode IN ('tram', 'metro') THEN 'tramMetro'
  WHEN el.mode = 'rail' THEN 'rail'
  WHEN el.mode = 'water' THEN 'water'
END"""
BUCKET = "CASE WHEN dur < 40 THEN 40 WHEN dur < 90 THEN 90 ELSE 9999 END"


def main() -> int:
    c = duckdb.connect()
    c.sql(f"""CREATE VIEW k AS SELECT {GROUP} grp, {BUCKET} maxdur, k.d_pen d, k.line_ref, k.dur
      FROM 'endslack_k.parquet' k JOIN 'entur_lines.parquet' el ON el.id = k.line_ref
      WHERE k.not_ring AND abs(k.d_last) < 120 AND k.d_pen IS NOT NULL AND abs(k.d_pen) < 120""")
    qs = ", ".join(f"quantile_cont(d, {q:.3f})" for q in LEVELS)
    rows = []
    for grp, in c.sql("SELECT DISTINCT grp FROM k WHERE grp IS NOT NULL ORDER BY 1").fetchall():
        cells = c.sql(f"""SELECT maxdur, count(*), count(DISTINCT line_ref), {qs}
          FROM k WHERE grp = ? GROUP BY 1 ORDER BY 1""", params=[grp]).fetchall()
        if any(n < MIN_TRIPS for _, n, *_ in cells):
            cells = c.sql(f"""SELECT 9999, count(*), count(DISTINCT line_ref), {qs}
              FROM k WHERE grp = ?""", params=[grp]).fetchall()
        rows += [(grp, *r) for r in cells]

    lines = [
        "// GENERERT av pipeline/analysis/type_delay_table.py — ikke rediger for hånd.",
        "// Forsinkelse (min) for legg der vi ikke har historikk for linja: målt på alle",
        "// linjer av samme type (Enturs linjeregister) og omtrent samme lengde, 2.–29.11.2026,",
        "// ved nest siste stopp. 20 kvantiler, nivå 0,025, 0,075 … 0,975. Se docs/forenkling.md M1.",
        "",
        "export type TypeGroup = \"bus\" | \"airportBus\" | \"expressBus\" | \"coach\" | \"tramMetro\" | \"rail\" | \"water\";",
        "",
        "export const TYPE_DELAY: ReadonlyArray<{ group: TypeGroup; maxDurMin: number; trips: number; lines: number; q: readonly number[] }> = [",
    ]
    for grp, maxdur, n, nl, *q in rows:
        qtxt = ", ".join(f"{x:.1f}" for x in q)
        lines.append(f"  {{ group: \"{grp}\", maxDurMin: {maxdur}, trips: {n}, lines: {nl}, q: [{qtxt}] }},")
        print(f"{grp:<11} <{maxdur:>5} min  {n:>8} turer {nl:>5} linjer  P50 {q[9]:+.1f}  P80 {q[15]:+.1f}  P95 {q[18]:+.1f}")
    lines.append("];")
    OUT.write_text("\n".join(lines) + "\n", encoding="utf-8")
    print(f"Skrev {OUT}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
