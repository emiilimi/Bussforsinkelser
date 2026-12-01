"""
Fjern «ekko-avganger» fra eksisterende data: rader der service_journey_id
mangler NeTEx-kodeverk («20952949_202833» i stedet for
«SKY:ServiceJourney:20-212206-20952949»).

Bakgrunn (2026-11-28): Skyss sender av og til en hel ekstra kopi av dagen i
det formatet — 16.10, 19.10 og 23.11 ~218 000 rader, 85–94 % med samme
linje/stopp/rutetid som en ekte rad, og 63–71 % med forsinkelse nøyaktig 0,0.
De gjorde Bergen-statistikken de dagene halvt «falsk punktlig».
`compute_delays()` i ingest.py kaster dem nå for nye dager; dette skriptet
renser det som allerede ligger i reise.db og ukefilene.

Bruk (tørrkjøring er standard — ingenting skrives uten --apply):
    $env:DATABASE_PATH = "data/reise.db"; $env:PARQUET_DIR = "data/reise-parquet"
    python pipeline/drop_echo_journeys.py            # vis hva som ville blitt fjernet
    python pipeline/drop_echo_journeys.py --apply    # rens, med sikkerhetskopi

Med --apply flyttes originalene til <PARQUET_DIR>/.backup-echo/ først.
Etterpå: aggregate_stats.py (alle steg, eller la nattjobben ta det — den
bygger om fordi ukefilene er endret) og upload_to_r2.py --prune.
"""
from __future__ import annotations

import argparse
import logging
import os
import shutil
import sqlite3
from pathlib import Path

import pyarrow.compute as pc
import pyarrow.parquet as pq

from export_parquet import ARROW_SCHEMA, FAMILIES, week_from_filename, write_sorted_family

DB_PATH = os.environ.get("DATABASE_PATH", "data/bussforsinkelser.db")
PARQUET_DIR = os.environ.get("PARQUET_DIR", "data/parquet")

# MÅ være de samme som i export_parquet.export_week.
SORT_KEYS = {
    "by-line": [("line_ref", "ascending"), ("direction_ref", "ascending"),
                ("date", "ascending"), ("stop_sequence", "ascending")],
    "by-stop": [("stop_ref", "ascending"), ("date", "ascending"),
                ("stop_sequence", "ascending")],
}

logging.basicConfig(level=os.environ.get("LOG_LEVEL", "INFO"),
                    format="%(asctime)s %(levelname)s %(message)s")
log = logging.getLogger(__name__)


def is_netex(col):
    """True der id-en har kodeverk (inneholder «:»), eller er NULL."""
    return pc.or_kleene(pc.is_null(col), pc.match_substring(col, ":"))


def clean_parquet(apply: bool) -> int:
    root = Path(PARQUET_DIR)
    backup = root / ".backup-echo"
    weeks = sorted({w for f in root.glob("*-by-line.parquet") if (w := week_from_filename(f.name))})
    total = 0
    for week in weeks:
        src = root / f"{week}-by-line.parquet"
        table = pq.read_table(src)
        keep = is_netex(table.column("service_journey_id"))
        n_drop = len(table) - pc.sum(keep).as_py()
        if n_drop == 0:
            continue
        total += n_drop
        log.info("%s: %d av %d rader er ekko-avganger", week, n_drop, len(table))
        if not apply:
            continue
        cleaned = table.filter(keep).cast(ARROW_SCHEMA)
        # Sjekk den andre familien: samme rader, bare ulik sortering.
        other = pq.read_metadata(root / f"{week}-by-stop.parquet").num_rows
        if other != len(table):
            raise SystemExit(f"{week}: by-line har {len(table)} rader, by-stop {other} — rører ikke uka")
        backup.mkdir(exist_ok=True)
        for fam in FAMILIES:
            p = root / f"{week}-{fam}.parquet"
            dst = backup / p.name
            if not dst.exists():  # behold den ELDSTE kopien ved ny kjøring
                shutil.copy2(p, dst)
        for fam in FAMILIES:
            write_sorted_family(cleaned, PARQUET_DIR, week, fam, SORT_KEYS[fam])
        for fam in FAMILIES:
            n = pq.read_metadata(root / f"{week}-{fam}.parquet").num_rows
            if n != len(cleaned):
                raise SystemExit(f"{week}-{fam}: skrev {n} rader, ventet {len(cleaned)}")
        log.info("  %s renset: %d rader igjen", week, len(cleaned))
    return total


def clean_db(apply: bool) -> int:
    if not Path(DB_PATH).exists():
        log.warning("Fant ikke %s — hopper over databasen", DB_PATH)
        return 0
    conn = sqlite3.connect(DB_PATH)
    try:
        where = "service_journey_id IS NOT NULL AND instr(service_journey_id, ':') = 0"
        n = conn.execute(f"SELECT COUNT(*) FROM journey_stop_daily WHERE {where}").fetchone()[0]
        log.info("%s: %d ekko-rader i journey_stop_daily", DB_PATH, n)
        if apply and n:
            conn.execute(f"DELETE FROM journey_stop_daily WHERE {where}")
            conn.commit()
            log.info("  slettet")
        return n
    finally:
        conn.close()


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--apply", action="store_true", help="skriv endringene (ellers bare tørrkjøring)")
    args = ap.parse_args()
    n_pq = clean_parquet(args.apply)
    n_db = clean_db(args.apply)
    verb = "Fjernet" if args.apply else "Ville fjernet"
    log.info("%s %d rader fra ukefilene og %d fra databasen", verb, n_pq, n_db)


if __name__ == "__main__":
    main()
