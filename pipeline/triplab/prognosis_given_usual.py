"""Prognosefeil gitt avgangens VANLIGE forsinkelse (2026-12-12).

Spørsmål (Emilie 11.12): fanger sanntid opp at en buss pleier å være sen?
Svar: nei, ikke langt fram. En buss skjermen viser «i rute» 15-60 min før,
som vanligvis er >= 5 min sen, går i median 5-6 min etter prognosen.

Dette skriptet bygger PROGNOSIS_ERROR_GIVEN_USUAL i
client/src/lib/live-model.ts: faktisk - prognose (20 kvantiler) for buss med
prognosert forsinkelse < 2 min, delt på
  over = avgangens vanlige forsinkelse (median, samme dagtype, opptil 20
         dager før) - prognosert forsinkelse.

Celler (n >= 80):
  over < 1 og 1-3:  prognose < 0,5 / 0,5-2  x  horisont <= 14 / <= 60 min
  over 3-5:         prognose < 0,5 / 0,5-2, alle horisonter
  over >= 5:        alle prognoser < 2, alle horisonter (få avganger)

`--test` tilpasser på partallsdager, tester på oddetallsdager (og omvendt) og
sammenlikner med dagens PROGNOSIS_ERROR (lest fra live-model.ts): andel
faktisk <= P5/P20/P50/P80/P95 og snitt pinball-tap. Uten `--test`: tabellen
tilpasset på alle dager, klar til å lime inn.

Bruk (snapshots fra `entur_estimates.py snapshot`, ukefiler fra nattjobben):
  TRIPLAB_ENTUR_DIR=data/triplab/entur PARQUET_DIR=data/reise-parquet \\
    python pipeline/triplab/prognosis_given_usual.py [--test]
"""
import glob
import json
import os
import re
import statistics
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

import duckdb

ROOT = Path(__file__).resolve().parents[2]
SNAP = Path(os.environ.get("TRIPLAB_ENTUR_DIR") or ROOT / "data" / "triplab" / "entur")
PQ = Path(os.environ.get("PARQUET_DIR") or ROOT / "data" / "reise-parquet")
LIVE_TS = ROOT / "client" / "src" / "lib" / "live-model.ts"
LEV = [0.025 + 0.05 * i for i in range(20)]


def pct(xs, p):
    xs = sorted(xs)
    k = (len(xs) - 1) * p
    i = int(k)
    return xs[i] + (xs[min(i + 1, len(xs) - 1)] - xs[i]) * (k - i)


def dtype(day):
    w = date.fromisoformat(day).weekday()
    return "saturday" if w == 5 else "sunday" if w == 6 else "weekday"


def load_rows():
    snaps = []
    for f in sorted(glob.glob(str(SNAP / "snapshots_*.jsonl"))):
        day = f.split("snapshots_")[1][:10]
        for line in open(f, encoding="utf-8"):
            if line.strip():
                s = json.loads(line)
                s["day"] = day
                snaps.append(s)
    snaps = [s for s in snaps if s["line"] and s["expected"] and not s["cancelled"] and s["realtime"]]
    days = sorted({s["day"] for s in snaps})
    if not days:
        sys.exit(f"Ingen snapshots i {SNAP}")
    # Ukefiler som dekker målingene og 6 uker før (historikken).
    files = sorted(glob.glob(str(PQ / "*-by-stop.parquet")))
    lines = sorted({s["line"] for s in snaps})
    stops = sorted({s["quay"] for s in snaps})
    con = duckdb.connect()
    con.execute("SET enable_progress_bar=false")
    rows = con.execute(
        f"""SELECT date, day_type, line_ref, stop_ref, aimed_departure,
              COALESCE(delay_departure_min, delay_arrival_min)
            FROM read_parquet({files!r})
            WHERE line_ref IN (SELECT unnest(?)) AND stop_ref IN (SELECT unnest(?))
              AND aimed_departure IS NOT NULL
              AND CAST(date AS DATE) BETWEEN CAST(? AS DATE) - INTERVAL 45 DAY AND CAST(? AS DATE)""",
        [lines, stops, days[0], days[-1]],
    ).fetchall()
    by = defaultdict(dict)
    for d, dt, l, s, a, x in rows:
        if x is not None:
            by[(l, s, a)][str(d)] = (dt, x)
    out = []
    for s in snaps:
        rec = by.get((s["line"], s["quay"], s["aimed"][11:16]))
        if not rec or s["day"] not in rec:
            continue
        hist = [x for d, (dt, x) in sorted(rec.items()) if d < s["day"] and dt == dtype(s["day"])][-20:]
        if len(hist) < 5:
            continue
        exp, aimed, taken = (datetime.fromisoformat(s[k]) for k in ("expected", "aimed", "taken"))
        hor = (exp - taken).total_seconds() / 60
        if hor < 0 or hor > 60:
            continue
        mode = s.get("mode")
        out.append(dict(
            g=mode if mode in ("metro", "tram") else "bus", day=s["day"], hor=hor,
            pred=(exp - aimed).total_seconds() / 60, act=rec[s["day"]][1], usual=statistics.median(hist),
        ))
    return out


