# Bussforsinkelser — Prosjektnotater for Claude

Denne filen lastes automatisk inn i kontekst ved oppstart. Hold den oppdatert.
Se også: `STATUS.md` (endringslogg, funksjonsstatus), `ARCHITECTURE.md` (detaljert skjema, sideinfo).

---

## Prosjektoversikt

Nettsted for historisk forsinkelsesstatistikk for bussruter i Norge.
**Stack**: React 19 + Recharts + Leaflet (frontend), Express 5 + better-sqlite3 + Drizzle ORM (backend), Python pipeline (BigQuery → SQLite).
**Routing**: wouter (ikke React Router).
**Styling**: Tailwind CSS 4 + shadcn/ui (Radix-basert).
**Visuelt uttrykk (2026-12-08, stil «Lesbar»)**: Figtree — også for
`font-mono`/tall, null uten strek (ikke Atkinson: skråstrek-nullen lignet Ø); kjølig lys grå bakgrunn, hvite kort, fjordblå
hovedfarge (`--primary`/`--fjord`: meny, knapper, overskrift), radius 10 px,
kort uten skygge. Linjebrikker via `lineChip()` (`components/mode-icon.tsx`) —
ikke svarte brikker: buss og Bybanen i operatørens farge (egen tabell
`OPERATOR_BUS_COLOURS` → Enturs `line.presentation.colour`, som bare Ruter,
Vy, NOR-WAY, Flix og AKT har → `--mode-bus`), resten i transportmiddelets farge. Søkeskjemaet er bygget
som Entur/Ruter: etikett inne i Fra/Til-feltet, én tidsknapp, «Viktig avtale»
som avkrysning, én oppsummeringslinje etter søk. Ikke store valgknapper med
undertekst, små etiketter i versaler over felt, fargede «pill»-merker,
gradienter, skygger eller pynte-ikoner (skjold, gnister) — det var det som
gjorde siden «AI-generert». Stilprøvene ligger i `prototypes/stilprover/`.
Se STATUS.md 2026-12-08 (3).
**Datahenting**: React Query med `staleTime: Infinity`, `refetchOnWindowFocus: false`, `retry: false`.

---

## Filstruktur — komplett

```
client/src/
  pages/
    dashboard.tsx          /            Daglige nøkkeltall, trend, linje-leaderboard
    journey-details.tsx    /journey     Linjeanalyse: stat-kort, dagstrend, timesprofil, stopp-profil, reiseprofil
    stop-analysis.tsx      /stops       Stoppanalyse: søk, trend, timesprofil, linjer ved stopp
    worst-lists.tsx        /worst       Topplister: dager, stopp, pålitelighet
    delay-map.tsx          /map         Leaflet-kart med fargede stoppmarkører
    passengers.tsx         /passasjerer Passasjertellinger (beta, bak VITE_PAX_BASE_URL): belegg, passasjertimer tapt, stoppkart
    trip-planner.tsx       /reise       Reiseplanlegger: Entur JP v3, DuckDB-WASM persentiler (P50/P80/P95-avkryssing), reiseanalyse-popup m/ "Vis data"-historikk, plan-tre («rekker du byttet / mister du byttet»), metodeboks
    not-found.tsx          *            404-side
  components/
    layout.tsx             Sidebar, nav, regionvelger, NLOD-attribusjon
    data-quality-banner.tsx  Outlier/missing-time varsler
    scrollable-chart.tsx   useYAxisDrag: dra-bar Y-akse for grafer
    delay-percentiles.tsx  DuckDB-WASM P50/P80/P95 persentilkort
    trip-settings.tsx      Innstillinger på /reise: personlige valg som huskes («Tid til å bytte» 0–10 min — erstatter knappe bytter + overgangsglideren, «Løp hvis du må» — byttene regnes med løping 12 km/t, universell utforming). Gangfart står i Filtre (trip-planner.tsx)
    crowd-badge.tsx        «Hvor full er bussen?»-merker (reiseplanlegger-legg, avgangstavle)
    pax-stop-map.tsx       Stoppkart på /passasjerer (lazy Leaflet)
    share-button.tsx       Del/kopier-knapp som aldri feiler stille (lib/share.ts) — bruk denne, ikke navigator.share/clipboard direkte
    tap-tip.tsx            Forklaringsboble som virker ved trykk (InfoTip bygger på den) — ikke Radix Tooltip for innhold som må leses
    ui/                    shadcn/ui (60+ filer)
  lib/
    pax.ts                 Passasjertall: typer, hooks, paxDepKey(), legLoad(), crowdLevel(), PAX_ENABLED
    transfer-data.ts       Overgangsfiler fra R2: overgangs-gap, persentiler og legg-tider uten DuckDB
    line-shards.ts         Linjefiler fra R2: Linjeanalysens /distribution (standardvisningen) uten DuckDB
    trip-model.ts          Overgangs-/ankomstmodell: kildebelagte linjer (Bybanen), marginal-estimat, blanding m/ plan B, beslutningsregel
    live-model.ts          Sanntid: legg med realtime bruker Enturs prognose + målt prognosefeil (PROGNOSIS_ERROR, per transportmiddel × prognosert forsinkelse × horisont; for buss vist < 2 min sen også delt på hvor sen avgangen VANLIGVIS er — PROGNOSIS_ERROR_GIVEN_USUAL, STATUS.md 2026-12-12), ikke historikk oppå; uten sanntid forankres historikken i rutetiden (aimed*). Bytter med sanntid veier i tillegg inn de målte dagene, flyttet til dagens prognose (STATUS.md 2026-12-07 (2))
    trip-shared.ts         Delte trip-typer + overgangs-gap-SQL (specific/fallback UNION), legStops(), probFromGaps()
    queryClient.ts         React Query config + apiRequest() wrapper
    RegionContext.tsx       Region/operator state (localStorage-persist)
    regionCoords.ts        Kartsentrum + zoom per region
    date-utils.ts          Norske datoformat (formatDateNO, lineNumber, etc.)
    utils.ts               cn() (tailwind merge), formatStopName()
    mockData.ts            Testdata for utvikling
  hooks/
    use-mobile.tsx         Media query (<768px)
    use-toast.ts           Toast-notifikasjoner
    use-duckdb.ts          Singleton DuckDB-WASM initialisering
    use-parquet-query.ts   Parquet manifest + registrering + SQL query-funksjon

server/
  index.ts         Express bootstrap, logging, error handler
  routes.ts        38+ API-endepunkter inkl. trip, geocoder, parquet (se STATUS.md)
  storage.ts       37 DB-funksjoner (Drizzle + raw better-sqlite3)
  vite.ts          Vite dev-server middleware (HMR via /vite-hmr)
  static.ts        Produksjons-serving av dist/public

shared/
  schema.ts        14 Drizzle ORM-tabelldefinisjoner

pipeline/          (Python)
  db_setup.py              Skjema-opprettelse (WAL mode)
  ingest.py                Daglig BQ → SQLite (alle upserts + profil/leaderboard rebuild)
  backfill.py              Historisk måned-for-måned ingest (importerer fra ingest.py)
  populate_stops.py        NSR quay-koord + stop_place_ref + platform_code fra BQ (kanonisk, alle operatører)
  populate_stop_places.py  Skyss GTFS stops.txt — kun NULL-felter (fallback for SKY-spesifikke gaps)
  populate_line_names.py   NeTEx XML (SKY) eller DB-derivert (andre) → line_name
  export_parquet.py        journey_stop_daily → ukentlige .parquet (ZSTD)
  passenger_stats.py       Passasjertellinger (samferdselsdata.no) × forsinkelser → data/pax-out/ (månedlig, manuelt)
  upload_pax.py            pax-out → R2 pax/ (krever --confirm-license)
  transfer_shards.py       Overgangsfiler per plattform → transfer/ (kalles av aggregate_stats.py)
  check_transfer_parity.py Paritetssjekk: overgangsfilene mot DuckDB-SQL-en på ekte overganger
  line_shards.py           Linjefiler → lines/ (kalles av aggregate_stats.py --only lines)
  check_line_parity.py     Paritetssjekk: linjefilene mot apiLineDistribution-SQL-en
  backtest_marginal.py     Backtest av marginal-estimatet (grunnlag for MARGINAL_PRIOR_DAYS i trip-model.ts)
  replay_trips.py          Revisjon: spiller av reiseforslag (flere overgangsmarginer) mot faktiske forsinkelser; korpus i replay_corpus.json
  triplab/                 Reiselaboratoriet: hundrevis av trekte reiser (SSB-befolkning) søkt + spilt av; app_compare, entur_estimates (Enturs empiricalDelay/prognose mot våre data). Se README der
  check_data.py            Manuell BigQuery/SQLite-inspeksjon

data/
  bussforsinkelser.db    Hovedbase (SQLite, WAL mode)
  stop_coords.json       BQ-cache for populate_stops.py (30d auto-stale)
  diagnostics/           Per-dag realtime-coverage JSON
  parquet/               Ukentlige Parquet-filer (YYYY-WXX.parquet)

netex/sky/             NeTEx XML for Skyss (linjenavn)
gtfs-legacy/sky/       GTFS stops.txt (stopp-plattformer)
```

