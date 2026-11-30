# Overlevering — reiseplanleggeren, status 30.11.2026 (kveld)

Skrevet av Claude til neste økt. Les CLAUDE.md og MEMORY.md som vanlig; dette
dokumentet sier hvor vi står NÅ, hva som er åpent, og hvilke ting fra forrige
økt som var feil eller fikk for mye plass.

## 1. Hvor koden er

| Sted | Gren | Status |
|---|---|---|
| `C:\Users\emili\it 2\Bussforsinkelser-enkel` (worktree) | `feat/reise-modell` | Alt arbeid. Pushet til origin, siste commit `6cceca7`. Auto-deployer til preview: feat-reise-modell-reiseplanlegger.emiliemoldestad.workers.dev/reise |
| `C:\Users\emili\it 2\Bussforsinkelser` (hovedmappa) | `reise-preview` | Nattjobben kjører herfra. Emilies ucommittede endringer i `scripts/nightly_reise.ps1` og `scripts/backfill_week_reise.ps1` — IKKE rør. |
| Produksjon (sentur.no) | `reise` | Cloudflare deployer ved push. Push til `reise` krever Emilies uttrykkelige ja, og auto-modus-klassifisereren NEKTET `git push origin HEAD:reise` selv etter hennes «push når du har sjekket». Ikke omgå det — be henne pushe selv. |

**Venter på Emilie — ringlinjefiksen til prod**: grenen `fix/ringlinje-prod`
(`d663e81`, pushet). Bare ring-delene av preview-fiksen, tilpasset prod-koden
(prod har ikke `aimedStartTime` på legget, bruker forventet tid). Verifisert:
Kringsjå → Skullerud 10:04, bytte 5 → 3 på Jernbanetorget, 14 % → 67 %.
tsc + vite build OK. Hun kjører: `git push origin fix/ringlinje-prod:reise`.

## 2. Beslutninger tatt i denne økta (gjeldende)

Alle i `client/src/lib/trip-model.ts` + `simpleAnswer` i `client/src/pages/trip-planner.tsx`.

- **Fast margin 1 min** i overgangsanalysens «Rakk byttet?»-tabell (faktiske tider), ikke noe annet sted.
- **«For mye pågang akkurat nå. Prøv igjen om et minutt.»** ved Entur 429 (functions/api/trip.ts, server/routes.ts).
- **I (b)**: forslag helt uten data regnes etter rutetiden, merket «vi vet ikke hvor ofte». Forslag med data for hele reisen går foran, MED unntak (se åpent punkt 3.4 — tersklene er omstridt).
- **D**: «lite data»-ikon (InfoTip ⓘ) ved byttet når < 10 felles målte dager.
- **H**: straffen for å stole på plan B = `max(3, 0,20 × typisk reisetid)` × (1 − P(rekker byttet)), typisk reisetid = median planlagt reisetid over forslagene. Med **vern**: velger straffen noe som er oftere for sent enn 3-minuttersregelen ville valgt, beholdes 3-min-valget. Emilie valgte 20 %.
- **«Senere etter rutetiden: …»-setningen er fjernet** (kortet står rett under). Bunnlinja sier «senere avganger er for risikable eller mangler data».
- Ved unntaket (forslag uten data anbefalt) vises det trygge alternativet med data som kort nr. 2 og i svaret: «Vil du være sikker: dra kl. 17:17 (buss 70) – … nesten alltid».
- `deadlineSafe` følger nå nivået (0,95 for «Viktig avtale», 0,775 ellers).
- BigQuery: blir værende (gratis nå). Eneste grunn til å bytte ville vært å flytte nattjobben av PC-en.

## 3. ÅPENT — Emilies siste tilbakemelding (ikke påbegynt)

Hun var tydelig misfornøyd: metodeteksten er for vag/teknisk på feil steder,
og «alle slike ting gjør prosjektet dårligere». Prioriter dette.

