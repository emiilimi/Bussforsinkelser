"""Hvor ofte er en avgang innom samme plattform flere ganger (ringlinjer,
sløyfer), og hvor mye bommet den gamle sammenslåingen? Se STATUS.md 2026-12-06.

  python pipeline/analysis/ring_passings.py <rådag.parquet>

Rådagen er fetch_day(client, dato, OPERATORS) lagret med .to_parquet().
"""
import sys
from pathlib import Path
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import logging; logging.disable(logging.INFO)
from ingest import compute_delays, active_rows  # noqa: E402

raw = pd.read_parquet(sys.argv[1])
print("rå rader", len(raw))
df = active_rows(compute_delays(raw))
df = df[df["serviceJourneyId"].notna() & df["sequenceNr"].notna()]
key = ["serviceJourneyId", "lineRef", "directionRef", "stopPointRef", "vehicleMode"]
g = df.groupby(key, sort=False)
n_rows = g.size()
n_seq = g["sequenceNr"].nunique()
print("aktive rader", len(df), "grupper (= rader i journey_stop_daily)", len(n_rows))
print("grupper med >1 rad", int((n_rows > 1).sum()), " med >1 ulike sequenceNr (ekte flere passeringer)", int((n_seq > 1).sum()))
multi = n_seq[n_seq > 1].reset_index()
multi["op"] = multi["serviceJourneyId"].str.split(":").str[0]
print("rader berørt (passeringer)", int(n_rows[n_seq > 1].sum()))
print("per operatør (grupper):"); print(multi.groupby("op").size().sort_values(ascending=False).head(15).to_string())
print("per linje (grupper):"); print(multi.groupby("lineRef").size().sort_values(ascending=False).head(15).to_string())
print("avganger berørt", multi["serviceJourneyId"].nunique(), "av", df["serviceJourneyId"].nunique())

# Hvor stor er feilen? Forskjell mellom første passerings forsinkelse og snittet.
m = df.merge(multi[key], on=key)
m["d"] = m["delay_departure_min"].fillna(m["delay_arrival_min"])
m = m.sort_values(key + ["sequenceNr"])
first = m.groupby(key, sort=False)["d"].first()
mean = m.groupby(key, sort=False)["d"].mean()
last = m.groupby(key, sort=False)["d"].last()
err = (mean - first).abs()
print("|snitt - første passering| min: median %.2f  p90 %.2f  max %.1f" % (err.median(), err.quantile(.9), err.max()))
print("|siste - første| min: median %.2f  p90 %.2f" % ((last - first).abs().median(), (last - first).abs().quantile(.9)))
# Rutetid mellom passeringene
m["aimed_any"] = m["aimed_dep_ts"].fillna(m["aimed_arr_ts"])
span = (m.groupby(key, sort=False)["aimed_any"].max() - m.groupby(key, sort=False)["aimed_any"].min()).dt.total_seconds() / 60
print("minutter mellom første og siste passering: median %.0f  min %.0f  max %.0f" % (span.median(), span.min(), span.max()))
# Duplikater med SAMME sequenceNr (feed-dubletter)
same = (n_rows > 1) & (n_seq == 1)
print("grupper med dubletter av samme sequenceNr", int(same.sum()))