---

## Pipeline — kjørerekkefølge

### DB-recreate (full)
```powershell
del data\bussforsinkelser.db
python pipeline/db_setup.py
python pipeline/populate_stops.py                # leser fra cache (ingen BQ)
python pipeline/populate_stop_places.py          # leser GTFS → stop_place_ref/platform_code
# Eksplisitt liste av dager:
foreach ($d in @("2026-03-07","2026-03-08","2026-03-09")) {
    Write-Host "=== $d ===" -ForegroundColor Cyan
    python pipeline/ingest.py $d
}
python pipeline/populate_line_names.py --operator SKY --apply   # NeTEx-basert
python pipeline/populate_line_names.py --apply                  # DB-derivert for resten
```

### Ingest flere dager (datointervall)
```powershell
# Backfill et intervall (fra→til, inklusiv). Stopper ved første feil.
$from = [datetime]"2026-05-15"
$to   = [datetime]"2026-05-21"
for ($d = $from; $d -le $to; $d = $d.AddDays(1)) {
    $s = $d.ToString("yyyy-MM-dd")
    Write-Host "=== $s ===" -ForegroundColor Cyan
    python pipeline/ingest.py $s
    if ($LASTEXITCODE -ne 0) { Write-Host "FEIL på $s" -ForegroundColor Red; break }
}
```
For lange perioder (>2 uker), bruk heller `pipeline/backfill.py` som batcher mot BigQuery måned-for-måned (billigere BQ-scan).

### Daglig nightly-jobb
```powershell
python pipeline/ingest.py                # default: gårsdagens dato
python pipeline/export_parquet.py        # eksporter nye/ufullstendige uker
```

**Reise-siten (det som faktisk er i produksjon)** kjøres av Windows Task
Scheduler på denne PC-en, 05:00 daglig (eller når PC-en våkner):
`scripts/nightly_reise.ps1` (registrert av `scripts/register_tasks.ps1`).

**Publiseres i biter (2026-10-31)** — PC-en er ofte bare på 2–3 timer:
1. Alle manglende dager hentes (`ingest_lite.py <dato>`), så ÉN
   `export_parquet.py` (en ukefil skrives om i sin helhet, ~6 min for en full
   uke — per dag ville gitt flere eksporter/opplastinger av samme fil).
   Hentede dager er trygge i `reise.db` selv om PC-en slås av.
2. `aggregate_stats.py --only <steg> --skip-fresh` + `upload_to_r2.py --only
   <del> --prune` for hvert steg: `transfer` (lastes opp SAMMEN med
   ukefilene: `--only parquet,transfer`) → `summary` (Oversikt/Topplister) →
   `stops` (Stoppanalyse) → `names`. Ukefilene venter på overgangsfilene fordi
   reiseplanleggeren faller tilbake til DuckDB når manifestet er mer enn
   `TRANSFER_MAX_LAG_DAYS` (5) dager nyere enn `transfer/index.json`
   (`transferCovers`). Feiler overgangssteget, lastes ukefilene opp alene —
   før 2026-11-25 sendte det ALL statistikk til DuckDB allerede etter én dag.
3. `--skip-fresh` (`.aggregate_state.json` i PARQUET_DIR) hopper over steg som
   alt er bygget fra de samme ukefilene, så en avbrutt kjøring fortsetter.
Et steg som feiler stopper ikke de andre; natten meldes som feilet til slutt.
**Lukket lokk** gir «moderne ventemodus»: prosessene går videre, men strupet
~50× (31.10: én omgang overgangsfiler ~2 t mot 1,5 min), og fristene er
veggklokke. Med lokk åpent + strøm: transfer ~8, summary ~5, stops ~7, names
~6 min. Vaken-kravet i skriptet hindrer ikke lokk-hvile. På strøm ber
skriptet også om `ES_DISPLAY_REQUIRED` (2026-11-28): på denne S0ix-maskinen
holder ikke `ES_SYSTEM_REQUIRED` alene den våken når skjermen slukkes. På
batteri gjøres det ikke (loggen sier fra), og da kan den fortsatt sove —
28.11 sov den 12 timer midt i opplastingen, og retry-en tok resten.
Loggen skrives først når et steg er FERDIG — en logg som slutter brått kan
bety «kjører» (se om python bruker CPU / `reise.db-wal` endres) eller «drept»
(System-loggen: 1074 omstart, 41/6008 strømbrudd, 42 hvilemodus).

Logg per natt i `logs/reise-YYYY-MM-DD.log` — **sjekk den først** når noen spør om
«dagens ingest». Status: `Get-ScheduledTask -TaskName 'Bussforsinkelser Reise
nightly' | Get-ScheduledTaskInfo`. Produksjonens ferskhet sjekkes uavhengig
med `curl https://parquet.sentur.no/stats_summary.json` (`dates.max`).

**Hull tas igjen automatisk (2026-10-20).** Nattjobben henter ikke bare
gårsdagen: `pipeline/missing_dates.py` finner dager uten rader de siste 7
dagene, og de hentes etter gårsdagen, eldste først. Se planen uten å hente:
`scripts/nightly_reise.ps1 -DryRun`. Faller en dag ut av 7-dagersvinduet,
må den etterfylles for hånd (`ingest_lite.py <dato>` + `export_parquet.py
--week` + `aggregate_stats.py` + `upload_to_r2.py --prune`).

**⚠️ FELLE 3 — et steg som logger mer enn ~4 KB.** `nightly_reise.ps1`
omdirigerer barnets stdout/stderr. Fram til 2026-09-02 ble rørene lest først
etter at barnet avsluttet; et rør har ~4 KB buffer, så et steg som logget mer
blokkerte for alltid og ble drept på fristen («hang»). Nå tømmes rørene
fortløpende (`ReadToEndAsync` før venteløkka) — men logg likevel ikke én
linje per fil i løkker over tusenvis av filer; `upload_to_r2.py` logger
én linje per 250 shards. Se STATUS.md 2026-09-02.