### 3.1 Metodesiden `/metode#endringer` må skrives om
Seksjonen «2. Det vi legger til Enturs reiseplanlegger» (`CHANGE_GROUPS` i
`client/src/pages/methodology.tsx`, laget i `6cceca7`) fikk kritikk punkt for punkt:

- **«Dagene for din avgang teller fullt; nærmeste naboavgang teller som 10 dager»** — uforståelig. Forklar ordentlig. Fakta (`shrunkProb` i `lib/trip-shared.ts`): p = (k·p_egen + 10·p_sammenlignbare)/(k + 10), der k = antall dager vi har sett DIN avgang og den neste avgangen gå sammen, p_egen = andelen av dem byttet holdt, og «sammenlignbare» = nærmeste avgang innen ±60 min samme dag (samme linje, stopp, retning, dagtype) — som i 99,4 % av dagene ER din egen avgang. Altså: få egne dager → lener seg på et bredere utvalg; mange → nesten bare egne. (Ikke forveksle med `MARGINAL_PRIOR_DAYS = 10` i trip-model, som er noe annet: veiing av felles målte dager mot et anslag fra hver linje for seg.)
- **Avgangs-ID / Skyss skal ikke stå for vanlige brukere.** Det er et løst teknisk problem. Fjern punktet fra seksjon 2, og fjern/flytt «Å finne «samme avgang» igjen — en fallgruve» (i #overgang) til teknisk referanse eller ut helt.
- **«Sanntid når bussen er underveis» er vag.** Hva vi faktisk gjør (`lib/live-model.ts`): har legget sanntid hos Entur, bruker vi Enturs prognose (expected) + en målt fordeling av hvor mye prognosen bommer (`PROGNOSIS_ERROR`, etter minutter til avgang), og IKKE historikken for avgangen (den vet ikke hva som skjer i dag). Uten sanntid: historikk forankret i rutetiden. Før dette ble forsinkelse telt to ganger. Prognosefeilen er målt én dag (24.11), 60 plattformer, 5 byer.
- **«Antar: plan B er like forsinket som siste strekning i plan A»** — uforståelig. Fakta: ankomsten med plan B regnes ved å flytte plan A sin forsinkelsesfordeling for siste strekning til plan B sin planlagte ankomst (`bGrid = shiftGrid(lastGrid, planB.arr − planA.end)` i trip-planner `estimatedTimes`), i stedet for å slå opp plan B-avgangens egen historikk. Det er en forenkling (sparer DuckDB-spørringer). Skriv det slik, eller vurder å bruke plan B sin egen historikk.
- **Ringlinjer: feil merket «målt og testet» og feil forklart.** Emilie: tar du linje 5 fra Sognsvann og skal videre, skal du av FØRSTE gang den passerer (med mindre Entur foreslår noe annet). Det er nettopp det fiksen gjør: vi bruker den passeringen Entur sitt legg peker på (rutetiden i legget, ±3 min). Det er en feilretting, ikke en antagelse — fjern fra seksjon 2 eller skriv én setning uten «sikkerhet».
- **«Å stole på plan B koster litt» er dårlig forklart.** Hun spør om vi bruker forventet reisetid (snitt av A og B vektet med sannsynlighet). SVAR (ikke gitt ennå): nei. Vi regner P(fremme før fristen) = P(rekker)·F_A(frist) + P(mister)·F_B(frist), altså sannsynligheten for å rekke fram, ikke en snittid. Kostnaden er minutter fra avreise til fristen + 60·(1 − P(fremme i tide)) [300 for viktig avtale] + plan B-straffen·(1 − P(rekker byttet)). Straffen er ekstra fordi en plan som nesten alltid ender på plan B er en dårligere plan selv om du kommer fram. Forklar med et eksempel.
- **«Like forslag slås sammen» — unødvendig**, fjern.
- **Brier 0,0554 mot 0,0546 («rikere pool ble målbart dårligere»)** — hun spør om det er statistisk signifikant. Ikke sjekket. Krever paret test (f.eks. bootstrap over overgangspar/dager) på samme evalueringer. Inntil det er gjort: ikke kall det «målbart dårligere»; skriv «litt dårligere, ikke testet for signifikans» eller fjern.
- Generelt: kortere, konkret, ingen interne detaljer (ID-formater, filnavn, DuckDB) i brukerrettet tekst. Sikkerhetsnivåene (målt og testet / delvis målt / antagelse / valg) virket greie, men bruk dem bare på ting som faktisk ER antagelser.

### 3.2 Hun vil kanskje sette seg inn i Enturs Journey Planner
Hun nevnte at hun kanskje må forstå Enturs algoritme bedre. Hjelp gjerne med en kort, korrekt forklaring av hva Entur gjør (OTP-basert ruteplanlegger: rutetider + sanntidsprognoser, minste overgangstid/transferSlack, ingen sannsynligheter) når hun spør.

### 3.3 Luftkravet for forslag uten data er trolig for strengt på «Vanlig dag»
Nå: `NO_DATA_SLACK` = normal `max(10 min, 5 %)`, high `max(20 min, 15 %)`. Emilie: «20 % av busser er vel ikke 10 min forsinket? For 80 %-casen skal estimert utfall være tidsnok — snevre inn, ellers mister vi gode anbefalinger.» Hun har et poeng: P80 av forsinkelse ved endestoppet (Enturs linjetyper, 2.–29.11):

| Type | < 40 min | 40–90 | 90–150 | 150+ |
|---|---|---|---|---|
| vanlig buss | 4,7 | 6,8 | 7,0 | 8,5 |
| flybuss | 10,9 | 6,0 | – | – |
| ekspressbuss | 10,6 | 9,1 | – | 16,5 |
| langdistanse (FlixBus) | – | – | – | 16,4 |

For vanlige busser er P80 5–8 min, så 10 min er strengere enn «fire av fem». Men linjene som mangler data er oftest flybuss/ekspress/langdistanse, med P80 6–16 min. Forslag: hent `transportSubmode` for legget i reisesøket (Entur har det) og bruk P80/P95 per type og lengde — eller et enklere krav nær P80 for vanlige busser. Diskuter med henne før endring, og oppdater `CHANGE_GROUPS`. Ordet «luftkrav» syntes hun var diffust: si «hvor mange minutter før fristen rutetiden må ha deg fremme».

### 3.4 Anbefaling-unntaket for forslag uten data (I)
Gevinstkravet: forslaget må gå ≥ 10 % av typisk reisetid senere enn beste forslag med data (Emilies valg, 10 %). Beholdes.

## 4. Fakta fra denne økta som er verdt å huske

- **Reiseplanleggerens beslutningsregel** (trip-model): `decisionCost = lead + LATE_COST_MIN[c]·(1−p) + planBReliance·(1−pMake)`; LATE_COST_MIN = {normal 60, high 300}; MIN_ON_TIME = {normal 0,6, high 0,85}.
- **«Vanlig dag»/«Viktig avtale»** er brukt konsekvent i: ankomsttid (P80/P95), pMakeLo (nedre grense) for høy sikkerhet, LATE_COST_MIN, MIN_ON_TIME, ord, boardBuffer, NO_DATA_SLACK, deadlineSafe. Plan B-straffen og «lite data»-ikonet er like for begge (bevisst). NYE terskler skal alltid defineres per nivå.
- **Rutetid uten data, målt** (reiselaboratoriet, 3 500 forslag MED data, reiser med frist): andel dager i tide etter minutter luft til fristen: <1: 14 %, 1–3: 28 %, 3–5: 49 %, 5–8: 69 %, 8–10: 85 %, 10–12: 81 %, 12–15: 91 %, 15–20: 95 %, 20–30: 97 %, 30+: 99 %.
- **SIRI-dataene merker mye feil som «bus»**: Oslo-trikken (12, 13, 15, 17, 18, 19), Bybanen, T-banen (RUT 1–5), mange tog (VYG/GOA/SJN), og 41 båt-/fergelinjer. Klassifiser ALLTID med Enturs linjeregister (`lines { id transportMode transportSubmode }`, én GraphQL-spørring, ~4 660 linjer). Det gjelder sannsynligvis også aggregatene (Oversikt/Topplister «buss») — ikke undersøkt.
- **Ekte flybusser i dataene våre: bare 5** (FB1, FB3, FB5 Flybussen Connect; FB58, FB59 Skyss). Flybussen Bergen/Stavanger/Værnes (FB73 = Unibuss), Nor-Way (NWY), Vy (VYX/VYB) mangler i SIRI ET. Langdistanse = bare FlixBus (6 linjer).
- **Testprosjekt ønsket**: samle SIRI-VM (posisjoner) for Vy/Nor-Way-ekspressbusser og flybusser for å måle dem. Venter til Emilie har mer disk. Se minnet «Posisjoner → forsinkelse».
- **Kalibreringsrapport «Holder løftet?»** med mange flere reiser: start når ingen andre oppgaver kommer (minnet calibration-report-todo).

## 5. Ikke videreført (var feil eller fikk for mye plass)

- ~~«Flybuss» = endestopp på flyplass~~ — feil. Skyss 23 og Ruter 4xx er vanlige ruter. Bruk Enturs `airportLinkBus`.
- ~~«Flybusser/ekspressbusser har mer slakk og er sjeldnere veldig forsinket»~~ — motbevist for linjene vi har: de er OFTERE > 12 min for sene (9–15 % mot 5 % over max(12 min, 10 %)). Lange flybuss/langdistanse-turer er oftere tidlige, men halen er tyngre. Ekte data for NW/Vy finnes ikke.
- ~~Luftkrav max(12 min, 10 %) for begge nivåer~~ — erstattet (se 3.3, og trolig skal det endres igjen).
- ~~NW til Sogndal har 15 min slakk~~ — kan ikke sjekkes (NWY ikke i dataene). Skyss-linjene til Sogndal har ikke slakk.
- Metodeseksjon 2 i nåværende form — se 3.1, skal skrives om, ikke bygges videre på.
- Tidligere detaljer om Kristiansand → Arendal-casen (H) er avsluttet: 20 % + vern er valgt; den konkrete reisen snur ikke med 20 %, og det er akseptert.

## 6. Filer fra økta

- `docs/endestopp-slakk.md` — endestopp-analysen (rettet med Enturs linjetyper), alle linjer listet.
- `pipeline/analysis/endestopp_slakk.py` (turer, ~15 min) + `pipeline/analysis/endestopp_typer.py` (inndeling + tabeller; trenger `entur_lines.parquet`).
- `docs/brukertester.md` — beslutning H, I, D oppdatert.
- `STATUS.md` — endringslogg 2026-11-30 (5)–(9).
- Simuleringene, flyttet inn i `pipeline/analysis/` (kjøres fra worktree-roten):
  - `sim_planb_straff.py data/triplab/results_od_s1.jsonl` — H: plan B-straff 15/20/25 % med/uten vern
  - `sim_uten_data.py data/triplab/results_od_s1.jsonl` — I: maskeringstest (hvert forslag later som det mangler data)
  - `sim_uten_data_terskel.py data/triplab/results_od_s1.jsonl pipeline/analysis/sim_uten_data.py` — I: gevinst-/luftterskler
  - `rutetid_luft.py data/triplab/results_od_s1.jsonl` — hvor ofte rutetiden holder etter minutter luft
- Data (gitignored, `data/analysis/` i worktree-en `Bussforsinkelser-enkel`): `endslack_k.parquet` (én rad per bussreise 2.–29.11, 62 MB), `entur_lines.json/.parquet` (Enturs linjeregister 30.11). `endestopp_typer.py` leser dem fra arbeidsmappa — kjør den med `cd data/analysis`.
