"""Transportmiddel fra Enturs linjeregister for linjer feeden kaller «buss».

Hvorfor (målt uke 48 2026 mot registeret): mange operatører sender ikke
vehicleMode, og ingest.py setter da «bus». Det gjorde Oslo-trikken og Bybanen
(196 000 rader), T-banen (193 000) og 55 båtlinjer (4 000) til buss — Oversikt
regnet dem med i bussstatistikken, og Topplister sine faner «T-bane» og «Båt»
var tomme.

Regelen er én: en rad VI har merket «bus» får registerets transportmiddel når
registeret sier trikk, T-bane eller båt — og blir «buss for tog»
(`railReplacementBus`, Enturs eget navn på undertypen) når registeret sier tog
eller erstatningsbuss. Ingen andre endres:
  - «bus» på en toglinje (GOA/SJN/VYG, 12 000 rader i uke 48) er
    erstatningsbuss — Vy sender «bus» for dem selv. Egen kategori fra
    2026-12-01 (Emilie), så de verken ser ut som tog eller blandes i busslista.
  - Flixbus (registeret: coach) forblir buss; vi har ingen egen coach-verdi.
  - Rader som allerede har et annet transportmiddel (tog, ferge, fly) røres ikke.
Båt heter «ferry» hos oss (SIRI) og «water» hos Entur, se CLAUDE.md.

Registeret hentes med én GraphQL-spørring og bufres i ENTUR_LINES_CACHE
(standard data/entur_lines.json) i 7 dager. Uten nett brukes en eldre buffer;
uten buffer endres ingenting (med en advarsel) — aldri en stopp i nattjobben.
"""
from __future__ import annotations

import json
import logging
import os
import time
import urllib.request
from pathlib import Path

log = logging.getLogger(__name__)

ROOT = Path(__file__).resolve().parent.parent
CACHE = Path(os.environ.get("ENTUR_LINES_CACHE", ROOT / "data" / "entur_lines.json"))
MAX_AGE_S = 7 * 86_400
JP_URL = "https://api.entur.io/journey-planner/v3/graphql"
CLIENT_NAME = "emiliemoldestad-sentur"

# Enturs transportMode -> vår vehicle_mode, for linjer vi har merket «bus».
RAIL_REPLACEMENT = "railReplacementBus"
FROM_REGISTER = {"tram": "tram", "metro": "metro", "water": "ferry", "rail": RAIL_REPLACEMENT}

_overrides: dict[str, str] | None = None


def _fetch() -> list[dict]:
    body = json.dumps({"query": "{ lines { id transportMode transportSubmode } }"}).encode()
    req = urllib.request.Request(JP_URL, data=body, method="POST", headers={
        "Content-Type": "application/json", "ET-Client-Name": CLIENT_NAME})
    with urllib.request.urlopen(req, timeout=60) as r:
        lines = json.load(r)["data"]["lines"]
    if len(lines) < 1000:  # registeret har ~4 700 linjer; et kort svar er en feil
        raise ValueError(f"bare {len(lines)} linjer i svaret")
    return lines


def register() -> list[dict]:
    """Linjeregisteret, fra buffer hvis den er fersk nok."""
    fresh = CACHE.exists() and time.time() - CACHE.stat().st_mtime < MAX_AGE_S
    if not fresh:
        try:
            lines = _fetch()
            CACHE.parent.mkdir(parents=True, exist_ok=True)
            CACHE.write_text(json.dumps({"data": {"lines": lines}}), encoding="utf-8")
            log.info("Linjeregister hentet fra Entur: %d linjer", len(lines))
            return lines
        except Exception as e:  # noqa: BLE001 — nettfeil skal ikke stoppe nattjobben
            log.warning("Kunne ikke hente Enturs linjeregister (%s)%s", e,
                        " — bruker eldre buffer" if CACHE.exists() else " — transportmiddel uendret")
    if not CACHE.exists():
        return []
    return json.loads(CACHE.read_text(encoding="utf-8"))["data"]["lines"]


def overrides() -> dict[str, str]:
    """line_ref -> vår vehicle_mode, for linjer der «bus» skal byttes ut."""
    global _overrides
    if _overrides is None:
        _overrides = {}
        for l in register():
            if l.get("transportSubmode") == RAIL_REPLACEMENT:
                _overrides[l["id"]] = RAIL_REPLACEMENT
            elif l.get("transportMode") in FROM_REGISTER:
                _overrides[l["id"]] = FROM_REGISTER[l["transportMode"]]
    return _overrides
