"""
Etterkontroll av løfteloggen: holdt løftene vi ga?

log_promises.mjs lagrer hva appen lovet (avgang, «N av 10», ankomsttid, legg).
Dette skriptet spiller av akkurat den reisen på DAGEN løftet gjaldt, med de
faktiske tidene fra parquet (samme avspilling som reiselaboratoriet:
pipeline/replay_trips.py — mister du et bytte, tar du det som først kommer fra
samme plattform). Først når nattjobben har hentet dagen, kan den sjekkes.

Tre spørsmål:
  1. Valgt reise: når vi sa «fremme i tide p», var du fremme i tide en andel p?
     (Kalibrering, i bøtter.) Gjelder både «Vanlig dag» og «Viktig avtale».
  2. Alle forslag: samme spørsmål for hvert forslag på lista (flere punkter,
     men forslagene samme dag henger sammen — les dem med forsiktighet).
  3. Ankomsttiden vi viser («fremme innen 08:52»): holdt den 80 % (95 %) av
     gangene?

Avspillingen antar at du står på første holdeplass når appen sier «dra», pluss
gangtiden dit. Mangler en rad den dagen (bussen rapporterte ikke), telles ikke
reisen — andelen som mangler, skrives ut, fordi den kan skjule dårlige dager.

  PARQUET_DIR=../Bussforsinkelser/data/reise-parquet python pipeline/promises/check_promises.py
  ... --since 2026-12-01 --json data/promises/checked.jsonl
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from collections import defaultdict
from datetime import date, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
sys.path.insert(0, str(ROOT / "pipeline"))

from day_type import compute_day_type  # noqa: E402
from replay_trips import Leg, Candidate, Observed, to_min  # noqa: E402

LEVELS = ("normal", "high")
ARRIVAL_LEVEL = {"normal": 0.8, "high": 0.95}


def local_min(iso: str | None) -> int | None:
    """Minutter etter midnatt i norsk tid (ISO med offset, eller Z → lokal)."""
    if not iso:
        return None
    t = datetime.fromisoformat(iso.replace("Z", "+00:00")).astimezone()
    return t.hour * 60 + t.minute + round(t.second / 60)


def candidate(legs: list[dict]) -> Candidate | None:
    """Samme oppbygning som replay_trips.to_candidate, fra loggens legg."""
    out: list[Leg] = []
    walk = 0.0
    for l in legs:
        s, e = l["expectedStart"], l["expectedEnd"]
        dur = (datetime.fromisoformat(e.replace("Z", "+00:00"))
               - datetime.fromisoformat(s.replace("Z", "+00:00"))).total_seconds() / 60
        if l["mode"] == "foot":
            walk += dur
            continue
        if not (l.get("line") and l.get("from") and l.get("to") and l.get("aimedStart") and l.get("aimedEnd")):
            return None
        out.append(Leg(l["line"], l.get("code") or l["line"], l["from"], l["to"],
                       local_min(l["aimedStart"]), local_min(l["aimedEnd"]), walk))
        walk = 0.0
    if not out:
        return None
    key = "|".join(f"{l.line}@{l.dep}" for l in out)
    return Candidate(key, out[0].dep, out[-1].arr, out, walk)


def ride_day(obs: Observed, d: str, c: Candidate, ready0: float) -> tuple[float, bool] | None:
    """(fremme, mistet et bytte) for én dag, når du står på første stopp ved ready0.
    None = mangler data den dagen."""
    t, any_miss = 0.0, False
    for i, leg in enumerate(c.legs):
        ready = ready0 if i == 0 else t + leg.walk_before
        r = obs.ride(d, leg, ready)
        if r is None:
            return None
        t, missed, _ = r
        any_miss = any_miss or (missed and i > 0)
    return t + c.walk_after, any_miss


def load(promise_dir: Path, since: str | None) -> list[dict]:
    recs = []
    for f in sorted(promise_dir.glob("promises-*.jsonl")):
        for line in f.read_text(encoding="utf-8").splitlines():
            if not line.strip():
                continue
            r = json.loads(line)
            if since and r["date"] < since:
                continue
            recs.append(r)
    return recs


def bucket_table(rows: list[tuple[float, bool]], title: str) -> list[str]:
    edges = [0, 0.5, 0.6, 0.7, 0.8, 0.9, 0.95, 0.99, 1.0001]
    out = [title, f"  {'lovet':>11} {'reiser':>6} {'snitt lovet':>11} {'holdt':>6}"]
    for lo, hi in zip(edges, edges[1:]):
        b = [(p, ok) for p, ok in rows if lo <= p < hi]
        if not b:
            continue
        mp = sum(p for p, _ in b) / len(b)
        hit = sum(ok for _, ok in b) / len(b)
        out.append(f"  {lo:>4.0%}–{min(hi, 1):<5.0%} {len(b):>6} {mp:>11.0%} {hit:>6.0%}")
    if rows:
        brier = sum((p - ok) ** 2 for p, ok in rows) / len(rows)
        mp = sum(p for p, _ in rows) / len(rows)
        hit = sum(ok for _, ok in rows) / len(rows)
        out.append(f"  {'alle':>11} {len(rows):>6} {mp:>11.0%} {hit:>6.0%}   Brier {brier:.4f}")
    return out


def main() -> int:
    if sys.stdout.encoding and sys.stdout.encoding.lower() != "utf-8":
        sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", default=os.environ.get("PROMISES_DIR", str(ROOT / "data" / "promises")))
    ap.add_argument("--since")
    ap.add_argument("--json", help="skriv ett resultat per løfte hit (JSONL)")
    a = ap.parse_args()
    parquet_dir = os.environ.get("PARQUET_DIR", str(ROOT.parent / "Bussforsinkelser" / "data" / "reise-parquet"))

    recs = load(Path(a.dir), a.since)
    if not recs:
        print(f"Ingen løfter i {a.dir}.")
        return 0

    by_date: dict[str, list[dict]] = defaultdict(list)
    for r in recs:
        by_date[r["date"]].append(r)

    results = []
    pending = 0
    for d, day_recs in sorted(by_date.items()):
        cands = []  # (rec, level, kind, cand-dict, Candidate)
        for r in day_recs:
            for lvl in LEVELS:
                ans = (r.get("answers") or {}).get(lvl)
                if not ans or ans.get("kind") != "pick":
                    continue
                c = candidate(ans.get("pickLegs") or [])
                if c:
                    cands.append((r, lvl, "pick", ans, c))
                if lvl == "normal":  # forslagene er de samme på begge nivåer
                    for cd in ans.get("candidates") or []:
                        cc = candidate(cd.get("legs") or [])
                        if cc:
                            cands.append((r, lvl, "cand", cd, cc))
        if not cands:
            continue
        pairs = {(l.line, l.from_quay) for *_, c in cands for l in c.legs} | \
                {(l.line, l.to_quay) for *_, c in cands for l in c.legs}
        obs = Observed(parquet_dir, pairs, compute_day_type(date.fromisoformat(d)), only_dates={d})
        if d not in obs.dates:
            pending += len(day_recs)
            continue
        for r, lvl, kind, ans, c in cands:
            deadline = to_min(r["time"])
            if kind == "pick":
                leave = ans.get("leaveHHMM") or ans.get("depHHMM")
                ready0 = to_min(leave) + c.legs[0].walk_before if leave else c.legs[0].dep - 2
                prom = ans.get("promise") or {}
                p = (prom.get("pOnTime") or {}).get(lvl)
                shown = local_min(prom.get("arrival"))
            else:
                ready0 = c.legs[0].dep - 2
                p = (ans.get("pOnTime") or {}).get("normal") if isinstance(ans.get("pOnTime"), dict) else ans.get("pOnTime")
                shown = None
            out = ride_day(obs, d, c, ready0)
            results.append({
                "id": r["id"], "region": r["region"], "date": d, "version": r.get("version"), "deadline": r["time"], "level": lvl,
                "kind": kind, "label": c.label(), "dep": c.dep, "p": p,
                "noData": bool((ans.get("promise") or ans).get("noData")),
                "shownArrival": shown,
                "arrived": None if out is None else out[0],
                "missedTransfer": None if out is None else out[1],
                "onTime": None if out is None else out[0] <= deadline,
                "withinShown": None if out is None or shown is None else out[0] <= shown,
            })

    if a.json:
        Path(a.json).write_text("".join(json.dumps(x, ensure_ascii=False) + "\n" for x in results), encoding="utf-8")

    checked = [x for x in results if x["onTime"] is not None]
    missing = [x for x in results if x["onTime"] is None]
    print(f"Løfter: {len(recs)} søk på {len(by_date)} datoer · venter på data: {pending} søk · "
          f"avspilt: {len(checked)} · mangler rader: {len(missing)}")
    for lvl in LEVELS:
        picks = [(x["p"], x["onTime"]) for x in checked
                 if x["kind"] == "pick" and x["level"] == lvl and isinstance(x["p"], (int, float)) and not x["noData"]]
        print()
        print("\n".join(bucket_table(picks, f"Valgt reise, «{'Vanlig dag' if lvl == 'normal' else 'Viktig avtale'}»:")))
        shown = [x["withinShown"] for x in checked if x["kind"] == "pick" and x["level"] == lvl and x["withinShown"] is not None]
        if shown:
            print(f"  Fremme innen ankomsttiden vi viste: {sum(shown) / len(shown):.0%} av {len(shown)}"
                  f" (sikter mot {ARRIVAL_LEVEL[lvl]:.0%})")
        nod = [x["onTime"] for x in checked if x["kind"] == "pick" and x["level"] == lvl and x["noData"]]
        if nod:
            print(f"  Valgt uten data («vi vet ikke hvor ofte»): i tide {sum(nod) / len(nod):.0%} av {len(nod)}")
    allc = [(x["p"], x["onTime"]) for x in checked if x["kind"] == "cand" and isinstance(x["p"], (int, float))]
    print()
    print("\n".join(bucket_table(allc, "Alle forslag på lista (Vanlig dag; forslag samme dag henger sammen):")))
    return 0


if __name__ == "__main__":
    sys.exit(main())