UB = [(-1e9, 1), (1, 3), (3, 5), (5, 1e9)]


def cell(r):
    """(prognosebøtte, over-bøtte, horisont) som i PROGNOSIS_ERROR_GIVEN_USUAL; None = dagens tabell."""
    if r["g"] != "bus" or r["pred"] >= 2:
        return None
    over = r["usual"] - r["pred"]
    ub = next(i for i, (a, b) in enumerate(UB) if a <= over < b)
    pb = 0 if r["pred"] < 0.5 else 1
    hb = 14 if r["hor"] <= 14 else 60
    if ub >= 2:
        hb = 60
    if ub == 3:
        pb = -1
    return (pb, ub, hb)


def fit(rows):
    g = defaultdict(list)
    for r in rows:
        c = cell(r)
        if c is not None:
            g[c].append(r["act"] - r["pred"])
    return {c: ([round(pct(v, u), 1) for u in LEV], len(v)) for c, v in g.items() if len(v) >= 80}


def today_table():
    src = LIVE_TS.read_text(encoding="utf-8")
    f = lambda v: float("inf") if v == "Infinity" else float("-inf") if v == "-Infinity" else float(v)
    return [
        (m[1], f(m[2]), f(m[3]), int(m[4]), [float(x) for x in m[5].split(",")])
        for m in re.finditer(
            r'\{ group: "(\w+)", minPred: ([-\w.]+), maxPred: ([-\w.]+), maxMin: (\d+), n: \d+, q: \[([^\]]+)\] \}', src)
    ]


def qat(q, u):
    if u <= LEV[0]:
        return q[0]
    if u >= LEV[-1]:
        return q[-1]
    k = int((u - LEV[0]) / 0.05)
    f = (u - LEV[k]) / 0.05
    return q[k] + (q[k + 1] - q[k]) * f


def test(rows):
    today = today_table()

    def today_q(r):
        cells = [c for c in today if c[0] == r["g"] and c[1] <= r["pred"] < c[2]]
        return next((c for c in cells if r["hor"] <= c[3]), cells[-1])[4]

    pin = lambda x, q, u: (u - (x < q)) * (x - q)
    for split in (0, 1):
        train = [r for r in rows if int(r["day"][-2:]) % 2 == split]
        held = [r for r in rows if int(r["day"][-2:]) % 2 != split]
        tab = fit(train)
        print(f"\nTilpasset på {'partalls' if split == 0 else 'oddetalls'}dager, testet på resten "
              f"(andel faktisk <= P5/P20/P50/P80/P95, tap)")
        tq = lambda r, u: r["pred"] + qat(today_q(r), u)
        nq = lambda r, u: r["pred"] + qat(tab[cell(r)][0], u) if cell(r) in tab else tq(r, u)

        def ev(sel, lab):
            res = []
            for fn in (tq, nq):
                cov = [sum(r["act"] <= fn(r, u) for r in sel) / len(sel) for u in (0.05, 0.2, 0.5, 0.8, 0.95)]
                loss = sum(pin(r["act"], fn(r, u), u) for r in sel for u in LEV) / len(sel) / len(LEV)
                res.append(" ".join(f"{x:4.0%}" for x in cov) + f"  {loss:.3f}")
            print(f"  {lab:<28} n={len(sel):>5} | i dag {res[0]} | ny {res[1]}")

        for a, b in [(-1e9, 0.5), (0.5, 2)]:
            for lo, hi, lab in [(-99, 1, "<1"), (1, 3, "1-3"), (3, 5, "3-5"), (5, 99, ">=5")]:
                sel = [r for r in held if r["g"] == "bus" and a <= r["pred"] < b and lo <= r["usual"] - r["pred"] < hi]
                if len(sel) >= 30:
                    ev(sel, f"prognose {'< 0,5' if b == 0.5 else '0,5-2'}, over {lab}")
        ev([r for r in held if r["g"] == "bus"], "alle busser")


def main():
    rows = load_rows()
    print(f"{len(rows)} prognoser med sanntid og >= 5 målte dager for avgangen")
    if "--test" in sys.argv:
        test(rows)
        return
    for c, (q, n) in sorted(fit(rows).items()):
        print(c, n, q)


if __name__ == "__main__":
    main()