**Minne i `aggregate_stats.py`**: DuckDB konfigureres i `configure_duckdb()`
(`STATS_DUCKDB_MEMORY` default 8GB, `STATS_DUCKDB_TEMP` spill-mappe,
`STATS_DUCKDB_THREADS`). Uten dette var grensa 80 % av RAM og en vegg — OOM
1. og 2. september 2026. `build_stop_detail_shards` gjør 3 parquet-skann, og
`COUNT(*)` per (stopp, dato) er lik `COUNT(DISTINCT service_journey_id)` fordi
(date, service_journey_id, stop_ref) er primærnøkkel (målt: 0 duplikater).

### Populering av stoppdata (sjelden)
```powershell
python pipeline/populate_stops.py --refresh      # BQ-kall, oppdater cache + DB
python pipeline/populate_stop_places.py          # GTFS → plattform-metadata
```

### ⚠️ FELLE 4 — PowerShell-skript må være ren ASCII
Windows PowerShell 5.1 (`powershell.exe`, som Task Scheduler kjører) leser
`.ps1`-filer UTEN BOM som ANSI (cp1252), ikke UTF-8. Æ/ø/å, «», — og → i et
skript blir da til søppel — også i strenger som brukes som NAVN: oppgaven
«Bussforsinkelser løftelogg» ble registrert som «Bussforsinkelser lÃ¸ftelogg»
og var umulig å finne igjen med riktig navn (2026-11-30). Skriv `.ps1` i ren
ASCII (o for ø, a for å, ae for æ, " for «»). Sjekk:
`python -c "import sys;s=open(sys.argv[1],encoding='utf-8').read();print([c for c in s if ord(c)>127])" fil.ps1`
→ skal gi `[]`. (Alternativt: lagre med UTF-8 BOM — men ASCII er det som
alltid virker.)

### Løfteloggen (fra 2026-12-01) — holder løftene?
`scripts/promises_daily.ps1`, planlagt oppgave **«Bussforsinkelser loftelogg»**
07:30 daglig (registrert med `scripts/register_promises_task.ps1`; kjør den som
administrator for S4U, ellers kjører den bare når du er logget inn).
1. `pipeline/promises/log_promises.mjs` åpner den ekte appen (preview-siten,
   `PROMISES_BASE`) i hodeløs Chrome, søker 40 av 200 faste reiser
   (`pipeline/promises/panel.json`, rullerer hver 5. dag) og lagrer svaret fra
   `window.__reiseDebug` for «Vanlig dag» og «Viktig avtale».
2. `pipeline/promises/check_promises.py` spiller av hvert løfte på dagen det
   gjaldt (replay_trips sin avspilling, `Observed(only_dates=…)`) når
   nattjobben har hentet dagen, og skriver kalibreringen.
Data i `data/promises/` (gitignored): `promises-*.jsonl`, `checked.jsonl`,
`report-*.txt`, `run-*.log`. Endrer du `__reiseDebug` i trip-planner.tsx, må
loggen fortsatt finne `kind`, `leaveHHMM`, `promise`, `pickLegs`, `candidates[].legs`.

---

## Pipeline-skript detaljer

### `ingest.py`
**Kjøres daglig**. Henter én dag fra BigQuery, beregner forsinkelse, skriver til 8+ tabeller.

**Hovedfunksjoner**:
- `fetch_day(client, date)` — BQ-spørring for én dato
- `compute_delays(df)` — Beregner delay_min, delay_arrival_min, delay_departure_min, dwell_time_sec. Normaliserer vehicleMode (NULL→"bus"), filtrerer non-NSR stopp.
- `upsert_daily_summary()` — Buss-only daglig oversikt
- `upsert_line_daily()` — Per linje/retning/modus
- `upsert_stop_daily()` — Per stopp/retning/modus
- `upsert_line_hourly_raw()` / `upsert_stop_hourly_raw()` — Time-buckets
- `upsert_journey_stop_weekly()` — 13-ukers rullende, vektet snitt (ON CONFLICT merge)
- `upsert_journey_stop_daily()` — 90-dagers rullende, rå observasjoner
- `upsert_data_quality_log()` — Outliers (>±120 min), missing times
- `refresh_line_hourly_profile()` / `refresh_stop_hourly_profile()` — 30d rullende snitt
- `refresh_leaderboards()` — All-time leaderboard + worst 100 days
- `log_realtime_coverage()` — JSON til `data/diagnostics/`

**Env-variabler**: `BQ_TABLE`, `BQ_OPERATOR` (default "SKY"), `DATABASE_PATH`, `LOG_LEVEL`

### `populate_stops.py`
Henter fra BQ (`quays_last_version` × `stop_places_last_version`). Cache i `data/stop_coords.json` (30d).
Lagrer nå **6 felter** per quay: `stop_ref`, `stop_name`, `lat`, `lng`, `stop_place_ref`, `stop_place_name`.
`stop_place_ref` (NSR:StopPlace:X) hentes direkte fra BQ `q.stopPlaceRef` — dekker alle quays.
- Uten `--refresh`: leser kun cache → DB (ingen BQ-kall)
- Med `--refresh`: BQ → cache → DB
- **VIKTIG**: Etter kodeendring må `--refresh` kjøres én gang for å oppdatere cachen med nye felter.

### `populate_stop_places.py`
Skyss GTFS-fallback. Leser `gtfs-legacy/sky/stops.txt`.
**Kanonisk kilde er nå `populate_stops.py` (NSR via BQ)** — dette skriptet er valgfritt og
oppdaterer kun `stop_place_ref` / `platform_code` / `stop_place_name` der NSR-data
er NULL (bruker `COALESCE` slik at NSR-data aldri overskrives).
**Krever** at `populate_stops.py` har kjørt først.

### `populate_line_names.py`
To strategier:
- **SKY**: Parser NeTEx XML fra `netex/sky/`
- **Andre** (SOF, FIR, etc.): Deriverer fra `journey_stop_weekly` (vektet terminus)

Oppdaterer `line_name` i: `line_daily`, `line_hourly_raw`, `line_hourly_profile`, `leaderboard_lines`.

### `backfill_operator.py`
Etterfyller ÉN eller flere `dataSource`-koder over et datointervall, uten å røre
rader som allerede ligger der (`upsert_journey_stop_daily` er ren
INSERT … ON CONFLICT DO UPDATE — en flyrad og en bussrad kan ikke kollidere).

Bruk denne, ikke `ingest_lite.py <dato>` med `BQ_OPERATOR`, fordi den siste
avbryter på `MIN_EXPECTED_ROWS` (300 000; én dag fly er ~1 100 rader) og kjører
prune + VACUUM per dag (minutter hver gang på en 6 GB base).

```powershell
$env:DATABASE_PATH = "data/reise.db"
$env:PARQUET_DIR   = "data/reise-parquet"
$env:R2_ENV_FILE   = "r2.reise.env"

# 1. Sjekk først (henter, men skriver ikke):
python pipeline/backfill_operator.py --operator AVI --from 2026-07-31 --to 2026-08-13 --dry-run
# 2. Kjør:
python pipeline/backfill_operator.py --operator AVI --from 2026-07-31 --to 2026-08-13
# 3. Bygg ukefilene på nytt for BERØRTE uker, kjør aggregatene, og last opp:
python pipeline/export_parquet.py --week 2026-W32
python pipeline/aggregate_stats.py       # ELLERS blir Oversikt/Topplister uendret
python pipeline/upload_to_r2.py --prune
```

**⚠️ FELLE 2 — `aggregate_stats.py` MÅ kjøres på nytt.** Parquet driver
Linjeanalyse og kart (DuckDB leser filene direkte), men Oversikt, Topplister
OG Stoppanalyse leser ferdigaggregerte artefakter. Hopper du over steget,
dukker de etterfylte radene opp noen steder og ikke andre — og `upload_to_r2`
laster villig opp de GAMLE JSON-filene uten å klage.

`aggregate_stats.py` skriver (2026-08-27):
`stats_summary.json`, `stats_stops_map.json`, `stats_line_names.json` og
`stops/<shard>.json` — sistnevnte er Stoppanalysens datagrunnlag, 2000
shardfiler à ~180 KB. Uten dem faller Stoppanalyse tilbake til DuckDB i
nettleseren, som er korrekt men tar ~40 s kaldt (se STATUS.md 2026-08-27).
Shardnøkkelen er `crc32(stopPlaceRef) % 2000` og MÅ være identisk i
`pipeline/aggregate_stats.py` (`shard_of`) og `client/src/lib/stop-detail.ts`
(`shardOf`) — endrer du `STATS_STOP_SHARDS` må begge følge med, og gamle
shardfiler ryddes av `upload_to_r2.py --prune`.

**Kun ÉN parquet-familie leses.** `export_parquet` skriver hver uke to ganger
(`-by-line` og `-by-stop`, samme rader ulikt sortert). Et blankt `*.parquet`
leste alt dobbelt — dobbelt minne (OOM på 11 uker) og dobbel `COUNT(*)`.

**⚠️ FELLE i steg 3**: `export_parquet` nekter å overskrive en ukefil med en
versjon som dekker FÆRRE dager (vern mot datatap). Basen har bare 14 dagers
vindu, så for den ELDSTE uka i intervallet har den typisk 2–3 av ukas 7 dager,
og eksporten hopper stille over den uka («Exported 0 rows»). Da må de nye
radene FLETTES inn i den eksisterende fila i stedet — se STATUS.md 2026-08-14
for hvordan det ble gjort for W31 (les fila med pyarrow, `concat_tables` med de
nye radene, skriv tilbake med `write_sorted_family` fra `export_parquet`).

**Ikke etterfylt ennå: `BFO` og `TEL`** (to små fergekilder lagt til i
operatørlista 2026-08-14, virker bare framover). Samme oppskrift:
`--operator BFO,TEL --from ... --to ...`

### `export_parquet.py`
Eksporterer `journey_stop_daily` til `data/parquet/YYYY-WXX.parquet` (ZSTD).
- Uten args: eksporter alle nye + nåværende (ufullstendig) uke
- `--all`: re-eksporter alt
- `--week 2026-W15`: én spesifikk uke

### `backfill.py`
Måned-for-måned historisk import. Importerer alle funksjoner fra `ingest.py`.
**OBS**: Hver måned ≈ 1-5 GB BQ-scan. Maks 5-10 mnd per kalendermåned (free tier 1 TB/mnd).

---

## Day type (april 2026)

Hver ingest-dag får en `day_type` av `pipeline/day_type.py`:
- `may17` (17. mai — egen pga. parade og kraftig avvikende rutemønster)
- `holiday` (norsk helligdag, fra `holidays`-pakken)
- `sunday` / `saturday` / `weekday`

Prioritetsrekkefølge: may17 > holiday > sunday > saturday > weekday.

Lagres som kolonne på `journey_stop_daily`, `worst_days`, og som del av PK på `line_hourly_profile` + `stop_hourly_profile` (5x rader, men mer presise snitt). Profile-tabellene må re-bygges per day_type.

Backend filtrerer via `?dayType=weekday`, `?dayType=weekday,saturday`, eller `?dayType=all` (default = ingen filter) på `/api/line/:ref`, `/api/journey`, `/api/stop/:ref`, `/api/worst-days`. `getJourneyProfile()` faller tilbake til `journey_stop_daily` når filter er satt (siden `journey_stop_weekly` ikke har day_type). Frontend bruker det ikke ennå.

## Multimodal (oppdatert 2026-08-09 mot faktiske data)

`INCLUDED_MODES = {bus, coach, tram, metro, rail, water}` (definert både i `pipeline/ingest.py` og `server/storage.ts`). Bus-only-filtre er fjernet fra alle aggregeringer. `client/src/components/mode-icon.tsx` har `<ModeIcon>` og `MODES_WITH_DELAY_DATA`.

**Vi henter ALLE operatører, ikke bare Skyss.** Målt på R2 for uke 31–32 2026:
23 operatør-prefikser, der RUT (5,0 mill. rader) er større enn SKY (1,9 mill.).
Så ikke bruk Skyss som utgangspunkt når du beskriver datagrunnlaget.

Faktisk `vehicle_mode`-fordeling samme periode:

| mode | rader | linjer |
|---|---|---|
| `bus` | 14 422 117 | 1445 |
| `rail` | 150 793 | 34 |
| `ferry` | 98 741 | 141 |
| `tram` | 14 940 | 1 |

Altså: **tog, båt og trikk HAR observasjoner** — påstanden om at de «er
forberedt men har ingen rader ennå» var feil og ble gjentatt i flere dokumenter.

**Navnefelle — `ferry` vs `water`**: SIRI ET-feeden (og dermed vår parquet)
bruker `ferry`, mens Entur Journey Planner returnerer `water` for de samme
båtrutene. Sammenlikner du Entur-legg mot vår `MODES_WITH_DELAY_DATA` må
BEGGE med, ellers ser båt ut som «ingen data» selv om dataene finnes.

**Navnefelle 2 — T-bane er `bus` hos oss, `metro` hos Entur (2026-10-26).**
Ruter sender ikke `vehicleMode`, så `fillna("bus")` stempler T-banen
(RUT:Line:1–5, ~60 000 rader per linje på to uker) som `bus`. Entur Journey
Planner sier `metro`. `metro` manglet i `MODES_WITH_DELAY_DATA`, så ALLE
T-bane-legg fikk «ingen data» i reiseplanleggeren selv om dataene fantes.
Lista slår opp Enturs navn — legg til aliaset der, ikke endre dataene.
**Rettet i dataene fra 2026-12-01** (`pipeline/line_modes.py`): en rad VI har
merket `bus` får Enturs linjeregister sitt transportmiddel når registeret sier
trikk, T-bane eller båt (`tram`/`metro`/`ferry`) — i `compute_delays()` for nye
dager, i `aggregate_stats.py` (visningen `delays_mode`) for eldre ukefiler, og i
nettleserens DuckDB-spørringer via `lineModes` i `stats_summary.json`. `bus` på
toglinjer blir `railReplacementBus` («Buss for tog», egen kategori fra
2026-12-01, ~600 avganger per hverdag); Flixbus (`coach`) forblir `bus`. Registeret
bufres i `data/entur_lines.json` i 7 dager; uten nett og buffer endres ingenting.

**`coach`**: finnes ikke som egen verdi i dataene våre (ekspressbusser ligger
under `bus`), men Entur bruker `coach` i reiseforslag. `mode-icon.tsx` merker
den «Flybuss» — misvisende, `coach` er ekspress-/langdistansebuss generelt.

**Fly (`AVI`) — lagt til 2026-08-14.** Avinors sanntidsdata har ligget i samme
SIRI ET-feed hele tiden, men `AVI` manglet i `_ALL_OPERATORS` og ble derfor
kastet. Målt 2026-08-11: 1 134 rader, 511 avganger, 46 flyplasser, alle på
`NSR:`-quays; 623 rader med både planlagt og faktisk avgang (resten er
naturlig — startflyplassen har ingen ankomst, endeflyplassen ingen avgang).

To ting å vite:
- `vehicleMode` er ALLTID NULL for AVI. Fly settes derfor eksplisitt fra
  `dataSource == "AVI"` FØR den generelle `fillna("bus")`. En generell
  fillna til fly ville stemplet >1 mill. bussrader per dag som fly — RUT og
  SKY lar også feltet stå tomt for buss.
- Mode-verdien er `air` (`AIR_MODE` i `ingest.py`) — samme verdi som SIRI og
  Entur Journey Planner bruker. Bevisst valg: da slipper vi et alias-par til
  ved siden av `ferry`/`water`.

I motsetning til Skyss er avgangs-IDen STABIL over dager: siste ledd av
`AVI:ServiceJourney:DX568-03-1284178164` var uendret for alle kontrollerte
avganger 9.–11. august, så `stableSjId()` virker og per-avgang-historikk
(«hvor ofte er akkurat mitt fly forsinket?») er mulig.

`vehicleMode = NULL` → `fillna("bus")` i `compute_delays()` (`ingest.py`, som
`ingest_lite.py` gjenbruker). Det gjelder generelt, ikke bare Skyss.

---

## Passasjertellinger (samferdselsdata.no) — beta, AV som standard

Enturs månedlige passasjertellinger ligger i en offentlig GCS-bøtte:
`https://storage.googleapis.com/ent-sdno-prd-paxcount-public/` (rå-filer
`kol/ ost/ tro/` med `trip_id` = ServiceJourney-id). Dekker Kolumbus, Østfold
kollektivtrafikk, Svipper og Vy — **ikke Skyss eller Ruter**.

- **Lisens: tillatelse innhentet 2026-10-07** (Emilie, etter forespørsel til
  Entur — samferdselsdata.no oppgir selv ingen lisens). Funksjonen er PÅ i
  produksjon: `pax.ts` bruker `<VITE_PARQUET_BASE_URL>/pax` når
  `VITE_PAX_BASE_URL` ikke er satt. Nødbryter: `VITE_PAX_DISABLED=1` ved bygg.
  Siden viser fortsatt kildens egne forbehold (kortet «Om passasjertallene»)
  med lenker — hold det i takt med dokumentasjonen deres.
- Pipelinen skriver til `data/pax-out/` (ikke `PARQUET_DIR`, som nattjobben
  laster opp fra), og `upload_pax.py --confirm-license` laster opp til R2
  `pax/`. **Ikke i nattjobben**: kjør begge manuelt når samferdselsdata.no har
  publisert en ny måned (bøtta oppdateres rundt den 25.).
- Kjøring lokalt: `PARQUET_DIR=data/reise-parquet PAX_OUT_DIR=client/public/pax-dev
  python pipeline/passenger_stats.py`, deretter `VITE_PAX_BASE_URL=/pax-dev`
  (mappa er gitignored). Se STATUS.md 2026-10-05.
- **⚠️ Git Bash omskriver `/pax-dev`** til `C:/Program Files/Git/pax-dev` i
  env-variabler (MSYS-stikonvertering) — bygg da med `MSYS_NO_PATHCONV=1`,
  ellers henter siden `file:///…/summary.json` og viser «fant ikke data».
  Verifisert 2026-10-06: prod-bygg uten `VITE_PAX_BASE_URL` gir 404 på
  /passasjerer og ingen menylenke.

## Datakilde og operatør-quirks

### BigQuery-tabell
`ent-data-sharing-ext-prd.realtime_siri_et.realtime_siri_et_last_recorded`

**BQ-kolonner** (bekreftet i bruk):
- `serviceJourneyId` — stabil NeTEx-ID per rutet avgang
- `sequenceNr` — stopperekkefølge langs ruten
- `stopPointRef` — `NSR:Quay:12345`
- `lineRef` — `SKY:Line:6` (operatørkode embedded)
- `dataSource` — `SKY`, `SOF`, `FIR`, etc.
- `vehicleMode`, `aimedDepartureTime`, `departureTime`, `aimedArrivalTime`, `arrivalTime`
- `journeyCancellation`, `dayOfTheWeek`, `operatingDate`, `directionRef`

### Skyss (SKY) quirks
- **Bybanen (`SKY:Line:1`/`SKY:Line:2`) har ingen ekte sanntidsmålinger.** De
  få dagene med mange rader har forsinkelse nøyaktig 0,0 på alle rader
  (rutetider). Reiseplanleggeren bruker Bybanen AS sine publiserte tall
  (`REFERENCE_LINES` i `lib/trip-model.ts`) og ignorerer egne rader. Ikke bruk
  Bybane-radene som «målt punktlighet» noe sted.
- **`serviceJourneyId` er IKKE stabil over dager.** Formatet er
  `SKY:ServiceJourney:{linje}-{datasettversjon}-{avgang}`, og det MIDTERSTE
  leddet endres nesten daglig når ruteplanen republiseres. Samme 10:00-avgang
  på linje 20 hadde 23 ulike id-er på 35 dager; 38,9 % av alle id-er finnes på
  kun én dato. **Skal du matche "samme faktiske avgang" på tvers av dager, bruk
  SISTE ledd** (`stableSjId()` i `lib/trip-shared.ts`) — det bytter kun ved ekte
  ruteendring. Å matche på hele id-en gir ~1 dag og feiler stille. Se STATUS.md
  2026-07-23 for hvordan dette gjorde all overgangsstatistikk pool-basert.
- **Ekko-avganger**: av og til kommer en hel ekstra kopi av Skyss-dagen med
  avgangs-id UTEN kodeverk (`20952949_202833`), mest med forsinkelse 0,0.
  `compute_delays()` kaster id-er uten «:» (2026-11-28, se STATUS.md).
- `vehicleMode = NULL` → buss (`fillna("bus")`). Dette er GENERELL kode, ikke
  Skyss-spesifikt. Se «Multimodal» over for faktisk mode-fordeling — påstanden
  om at «kun ferge er eksplisitt tagget» stemte ikke: også `rail` og `tram`
  kommer tagget.
- `stopPointName` alltid NULL → navn fra `stop_coords` via BQ + GTFS
- Ghost-linjer (1200, 3260) har numeriske Rutebanken-IDs → filtreres av `NSR:`-sjekken
- Dwell time filtrert: [0, 600] sek (rejects negative + >10min)

### Operatør-kolonne strategi
| Tabeller | Strategi |
|---|---|
| `line_daily`, `line_hourly_*`, `leaderboard_lines`, `journey_stop_weekly/daily` | Operator embedded i `line_ref` prefix (`SKY:`, `SOF:`) |
| `stop_daily`, `stop_hourly_*`, `worst_days`, `daily_summary` | Egen `operator`-kolonne i PK |

---

## Database (SQLite)

### Tabellformål

| Tabell | PK | Historikk | Brukes til |
|---|---|---|---|
| `daily_summary` | (date, operator) | Ubegrenset | Dashboard-kort, trend |
| `line_daily` | (date, line_ref, direction_ref, vehicle_mode) | Ubegrenset | Linje-leaderboard, linjeanalyse |
| `stop_daily` | (date, stop_ref, direction_ref, vehicle_mode, operator) | Ubegrenset | Stopp-leaderboard, dagsvis trend |
| `line_hourly_raw` | (date, line_ref, direction_ref, hour) | Ubegrenset | Mellomdata for profil |
| `line_hourly_profile` | (line_ref, direction_ref, hour) | 30d rullende | Timesgraf linjeanalyse |
| `stop_hourly_raw` | (date, stop_ref, hour, direction_ref, operator) | Ubegrenset | Mellomdata for profil |
| `stop_hourly_profile` | (stop_ref, hour, direction_ref, operator) | 30d rullende | Timesgraf stoppanalyse |
| `journey_stop_weekly` | (week_start, service_journey_id, stop_ref) | 13 uker | Reiseprofil, verste stopp, linjer per stopp, trip stats |
| `journey_stop_daily` | (date, service_journey_id, stop_ref) | 90 dager | Parquet-eksport, persentiler, scatter-plots |
| `leaderboard_lines` | (line_ref) | Materialisert | All-time toppliste |
| `worst_days` | (date, operator) | Materialisert | Topp 100 verste dager |
| `stop_coords` | (stop_ref) | Manuelt | Kart, stoppenavn, `stop_place_ref` for Entur API |
| `data_quality_log` | (id auto) | Per ingest | Outlier-varsler |

### Forskjell: `stop_daily` vs `journey_stop_weekly` vs `journey_stop_daily`

- **`stop_daily`**: Alle linjer samlet, ubegrenset historikk → stopp-leaderboard, dagsvis trend
- **`journey_stop_weekly`**: Per-avgang granularitet + linjeinfo, 13 uker → reiseprofil, linjer ved stopp, trip delay overlay
- **`journey_stop_daily`**: Rå uaggregert, 90 dager → Parquet-eksport → DuckDB-WASM persentiler

### SQLite-begrensning
SQLite støtter **ikke** `ALTER TABLE` for å endre PK. Endring krever full DB-recreate.

---

## Entur Journey Planner API v3

- **Endepunkt**: `https://api.entur.io/journey-planner/v3/graphql`
- **Header**: `ET-Client-Name: emiliemoldestad-sentur` (PÅKREVD av Entur)
- **Lisens**: NLOD 2.0 — attribusjon i sidebar (`layout.tsx`)
- **Rate limit**: ~30 trip-requests/min (uregistrert). Server-cache 5 min TTL, max 200 entries.
- **Input**: `Location!` — enten `{ place: "NSR:StopPlace:X" }` eller `{ coordinates: { latitude, longitude }, name: "..." }`
- **Output**: `line.id` = `SKY:Line:6` (matcher line_ref), `quay.id` = `NSR:Quay:X` (matcher stop_ref)
- **`mode: "foot"`**: Gangavstander mellom stopp ved overgang — har `line: null`
- **`accessMode`/`egressMode`**: MÅ settes eksplisitt (default: `foot`) når `modes`-blokken brukes — ellers feiler koordinat-baserte søk
- **GraphQL Explorer**: `https://api.entur.io/graphql-explorer/journey-planner-v3`

### Entur Geocoder API
- **Endepunkt**: `GET https://api.entur.io/geocoder/v1/autocomplete?text=...&size=8&lang=no`
- **Returnerer**: Stoppesteder (`layer: "venue"`, ID = `NSR:StopPlace:X`) OG adresser (`layer: "address"`, med koordinater)
- **Proxy**: `GET /api/geocoder/autocomplete?text=...&size=8` (server-side, med ET-Client-Name header)

### Trip-query parametre (bekreftet via introspection 2026-04-12)

**Hovedparametre**:
| Parameter | Type | Beskrivelse |
|---|---|---|
| `from`, `to` | `Location!` | `{ place: "NSR:StopPlace:X" }` |
| `dateTime` | `DateTime` | ISO datetime for avgang/ankomst |
| `arriveBy` | `Boolean` | `true` = ankomst-tid, `false` = avgangs-tid (default) |
| `numTripPatterns` | `Int` | Antall reiseforslag (default 5) |
| `searchWindow` | `Int` | Søkevindu i **minutter** (maks 2880 = 48t). Utelat → dynamisk beregning (anbefalt for store områder). Krev høy `numTripPatterns` for korrekt dynamisk beregning. |

**Modes-objekt**:
```graphql
modes: {
  accessMode: StreetMode    # Til første holdeplass (foot, bicycle, car_park, ...)
  egressMode: StreetMode    # Fra siste holdeplass
  directMode: StreetMode    # Direkte uten kollektiv (null = deaktivér)
  transportModes: [{ transportMode: TransportMode }]
}
```

**TransportMode enum**: `bus`, `tram`, `rail`, `metro`, `water`, `coach`, `air`, `cableway`, `funicular`, `lift`, `trolleybus`, `monorail`
**StreetMode enum**: `foot`, `bicycle`, `bike_park`, `bike_rental`, `scooter_rental`, `car`, `car_park`, `car_pickup`, `car_rental`, `carpool`, `flexible`

**Ganghastighet og overgang**:
| Parameter | Type | Beskrivelse |
|---|---|---|
| `walkSpeed` | `Float` | m/s (default ~1.33 = 4.8 km/h) |
| `walkReluctance` | `Float` | Motvilje mot gange (høyere = unngå) |
| `transferSlack` | `Int` | Ekstra sekunder buffer ved overgang (default 120) |
| `transferPenalty` | `Int` | Kostnad per overgang (styrer antall overganger) |
| `maximumTransfers` | `Int` | Maks antall overganger |
| `wheelchairAccessible` | `Boolean` | Universell utforming |

**Forsinkelsesdata-begrensning**: UTDATERT påstand fjernet 2026-10-26 — vi har data for buss, T-bane, trikk, tog, båt og fly (se «Multimodal» og navnefellene der). UI-et må fortsatt markere legg der vi faktisk mangler data.

### Kjente Bergen-stoppesteder (for testing)
> ⚠️ NSR StopPlace-IDer slås jevnlig sammen/reassignes. Tabellen under er
> verifisert via Entur geocoder 2026-07-26. De GAMLE IDene i denne tabellen
> (30848/30867/30272/30946/58366) er STALE — 58366 resolver nå til «Oslo S»,
> og 30272/30946 gir langdistanse-/båtruter, ikke Bergen. Slå alltid opp
> ferske IDer via `/api/geocoder/autocomplete?text=...` før testing.

| StopPlace | Navn | Merknad |
|---|---|---|
| `NSR:StopPlace:59849` | Lagunen terminal | Sør for sentrum, populært knutepunkt |
| `NSR:StopPlace:31024` | Åsane terminal | Nord for sentrum |
| `NSR:StopPlace:62356` | Bergen busstasjon | Hovedknutepunkt |

### Test-query (for GraphQL Explorer)
```graphql
query testTrip {
  trip(
    from: { place: "NSR:StopPlace:30848" }
    to: { place: "NSR:StopPlace:30272" }
    modes: { transportModes: [{ transportMode: bus }] }
    numTripPatterns: 3
  ) {
    tripPatterns {
      expectedStartTime expectedEndTime duration
      legs {
        mode
        fromPlace { name quay { id name } }
        toPlace { name quay { id name } }
        line { id publicCode name }
        expectedStartTime expectedEndTime
        intermediateQuays { id name }
        serviceJourney { id }
      }
    }
  }
}
```

### Bekreftet output-format (testet 2026-04-12)
- `line.id` = `SKY:Line:16E`, `SKY:Line:600` ✅ matcher `line_ref`
- `quay.id` = `NSR:Quay:53106` ✅ matcher `stop_ref`
- `serviceJourney.id` = `SKY:ServiceJourney:16E-198134-19357808` ✅
- `mode: "foot"` for gangavstander, `line: null` ✅

---

## Teknisk arkitektur — DuckDB-WASM + Parquet (implementert)

**Formål**: Klient-side persentil-beregning (P50/P80/P95) og scatter-plots uten server-roundtrip.

**Dataflyt**:
```
ingest.py → journey_stop_daily (SQLite 90d)
    → export_parquet.py → data/parquet/YYYY-WXX-by-line.parquet + YYYY-WXX-by-stop.parquet (ZSTD)
        → upload_to_r2.py → Cloudflare R2 (via custom-domenet parquet.sentur.no)
            → DuckDB-WASM i nettleser (~6MB, jsDelivr CDN)
                → PERCENTILE_CONT queries via delays_by_line / delays_by_stop views
```

> **Hver uke skrives som TO filer** (samme rader, ulik fysisk sortering — se
> `pipeline/export_parquet.py`). Det finnes ikke lenger noen generisk
> `delays`-view; SQL må referere `delays_by_line` (line_ref-filtre) eller
> `delays_by_stop` (stop_ref-filtre) via `useParquetQuery().query(sql, params, { family: "by-line"|"by-stop" })`.
> Se STATUS.md 2026-07-20 for hvorfor og hvor mye det betyr for ytelsen.
>
> **⚠️ Deploy-rekkefølge ved endring av Parquet-filnavnformat**: `reise`-
> branchen har automatisk deploy til Cloudflare på push (ingen synlig GitHub
> Actions-workflow — sannsynligvis en Cloudflare-side git-integrasjon).
> Frontend-koden hopper STILLE over filnavn i manifestet den ikke kjenner
> igjen (`parseFileName()` i `use-parquet-query.ts` returnerer `null`), så
> hvis filnavnformatet endres, MÅ R2 oppdateres (`python
> pipeline/upload_to_r2.py --prune` med `R2_ENV_FILE=r2.reise.env`) FØR
> koden pushes — ikke etter. Motsatt rekkefølge gir total nedetid for
> reise-siten (alle DuckDB-avhengige sider) helt til R2 følger etter. Skjedde
> faktisk 2026-07-20, se STATUS.md.

**Klient-filer**:
- `hooks/use-duckdb.ts` — Singleton DuckDB-WASM initialisering (EH bundle fra jsDelivr), 20s init-timeout
- `hooks/use-parquet-query.ts` — Henter manifest, registrerer begge filfamilier, eksponerer `query(sql, params?, { family, fromDate?, toDate? })` og `standaloneDuckQuery()` (samme, brukt utenfor React av `stats-adapter.ts`). Fil-registrering har automatisk retry med backoff (`registerFilesWithRetry`) — se deploy-varselet over for hvorfor det finnes.
- `components/delay-percentiles.tsx` — `<DelayPercentiles lineRef="SKY:Line:6" stopRef?="..." />`
- `pages/trip-planner.tsx` — `useTripDelayDistribution()` hook henter P50/P80/P95 per (line, stop) par

**Server-endepunkter (kun full-bygget, ikke reise)**:
- `GET /api/parquet/manifest` — JSON-array av tilgjengelige ukefiler
- `GET /api/parquet/:file` — Statisk serving med Accept-Ranges (for DuckDB HTTP range requests)
- Reise-bygget henter i stedet direkte fra R2 via `VITE_PARQUET_BASE_URL`.

> **⚠️ Bruk ALLTID custom-domenet `https://parquet.sentur.no` — aldri bøttas
> `https://pub-<id>.r2.dev`.** Hele `.r2.dev`-domenet er svartelistet av en
> del sikkerhets-DNS fordi det misbrukes til malware-hosting. Målt 2026-08-27
> på UiO-nett: `pub-…r2.dev` resolver via CNAME til `cert-rpz01.uio.no`
> (UiO CERT sin RPZ-sinkhole) og TCP-oppkoblingen feiler — altså *før* trafikken
> når Cloudflare. Symptomet er `HTTP 000` / «connection refused» på ALLE
> R2-kall, mens resten av internett virker, så det ser lett ut som en
> Cloudflare-nedetid. Custom-domenet er upåvirket og støtter range requests
> (verifisert: `206 Partial Content`, `Accept-Ranges: bytes`).
> Se STATUS.md 2026-08-27.

**Bruk i komponenter**:
- `<DelayPercentiles lineRef="SKY:Line:6" />` — viser P50/P80/P95 kort
- Trip planner: `useTripDelayDistribution()` henter persentiler for alle (line_ref, stop_ref) par i trip. Brukes til:
  - Empirisk overgangs-sannsynlighet (`transferProbabilityFromDist()` — interpolerer mellom P50/P80/P95)
  - Estimert avgangs-/ankomsttid (median-basert, vist i oransje)
  - P80-punktlighets-badge per leg
  - Observasjonstall for transparens

**SQL-mønster**: Queries kjøres mot `delays_by_line` eller `delays_by_stop` — velg familie ut fra spørringens primære `WHERE`-kolonne (line_ref → by-line, stop_ref → by-stop). Full-scan-spørringer (topplister, kart) kan bruke hvilken som helst.

### ⚠️ Kostnadsmodell — les denne før du legger til en DuckDB-spørring

Målt 2026-08-08 (dev mot R2, `by-stop`-ukefiler på 35–71 MB):

| Måling | Tid |
|---|---|
| Første spørring etter sidelast (leser footere for 8 ukefiler) | 45,7 s |
| Samme spørring varm | ~5 s |
| `SELECT COUNT(*)` over 53,9 mill. rader | 1,7 s |
| Ett enkelt `stop_ref` | 1,3 s |
| 38 ulike `stop_ref` i én spørring | 23 s |

Tre konsekvenser som styrer design:

1. **Kostnaden er tilnærmet lineær i antall ulike `stop_ref`**, ikke i antall
   rader. Hvert stopp krever egne HTTP range-kall mot hver ukefil. Spør derfor
   kun om stoppene brukeren faktisk ser (jf. `duckPairs` i `trip-planner.tsx`,
   som henter mellomstopp bare for UTVIDEDE kort).
2. **Det er ett worker-tråd og én spørring om gangen.** Flere spørringer i kø
   sulter hverandre — en `SELECT 1` ble målt liggende >17 s bak en kø på 12
   overgangs-spørringer. Rekkefølgen betyr noe: det brukeren ser på skjermen
   må kjøre først. Ikke fyr av spørringer for alt «i bakgrunnen» uten å tenke
   på hva som da må vente.
3. **Ikke blokker rendering på en DuckDB-spørring.** Vis det du har (f.eks.
   Entur-svaret) og la statistikken fylles inn etterpå.

**Avkreftet som årsak** (ikke prøv på nytt uten nye målinger): manglende row
group-pruning — å legge `stop_ref IN (...)` foran OR-kjeden endret ingenting
(23,8 s vs 25,1 s) — og DuckDBs `enable_object_cache` (5,0 s vs 4,9–5,2 s).

**Reisesøket er tre Entur-søk (2026-11-18)**: standard + `transferSlack`
0 og 300 (`TIGHT_TRANSFER_SLACK`, `EXTRA_TRANSFER_SLACKS` i `trip-planner.tsx`),
fordi Entur bare gir den raskeste kjeden inn mot hver avgang og derfor skjuler
reiser med god byttemargin. De sendes samtidig som egne forespørsler. IKKE
som `{ batch: [...] }`: Entur kjører en samleforespørsel etter hverandre (tre
søk ~1000 ms mot ~490 ms parallelt, målt 2.12). Spørringen bygges i
`shared/trip-query.ts` for både Express og workeren. Plan B er ett generelt søk
per bytte (`searchPlanB`: `timetableView: false`, avgangen du mistet bannet,
Enturs debug-filter) — ikke legg til spesialtilfeller for plan B, se STATUS.md
2026-12-02 (2). Endrer du modellen eller søket: kjør `pipeline/replay_trips.py`
(fra worktree/repo med `PARQUET_DIR` til reisedataene) og se at ingen nye
`APP_FOR_TIDLIG`/`APP_FOR_SENT` dukker opp. Appens valg: `window.__reiseDebug`.
Plan B/C sjekkes mot en rå-kraft-fasit: sveip (`pipeline/usertest/sweep.mjs`,
lagrer `window.__planBDebug`) og så `node pipeline/usertest/planb_oracle.mjs`
— rett avvik den flagger med generelle grep, ikke spesialtilfeller.

**Løst for Ruter (2026-10-10)**: full statistikk i reiseplanleggeren brukte
~30 s (varm) til ~83 s (kald sidelast). Nå leses den av ferdige
overgangsfiler (`lib/transfer-data.ts`, `pipeline/transfer_shards.py`) for
operatørene i `TRANSFER_OPERATORS`; resten bruker fortsatt DuckDB. Filene
speiler SQL-en — endrer du `sjGapSql`/`aimedGapSql`/`poolGapSql`, persentil-
eller legg-tid-SQL-en, MÅ `transfer-data.ts` følge med, og
`pipeline/check_transfer_parity.py` skal fortsatt gi 100 %. Se STATUS.md
2026-10-10.

**Linjeanalyse (2026-11-25)**: fordeling, varmekart, timesprofil og dagstrend
kom fra ÉN DuckDB-spørring (`apiLineDistribution` i `stats-adapter.ts`), > 90 s
kaldt for linje 3. Standardvisningen (30 dager, alle retninger/dagtyper) leses
nå av `lines/<shard>.json` (`pipeline/line_shards.py`, ~2 min, ~50 MB, 1024
filer; `lib/line-shards.ts`). Andre filtre → DuckDB som før. SQL-en i
`line_shards.py` SPEILER `apiLineDistribution` — endrer du den ene, endre den
andre og kjør `pipeline/check_line_parity.py` (skal gi 0 avvik). Lokal test:
`LINES_OUT_DIR=client/public/lines-dev` + `VITE_LINES_BASE_URL=/lines-dev`.

**Alle operatører fra 2026-10-27** (`TRANSFER_OPERATORS=*`, default): 28
operatører, ~50 mill. rader, 2000 filer / ~800 MB (Ruter alene: ~243 MB).
Bygges i `TRANSFER_PASSES` (6) omganger over disjunkte shard-områder — i én
omgang spilte DuckDB 17,7 GiB til disk og stoppet da C: var full. Med seks
omganger: ~11 min og ~5,2 GB minne. **Disken er marginen**: C: hadde ~19 GB
ledig; går den lavere, øk `TRANSFER_PASSES` eller frigjør plass.

**npm-pakke**: `@duckdb/duckdb-wasm@1.33.1-dev42.0`
**Python-avhengigheter**: `pip install pyarrow duckdb boto3` (for export_parquet.py / migrate_parquet_sort.py / upload_to_r2.py)
**Status**: Implementert, inkl. R2-opplasting (reise-bygget bruker denne i produksjon; lokal serving fra `data/parquet/` er kun for full-bygget/dev).

**Oppstart (lokal, full-bygget)**:
```powershell
python pipeline/export_parquet.py --all   # genererer -by-line.parquet + -by-stop.parquet per uke
# Server serverer automatisk fra data/parquet/
```

**Opplasting til R2 (reise-bygget)** — se deploy-rekkefølge-varselet over:
```powershell
$env:R2_ENV_FILE = "r2.reise.env"
python pipeline/upload_to_r2.py --prune
```

---

## Env-variabler

| Variabel | Brukes av | Default |
|---|---|---|
| `DATABASE_PATH` | Alle Python-skript + Drizzle | `data/bussforsinkelser.db` |
| `BQ_TABLE` | ingest, backfill, check_data | `ent-data-sharing-ext-prd.realtime_siri_et.realtime_siri_et_last_recorded` |
| `BQ_OPERATOR` | ingest, backfill, check_data | `SKY` |
| `LOG_LEVEL` | ingest, backfill, export_parquet | `INFO` |
| `PARQUET_DIR` | export_parquet | `data/parquet/` |
| `PORT` | server/index.ts | `5000` |
| `STATS_DUCKDB_MEMORY` | aggregate_stats | `8GB` |
| `STATS_DUCKDB_TEMP` | aggregate_stats | `<PARQUET_DIR>/.duckdb_tmp` |
| `STATS_DUCKDB_THREADS` | aggregate_stats | DuckDB-default (alle kjerner) |
| `R2_UPLOAD_WORKERS` | upload_to_r2 | `8` |
| `PAX_OUT_DIR` | passenger_stats, upload_pax | `data/pax-out` |
| `PAX_CACHE_DIR` | passenger_stats | `data/pax-cache` |
| `PAX_MAX_MONTHS` | passenger_stats | `3` |
| `VITE_PAX_BASE_URL` | frontend (pax.ts) | ikke satt = `<VITE_PARQUET_BASE_URL>/pax` |
| `TRANSFER_OPERATORS` | transfer_shards | `*` = alle (komma-liste for utvalg, tom = av) |
| `TRANSFER_PASSES` | transfer_shards | `6` |
| `TRANSFER_DAYS` | transfer_shards | `35` |
| `TRANSFER_SHARDS` | transfer_shards | `2000` |

---

## Frontend-patterns

### API-kall
Alle via React Query med queryKey = URL-string. `apiRequest(method, url, data)` wrapper i `queryClient.ts`.
POST-endepunkter bruker `useMutation`.

### Debouncing
Stoppsøk: 300ms debounce via `useEffect + setTimeout` pattern.
```tsx
useEffect(() => {
  const t = setTimeout(() => setDebouncedQuery(query), 300);
  return () => clearTimeout(t);
}, [query]);
```

### Region/operator
`useRegion()` hook → `{ region, operator }`. `operator` = `REGION_OPERATOR[region]` (SKY, RUT, etc.).
Persisteres i `localStorage("bussforsinkelser_region")`.

### NSR:StopPlace vs NSR:Quay
- **Entur API**: Tar NSR:StopPlace som input, returnerer NSR:Quay i output
- **Vår DB**: `stop_coords` har `stop_ref` (Quay) + `stop_place_ref` (StopPlace)
- **Stoppsøk**: `searchStops()` grupperer per StopPlace, returnerer quay-detaljer
- **corridor-search**: Returnerer `stopPlaceRef` for Entur API-bruk
- **Andre funksjoner** (getStopStats, etc.): Håndterer begge via `isStopPlace`-sjekk → subquery
