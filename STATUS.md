# Bussforsinkelser — Statusoversikt

> **Hensikt**: Én levende kilde for prosjektets status, datakilder, API, kjente svakheter og endringslogg.
> Oppdateres for hver meningsfull endring. Hierarkisk strukturert per komponent slik at man enkelt kan se historikken til en gitt bit.

**Sist oppdatert**: 2026-12-12

## Endringslogg — 2026-12-12: sanntid «i rute» vet ikke at en avgang pleier å være sen

Emilie (11.12): «Buss som er i rute og er 10 min unna kan fortsatt bli
forsinket, og kan bli regelmessig forsinket». Målt på prognosene fra
24.–30.11 (35 000 med sanntid): en buss skjermen viser «i rute» 15–60 min
før, som VANLIGVIS er ≥ 5 min sen ved stoppet, gikk i median 5–6 min etter
prognosen. `PROGNOSIS_ERROR` ga alle samme margin, så P80 holdt for 22–37 %
av slike avganger og 89–96 % av de presise.

**1. Prognosefeil gitt vanlig forsinkelse** (`lib/live-model.ts`):
`PROGNOSIS_ERROR_GIVEN_USUAL` — faktisk − prognose for BUSS med prognosert
forsinkelse < 2 min, delt på `over` = avgangens median (mot rutetid) −
prognosert forsinkelse (< 1, 1–3, 3–5, ≥ 5 min) og horisont.
`legErrorGrid(leg, side, now, usualMin)` bruker den når `usualMin` er kjent;
`anchoredGrid` tar medianen av historikken den får, `anchoredMinutes` tar
`usualMin` (eller `histMin` når level er 0,5). Ellers `PROGNOSIS_ERROR` som
før. Ikke for: T-bane/trikk (for få), busser som alt vises ≥ 2 min sene
(ingen gevinst målt), og påstigningsmarginen (`boardingBufferMin`) — der er
det verre å stole på at bussen pleier å være sen.
Bygges og testes av `pipeline/triplab/prognosis_given_usual.py [--test]`.
Testet på dagene den ikke er tilpasset på (begge halvdeler): P80 holder
50–99 % i gruppene (før 22–96 %), lavere pinball-tap i alle, P5 2–17 %.
Dagene varierer: på de verste holder P80 for presise busser 75 % (før
89–92 %) — appen blir mindre forsiktig for presise busser.

Også rettet i byttet (`transferEstimator`, `gapShift`): de målte dagene ble
flyttet med «prognose + median prognosefeil − vanlig forsinkelse». For en
buss som pleier å være 6 min sen og vises i rute, flyttet det dagene ~5 min
som om bussen var mindre sen enn vanlig i dag. Nå ~0.

**2. «Bytt avgang» bruker avgangens egen sanntid.** Avgangslista hentet
`expectedTime`/`realtime`, men brukte dem ikke. Nå regnes «rekker den N %»
med samme funksjon som kortets bytte (`transferEstimator`, trukket ut av
`TripCard.transferAnalysis`), med avgangen som legg med sin egen sanntid. Står
den sen på skjermen, vises «· N min sen nå». Velger du den, følger sanntiden
med (`shiftPatternLeg(..., newExpectedIso)`; samme forsinkelse antatt ved
ankomst). Før ga lista og kortet ulike tall (4 % mot 3 %): lista brukte bare
de målte dagene, kortet blandet inn marginalene.

**3. `shiftPatternLeg`**: reisens egne tider ble flyttet med rutetids-
forskjellen og rutetiden (`aimedStartTime/aimedEndTime`) ikke i det hele
tatt — kortet viste «fremme 13:51, rutetid 14:01, 2 min» etter bytte til
en tidligere avgang. Nå flyttes de like mye som leggets egne tider.

Klikktestet lokalt (Kringsjå → Ullevål sykehus, linje 18 med en forsinkelse
lagt inn i avgangssvaret i nettleseren): 13:48 «rekker den 98 % · 16 min sen
nå», valgt → kortet «Rekker byttet 98 %», «fremme 14:07, rutetid 13:51».
`replay_trips.py` er ikke kjørt: den spiller av uten sanntid, og endringen
gjelder bare legg med sanntid. Løfteloggen fanger det opp fra neste kjøring.

## Endringslogg — 2026-12-11 (2): «Bytt avgang» viser sjansen for bussen før

Emilie (linje 23 på Tåsen): «om 23 er veldig sen, kan det hende man rekker
bussen før». I `LegAlternatives` får de tre nærmeste avgangene som går før du
er der etter rutetiden (`ALT_EARLIER_CHANCES`) «rekker den N %», og de kan
velges når N > 0. Tallet er samme dag-for-dag-gap som byttesjansen
(`computeTransferGap` med forrige legg + kandidatens `serviceJourneyId`,
`shrunkProb`), med kravet gangtid (eller løping med «Løp hvis du må») + 10 sek
(`transferNeedMin(walk, SPRINT_MARGIN_MIN, runRatio)`). Ingen sanntid.

Velger du en slik avgang, var byttet før flagget som brutt («rekker ikke»,
0 %). Nå regnes det som et vanlig, usikkert bytte når paret har målte dager,
og raden sier «går før du er der etter rutetiden – rekker den hvis den er
sen». Uten målte dager er det fortsatt brutt.

Grunnlag (målt 11.12, W46–W50, hverdager, 28,1 mill. par etter hverandre på
2 012 linjer): korrelasjon i forsinkelse 0,39–0,51 avhengig av intervall. Med
8–12 min intervall har bussen før ennå ikke gått 4 min etter rutetiden 31 % av
dagene, 61 % når din buss er ≥ 5 min sen, 73 % når den er ≥ 10 min sen.
Tåsen (5 → 23, 14:05/14:15): 8 av 47 hverdager siden 5.10.

Testet med ekte klikk: Kringsjå → Ullevål sykehus 14.12, linje 17 ved
Forskningsparken: 14:03 «rekker den 4 %» (valgbar), 13:43/13:53 «0 %»
(ikke valgbar), eldre «rekker ikke etter rutetiden». Valgt 14:03 → kortet
viser byttet 3 % med den nye teksten. /metode#endringer: «Bussen før, hvis
din er sen».

## Endringslogg — 2026-12-11 (3): kartet som bunnark på mobil, og «du er her» på gangkartene

Emilie 11.12: «i mobilvisning kan kart fint bli en popup vindu som fyller hele
bunnen av skjermen, slik at det blir litt større. og posisjonsmarkør for
gangdistanser er et must!»

- **Bunnark på mobil (< 768 px).** `TripMapPanel` (i
  `components/trip-route-map.tsx`) står nå bak alle tre «Vis kart»-knappene i
  `trip-planner.tsx` (gangkartet i enkel og full visning, og rutekartet). På
  mobil åpnes kartet i et vaul-bunnark som dekker nederste 88 % av skjermen;
  kartet fyller arket. Lukkes med «Lukk», ved å dra i toppen av arket, eller
  ved å trykke utenfor. Siden bak er låst mens arket er åpent. Selve kartflaten
  har `data-vaul-no-drag`, så å dra i kartet flytter kartet og lukker ikke
  arket. På desktop ligger kartet i kortet som før.
- **Blå prikk med nøyaktighetsring på gangkartene** (`hooks/use-watch-position.ts`).
  `watchPosition` starter først når kartet åpnes og stoppes med `clearWatch` når
  det lukkes (også når arket lukkes ved å dra eller trykke utenfor). Under
  kartet står en linje som alltid sier noe: «Den blå prikken er deg (±25 m)»,
  «Henter posisjonen din …», eller hvorfor den mangler (avslått, ikke funnet,
  tidsavbrudd, nettleseren kan ikke, krever https). Er du utenfor utsnittet,
  vises «Du er utenfor kartet — vis meg», som zoomer ut til både ruten og deg
  og forsvinner da. Rutekartet viser ikke posisjon (oppgaven gjaldt gangkartene).
- `RouteMapCanvas` har fått `fill` (fyll forelderen), `wheelZoom: "always"`
  (i arket trenger ikke rullehjulet «klikk først»), ekstra kartlag som `children`
  og `onMap`. Det følger nå størrelsen på kartboksen (ResizeObserver →
  `invalidateSize`). Linjeanalysens kart bruker standardverdiene og er uendret.

Klikktestet med ekte klikk i 375 px og 1280 px (Lagunen → Åsane, gange
Danmarks plass → Krohnsminde): arket åpnes, kartet panoreres ved å dra i det,
og arket lukkes med alle tre veiene. Watch/clear ble talt: én start og én stopp
per åpning. Posisjonen ble stubbet i testen: tillatt, avslått (kode 1) og ikke
funnet (kode 2). Ingen konsollfeil. Ikke testet på en ekte telefon med ekte
GPS.

## Endringslogg — 2026-12-11: «Vanlig dag» krever 80 %, ikke 77,5 %

`ON_TIME_TARGET.normal` 0,775 → 0,8, og grensen for «fire av fem dager» i
`frequencyWords()` følger med (Emilie: «try 80 %, and measure»). 0,775 var
«fire av fem» avrundet, så appen kunne anbefale en avgang med 79 % og kalle den
fire av fem dager.

**Målt på løfteloggen** (`data/promises/checked.jsonl`, 201 reise-dager
«Vanlig dag» 1.–8.12, alle forslagene appen vurderte, spilt av mot faktiske
forsinkelser). Valgregelen kjørt på de samme forslagene med ulike grenser:

| grense | i tide | for sent |
|---|---|---|
| 70 % | 90,5 % | 19 |
| 75 % | 92,5 % | 15 |
| **77,5 % (før)** | **92,5 %** | **15** |
| **80 % (nå)** | **93,0 %** | **14** |
| 85 % | 93,5 % | 13 |

Valget endret seg på 6 av 201 reiser: i snitt 6 min tidligere avreise (3–10
min), og én av dem (Oslo, linje 54, 3.12) ble for sen med 77,5 % og i tide med
80 %. Alle 22 forslag med 77,5–80 % var i tide 91 % av dagene, så båndet er
lite og appen er heller for forsiktig der — forskjellen er liten begge veier.
Forbehold: få dager, og 43 av de loggede valgene kom fra eldre appversjoner
(sammenligningen bruker derfor samme forslag for begge grensene, ikke de
loggede valgene). Skript: scratchpad `cutoff/cutoff.py` (ikke sjekket inn).

## Endringslogg — 2026-12-10 (3): full visning i stil «Lesbar» — merkene blir tekst

Emilie 10.12: de gamle fargede merkene i «Vis alle tall» hører til overhalingen.
- `probabilityBadge()` og overgangslinja: tallet i vanlig tekst; under 90 %
  (`KNAPT_BYTTE_BELOW`) samme varseltrekant som «Knapt bytte» — ingen
  grønn/gul/rød pille eller trafikklysprikk.
- Kortets hode: «Tryggest, fremme hh:mm» i fjordblå vanlig skrift (ikke
  svarte versaler), varighet, «Byttet 15 %», «Direkte»/«Bare gange» og
  «P80 +11,5 min» / «P80: mister byttet» / «P80 beregnes…» som tekst uten
  pille eller stiplet ramme. «Rekker ikke», «ingen data», «beregner…» og
  «Perrong A» likeså.
- Statusen i metodeboksen («Statistikk klar» …) er tekst; rød bare ved feil.
- Ikke gjort ennå: fargene på ~P50/P80/P95 og de to estimatvalgene — venter
  på Emilies valg (P80 i rødt kolliderer med sanntid i rødt).

## Endringslogg — 2026-12-10 (2): «Løp hvis du må» og gangfart tilbake i Filtre

Emilie 9.12: spurtfarten ble en avkrysning, og gangfarten skulle tilbake i filtrene.

- **«Løp hvis du må»** (Innstillinger, `sentur_lop`, **av som standard**)
  erstatter glideren «Når du må løpe». Er krysset på, regnes hvert bytte med
  løping: kravet er `transferNeedMin()` = min(gange + margin, gangtid ×
  gangfart/12 km/t + 10 sek). Det gjelder kortet («N av 10»), totalen,
  anbefalingen, plan B (`planMakeProb(…, runRatio)`) og `pMake` på reserven.
  Raden «Spurt» i overgangsanalysen vises bare når krysset er på; ellers er
  løpefarten lik gangfarten. Tabellen «Rakk byttet?» følger samme krav.
  Med krysset av er regnestykket uendret, så løfteloggen og sveipet
  påvirkes ikke. `sentur_spurt` leses ikke lenger.
- **Gangfart** står i Filtre igjen (nedtrekk: Sakte 3 / Rolig 4 / Vanlig 5 /
  Rask 6 / Svært rask 7 km/t, og en tidligere lagret verdi som 4,8 vises som
  den er). Huskes fortsatt i `sentur_gangfart`, og står bare ett sted.
  Bak infoikonet ved «Gangfart» ligger en glider for egen fart, 1–30 km/t
  (Emilie 11.12: «for reisende med sykkel eller superkrefter»; ikke 0, Entur
  kan ikke regne gange i 0 m/s). Testet: 20 km/t lagres, og søket virker.
- Testet med ekte klikk på 375 px og desktop: Åsane → Straume, 3 → 450 kl.
  08:03 gir 15 % uten løping og 20 % med (spurt-raden 19 %/18 %).
  Lagunen → Bergen busstasjon, 26 → Bybanen 2, går fra 4 til 5 av 10.

## Endringslogg — 2026-12-10: «Vis alle tall» følger valgene i enkel visning

Gjennomgang av full visning mot beslutningene (docs/forenkling.md, Emilie 10.12):

- **«Viktig avtale» fantes ikke i full visning**, og «Dra senest», merket
  «Senest trygge»/«Tryggest» og sorteringen «Trygg ankomst» regnet alltid med
  fire av fem dager (P80-ankomst før fristen). Lagunen → Åsane, fremme 22:15:
  enkel visning med «Viktig avtale» anbefalte 21:01, full visning 21:13 (Vy 190,
  i tide 92 %). Nå er knappen i begge visningene, og full visning bruker
  `simpleAnswer` (seneste avgang i tide `ON_TIME_TARGET[certainty]`), med
  tekstrådet om en litt tidligere og mye sikrere avgang. P95 med «Viktig avtale».
- **Tekster som beskrev gamle regler** er rettet: P80 «avlest på 89. persentil»
  (nå blanding av plan A og plan B), legg uten data «mangler data» (nå anslått
  ut fra lignende linjer, M1), «Flere filtre» (heter «Filtre»), og i «Hvordan vet
  dere det?» «Anbefalingen veier ventetid mot risikoen» (kostnadsregelen, erstattet
  30.11) og «med rutetiden» for linjer uten data.
- Ikke gjort her: de fargede merkene i full visning (prosent-merker, «Gange»,
  «Direkte», statusmerket, P50/P80/P95 i farger) og de doble estimatvalgene
  («Vis estimater» mot «Vis estimert forsinkelse») — stilvalg for overhalingen.

## Endringslogg — 2026-12-08 (3): grafisk overhaul — stil «Lesbar» (D)

Emilie valgte stil D blant fire prøver (`prototypes/stilprover/`, åpnes med
launch-config `stilprover`). Gjennomført i appen:

- **Skrift**: Figtree i stedet for Schibsted Grotesk, også i tall. Først
  Atkinson Hyperlegible Next, men nullen har skråstrek (ligner Ø) og
  skriften har ingen variant uten — Emilie valgte Figtree blant
  sammenligningen i `prototypes/stilprover/null.html`.
- **Farger** (`index.css`): kjølig lys grå bakgrunn, hvite kort, blått blekk,
  fjordblå `--primary`/`--fjord` (sidestolpen, knapper, overskrift). Radius 10 px.
- **Linjebrikker i transportmiddelets farge** (`modeChipClass()` i
  `mode-icon.tsx`, tokens `--mode-*`): buss rød, T-bane oransje, trikk blå,
  tog marine, båt petrol, fly lilla. Reiseplanleggeren og avgangstavla.
- **Busser i operatørens farge** (`lineChip()`, Emilie 8.12): Ruter rød
  (by) / grønn (region) fra Enturs `line.presentation` — nå hentet i
  reisesøket (`shared/trip-query.ts`) og avgangene (`server/routes.ts`,
  `functions/api/departures`, feltene `lineColour`/`lineTextColour`).
  Enturs register har farge bare for Ruter, Vy, NOR-WAY, Flix og AKT, så
  resten står i `OPERATOR_BUS_COLOURS`: Skyss rød-oransje #D2492A (også
  Bybanen), Brakar gul #FCDF3D (også Kongsberg), Kolumbus grønn RAL 6010,
  AtB #A2AD00, VKT grønn (anbud fra 1.7.2026), AKT #00A070 (Entur sier
  svart/gul — ikke bussfargen). Hvit tekst, svart når hvitt gir < 4,0:1.
  Mangler farge (beholder rød): Innlandstrafikk (hvite busser), Østfold,
  FRAM, Svipper, Farte, Snelandia, Nordland. Kilder i kommentaren i koden.
- **«Viktig avtale» er én knapp med teksten inni** (`role="checkbox"`), også
  synlig etter søk. 8.12-versjonen (Radix-avkrysning med teksten utenfor
  knappen, skjult bak «Endre» etter søk) ga løfteloggen 0 av 40 «Viktig
  avtale»-svar 9.12: `log_promises.mjs` og `sweep.mjs` klikker knappen som
  inneholder «Viktig avtale». 9.12 mangler derfor «high»-løftene.
  **Lokal test**: `dev:reise` sender /api til port 5000 — er den en server
  fra en annen mappe, ser du ikke endringer i `server/`.
- **Meny**: fjordblå sidestolpe (desktop) og topplinje (mobil), lys logo
  (`public/sen-tur-logo-light.svg`). Footer uten pille-merke.
- **Søkeskjemaet** (etter Entur/Ruter/Citymapper — Emilie: det gamle så
  KI-generert ut): overskrift «Forsinket i dag også?» uten ingress; Fra/Til
  med etiketten inne i feltet; ÉN tidsknapp («Dra nå», «Fremme kl. 15:30 i
  morgen») som åpner Fremme kl./Dra kl., dato, klokkeslett og «Nå»; «Filtre»
  som knapp; «Viktig avtale» som én avkrysning (av = vanlig dag). Etter søk
  krymper skjemaet til én linje («Kringsjå → Skullerud / Fremme kl. 15:30 ·
  viktig avtale», «Endre»).
- **«Knapt bytte»**: kortets merknad «Byttet ryker ofte – regn med …» er
  byttet med et lite flagg (⚠ Knapt bytte) som Enturs «Kort byttetid», også når
  byttet holder under 9 av 10 dager (`KNAPT_BYTTE_BELOW`).
- Klokkeslett halvfete i stedet for fete.

Ikke gjort ennå: tidslinjens strek i linjens farge, statistikksidenes fargede
merker (f.eks. «+5m»/«P80» på avgangstavla), `/metode` og `/om`.

## Endringslogg — 2026-12-08 (2): linjefilene hang i nattjobben — fire spørringer i stedet for én

Natt til 8.12 ble `lines`-steget drept to ganger etter 45 min (resten av
natten gikk normalt; PC-en var våken, strøm og skjerm på). Feilsøkt:

- Prosessen sto med **0 CPU** og alle tråder i vent — vranglås, ikke tregt.
- Samme med tom spill-mappe, med 1 tråd, uten `MATERIALIZED`, og med bare
  1/8 av linjene (2,3 GB minne, ingen spill). Altså ikke minne eller disk.
- Med vinduet 8.11–7.12 dekker det **6 ukefiler** (8.11 er søndagen i W45)
  — første gang; før var det 5. Alle 5-fil-utvalg gikk på 7–10 s, og hver av
  de fire delene av UNION ALL-en gikk alene på 2–5 s med alle 6 filene. Bare
  hele spørringen (CTE + UNION ALL av fire aggregater over 6 filer) hang.
  DuckDB 1.5.1 (uendret siden april).

**Retting** (`pipeline/line_shards.py`): radene leses én gang til en
temp-tabell (`line_rows`), og de fire aggregatene kjøres hver for seg. Samme
svar; full kjøring 144 s (før: 95–187 s), `check_line_parity.py --n 40`: 0 avvik. Nettleserens SQL for én linje hang ikke på de samme 6 filene.

Nettleserens `apiLineDistribution` har samme UNION ALL-form, men for én linje
— brukes bare når Linjeanalysen har andre filtre enn standardvisningen.

## Endringslogg — 2026-12-08: «Tid til å bytte» — ett valg i stedet for to

Emilie: «det er fortsatt krøll når man må velge overgangstid og "vis alle
bytter" to forskjellige steder». «Knappe bytter» (Innstillinger) og glideren
«Overgangstid» 0–10 min (Flere filtre, 7.12) styrte det samme. Nå er det ÉN
glider, «Tid til å bytte» 0–10 min, i Innstillinger (husket, `sentur_byttetid`):

- **0 min** (standard): Enturs 2 min i hovedsøket + ekstra-søket med 0 min;
  knappe bytter vises «med flaks» — det gamle standardvalget («knappe bytter»
  på). Ikke 0 i hovedsøket: det ga kort med «ryker 10 av 10 dager» (prøvd 30.11).
- **2 min**: bare Enturs standard (= «knappe bytter» av).
- **1, 3–10 min**: sendes til Entur som `transferSlack`, uten ekstra-søk (som
  glideren gjorde).
- Uten lagret verdi arves det gamle valget (`sentur_knappe_bytter` = 0 → 2 min).
- Slipper du glideren med reiser på skjermen, søkes det på nytt (600 ms pause,
  så fem piltrykk gir ett søk). Merkene 0/2/5/10 står der verdien står.
- Glideren er fjernet fra Flere filtre; `/metode` sier hvor knappe bytter styres.

Testet med ekte tastetrykk i reise-bygget (Kringsjå → Skullerud 8.12 11:55):
5 min → «fremme 12:52», husket etter omlasting; tilbake til 0 → «fremme 12:46».

## Endringslogg — 2026-12-07 (8): estimat-kortene — sanntid i rødt, forklaringen nederst

Emilie: linja under tidslinjen («~ ankomst: sanntid med margin …», «Sanntid:
T-bane 5, tog R31») skjules på det lukkede kortet og vises heller nederst når
kortet åpnes; sanntid i røde tall som hos Entur.
- Forklaringen (`estLegend`, `[data-est-legend]`) står nå over «Vis kart /
  Del reisen» i det utvidede kortet. Sanntid der heter «Røde tider er sanntid
  (T-bane 5, T-bane 3)».
- Med «Vis estimert forsinkelse» på er sanntidstider røde også når de er lik
  rutetiden (`LegTime live`); «sanntid»-merknaden under tiden er borte.
  «rutetid» under tider uten målinger står fortsatt — det er eneste tegnet på
  det lukkede kortet. Uten bryteren er tidene som før (rødt bare når
  sanntid ≠ rutetid).
- Testet 375 px med sanntid (Kringsjå → Skullerud 19:57): tidene røde, ingen
  linje på lukkede kort, forklaringen nederst i det åpne.

## Endringslogg — 2026-12-07 (7): overgangstid som glider 0–10 min (`feat/estimert-forsinkelse`)

«Overgangstid» under Flere filtre var en nedtrekksliste i rar rekkefølge
(Standard 2 min, 0 sek, 30 sek, 1, 3, 5, 10 min). Nå en glider fra 0 til 10 min
i hele minutter (Emilie 7.12), full bredde på mobil. 2 min er Enturs standard
og merkes «(standard)»: da sendes ingen `transferSlack`, og ekstra-søkene
(0 s ved knappe bytter, 300 s) kjøres som før. Alle andre verdier sendes som
`minutter × 60` alene, uten ekstra-søk — som da du valgte i lista. 0 min merkes
«(alle bytter)». 30 sek finnes ikke lenger. Verdien huskes ikke (et filter,
ikke en innstilling). Testet med ekte klikk og dra (375 px og desktop): 8 min
→ hovedsøket fikk `transferSlack: 480` og ingen ekstra-søk; tilbake til 2 →
ingen verdi + ekstra-søk 0 og 300.

## Endringslogg — 2026-12-07 (6): plan B-grenen kompakt; dialoger scroller

- **Plan B-grenen** (`PlanBBranch`): tidsskalaen er plan A sin, så et kort
  plan A-legg (R31 Kjelsås → Snippen, 6 min) ga ~20 px/min, og 40 min venting
  på plan B ble en meterlang tom prikkestrek — bare ankomsten hadde tak. Nå
  får ALT etter plan A-flagget høyst `BRANCH_MAX_EXTRA` (120) px, fordelt
  forholdsmessig. Grenen sto også helt ute i høyre kant på bred skjerm (plan A
  hadde `flex-1`); venstre kolonne har nå `max-w-[24rem]`, så grenen står
  rett ved siden av. Testet: Nydalen → Snippen stasjon 20:55 (58 → R31, 17 %),
  1380 px: grenen ~340 px høy, starter ved x≈700.
- **Dialoger** (`components/ui/dialog.tsx`): overgangsanalysen med «Vis data»
  og sanntidsblokken ble ~720 px høy; på en 600 px skjerm ble topp og bunn
  kuttet og siden bak var låst — «låser seg når man scroller». `DialogContent`
  har nå `max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain`.
  Testet med musehjul ved 375×600: dialogen 16–584 px, scroller til bunnen.

## Endringslogg — 2026-12-07 (5): «Vis estimert forsinkelse» på reisekortene (`feat/estimert-forsinkelse`)

Emilie: en knapp som legger P50-forsinkelsen på tidene på reisekortet, og et
lite info-ikon for å velge P80/P95. Gjelder bare enkel visning («Vis alle tall»
har sin egen P50/P80/P95-avkryssing, urørt).

- **Bryter over kortlista** (`EstimateToggle`): «Vis estimert forsinkelse».
  Info-ikonet (TapTip) åpner tre valg: «Estimat» (P50), «1 av 5 dager» (P80)
  og «1 av 20 dager» (P95) — hvor ofte det er senere enn tiden vi viser —
  med én setning hver (ordlyd etter Emilie 7.12). Velger du et nivå,
  slås bryteren på. Av/på og nivå huskes per nettleser (`sentur_vis_estimat`,
  `sentur_estimat_niva`). Av som standard.
- **Tidene** (`EstLegTime`): «~11:50» med rutetiden lite under når de er
  ulike, både i den vannrette tidslinjen (under hver linjebrikke + flagget) og
  i den loddrette i det utvidede kortet. Legg med **sanntid**: Enturs tid
  (i rødt fra (8)), ingen historikk oppå (`lib/live-model`). Legg **uten
  målinger**: rutetiden og «rutetid» under.
- **Linje under tidslinjen** på hvert kort sier hva tidene er: «~ estimat» /
  «~ senere bare 1 av 5 dager» / «~ senere bare 1 av 20 dager», «Sanntid: T-bane 5, T-bane 3», «Ingen målinger for
  ekspressbuss VY170 – ankomst anslått ut fra lignende linjer», «Ankomst:
  mangler data om byttet», og «Henter forsinkelsen …» mens tallene kommer.
  Bryteren gir altså synlig svar på hvert kort, også når data mangler.
- **Tallene** (ingen nye spørringer): avgang og ankomst per legg fra
  `duckStats` (linjens P50/P80/P95 ved stoppet) med per-avgang-P50/P80 fra
  overgangsfilene (`legTimes`) når de dekker alle kortene, som poengsummen.
  **Ankomsten ved flagget** er ankomstfordelingen kortet alt regner ut
  (`medianMin`/`p80Min`/`p95Min`, byttene og plan B regnet med; P95 den
  forsiktige varianten) — samme tall som «Fremme innen … på 4 av 5 dager».
  Med sanntid inn til målet er det prognosen + prognosefeilen (og byttet),
  og linja sier «ankomst: sanntid med margin for byttet og prognosen».
  Målt i nettleseren: av/på ga 0 nye nettverkskall (139 før og etter); dataene
  kom fra `transfer/*.json`, ingen parquet-filer.
- Valgregelen, anbefalingen og «N av 10 i rute» er uendret.

Testet med ekte klikk (375 px og desktop): Kringsjå → Skullerud fremme 11:55
8.12 (P50: ~11:04 / ~11:25 / ~11:47; P80: ~11:50 = «Fremme innen 11:50»),
samme strekning nå med sanntid, og Oslo bussterminal → Gol (VY170 uten
målinger).

## Endringslogg — 2026-12-07 (4): egen sanntidsvisning i overgangsanalysen

Emilie: «Vi må ha en egen visning som gjør det tydelig hva sanntid sier, når
sanntid brukes» — ellers ser prosenten feil ut mot tabellen over målte dager.
Når byttet regnes med sanntid (basis `live`), erstatter `LiveTransferView`
(trip-planner.tsx) den gamle forklaringsteksten. Den er en venstrestrek-blokk
med fire deler:
1. En tabell som viser rutetiden og «Entur nå» for begge sider, med tiden mellom ankomst og avgang.
   En side uten sanntid står som «ingen sanntid». Under står hva du trenger: gange + margin, eller «ingen tid» for T-bane til T-bane.
2. Hvor ofte skjermen bommer med mer enn 1 min, regnet av `legErrorGrid`
   (PROGNOSIS_ERROR) for dette legget. Eksempel: «linje 5 kommer mer enn 1 min senere
   enn skjermen sier i 22 av 100 tilfeller (T-bane)». Tog og båt sier at de bruker
   tallene for buss.
3. Hvordan prosenten blir til. Vi bruker N målte bytter, flyttet med `gapShift`
   (sagt i minutter når |skift| ≥ 0,5), pluss prognosefeilen. Til slutt kommer hvorfor tallet er under 100 %.
4. «Uten sanntid … ville det vært X %» (`LiveView.pNoLive`). Den bruker samme blanding som
   uten sanntid: målte dager + linjenes fordeling etter rutetiden.

«Vis data»-tabellen har fått overskriften «Slik gikk byttet de siste ukene».
Med sanntid står det i tillegg «(etter rutetiden)», og en setning forklarer at
prosenten kan avvike fra andelen ✓. Sjekket lokalt: Vestli → Kolsås 5 → 3 i dag ga
blokken med 99 % / uten sanntid 99 %, og samme reise i morgen gir ingen blokk og
overskrift uten «(etter rutetiden)».

## Endringslogg — 2026-12-07 (3): T-bane → T-bane uten gange krever 0 min margin

Emilie: «Dersom det ikke er gange, kan margin for å rekke byttet på T-bane være
0 min.» `requiredMarginMin(legA, legB, walk)` i `trip-planner.tsx` gir 0 når
begge leggene er `metro` (Enturs mode) og det ikke er noe gangledd mellom dem,
ellers `TRANSFER_MARGIN_MIN` (1). Brukes i overgangsanalysen (alle tre veiene:
målt, marginal, sanntid), i `planMakeProb` (plan B/C og reserven i
ankomstmodellen) og i «Vis data»-tabellen («Rakk byttet?»).
`TransferInfo.marginMin` bærer verdien til teksten: «Rekker byttet (T-bane til
T-bane uten gange, ingen margin trengs)». Metodesiden har fått et eget punkt
under «Rekker du byttet?» (antagelse, ikke målt).

Ikke endret: `transferSlack` i plan B-søket mot Entur (gjelder alle bytter i
søket, kan ikke settes per transportmiddel; `planb_oracle.mjs` speiler den), og
fasiten i `replay_trips.py`/løfteloggen, som allerede teller et bytte som rukket
med 0 min for alle transportmidler. Sjekket lokalt: Vestli → Kolsås, 5 → 3
uten gange med 4 min: «ingen margin trengs», 99 %; bytter med gange krever
fortsatt 1 min.

## Endringslogg — 2026-12-07 (2): sanntidsmodellen for bytter var feil — 76 % skulle vært ~98 %

Emilie: tallet er «ganske feil», «det er jo regnet ut fra historikk». Sjekket
i appen (midlertidig `window`-dump av `TransferInfo` for alle bytter i
Vestli → Kolsås og Sognsvann → Kolsås): tallet KOM fra sanntidsmodellen
(`p == pMarg` for alle bytter med sanntid), ikke historikken, så merkingen
var riktig. Men tallet var feil, av to grunner:

1. **`PROGNOSIS_ERROR` var én dag (24.11), alle transportmidler i én pott.**
   Målt på nytt over seks dager (24.–30.11, 35 000 prognoser,
   `entur_estimates.py evaluate --quantiles`, nå med `TRIPLAB_ENTUR_DIR`):
   T-banen treffer innen 1 min 78 % av gangene og går > 1 min før skjermen
   1 % av gangene. «Hver femte går > 1 min før skjermen» gjelder bare busser
   som ALLEREDE er ≥ 2 min sene (22 %); en buss skjermen sier er i rute, går
   så tidlig 2 % av gangene. Bussprognosene undervurderer forsinkelsen
   (median +1 til +1,5 min 15–60 min fram). Tabellen er nå delt på
   transportmiddel (buss/trikk/T-bane; tog og båt = buss, ikke målt) ×
   prognosert forsinkelse × horisont (`prognosisGroup`, `legErrorGrid`).
2. **De målte dagene for byttet ble kastet når det fantes sanntid.** De er
   det eneste som vet at to avganger følger hverandre (T-bane 5 og 3 på samme
   spor: gapet var 3,3–4,0 min hver dag). Nå veies de inn som uten sanntid
   (`blendTransfer`, MARGINAL_PRIOR_DAYS), flyttet til dagens prognose:
   gap + (prognose + medianfeil − linjens median ved stoppet) for siden(e)
   med sanntid (`gapShift`). Uten medianfeilen ble flyttingen for stor for
   tog (4 → L1: 57 % mot 84 % målt).

Effekt (samme søk før → etter): 5 → 3 samme plattform 4 min: 83 % → 98 %
(målte dager 100 %, uten sanntid 98 %); 3 min (Emilies): 76 % → ~93 %
sanntid alene, ~98 % med målte dager. 4 → L1 6 min med gange: 72 % → 86 %
(målt 84 %). 5 → 3 Majorstuen 3 min med 2,35 min gange: 45 % (sanntid) mot
5–14 % målt — blir nå trukket ned mot de målte dagene.

**Bivirkninger (samme tabell):** «stå på holdeplassen N min før» for en
første buss med sanntid som er i rute, blir som regel 0 (før ofte 2–3 min,
fra den gamle venstre halen), og «~HH:MM» for legg med sanntid blir ~1 min
senere for buss (prognosenes median er positiv). Begge følger målingene.

Teksten i overgangsanalysen og metodesiden («Når bussen allerede er
underveis») sier nå at de målte dagene brukes, og har de nye tallene.
`replay_trips.py` er ikke kjørt: den spiller av uten sanntid, og
sanntidsgrenen er ikke med der.

## Endringslogg — 2026-12-07: overgangsanalysen med sanntid, tekst og tall

Emilie limte inn sanntidsteksten fra overgangsanalysen («Planlagt margin 3.0
min … Rekker byttet (1 min margin): 76% … prognoser for 5 eller 3 … gapet
over …»).

- **Tallet stemmer med modellen — men modellen var feil, se (2) over.** Regnet ut på nytt fra `PROGNOSIS_ERROR`
  (`lib/live-model.ts`) med `transferProbFromMarginals`: 3 min planlagt
  margin, krav 1 min → 73–78 % når BEGGE sider har sanntid, avhengig av hvor
  lenge det er til ankomst/avgang (76,5 % når begge er < 4 min unna). Begge
  leggenes prognosefeil er med (ankomst for den første, avgang for den neste,
  antatt uavhengige). Bare innkommende med sanntid gir 76–83 %, bare utgående
  89–91 % (den utgående regnes da med sin historikk).
- **Feil i teksten:** «Entur har prognoser for 5 eller 3» brukte bare
  linjenumrene og «eller» — ble lest som tall, og sa ikke hvilken side som
  hadde sanntid. «Regnet ut fra sanntid, ikke historikk» var feil når bare
  én side har sanntid (den andre bruker historikken sin). Nå:
  `TransferInfo.model.live = { from, to, toHasHistory }`, og
  `LiveTransferText` sier «Linje 5 og linje 3 har sanntid nå …», eller hvilken
  som mangler sanntid og hva vi gjør med den.
- **Hvorfor under 100 %** står i én setning: «Derfor 76 % og ikke 100 %:
  kommer linje 5 senere og går linje 3 tidligere enn skjermen sier, kan de til
  sammen spise opp mer enn 2 av de 3 minuttene, og da har du under 1 min
  igjen.»
- Desimalkomma (`minText`: «3», «2,9»), «gap totalt» → «min fra ankomst til
  avgang», «Rekker byttet (1 min margin)» → «Rekker byttet med minst 1 min til
  overs», sanntid står bare én gang, «gapet over» er borte. Tooltipen
  (`transferBasisTitle`) sier «tidene Entur viser nå» i stedet for «prognose».
- Metodesiden («Når bussen allerede er underveis») sier det samme og er
  uendret.
- Sjekket lokalt (Holmenkollen → Ullevål stadion, T-bane 1 → 4 på
  Majorstuen, begge med sanntid): 73 %, som utregningen gir for 2,9 min
  margin, ~25 og ~31 min fram.

**Ikke rettet (kortet, ikke dialogen):** kortet viser fortsatt «Overgang: 5 min
(2.4 min gange)» med punktum, og «20 dager med dine egne avganger … ca. 7 av 10
dager» selv når tallet bygger på sanntid, ikke dagene.

## Endringslogg — 2026-12-07: plan B som gren i tidslinjen (`feat/planb-gren`)

I det utvidede kortet (enkel visning) åpnet «Vis plan B» før en boks under
knappen. Nå tegnes plan B som en **gren** i den loddrette tidslinjen:

- **Knekken**: rett under byttet du kan miste bøyer en oransje kurve av fra
  plan A-streken og ut til høyre. Plan A fortsetter rett ned (prikket bytte).
- **Grenen** går nedover ved siden av resten av plan A: «Mister du byttet /
  N av 10 dager» (med ⓘ for hvordan den er funnet), så én node per avgang
  (klokkeslett, linjebrikke, «fra X» eller «bli sittende»), en «Gå N min»-node
  når siste biten er gange (≥ 3 min), og flagg med ankomst og «N min senere».
  Prikket strek = venting/gange, hel = du sitter på.
- **Tidsskala = plan A sin, målt**: px/min = høyden fra knekken til
  plan A-flagget (`[data-tl-dot="flag"]`) delt på minuttene. Nodene plasseres
  etter klokkeslett, men aldri tettere enn tekstene tåler. Er plan B senere
  fremme, står flagget så mye lavere (minst 28, høyst 280 px); samme tid gir
  flagg på samme høyde. Første utkast hadde tak på 16 px/min — da havnet en
  plan B som var fremme SAMTIDIG langt over plan A-flagget (lang rest med
  bytteknapper = mange px/min). Taket er fjernet; bare ekstralengden er klemt.
- **Ingen ekstra Entur-kall**: `usePlanBChain` (trukket ut av
  `TransferFallbacks`) brukes av både knappen og grenen (`PlanBBranch`) med
  samme React Query-nøkkel. Tilstanden (`planBLeg`) ligger i `TripCard`; én
  gren om gangen, og leggene etter byttet legges i grenens venstre kolonne.
- **Knappen svarer alltid**: «Vis plan B – fremme 12:25» / «Skjul plan B».
  Mens den leter: grenen med «Finner plan B …». Feil eller ingen plan: melding
  under knappen. Feilet søk (f.eks. 429 fra Entur) prøves på nytt når knappen
  åpnes igjen — før ble feilen liggende (`retry: false`).
- **Mobil (375 px)**: grenen er 40 % av bredden (maks 15rem); plan A står i
  `min-w-0 flex-1`. To ting som rant over på smal bredde er rettet: stoppnavn
  og «Perrong X» manglet mellomrom og ble ett ubrytbart ord, og «Bytt på»-
  velgeren hadde `max-w-[16rem]` uansett bredde. Knappen brytes i to biter.
- Plan C («Mister du det byttet også») og «Eller vent på»-alternativer vises
  under begge strekene som før (`SimplePlanSummary`). Full visning er uendret.
- Etter at tekstsvaret over kortene ble fjernet (c73f225) er grenen det
  ENESTE stedet plan B vises i den enkle visningen.

Testet med ekte klikk på 375 px og 1280 px (Lyderhornsveien → Øvsttun,
7.12 ~11:15): plan B fremme 12:25 / 12:54 mot plan A 12:11 / 12:41, og en
plan B som er fremme samtidig (flaggene på linje). `tsc` og
`VITE_APP=reise vite build` grønne. Kringsjå → Skullerud hadde bare trygge
bytter på søketidspunktet (ingen plan B å vise).

## Endringslogg — 2026-12-07: «alle stopp» fra overgangsfilene; svaret i tekst fjernet

- **«Vis hele avgangen (alle stopp)»** (`ServiceJourneyDetail`) leses av
  overgangsfilene (`localJourneyStopStats` i `lib/transfer-data.ts`). Før:
  to DuckDB-spørringer over alle 14 by-line-ukefilene uten datovindu; for
  T-bane 5 var lista tom etter flere minutter, også på preview. Nå, per stopp:
  samme avgang (stabil id + rutetid ved plattformen) → samme rutetid ved
  plattformen ±3 min → hele linja ved plattformen; minst 3 dager før de to
  første brukes. Rutetiden skiller ringlinjenes to passeringer. Vinduet er
  reiseplanleggerens (`statsWindow`-prop). DuckDB bare når filene ikke dekker.
  Målt: 43 av 43 stopp med tall på < 2,5 s, ingen DuckDB.
- **Svaret i tekst er fjernet** (Emilie 7.12: «kan vi droppe det?»). Den
  enkle visningen viser bare kortene, med det anbefalte øverst («Anbefalt»).
  Valget «Svaret» i Innstillinger, `sentur_svar_tekst` og
  `describeTripSimple` er borte. Tekst vises fortsatt når ingen avgang er
  sikker nok eller data mangler (der finnes det ikke noe anbefalt kort).
  `__reiseDebug` og valgregelen er uendret. NB: setningen «fremme innen X
  fire av fem dager» (som regner med plan B) og plan B-setningen finnes nå
  bare i kortene/plan B-visningen.
- **«Anbefalt»-teksten på kortet er fjernet** (Emilie 7.12). Det valgte kortet
  er fortsatt øverst og har tykkere ramme.

## Endringslogg — 2026-12-06 (2): /reise laster ikke DuckDB når overgangsfilene svarer (`perf/reise-nedlasting`)

Rettet de fire punktene fra målingen under. **Ny måling fant mer enn den
første:** med 20 s venting etter svaret lastet både produksjonen og preview
~97 MB i DuckDB-workeren per søk. Det var metodeboksens «Datagrunnlag: … ·
N dager» (`MIN/MAX(date)` + `COUNT(DISTINCT date)` over ALLE ukefilene, satt
i gang når DuckDB ble ledig). Hos en bruker som blir stående på sida, går
det altså ~100 MB i bakgrunnen.

- **DuckDB startes bare ved behov.** Når `transfer/index.json` har
  `allOperators` (produksjonen), varmes DuckDB IKKE opp ved stoppvalg, og
  backstoppen i `tripMutation` er borte (et søk fra adresselinja startet før
  indeksen var lest og varmet DuckDB hver gang). DuckDB startes av: et søk
  filene ikke dekker (`boardingIsCheap` usann — linje utenfor, eller et lengre
  vindu enn 35 dager), en filoppslag som feiler (leggtider, persentiler,
  overganger), og «Vis hele avgangen (alle stopp)» (`ServiceJourneyDetail`,
  finnes bare i DuckDB). `duckReady` er med i nøklene til
  `duck-leg-timing`/`duck-trip-delays`, så de regnes på nytt når DuckDB først
  kommer.
- **Siste datadag uten DuckDB:** `prefetchManifestDates()` leser
  `manifest.json` (liten JSON); `latestDataDate()` faller tilbake på den, så
  `transferCovers` fortsatt avviser utdaterte overgangsfiler.
- **Metodeboksens datagrunnlag fra manifestet** (`useManifestDateRange`), ikke
  DuckDB. Dagantallet er tatt bort. `upload_to_r2.py` skriver nå `minDate` i
  manifestet (radgruppe-statistikk, som `maxDate`); uten feltet brukes ukens
  mandag.
- **Overgangsfilene hurtiglagres:** klienten henter shardene uten
  `cache: "no-cache"` (URL-en har `?v=<generatedAt>`), og `upload_to_r2.py`
  laster opp overgangs- og linjeshards med `public, max-age=31536000,
  immutable` (`SHARD_CACHE`). Virker først når opplastingen kjører fra en
  mappe med denne endringen og shardene er lastet opp på nytt.
- Bakgrunnsbildet (805 KB, 3 % opasitet) og Nunito (38 KB) er fjernet;
  lasteanimasjonen bruker sidens skrift.

**Målt** (lokal bygg av grenen med `/api` mot preview, `ttfa.mjs`, 10 søk):
DuckDB-workeren 0 KB i alle (før: ~97 MB), 1,5–4,1 MB totalt per søk.
Samme svar som preview: alle kandidater (`dep`, `lines`, `pOnTime`,
`pInRute`, `pMake`) og løftet identiske for Kringsjå→Skullerud,
Lyderhornsveien→Øvsttun, Kristiansand→Arendal og Fredrikstad→Sarpsborg
(`FULLDBG=1` lagrer hele `__reiseDebug`). NB: sammenlikn mot samme `/api`
— produksjonens `/api/trip` er eldre og ga andre plan B-er.

## Endringslogg — 2026-12-06: ringlinjer i dataene (beslutning A); målt tid til svar på /reise

**Ringlinjer og sløyfer i innhentingen** (`one_passing_per_side()` i
`pipeline/ingest.py`, gjelder også `ingest_lite`). `journey_stop_daily` har én
rad per (dato, avgang, plattform). Når en avgang er innom samme plattform flere
ganger, ble passeringene slått sammen med første rutetid *i radenes tilfeldige
rekkefølge* og SNITTET av forsinkelsene. Målt på 3.12 (1,73 mill. aktive
rader, alle operatører, hentet fra BQ; `pipeline/analysis/ring_passings.py`):
5 618 plattform-avganger (2 968 avganger, 4,3 %) har flere passeringer — RUT 5
1 572, AKT 3003 239, FIN 6030 100 … — median 26 min mellom. **68 % av
ankomstparene og 64 % av avgangsparene** (rutetid + forsinkelse) på slike
plattformer beskrev ingen faktisk passering; snittet bommet med median 0,6 /
p90 2,6 / maks 67 min.

Nå kommer ankomstparet fra første passering med målt ankomst, avgangsparet fra
første med målt avgang, stopptiden fra første med stopptid. Sløyfer (start og
slutt på samme plattform) får avgang fra start og ankomst ved slutt, som før,
men uten snitt. Rader innen 3 min (`PASSING_GAP_MIN` = `AIMED_MATCH_TOL_MIN`)
er samme passering og snittes som før. Avspilt på 3.12 mot gammel kode: samme
1 721 664 rader og nøkler, samme antall ankomster/avganger, 1 av 1 716 046
vanlige rader endret (togdublett med samme sekvensnummer), par som ikke stemmer
med én passering 3 817 → 209 (alle innen 3 min). Ingen skjemaendring, ingen
deploy-rekkefølge. Appens rutetidsvern beholdes: et legg på en SENERE
passering faller fortsatt tilbake til nivå 2/3 — nå mot en ren rad i stedet for
en blanding. Ukefilene i R2 har blandingsradene til de eldes ut
(overgangsfilene 35 dager). **Virker først når grenen er flettet inn i
hovedmappa** (nattjobben kjører derfra).

**Tid til svar på /reise (produksjon, 6.12, 10 søk, kald nettleser, 375 px;
`pipeline/usertest/ttfa.mjs`).** Svaret (`__reiseDebug`) kom etter 1,1–3,4 s
på rask linje og 1,6–5,8 s med strupet 4G (8 Mbit/s, 150 ms); kortene står
etter 1,1–3,0 s. Det som koster:
1. **DuckDB lastes ned på hvert søk.** `warmupDuckDB()` +
   `primeParquetMetadata()` ved stoppvalg (trip-planner.tsx) henter
   `duckdb-eh.wasm` (5,3 MB) og parquet-utvidelsen (0,7 MB) i workeren, ETTER
   at svaret står, selv om overgangsfilene dekker svaret. 8–10 MB per søk i
   stedet for ~2 MB. Synes bare med `Target.setAutoAttach` — vanlig
   nettverkslogg viser ikke workerens kall.
2. `minimalist_abstract_transit_map_texture.png` (805 KB, App.tsx) lastes på
   hver side og vises med 3 % opasitet.
3. Overgangsfilene: 3–17 per søk, median 120 KB br-komprimert (~800 KB rå),
   `Cache-Control: no-cache` selv om URL-en har `?v=`.
4. Nunito-fonten (38 KB) lastes i index.html; brukes bare i `bus-loading.tsx`.

## Endringslogg — 2026-12-04: plan B søker også fra når du står der; «bli sittende» i ord

Emilie 4.12 (Lyderhornsveien → Øvsttun, 3 → Bybanen → 70): «plan B er
ubrukelig, må da finnes bedre enn å vente 1 halvtime?» Plan C fra Bergen
busstasjon (mister du 610 10:40) var 610 11:10, fremme 11:41. Søket startet
da 40-bussen er der (10:35) — og Entur gir bare FØRSTE avgang av hver linje,
så vi fikk banen 10:41 (som du ikke rekker når du har mistet 610) og ikke
10:48. Nå går to søk samtidig fra samme sted (`searchPlanB`): ett når bussen
din er der (så du kan bli sittende) og ett når avgangen du mistet har gått.
Resultat: «Bybanen 10:48 → gå fra Nesttun sentrum, fremme 11:35». Samme
mønster lokalt for 11:32-reisen: plan C 12:34 i stedet for 12:41.

«Bli sittende»-planer så ut som en ny avgang (brikke «1 10:54» fra Nesttun
terminal). Nå står det over tidslinjen: «Bli sittende på Bybanen 1 til
Nesttun sentrum og gå derfra (24 min)», og under: «Du er på Bybanen 1
allerede» (`FallbackStep.stayOn`).

**Fasit for plan B (`pipeline/usertest/planb_oracle.mjs`).** I stedet for å
rette plan B sak for sak når Emilie finner en dårlig en: sveipet lagrer hva
appen faktisk søkte og valgte (`window.__planBDebug` → `rec.planB` i
`sweep-*.jsonl`), og fasiten søker samme situasjon med rå kraft — fra hvert
stopp bussen din går videre til (opptil 12 stopp / 45 min), og fra
byttestedet 1, 3, 6, 11 og 16 min etter avgangen du mistet, alle med
`listAll` — og tar den tidligste ankomsten. Den sjekker også plan C (søk fra
plan B sitt bytte). Avvik ≥ 3 min flagges begge veier: dårligere enn fasiten
(et hull i søket) eller BEDRE (appen lover noe som ikke går).
```
SWEEP_BASE=http://localhost:5006 node pipeline/usertest/sweep.mjs
node pipeline/usertest/planb_oracle.mjs            # siste sveip med planB
```
Første kjøring fant straks en umulig plan: mistet du 70 kl. 07:00 på Nesttun
terminal, lovet appen 16E kl. 07:00 fra samme holdeplass (fremme 07:21).
`planBCandidates` godtok avganger `>=` tidspunktet du mistet; nå må de gå
minst 1 min etter.

Full kjøring (14 reiser med bytter, 76 bytter, 843 Entur-kall) ga 16 avvik.
Tre generelle grep, ingen spesialtilfeller:

1. **Bussen din er sen når du mister byttet.** Både appen og fasiten regnet
   «bli sittende» som om bussen var i rute videre — fasiten «fant» f.eks. «bli
   sittende til Solbakken og ta 1 kl. 22:46» (29–43 min bedre), som bare går om
   bussen er i rute. Mister du byttet, er bussen minst så sen at den er på
   byttestedet når avgangen går (`missedMs - whenIso`), og like sen videre.
   Bli sittende til målet: fremme så mye senere. Bytte lenger fram: det må
   rekkes med forsinkelsen + gange + 1 min, ellers forkastes forslaget.
2. **Plan C er et ekte søk** fra reservens eget bytte (`planBQueryFor(best,
   tIdx, q.banned)`), samme som Plan B-knappen og delt via
   `planBSearchCache`. Før ble den plukket fra plan B-søkets andre forslag
   (`nextAfterPlanB`, fjernet): 7 min for sen to ganger, og 3 og 6 min
   umulig tidlig to ganger (Oslo lufthavn).
3. Avganger i samme minutt som den du mistet (over).

Etter: 68 bytter, **6 avvik, ingen i plan C**. Det som står igjen er «bli
sittende og bytt/gå lenger fram» der Entur bare viser forslaget når bussen er
i rute: med forsinkelsen blir et annet forslag best, men det har Entur ikke
gitt oss (første avgang per linje). 3–5 min i Bergen/Oslo; 15–29 min i
Tønsberg, der fasiten blir sittende og går 45 min (ren gange fra byttestedet
er sperret over 3,25 km, gange etter bussen er det ikke).

**Kostnad: ett reisesøk sender nå opptil ~41 Entur-kall** (målt: Oslo natt,
41 kall på 5 s; Bergen–Straume uten bytter: 5). To søk per bytte (fra 4.12)
og plan C per reservebytte. Lokalt sperrer `tripLimiter` (40/min) — sveipet
fikk 429 på reiser som kom rett etter en stor en. Produksjonen (Cloudflare)
har ingen egen grense, men Enturs grense gjelder.

## Endringslogg — 2026-12-02 (2): plan B som ett Entur-søk; samleforespørsel prøvd og forkastet

Emilie: «har du laget en ny edge case-håndtering for plan B nå?» — ja
(`nextSameLineCandidate`), og den er fjernet igjen. Plan B er nå ÉN generell
spørring (`searchPlanB` i `trip-planner.tsx`), brukt både av reserven bak
poengsummen og av Plan B-knappen:

- Søkes fra holdeplassen der bussen du sitter på stopper, på tidspunktet den
  er der, med avgangen du mistet bannet (`banned.serviceJourneys`). Da kan
  Entur «gå på» bussen du allerede sitter i — å bli sittende er bare «ta
  samme buss videre». Vi søker ikke fra hvert stopp langs bussen; Entur
  prøver selv alle stopp langs alle linjer.
- `timetableView: false` («jeg står her nå og vil fram så fort som mulig»),
  `walkReluctance: 1`, `transferSlack` = vår 1 min.
- `itineraryFilters.debug: limitToNumOfItineraries`: Enturs etterfiltre
  (transit-vs-walk, similar-legs) kastet de beste svarene. Entur kaller
  parameteren «for testing» — forsvinner den, får vi færre forslag, ikke feil.
- Vi velger selv: tidligst fremme (hele minutter), kollektivt foran gange,
  samme linje som du mistet. Forslag som går før avgangen du mistet er ikke
  med, unntatt å bli sittende. Ren gange starter avgangen + 1 min, høyst
  ~3,3 km gangvei.
- Plan C (knappen): samme søk fra der plan B sitt bytte ryker. Reserven bak
  poengsummen bruker i stedet neste forslag fra samme svar (ingen ekstra
  runde) — kan avvike noen minutter (Hopstangen: 13:58 mot 14:01).

Resultater (3.12): mister du 610 på Hopstangen → «blir sittende på buss 20 og
bytter til buss 29 på Nesttun», fremme 13:54 (før: neste 20, 14:13). Mister du
Bybanen 17:05 → 1 17:10 → 610 17:15 → gå, fremme 17:53 (før: 18:41, og 18:01
med spesialtilfellet).

**Flere søk i én forespørsel — prøvd og forkastet for fart.** `POST /api/trip`
tar `{ batch: [søk, …] }` (høyst 12) og svarer `{ results: [...] }`, og
spørringen bygges nå i `shared/trip-query.ts`, felles for Express og workeren
(de var to ulike kopier). Men Entur kjører søkene i en samleforespørsel etter
hverandre. Målt mot preview, 12 runder: ett søk 546 ms, tre søk sendt
samtidig 487 ms, de samme tre i én samleforespørsel 1000 ms (median). Første
måling (765 mot 1210 ms) sammenliknet med søk etter hverandre, ikke samtidig,
og sveipet med samleforespørsler var tregere (søk 16–36: 68 s mot 52 s).
Appen sender derfor hvert søk for seg, samtidig: plan A sine tre (standard,
0 og 300 s — 300-søket venter ikke lenger på hovedsvaret, men brukes fortsatt
bare når hovedsvaret har et knapt bytte), og ett plan B-søk per bytte. Plan
B-knappen gjenbruker reservens svar. `batch` står igjen i API-et, ubrukt.

Ikke målt: om Entur teller en samleforespørsel som ett søk eller flere mot
kvoten. Hente plan B først ved klikk? Nei — reserven inngår i poengsummen og
anbefalingen på lukkede kort. Selve søket tar 0,3–0,6 s (av og til 2 s).

## Endringslogg — 2026-12-02: reisekort som hos Entur, med poengsum

Emilie: «det er komplett overveldende med så mye tekst når man skal vurdere
forslagene». Kortene i enkel visning følger nå Entur sine resultatkort:
«Fra <påstigning>» og reisetid øverst, linjebrikker (svarte, vår stil) med
avgangstid under, prikket strek til et flagg med ankomsttiden. Sanntid som
avviker fra rutetiden vises rød med rutetiden strøket. Gange ≥ 3 min vises
som «N min». Under streken står ÉN poengsum og høyst én kort merknad.

**Poengsummen** (`TripCard`, `ON_SCHEDULE_SLACK_MIN` = 2): «N av 10 dager i
rute» = P(fremme høyst 2 min etter ankomsttiden på kortet), med risikoen for å
miste byttene og reserven regnet inn (`mixtureCdf(mixN, 2)`). Samme tall
uansett søketidspunkt, også ved «Fremme kl.» (Emilie: fristen styrer
rekkefølgen og anbefalingen, ikke poengsummen — det anbefalte kortet kan
derfor ha lavere tall enn et tidligere forslag). «N» = `floor(10p + 0,25)`, så 10 av 10 krever
97,5 %. Prikkfarge: ≥ 8 grønn, 5–7 gul, ≤ 4 rød. `pInRute` ligger i
`P80Report` og i `__reiseDebug.candidates`.

Det som før sto som egne merker (byttets risiko og grunnlag, plan B, «med
flaks», anslått etter linjetype, Bybanen AS-tall) ligger i forklaringen bak
tallet (trykk). Synlig merknad bare for: byttet ryker ofte (regn med plan B-
tiden), mangler data om byttet, mangler data for en strekning. «Rekker du …»
(sammenslåtte varianter) og belegg er flyttet inn i det utvidede kortet.
Full visning er uendret.

**Utvidet kort, første forenkling (samme dag, Emilie):** prosenten for byttet
er selve knappen til overgangsanalysen (egen «Overgangsanalyse»-knapp er
borte, også i full visning). Plan B ligger bak en knapp «Plan B – fremme
HH:MM» og vises som linjebrikker med tider, som kortene; «Søkt fra … er sen»
er flyttet inn i et info-ikon, «Å gå er alltid vurdert» er strøket, og
«ingen historikk for dine egne avganger» heter «mangler historikk». 

**Loddrett tidslinje (samme dag):** utvidet kort i enkel visning er en
tidslinje som hos Entur — tid til venstre (sanntid rød, rutetid strøket),
hel strek når du sitter på, prikket ved gange og bytte, «N stopp · M min»
som brett-ut, linjebrikken åpner hele avgangen. Byttet (prosent, «Bytt på»,
Plan B) står under stoppet du bytter på. P80 vises bare ved målet, i ord:
«Fremme innen HH:MM på 4 av 5 dager» (ikke røde tall per stopp). Full
visning er uendret.

**Byttemargin 1 min (Emilie):** «rekker byttet» = fremme minst gangtid + 1 min
før neste går (`TRANSFER_MARGIN_MIN`, var 2). Gjelder prosenten, poengsummen,
P80 og plan B; metodesiden er oppdatert.

**Plan B: neste avgang av samme linje (Emilie):** mister du Bybanen, er plan B
først «neste bane, resten som før» (`nextSameLineCandidate`, departures-API) —
Entur foreslår den ikke når den ender med gange, og ga i stedet 1 18:00 → 70
(fremme 18:41). Rekker neste avgang ikke et senere bytte, går du fra der du
går av (17:10-banen + 28 min gange fra Nesttun: fremme 18:01). Har plan B
selv et bytte som ryker, søkes neste plan fra DET byttestedet (gange fra
Nesttun), ikke fra det første. Både kortets reserve (poengsum/«regn med») og
Plan B-knappen bruker det. Ikke sett ende til ende: «neste bane rekker 71»
(Emilies 17:07-reise 2.12) — rutetiden 3.12 ga ikke det forslaget. Åpne punkter:
brukertester.md 65 (tre slags tider i samme kort) og 66 (bli sittende på
bussen som plan B). Skjermbilder: `shot.mjs … --click "Plan B" --focus
"Mister du byttet"`.

Nytt verktøy: `node pipeline/usertest/shot.mjs "<url>" [ut.png] [--expand N]
[--wide]` — skjermbilde av resultatlista i hodeløs Chrome på 375 px
(nettleserpanelet klipper høyre kant ved mobilemulering).

## Endringslogg — 2026-12-01 (2): brukertest mot produksjon, reservens eget bytte

Første brukertest mot sentur.no (runde 10 i `docs/brukertester.md`, funn
52–64). Rettet på `feat/reise-modell` (preview), ikke i produksjon ennå:

- **Reserven (plan B) ble regnet som sikker.** Har den selv et bytte, tas
  sannsynligheten for det med (`planMakeProb`, bare overgangsfilene, maks
  5 s), og ankomsten med alternativet etter (eller gange) når det ryker
  (`mixtureGrid` i `trip-model.ts`). Lyderhornsveien → Øvsttun fremme 08:15
  gikk fra 87 % til 39 % for 06:56-forslaget — plan-treet på kortet hadde
  vist det riktige hele tiden.
- **Plan B-oppslaget gir opp etter 15 s** (sikkerhetsnett: ingen kall hadde
  tidsgrense, så ett hengende Entur-kall holdt svaret på «Sjekker …» for
  alltid). NB: sveipets «ingen svar» på preview var IKKE heng — skriptet ga
  opp etter 12 s uten endring på siden (rettet til 30 s). Reservens eget bytte
  koster opptil 5 s ekstra på kald profil.
- Avganger leser P50/P80 fra overgangsfilene (DuckDB ble aldri ferdig på
  Jernbanetorget), σ for stoppesteder med flere plattformer, linjenavn uten
  dobbel kode, ren gange vist én gang, nytt søk med 12 t vindu ved tomt svar.
- `pipeline/usertest/sweep.mjs`: 36 reisesøk mot en URL med automatiske
  sjekker. Kjør mot preview før push til `reise`.

**Ikke løst:** Linjeanalyse for store linjer bruker >100 s i produksjon
fordi `lines/` mangler på R2 — nattjobben i hovedmappa har ikke linje-steget.
Samme fletting gir `line_modes.py` (båtlinja RUT 3811 ut av busstallene) og G.

## Endringslogg — 2026-12-01: løfteloggen, ny valgregel (8/10), legg uten data anslås etter linjetype

**Løfteloggen** (`pipeline/promises/`, se CLAUDE.md): hver dag 07:30 søker den
ekte appen (preview) 40 faste reiser i hodeløs Chrome og lagrer løftet; etter
nattjobben spilles hver reise av på dagen den gjaldt. Første 40 reiser logget
30.11 for 1.12 (alle med svar, p 0,68–1,00). Første etterkontroll: 2.12.

**Forenkling** (`docs/forenkling.md`, Emilies beslutninger 30.11):
- **V-a** Valgregelen er nå «seneste avgang som er fremme i tide minst fire av
  fem dager (nesten alltid for viktig avtale)» — `ON_TIME_TARGET` 0,775/0,95,
  samme grenser som ordene i `frequencyWords`. Tekstråd når en avgang høyst
  10 min før er fremme nesten alltid (`saferHint`, kort nr. 2). FJERNET:
  `decisionCost`, `LATE_COST_MIN`, `MIN_ON_TIME`, `PLAN_B_RELIANCE_*` + vern,
  `NO_DATA_GAIN_SHARE`, `NO_DATA_SLACK`, «trygt alternativ», data-nivåene
  (forslag med full data foran).
- **M1** Legg uten historikk får målt forsinkelse for linjer av samme type og
  lengde (`lib/type-delay.ts`, generert av
  `pipeline/analysis/type_delay_table.py` fra endestopp-dataene, ved nest
  siste stopp). Merkes «Anslått: …» på kortet. Fly uten data: fortsatt rutetid.
- Sjekket lokalt: Trondheim (bosted → Sluppen 08:05) velger 07:30 (87 %) med
  rådet «dra 07:21 – nesten alltid»; viktig avtale velger 07:21. Trondheim S →
  Værnes 18:30 velger FB73 17:32 (anslått fire av fem); buss 70 17:17 nevnes
  ikke lenger (15 min tidligere > rådets 10 min).
- `__reiseDebug.promise.saferHint` erstatter `safeAlt`; loggen har `version`.

**G — umulige hopp ved endestoppet** (`drop_last_stop_jumps()` i `ingest.py`,
kalles fra `compute_delays`, gjelder også `ingest_lite`): ankomsten ved
endestoppet settes til ukjent når den er >= 10 min mer forsinket enn stoppet
før, på <= 10 min rutetid. Målt uke 48: 0,9 % av endestopp-radene (~500 per
dag, 1,8 % av endestopp-avgangene); midt på ruta 23–46× sjeldnere per rad, og
der holder hoppet seg ved neste stopp (319 av 348 > 30 min) — ekte. Ved
endestoppet går halvparten igjen på samme avgang >= 3 av 7 dager (RUT 450
Jessheim vgs. 08:22: +35–42 min etter 1 min rutetid, fire hverdager) mot 6–22 %
midt på ruta. Testet på 26.11 rekonstruert fra parquet: 507 av 1,73 mill. rader.
Virker fra neste innhenting etter at grenen er flettet inn i hovedmappa;
historikken i R2 har hoppene til den eldes ut (35 dager for overgangsfilene)
eller ryddes. `reise-preview` flettet inn i `feat/reise-modell` (ekkofilteret).

**Transportmiddel fra Enturs linjeregister** (`pipeline/line_modes.py`): rader
vi har merket `bus` får registerets `tram`/`metro`/`ferry` (Oslo-trikken +
Bybanen 196 000 rader i uke 48, T-banen 193 000, 55 båtlinjer 4 000). Brukes i
`compute_delays()`, i `aggregate_stats.py` (visning `delays_mode`, bare for
linjesnittene — kostet +30 % på den spørringen, målt 4,4 mot 3,6 s) og i
nettleserens stopp-toppliste via `lineModes` i `stats_summary.json`. Erstatnings-
busser på toglinjer (12 000 rader) forblir `bus`.
**Samme dag, etter ønske fra Emilie:** de får egen kategori `railReplacementBus`
(«Buss for tog», Enturs navn på undertypen), med fane i Topplister. ~500–700
slike avganger per hverdag, 20 linjer (VYG/GOA/SJN); 33 stopp har minst 5 per dag
siste uke. Tomme lister sier nå fra («Ingen med nok avganger …») i stedet for å
vise en blank tabell — fanen er tom til oppsummeringen bygges med ny kode. Prøvekjørt `--only summary` mot
hardlenket kopi: RUT 1–5 `metro`, RUT 12–19 + SKY 1–2 `tram`, 174 båtlinjer
(147 før), ingen av dem igjen i buss-lista som Oversikt viser. Topplister-fanen
«Båt» filtrerte på `water`, som ikke finnes i dataene — nå `ferry`.

## Endringslogg — 2026-11-30 (9): metodesiden får «Det vi legger til Enturs reiseplanlegger», luftkrav per nivå

**Metodesiden** (`/metode#endringer`, ny seksjon 2; resten renummerert 3–6):
17 endringer mot Enturs reiseplanlegger, hver med hva Entur gjør / hva vi
gjør, antagelsen, sikkerhet (målt og testet / delvis målt / antagelse / valg)
og grunnlaget. Listen er `CHANGE_GROUPS` i `pages/methodology.tsx` — HOLD DEN
I TAKT med `lib/trip-model.ts` og `simpleAnswer` når en regel endres.

**Luftkravet for forslag uten data følger «Vanlig dag»/«Viktig avtale»**:
max(10 min, 5 %) / max(20 min, 15 %) (`NO_DATA_SLACK`). Den første
versjonen (max(12, 10 %) for begge) var for streng på en vanlig dag (Emilie).
Gjennomgang av de to nivåene: de var brukt konsekvent ellers (ankomsttid
P80/P95, nedre grense for bytter, LATE_COST_MIN, MIN_ON_TIME, ord), med to
unntak som er rettet: luftkravet, og `deadlineSafe` (om en tidligere avgang
uten data nevnes) som hadde fast 0,775 også for «Viktig avtale» — nå 0,95.

**Endestopp-analysen rettet**: «flybuss» var «endestopp på flyplass» (feil —
Skyss 23 og Ruter 4xx er vanlige ruter), og trikk, Bybanen, T-bane, tog og 41
båt-/fergelinjer var med fordi SIRI merker dem «bus». Nå brukes Enturs
linjeregister (`transportMode`/`transportSubmode`), steg 2 i
`pipeline/analysis/endestopp_typer.py`. Resultatet snudde: flybuss/ekspress/
langdistanse er OFTERE veldig sene enn vanlige busser (9–15 % mot 5 % over
max(12 min, 10 %)), selv om lange flybuss- og langdistanseturer oftere er tidlige.

## Endringslogg — 2026-11-30 (8): luft-kravet skalerer med reisen, slakk ved endestoppet målt

**Luft-kravet for forslag uten data** er nå max(12 min, 10 % av typisk
reisetid) (`noDataMinSlackMin`). Grunnlag i `docs/endestopp-slakk.md`
(1,42 mill. bussturer 2.–29.11, skript `pipeline/analysis/endestopp_slakk.py`):
lange ruter kommer oftere for tidlig, men halen vokser i minutter — > 12 min
for sent ved endestoppet 3,7 % under 40 min, 15 % over 150 min (5 % med 10 %
av reisetiden). Flybusser er ikke mer punktlige enn andre busser av samme
lengde, selv om de har mer tid på siste ledd. Vy Ekspress/Nor-Way finnes ikke
i ET-dataene; NW-Sogndal kan bare sjekkes med SIRI-VM (testprosjekt ønsket).

Bunnlinja ved unntaket sier nå hvor mye luft: «… etter rutetiden er fremme 13
min før 18:33». «Senere etter rutetiden: …»-setningen er fjernet (kortet står
rett under); bunnlinja sier «for risikable eller mangler data» når slike finnes.

## Endringslogg — 2026-11-30 (7): straff for plan B skalerer med reisen (H), unntak for forslag uten data (I)

Begge i `simpleAnswer` (`trip-planner.tsx`), konstantene i `lib/trip-model.ts`.

**H — `PLAN_B_RELIANCE_SHARE = 0.2`**: å stole på plan B koster nå
max(3 min, 20 % av reisens typiske tid), der typisk tid = median planlagt
reisetid over forslagene (ikke forslagets egen — det risikable er ofte det
korteste). **Vern**: blir valget oftere for sent enn med 3-minuttersregelen,
beholdes 3-minuttersvalget. Reiselaboratoriet (200 reiser): 3 valg endret, alle
like/bedre i tide, avreise snitt 5,7 min tidligere, bytte som ryker 50 % → 0 %.
Testet live: Nydalen-reisen (oslo-038) 1.12 08:25 velger fortsatt 07:26 110E → 4
(i tide 0,85, bytte 0,23) — kost 75,7 mot 76,1 for 07:11 120 → 4 (0,97); med
25 % (midlertidig, tilbakestilt) snur den til 07:11.

**I — unntak fra «full data går foran»**: et forslag uten målinger for hele
reisen anbefales likevel når rutetiden gir ≥ `NO_DATA_MIN_SLACK_MIN` (12) min
luft til fristen OG det går ≥ `NO_DATA_GAIN_SHARE` (10 %) av typisk reisetid
senere enn beste forslag med data. Det trygge alternativet står da som kort
nr. 2 og nevnes i svaret («Vil du være sikker: dra kl. 17:17 (buss 70) – …
nesten alltid»); bunnlinja forklarer valget. Grunnlag: på 3 500 forslag med
data holdt rutetiden 93 % med 12–20 min luft, 69 % med 5–8, ~25 % under 3.
Maskeringstest, 10 %: unntaket slår til i 1,1 %, holder da 0,85 mot 0,99
for alternativet, snitt 13,6 min senere avreise (20 %: 0,92, 16 min).
Testet live: Trondheim S → lufthavn 1.12 fremme 18:30 → buss 70 17:17
(flybussen 17:32 har bare 10 min luft); fremme 18:33 → FB73 17:32 med 70
17:17 som trygt alternativ.

## Endringslogg — 2026-11-30 (6): ringfiks til prod (venter), forslag uten data, «lite data»-ikon

**Ringlinjene i produksjon**: rutetidsvernet fra `084e60b` er plukket over
til prod-koden på grenen `fix/ringlinje-prod` (d663e81) — bare ring-delene,
og forventet tid i stedet for `aimedStartTime` (prod-proxyen henter ikke
den). Verifisert lokalt mot prod-koden: Kringsjå → Skullerud 10:04, linje
5 → 3 på Jernbanetorget, «din avgang» 14 % (ankomst 10:48 mot avgang 10:24,
runde to) → 67 % med riktige tider. Ikke pushet til `reise` ennå.

**Beslutning I (b)**: forslag helt uten data regnes etter rutetiden
(`qA = lastGrid ?? ZERO_GRID`, `noData` i rapporten) og kan anbefales. Kortet
sier «Etter rutetiden – vi vet ikke hvor ofte den holder», svaret «Etter
rutetiden er du fremme …, men vi vet ikke hvor ofte den holder». Forslag med
målinger for hele reisen går foran (`complete`/`tierOf` i `simpleAnswer`).

**Beslutning D**: `ThinDataTip` — ⓘ ved byttet i enkel visning når byttet
er anslått uten felles dager eller med færre enn `MARGINAL_PRIOR_DAYS` (10)
målte dager. Trykk viser hvor mange dager og hva det betyr.

**H utredet** (ikke endret): se docs/brukertester.md.

## Endringslogg — 2026-11-30 (5): 1 min margin i overgangsanalysen, «for mye pågang»

**Fast margin 5 → 1 min** (`transferMarginMin`, Emilie): brukes bare i
overgangsanalysen, der de faktiske ankomstene vises dag for dag. Kolonnen
heter nå «Rakk byttet?» (≥ 1 min utover gangen), ikke «Innenfor din
margin?» — det finnes ingen innstilling for den lenger. Reservekjeden i
plan-treet brukte `gange + transferMarginMin` (5 min) for å anslå om du rekker
neste bytte; nå `gange + 2`, som hovedplanens «Rekker du byttet».

**«For mye pågang akkurat nå. Prøv igjen om et minutt.»** når Entur svarer
429 (kvoten er per `ET-Client-Name`, altså delt av ALLE brukerne våre) eller
vår egen grense per IP slår inn. Før: «502: {"error":…}» rått på skjermen.
`tripErrorText()` i `trip-planner.tsx`; proxyene sender 429 videre.

**Mobil-last målt** (Kringsjå → Mortensrud, kald): 27 overgangsfiler à
200–900 KB = 12 MB JSON, ~3,5 MB over nett (brotli). Hele fila parses for å
finne noen få plattformer. Det er det tyngste på /reise nå, ikke DuckDB.

**Notert til senere — kalibreringsrapport («Holder løftet?»)**: Emilie vil ha
den, med flere reiser enn de 29 i `replay_corpus.json` (per by og
transportmiddel). Når vi sier «fremme innen 10:58 fire av fem dager», skal
det stemme ~80 % av dagene i etterkant. Startes når det passer hvis ingen
andre oppgaver kommer.

## Endringslogg — 2026-11-30 (4): «Bytt på»-valg, færre plan B-kall

**«Bytt på»** (overgangsraden i det utvidede kortet): en diskret nedtrekksliste
over stoppestedene BEGGE linjene stopper på — A etter påstigning, B før
avstigning, rutetids-byttetid ≥ 0 (`transferStopOptions` i `trip-shared.ts`).
Vises bare når det finnes mer enn ett. Valget bygger forslaget om
(`rerouteTransfer`: A går av der, B tas derfra, gangen mellom faller bort,
sanntidsavviket beholdes, kartgeometrien nulles) og byttesannsynligheten regnes
på nytt. Kringsjå → Mortensrud: Majorstuen, Nationaltheatret, Stortinget,
Jernbanetorget, Grønland, Tøyen (alle 9 min etter rutetid). Krever
`quay { id name stopPlace { id } }` i `passingTimes` (begge proxyene) —
eldre cache-svar uten feltene gir bare ingen liste.
`patternKey` har nå med byttestedet (påstigningsquay for legg 2+), ellers ga
et nytt byttested gammel byttestatistikk.

Fjernet: «Kan også byttes på …»-merket (lite relevant for T-banen),
«Ekstra tid ved bytte» i Innstillinger (forvirrende; fast 5 min), og
«(ca. 3 av 10 dager)» på «Mister du byttet» (følger av linja over).

**API-kall**: sammenslåtte (skjulte) varianter henter ikke lenger plan B.
Målt i nettleseren: Kringsjå → Mortensrud 4 kall; Lyderhornsveien → Øvsttun
10 (få varianter der — plan B er 7 av dem). **Neste**: plan B bare for kort som
kan bli anbefalt; resten når «Vis N andre» åpnes.

## Endringslogg — 2026-11-30 (3): Innstillinger, like kort slått sammen, plan-treet i ord

**Innstillinger** (lenke ved «Vis alle tall», `components/trip-settings.tsx`):
personlige valg som huskes i nettleseren — svaret i tekst eller bare kort,
knappe bytter, gangfart, løpefart, ekstra tid ved bytte, universell
utforming. Flyttet UT av «Flere filtre», som nå bare har det som gjelder
reisen (transportmidler, maks overganger, overgangstid til Entur,
statistikkperiode). Skillet: hører valget til deg, står det i Innstillinger.
Framtidige vekter (få bytter / kortest reisetid / kortest gange, sykkel)
hører hjemme der. Gangfart/rullestol gjelder fra neste søk (panelet sier det).

**Knappe bytter er PÅ som standard** (Emilie). Bare et uttrykkelig «av»
(`sentur_knappe_bytter = "0"`) slår det av.

**Like kort slått sammen** (`variantGroupKey`, `TwinLines`): forslag med samme
første avgang og samme linjer er én reise med varianter — byttested
(Majorstuen/Stortinget) eller hvilken avgang du bytter til (T-bane 3 10:24
knapt eller 10:39). Kortet er varianten med mest byttetid; unntak når et
knappere bytte holder ≥ 9 av 10 dager (`TWIN_TIGHT_OK`) og er fremme før.
Kortet sier «Kan også byttes på Stortinget – Majorstuen gir mest tid» og
«Rekker du T-bane 3 kl. 10:24 (ca. 7 av 10 dager): fremme 10:49». De andre
kortene er montert (skjult) og teller ikke i anbefalingen eller «Vis N andre».
Kringsjå → Mortensrud (fremme 11:05): 11 → 6 kort.

**Plan-treet (full visning) i ord**: «Rekker du byttet (ca. 7 av 10 dager):
fremme 11:04» / «Mister du byttet (ca. 3 av 10 dager): ta T-bane 3 kl. 10:45 –
fremme 11:10 (6 min senere)». Borte: prosenter, «Plan A/B»-merker, «Trengs med
31 % sannsynlighet» (dobbelt), og «Forventet ankomst: 69 % × 10:52 + 31 % ×
11:01 ≈ 10:55» — et snitt ingen faktisk opplever.

**Grafen langs ruten er fjernet** (`plan-delay-chart.tsx` slettet — lite
informativ, Emilie). «Se tidene» viser bare på-/avstigning med ~tid og P80, og
henter derfor bare de stoppene — før hentet den alle mellomstopp, og
DuckDB-kostnaden er lineær i antall stopp.

**Ringlinjen igjen (Kringsjå → Skullerud i PRODUKSJON)**: «Din avgang 0 %»,
ankomst linje 5 10:47 mot avgang linje 3 10:30 hver dag. T-bane 5 er på
Stortinget 10:22 og igjen 10:46 etter runden; i feeden er 10:22-passeringen
registrert på en annen quay (`NSR:Quay:11928`), så på perrong 1 (`7256`)
finnes bare runde to. Rutetidsvernet (`AIMED_MATCH_TOL_MIN`, `084e60b`)
forkaster slike rader — men det ligger bare på `feat/reise-modell`, ikke i
produksjon. Preview anbefaler 10:04 via Majorstuen, «rekker byttet».

## Endringslogg — 2026-11-30 (forts.): færre søk, «knappe bytter»-valg, gå som plan B

**Ekstra-søkene styres av data** (`pipeline/replay_trips.py` mot 29 reiser i
`pipeline/replay_corpus.json` — Oslo, Bergen, Stavanger, Trondheim; 21 nye):
- 300 s-søket endret beste valg i 5 av 29. Alle fem hadde et bytte under
  4 min i hovedsvaret → kjøres nå bare da (`SAFER_SEARCH_IF_MARGIN_BELOW`),
  ETTER hovedsøket. Regelen slår til i 24 av 29, så besparelsen er moderat.
- 600 s ga aldri noe 300 s ikke ga → fjernet.
- 0 s endret beste valg i 5 av 29 (2–6 min senere avreise med samme
  pålitelighet; i det første utvalget på 10 aldri). Kjøres bare med
  **«Vis knappe bytter»** (Flere filtre, `localStorage` `sentur_knappe_bytter`,
  av som standard). Da vises også «Med flaks fremme …». Å slå det på søker på
  nytt. `TIGHT_MIN_P`/`hiddenTight` er fjernet.
- Kall per søk (Lyderhornsveien → Øvsttun, målt i nettleseren): 9 uten, 10 med
  knappe bytter. **Plan B er den store kostnaden** (7 av 9), ikke ekstra-søkene.

**Plan B kan være å gå.** Entur tar ikke med et rent gå-alternativ når en buss
finnes (generalisert kostnad) — heller ikke med `directMode: foot` og den
mistede avgangen bannlyst: Nesttun → Øvsttun ga 70-bussen 21:00 framfor 27 min
gange. Nå spør plan B om gange for seg (`walkOnly: true` i begge proxyene →
`transportModes: []`) når byttestedet er ≤ 2,5 km i luftlinje fra siste
holdeplass (`PLAN_B_WALK_MAX_M`). Gangtiden caches per holdeplass. 19:27-kortet:
21:11 → 20:28, «Mister du det, går du fra Nesttun terminal (27 min)».

**Svaret i tekst kan slås av** («Vis bare kortene» nederst i svaret /
«Vis svaret i tekst» over kortene, `sentur_svar_tekst`). Gjelder bare når det
finnes en anbefaling — varsler om at ingen holder vises alltid.

«(anslått)» er fjernet fra «Du rekker byttet» — utydelig ved siden av «nesten
alltid». Hva tallet bygger på står i forklaringen man får ved å trykke.

Sanntid (spurt om igjen): allerede håndtert i `lib/live-model.ts` (24.–25.11).

## Endringslogg — 2026-11-30: knappe bytter og «med flaks» (`feat/reise-modell`)

**Første forsøk (`40ff2eb`, erstattet samme dag):** 0 min overgangstid i
hovedsøket. Emilie (skjermbilde): kortene ble uoversiktlige — «Stramt bytte –
ryker ca. 5 av 10 dager», «Mister du byttet: fremme 10:52» og et kort med
«ryker 10 av 10 dager», alt som egne merker.

**Nå:**
- Hovedsøket bruker igjen Enturs 2 min. Et **ekstra søk med 0 min**
  (`TIGHT_TRANSFER_SLACK`) går parallelt med 5/10 min-søkene. Forslag som
  BARE det fant (`tightKeys`), regnes ut som alle andre, men vises først når
  modellen sier at byttet holder minst 8 av 10 dager (`TIGHT_MIN_P`).
  Til da (og ellers) er de skjult, teller ikke i «Vis N andre forslag», og
  kan ikke bli anbefalt. I sammenslåingen sammenlignes et knapt forslag bare
  med forslag med samme linjer, så en annen rutekombinasjon (buss framfor
  bane) overlever og vurderes på egen hånd.
- **Byttet ryker oftere enn ikke** (`LIKELY_MISS_BELOW` 0,5, eller ingen data
  om byttet) og plan B finnes: kortet viser reisen med neste avgang som tidene
  («19:27 – 21:11»), og den raskere som én dempet linje: «Med flaks fremme
  20:11 – rekker byttet ca. 1 av 10 dager» (utelatt under 0,5 av 10).
  Svaret sier «Regn med at du tar buss 70 kl. 21:00 …».
- **Byttet ryker av og til** (0,5–0,9): risiko og konsekvens i ÉN linje —
  «Byttet ryker ca. 3 av 10 dager – da fremme 11:10» — ikke to merker.
- Ordstilling rettet: «Mister du det, går buss 70 kl. 21:00» (var «Mister du
  det, buss 70 går»).
- «-1 min (sprinter)» er fjernet fra filteret (proxyen klemte den til 0);
  «0 sek (alle bytter)» gir alle knappe bytter uten 8/10-filteret.

Verifisert: Kringsjå → Mortensrud (fremme 11:05, 1.12) — 16 forslag, ingen
knappe som holdt, ingenting ekstra vist; Lyderhornsveien → Øvsttun (fremme
20:15) — 19:27-kortet viser 21:11 og «med flaks 20:11». `test-live.ts` 13/13.

**Ikke løst:** mange nesten like forslag (samme linjer, tre bytte-varianter
per avgang ga 16 kort for Kringsjå → Mortensrud). Bør slås sammen til ett kort
per avgang med det beste byttet.

## Endringslogg — 2026-11-29: nytt visuelt uttrykk i reiseplanleggeren (`feat/reise-modell`)

Mål: mindre «standard shadcn/AI-generert» utseende, mer som en ruteplan på
papir. Endret i `index.css` (tokens — slår gjennom på hele siten),
`index.html` (skrift), `ui/card.tsx` og `trip-planner.tsx`. Commit `044442f`.

- **Én skrift:** Schibsted Grotesk (Google Fonts) erstatter Inter + Space Mono.
  `--font-mono` peker på samme grotesk, så `font-mono`-klassene (tider, tall)
  får fete, store tall uten maskinskrift; `code/pre/kbd` beholder systemets
  monospace. `.font-mono` bruker `lining-nums` — `tabular-nums` ga bred luft
  rundt kolon i store størrelser («07 : 45»).
- **Tokens:** varmt papir (`40 20% 97%`) og blekk (`30 10% 9%`) i stedet for
  kald grå/blå; primærfarge = blekk. Mørk modus tilsvarende varm.
  `--radius` 0,3 rem. Kort uten skygge, `rounded-lg`.
- **Svaret** («Dra kl. 07:45») er en stor overskrift med 6 px svart
  venstrestrek, ikke en grønn boks med skjold-ikon. Advarsel = samme form med
  gul strek.
- **Enkel visning:** tider `07:45 – 08:17` i stor, fet skrift; «Anbefalt» som
  liten versal-etikett på egen linje (på 375 px ble den kuttet og «32 min»
  brøt over to linjer da den sto på tidsraden); anbefalt kort får 2 px svart
  ramme. Fargede merker er byttet mot en farget prikk foran teksten
  (grønn/gul/rød), linjenummer er svarte brikker.
- **Full visning:** «Tryggest»-merket er en svart brikke, «Dra senest»-dommen
  har venstrestrek i stedet for grønn boks, skjold-ikonene er fjernet.
  Pilleknapper (eksempelsøk, siste reiser, transportmiddelfilter) har rette
  hjørner. Resten av full visning (klokke-merke, «Direkte», P80-merket) er
  ikke gått over ennå.

Verifisert på 375 px (ingen horisontal rulling, ingenting kuttet), lys og
mørk modus, utvidet kort. `tsc` rent, `script/test-live.ts` 13/13.
**Kjent:** logoen (`sen-tur-logo-compact.svg`) har mørk tekst og forsvinner i
mørk modus — var slik før også.

## Endringslogg — 2026-11-28: overgangsfilene tåler 5 dagers etterslep (`feat/reise-modell`)

`TRANSFER_MAX_LAG_DAYS` 2 → 5 (`lib/transfer-data.ts`, `8183a2d`). Vinduet er
30 dager og filene dekker 35, så 5 er det meste som fortsatt gir et fullt
vindu. Med 2 falt ALL reisestatistikk til DuckDB (tregt) etter to netter der
overgangssteget feilet mens ukefilene ble lastet opp. Datafeilene fra samme
dag (Skyss' ekko-avganger, SJ Norge) er rettet på `reise-preview` — se
STATUS.md der, 2026-11-28 og 2026-11-29.

## Endringslogg — 2026-11-25–27: brukertest-kampanje, runde 0–9 (`feat/reise-modell`)

To dager med jevnlige realistiske søk på mobil (375 px, enkel visning). 51
funn; alt som var klart feil er rettet i `084e60b`…`7ed8ce4`. Full logg med
funn, commits og åpne beslutninger (A–I): `docs/brukertester.md`. Det
viktigste:
- Ringlinjer (T-bane 5) og plan-grafen — se oppføringen 2026-11-25 (4) under.
- Stoppsøket finner bussterminalen og «<by> sentrum» uansett hva byen kaller
  den (`307451f`, `952480c`); eksempelsøk for nye brukere (`0846115`).
- Reiser med bare Bybanen ble aldri ferdig beregnet: spørringen var slått av
  når det ikke fantes par å slå opp (`b5fbaca`).
- «Raskere»-merknaden om tidligere avganger vises ikke når valget allerede
  holder fristen (`7ed8ce4`).
- Samme ankomsttid i kort og stoppliste, «ferja» for bilferjer, nattsøk uten
  treff, fly i enkel visning (runde 3–6).

## Endringslogg — 2026-11-25 (4): ringlinjer, plan-grafen og linjevelgeren (`feat/reise-modell`)

**Feil fra Emilie (skjermbilder):** overgangsanalysen linje 5 → R13 på
Nationaltheatret viste «ankomst 13:49» hver dag mot en planlagt ankomst 14:14,
margin +30 min og 100 %. Årsak: T-bane 5 passerer Nationaltheatret, Majorstuen
og Stortinget TO ganger på samme avgang (13:48 og 14:14). To feil forsterket
hverandre:
1. Appen slo opp rutetiden med `passingTimes.find(quay)` (første passering) og
   grafen med et kart per quay (siste passering). Nå: `legPassingRange()` /
   `legEndPassing()` i `trip-shared.ts` — påstigning = passeringen nærmest
   leggets rutetid, avstigning = første passering etter påstigningen,
   mellomstopp i rekkefølge. Brukt i overgangs-spec, legg-tider, graf og
   «hvor full er bussen».
2. Ingest slår sammen passeringene til ÉN rad per (dato, avgang, quay) med
   første rutetid og SNITT av forsinkelsene. «Din avgang» (stabil id) matchet
   dermed gal passering. Vern: raden må ha rutetid innen ±3 min
   (`AIMED_MATCH_TOL_MIN`, døgnsikkert) av leggets — i `sjGapSql`, i
   overgangsfilenes «S»-sti og i legg-tid-oppslaget (SQL + filer).
   Paritetssjekken: 95/95, 190/190, 285/285. **Ikke løst i dataene:**
   passeringene er fortsatt slått sammen i `journey_stop_daily`; krever
   endring av ingest/PK.

**Plan-grafen** (reiseplanleggerens plan-tre) trakk én sammenhengende kurve
gjennom alle legg. Fallet ved et bytte (neste buss starter i rute) så ut som at
toget «tok igjen» forsinkelsen. Nå én kurve per legg + forklaring i klartekst.
«Ingen observasjoner» ble vist mens statistikken ennå lastet — nå «henter …».

**Nattjobben 25.11:** overgangssteget ble drept to ganger (omgangene ble
tregere: 149 → 522 → 911 s; PC-en sov og/eller annen DuckDB-last samtidig), og
ukefilene for 24.11 gikk ut alene. Da falt ALL reisestatistikk til DuckDB.
`transferCovers` tåler nå `TRANSFER_MAX_LAG_DAYS = 2` dagers etterslep (5 fra 2026-11-28).

**Linjevelgeren** i Linjeanalyse var 1957 px bred over hele skjermen:
`w-[--radix-popover-trigger-width]` er Tailwind 3-syntaks og gir ugyldig CSS i
Tailwind 4. Byttet `-[--x]` → `-[var(--x)]` overalt (også shadcn-komponentene
select/popover/tooltip/kalender, der høyde- og breddegrenser var stille borte).

## Endringslogg — 2026-11-25 (3): linjefiler for Linjeanalyse (`feat/reise-modell`)

**Målt først** (lokalt mot R2, samme data som produksjon): /reise full visning
Bergen 5,6 s (var 113 s i oktober — overgangsfilene for alle operatører løste
det). Linjeanalyse linje 3: fortsatt «Regner fordeling…/timesprofil/dagstrend»
etter 90 s. Alle tre kommer fra ÉN DuckDB-spørring.

**Nå.** `pipeline/line_shards.py` kjører den samme spørringen for alle linjer
(standardvisningen: 30 dager, alle retninger/dagtyper) og skriver
`lines/<crc32(lineRef) % 1024>.json`. Kind 0 (ukedag × time × kvartersbøtte,
86 % av radene) slås sammen per celle med bøttene som par — parseDistribution
summerer per celle uansett, så resultatet er identisk. 328 MB → 50 MB.
`lib/line-shards.ts` pakker ut til samme `DistRow[]`; brukes bare når
`index.json` har manifestets siste dag og vinduet stemmer. Linje 3: > 90 s →
~3 s (varm), linjefila hentes på 10 ms.

Nattjobben: nytt steg `lines` (`aggregate_stats.py --only lines`,
`upload_to_r2.py --only lines`) rett etter `transfer`. Grenen har fått
`reise-preview` (stegvis nattjobb) slått inn.

## Endringslogg — 2026-11-25 (2): rekker du første buss? (`feat/reise-modell`)

**Feilen.** «Dra kl.»/«Dra senest» var første avgangs tid — står du på
holdeplassen da, rekker du bussen bare hvis den ikke går før. Målt uke 46–47
(buss, > 1 min før rutetid): Skyss 5,6 %, Nordland 5,1 %, Kolumbus 4,5 %,
Ruter 0,1 %. Verst: 3E fra Møhlenpris går i median 1,7 min før rutetid
(66 % > 1 min før, 587 obs.) — «Dra senest 16:02» betydde stort sett at
bussen var gått.

**Nå.** `live-model.boardingBufferMin`: vær på holdeplassen så tidlig at
bussen har gått før deg høyst 1 av 20 dager (viktig avtale: 1 av 50), med
½ min toleranse. Uten sanntid fra historisk P5/P2 (per avgang fra
overgangsfilene, ellers linjens samletall ved stoppet — `p02_dep`, `p05_dep`,
`early1_dep` i `DuckDelayRow`, samme i SQL og `transfer-data.ts`). Med
sanntid fra prognosefeilen, men aldri mer enn forsinkelsen + historisk
tidlig-hale. Minuttene trekkes fra «Dra kl.» (enkel) og «Dra senest» (full),
med forklaring («Vær på holdeplassen 3 min før – buss 3E har gått mer enn
1 min før rutetid 64 % av dagene»). Full visning henter nå per-avgang-tallene
for alle kort når overgangsfilene dekker vinduet (før: bare åpne kort).
Tester: `npm run test:live`.

**Prognosefeil over flere dager.** Oppgaven «Bussforsinkelser prognose-snapshot»
(`scripts/prognosis_snapshot.ps1 -Register`, 07:00 og 15:00 t.o.m. 30.11,
kjører når Emilie er pålogget) tar øyeblikksbilder. Etter nattjobben:
`PARQUET_DIR=../Bussforsinkelser/data/reise-parquet python
pipeline/triplab/entur_estimates.py evaluate --quantiles` skriver nye
`PROGNOSIS_ERROR`-linjer for `live-model.ts`.

## Endringslogg — 2026-11-25: sanntid og rutetid i reisemodellen (`feat/reise-modell`)

**Feilen.** Enturs `expected*` er rutetid uten sanntid og en PROGNOSE med
sanntid. Historisk forsinkelse (målt mot rutetid) ble lagt oppå uansett: en
buss som alt var 6 min sen fikk 6 min + sin vanlige forsinkelse, og
byttesjansen visste ikke at bussen var sen i dag.

**Nå.** Trip-spørringen (`functions/api/trip.ts`, `server/routes.ts`) henter
`aimedStartTime/aimedEndTime/realtime` per legg og `aimed*` per forslag.
`lib/live-model.ts`:
- Uten sanntid: historikken forankres i rutetiden (flyttes −(expected − aimed)).
- Med sanntid (ikke Bybanen): prognosen + målt prognosefeil
  (`PROGNOSIS_ERROR`, 24.11., ~4 800 prognoser, 4 horisonter). Bare ±1 min i
  ~50 % av tilfellene; ~1 av 5 går > 1 min FØR prognosen.
- Bytte der et av leggene har sanntid: kun marginal-estimat, `basis: "live"`,
  nEff = `LIVE_NEFF` (30). Vises som «ut fra sanntid».
- Plan-treet merker sanntidslegg «sanntid»; metodeteksten er oppdatert.
Gamle cache-svar uten feltene oppfører seg som før. Tester: `npm run test:live`
(Danmarksplass-eksempel: 65 % med sanntid mot 58 % i gammel modell).

**Mål på nytt** før halene i `PROGNOSIS_ERROR` tas for god fisk: én dag,
`pipeline/triplab/entur_estimates.py snapshot` + `evaluate`.

## Endringslogg — 2026-11-24: reiselaboratoriet (`pipeline/triplab/`), to app-feil, margin ved bytte, Enturs egne anslag (`feat/reise-modell`)

**Labben.** 200 trekte reiser i fem byer (bosted vektet med SSB-befolkning,
reisemål etter type, typisk frist), søkt i Entur med fem overgangsmarginer og
spilt av mot faktiske tider. Se `pipeline/triplab/README.md`.

**App-feil 1 — «Sjekker … (11 av 19)» hang for alltid.** `onP80Report`
sammenlignet bare noen felt; et nytt svar med annen `hasPlanB`/`pOnTime` ble
kastet. Resultat: hengende telling og gammel `pOnTime` (Trondheim 15:00
1 → 14 viste 100 %, modellen sa 30 %). Nå `reportKey()` over alle felt.

**App-feil 2 — likt avreisetidspunkt valgte stramt bytte.** To forslag med
samme avgang fikk samme kost selv om ett hadde 16 % sjanse for bytte og det
andre 95 % (Bergen 07:23 5 → 16E; Oslo 13:25 310 → 300 → 2 → 5 → 17 med 9 %).
`decisionCost` har fått `PLAN_B_RELIANCE_MIN` (3) · (1 − pMake).

**Avspillings-skjevhet (orakelet).** Manglende ankomstrad droppet dagen. Men
Ruter rapporterer ikke alle stopp, og bare dager der byttet HOLDT mistet
raden (et tapt bytte fant plan B med data). oslo-010 74 → 5: 0 % på 4 dager →
60 % på 10. Nå anslås ankomsten fra avgangsforsinkelsen (2–4 % av leggene),
og nærmeste passering brukes (linje 5 passerer Blindern to ganger med samme
id). Appens kalibrering mot avspillingen: Brier 0,017 → 0,012.

**Margin ved bytte — hva skjer i virkeligheten** (alle forslag, bytte-dager):

| planlagt | mistet | 0–1 min | 1–2 | 2–5 | 5+ |
|---|---|---|---|---|---|
| under 1 min | 53 % | 16 % | 11 % | 15 % | 5 % |
| 1–2 min | 32 % | 11 % | 18 % | 25 % | 13 % |
| 2–5 min | 21 % | 8 % | 10 % | 37 % | 23 % |
| 5–10 min | 9 % | 2 % | 4 % | 23 % | 62 % |
| 10 min + | 2 % | 0 % | 0 % | 2 % | 95 % |

Bare «mistet» er en feil; at 5 min krymper til 2 er normalt. Rapporten viser
0–1 min for seg. For det appen ville anbefalt (80 %) er tapsandelen 29/31/16/4/1 %.

**Enturs egne forsinkelsesanslag** (`entur_estimates.py`). JP v3 har
`EstimatedCall.empiricalDelay { p50 p90 }` (samferdselsdata.no «Empiriske
forsinkelser», feb. 2026). 7 364 avganger fra 150 plattformer, 25.11.:
- 92 % har anslag; mangler for VYX, NWY, UNI, FLI (ingen sanntid hos Entur
  heller — ingen gratis reserve der vi mangler data).
- **Entur samler per (linje, plattform, klokketime)**: 1 647 av 1 669
  timegrupper har identisk p50/p90 for alle avgangene (07:09 og 07:59 får
  samme tall) — og **kutter til hele minutter** (1,9 → PT1M).
- Samme oppskrift på våre parquet-data (65 hverdager, timepool, kuttet)
  treffer p50 med 0,47 min og p90 med 1,17 min snittavvik. Altså samme
  datagrunnlag; forskjellen er oppløsningen.
- 3,8 % av avgangene har egen median > 3 min fra timens. Eksempel: AKT 3002
  kl. 07:59 (NSR:Quay:39437) har hatt median 10–16 min hver uke siden oktober;
  Entur sier p50 1 / p90 8 fordi 07:09 trekker ned. Per-avgang-tallene våre
  er der vi gir noe Entur ikke gir.
- Sanntidsprognosen (`expectedDepartureTime` etter horisont, og
  `predictionInaccurate`) samles inn 24.11. og evalueres etter nattjobben:
  `python pipeline/triplab/entur_estimates.py evaluate`.

T-banen var faktisk stengt 19.–22.11.2026 (signalarbeid); linje 4/5 mangler
rader de dagene. Ikke en pipeline-feil.

## Endringslogg — 2026-11-18: ekstra overgangsmargin i søket, avspillings-revisjon (`feat/reise-modell`)

**Problem (Emilie):** Lyderhornsveien → Øvsttun, fremme 20:15, sa «dra 18:14»
(fremme 19:11). Det man faktisk gjør er å ta en buss fra Lyngbø rv. 555 litt
før 19, Bybanen, og 70-bussen kl. 20:00 med god margin.

**Årsak 1 — forslaget fantes ikke.** Entur bruker 120 s overgangsmargin og
viser bare den raskeste kjeden inn mot hver avgang: 20-bussen 19:27 med 2 min
bytte til 70 (ryker ~9 av 10), ellers reiser fremme 19:11. Med
`transferSlack` 300/600 kommer 6-bussen 19:07, 450 19:05 og 40 19:06 → Bybanen
→ 70 kl. 20:00 (7–15 min margin). Nå sendes to ekstra søk (300 og 600 s)
parallelt med hovedsøket (`EXTRA_TRANSFER_SLACKS`), og forslagene slås sammen
(`mergeSlackVariants`: bare innenfor hovedsøkets tidsrom, og bare forslag som
ikke er dårligere på avreise, ankomst OG minste byttemargin). Ikke ved
blaing eller når brukeren har valgt margin selv.

**Årsak 2 — beslutningsregelen.** `decisionCost` regnet ventetid ved MÅLET.
18:14 mister byttet nesten alltid, men plan B (70 kl. 20:00) er fremme 20:11
→ «4 min venting». Nå: minutter fra avreise til fristen.

**Årsak 3 — ankomsten.** Plan A var «verste legg nivå for nivå». Rekker du
byttene, er tidligere forsinkelser spist av marginen; nå brukes siste legg.
19:07 gikk fra «fire av fem» (avspilling: 18 av 18) til «ni av ti».

**Også:** plan B-søk deles mellom forslag med samme bytte
(`planBLegCache`) — ~10 Entur-kall per søk i stedet for ~35 med ekstra-søkene.
Dev-serverens grense er hevet fra 20 til 40 trip-kall/min (produksjonen har
ingen egen grense).

**Revisjon: `pipeline/replay_trips.py`** + `pipeline/replay_corpus.json`.
Henter forslag med flere marginer og spiller hvert av dem av mot faktiske
forsinkelser de siste 20 dagene av samme dagtype (mister du et bytte: neste
avgang av samme linje). Flagg: `MARGIN_HJELPER`, `APP_FOR_TIDLIG`,
`APP_FOR_SENT`, `INGEN_HOLDER`. Appens valg hentes fra `window.__reiseDebug`.
Resultat 2026-11-18 (8 søk, Bergen + Oslo):

| Søk | standard | alle marginer | appen nå |
|---|---|---|---|
| Lyderhornsveien → Øvsttun 20:15 | 18:14 | **19:07** | 19:07 |
| Bergen busstasjon → Øvsttun 08:30 | 07:05 | **07:33** | 07:33 |
| Blindern → Skullerud 18:20 (95 %) | 16:38 | **16:48** | 16:58* |
| 5 andre | likt | likt | likt |

\* 16:58-avgangen av 70E (`RUT:Line:3969`) mangler data; kan ikke etterprøves.
Kjent: avspillingen regner Bybanen som i rute (ingen data), og teller bare
plan B med samme linje — litt pessimistisk.

**Sist oppdatert**: 2026-11-29

## Endringslogg — 2026-11-29: rensingen er i produksjon

Nattjobben ble startet for hånd 28.11 kl. 22:36 og ble ferdig 29.11 kl. 12:08
(`logs/reise-2026-11-28.log`, «Reise nightly OK»):
- Hentet 27.11 med `SJN` i operatørlista; ingen ekko-rader den dagen.
- Overgangsfilene: 2000 filer, 722 MB, 24.10–27.11, **29 operatører**.
- PC-en sov fra 23:17 til 11:29 midt i opplastingen (lokket/batteri — se
  under). Første forsøk ble drept etter 30 min, det andre gikk gjennom:
  12 ukefiler (W39–W48 renset), manifest, overgangsfiler, så summary,
  stops og names.
- `https://parquet.sentur.no/stats_summary.json` → `dates.max = 2026-11-27`.
  28.11 hentes av neste kjøring.

Kontroll i `reise.db` etterpå (rader per dag):

| dato | INN | SJN | ekko |
|---|---|---|---|
| 20.11 | 107 287 | 1 545 | 0 |
| 26.11 | 106 056 | 1 511 | 0 |
| 27.11 | **68 750** | 1 489 | 0 |

**Åpent:** Innlandstrafikk (`INN`) mangler ~35 % 27.11 — allerede i
BigQuery (72 000 rader mot vanlig ~106 000), altså hull i kilden, ikke hos
oss. Sjekk om BigQuery har fått resten før dagen faller ut av
7-dagersvinduet (`backfill_operator.py --operator INN --from 2026-11-27 --to
2026-11-27 --dry-run`).

## Endringslogg — 2026-11-28: ekko-avganger fra Skyss fjernet, nattjobben holder seg våken

**Ekko-avganger.** Skyss sender av og til en hel ekstra kopi av dagen der
avgangs-id-en mangler kodeverk (`20952949_202833` i stedet for
`SKY:ServiceJourney:20-212206-20952949`). 16.10, 19.10 og 23.11 var det
~218 000 slike rader (like mange som de ekte), 85–94 % med samme linje,
stopp og rutetid som en ekte rad, og 63–71 % med forsinkelse nøyaktig 0,0.
Det er de samme «falske» dagene som Bybane-funnet 2026-11-11. Totalt 797 838
rader 23.06–23.11, alle SKY. De trakk Bergen-statistikken mot «i rute» i
linje-/timespoolene og det nye rutetid-nivået i legg-tidene (avgangsoppslag
på stabil id traff dem ikke).
- `compute_delays()` (ingest.py, brukes av ingest_lite/backfill_operator)
  kaster nå id-er uten «:».
- `pipeline/drop_echo_journeys.py --apply` renset ukefilene (W26–W48) og
  `reise.db` (272 392 rader). Originalene ligger i
  `data/reise-parquet/.backup-echo/`. Neste nattjobb bygger aggregatene på
  nytt (ukefilene er endret) og laster opp.

**Nattjobben 27.11 feilet** fordi PC-en gikk i moderne ventemodus 18:21
(«Idle Timeout», skjermen slukket) midt i overgangssteget, og senere på
batteri. På S0ix-maskiner holder ikke `ES_SYSTEM_REQUIRED` maskinen våken når
skjermen slukkes; `nightly_reise.ps1` ber nå også om `ES_DISPLAY_REQUIRED`
når den står på strøm (ikke på batteri).

**Oppdaget, ikke rettet:** SJ Norge (`SJN`, ~1 300 rader/dag), `SJV` og `TM`
har ikke kommet inn siden 16.11. Se under.


## Endringslogg — 2026-11-11: bedre overgangs- og ankomstmodell (`feat/reise-modell`, utkast)

Emilie: «blir en type hardkoding at bybanen er veldig sikker, men busser uten
sanntidsdata er mindre sikre». Ny modul `client/src/lib/trip-model.ts` (rene
funksjoner) erstatter verste-fall-regelen fra enkel visning:

- **Bybanen har ingen ekte målinger.** Målt i `data/reise-parquet` (W42–W46):
  SKY:Line:1 hadde mange rader bare 16. og 19.10, og der var forsinkelsen
  nøyaktig 0,0 på alle 3 102 radene (linje 2: 582 rader, også alle 0,0) —
  rutetider sendt som om de var målt. Ellers 1–40 rader per dag. Entur
  bruker `SKY:Line:1`/`SKY:Line:2` (`tram`) for Bybanen.
- **Kildebelagt pålitelighet** (`REFERENCE_LINES`): Bybanen AS,
  bærekraftsrapport 2023 — linje 1 punktlighet 99,3 %, regularitet 95,9 %;
  linje 2 99,7 % / 97,7 %. Minuttgrensen for «i rute» er ikke oppgitt. Våre
  egne «data» for disse linjene ignoreres. Kortet og svaret sier hvor tallet
  kommer fra.
- **Marginal-estimat** for bytter uten felles målte dager: hver linjes
  P50/P80/P95 ved byttestoppet → 100-punkts kvantil-rutenett, uavhengighet,
  P(gap ≥ gange + margin). Veid mot målte dager med `MARGINAL_PRIOR_DAYS = 10`.
  `pipeline/backtest_marginal.py` (51 stoppesteder, 6 000 par, ~256 000
  måldager, Brier): 0 felles dager 0,122 (flat snittrate 0,173, i dag «ingen
  data»); 1 dag 0,120 mot 0,216 for bare målte; 10 dager 0,114 mot 0,119;
  alle dager uendret (0,1090/0,1064). Litt forsiktig i midten (spådd 0,75 →
  faktisk 0,82).
- **Usikkerhet**: «effektive dager» per bytte → forsiktig nedre grense
  (z = 1,28) som «Viktig avtale» bruker.
- **Ankomst som blanding** pMake·F_A + (1 − pMake)·F_B, med plan B fra Entur.
  Uten plan B er det nøyaktig den gamle `arrivalQuantileLevel`-regelen. Plan
  B hentes nå i begge visningene når byttet rekkes < 97 % (eller er ukjent),
  og PARALLELT (før: ett kall om gangen).
- **Beslutningsregel**: ventetid + λ·P(for sent), λ = 60 min («Vanlig dag»)
  / 300 min («Viktig avtale»), og minst 60 % / 85 % i rute. Erstatter «seneste
  som holder 80 %» i enkel visning.
- **Mangler data**: helt ukjente bytter regnes som «du mister det» når plan B
  finnes, og kortet sier «Mangler data om byttet». Strekninger uten data
  («Mangler data: ekspressbuss VY190») regnes etter rutetid. Ingen reise
  skjules.

**Treghet funnet og rettet (samme branch):** én linje fra en operatør som ikke
finnes i dataene (VYX, Vy Express, i søket Åsane → Lagunen kl. 08) gjorde
`transferCovers` usann for HELE søket, så statistikken for alle tolv
forslagene gikk til DuckDB: svaret sto på «0 av 11» i > 48 s (samme på
reise-preview). `transfer/index.json` får nå `allOperators: true` når
`TRANSFER_OPERATORS=*`, og da regnes ukjente operatører som dekket (de har
ingen rader i DuckDB heller). Med flagget (testet lokalt): svar etter 4,6 s.
**Virker først når nattjobben har skrevet en ny indeks med den nye
`transfer_shards.py`.**


## Endringslogg — 2026-11-11: enkel visning av reiseplanleggeren (`feat/enkel-reise`, kun preview)

Etter tilbakemelding om at siden er «for nerdete» er standardvisningen på
`/reise` nå et svarkort («Dra kl. 20:27 … fremme før 21:30 fire av fem
dager»), «Dra kl. / Fremme kl.», «Vanlig dag / Viktig avtale» (P80/P95), tre
forslag og vanlige ord. «Vis alle tall» gir den gamle visningen (localStorage).

Usikre bytter (lite data — Bybanen, SKY:Line:1, har nesten ingen rader i
feeden og står som `bus`) vurderes med verste fall: mister du byttet, tar du
neste avgang (ett Entur-søk fra byttestedet). Holder reserven fristen, er
forslaget trygt. Statistikkvinduets anker låses per søk (før: vinduet flyttet
seg når overgangsfilene og manifestet hadde ulik siste dag, og alle gap ble
regnet på nytt).


## Endringslogg — 2026-11-04: Avgangsanalyse inn i ruteprofilen (`feat/linjeanalyse`)

Emilie: «trenger ikke to ganger samme grafen». Kortene «Forsinkelsesprofil
langs ruten» og «Avgangsanalyse» er fjernet, og alt samles i «Hvor på ruten
bygger forsinkelsen seg opp?», med **Rutevariant** og **Avgang** som to velgere
ved siden av hverandre.

- **Valgt avgang tegner avgangens egne stopp**, ikke rutevariantens, så en
  avgang på en annen variant mister ingen stopp. Alle avganger ligger igjen som
  oransje sammenlikningslinje (koblet på `stopRef`), med avgangens ±σ-bånd,
  ±2σ-bånd og stiplet verste/beste dag fra den gamle Avgangsanalyse.
- Forsinkelse, Endring per stopp, Stopptid, zoom, «Vis alle stopp» og teksten
  om største hopp følger valget (`routeData`). Ingen nye spørringer ved
  sidelast: avgangen hentes først når den velges.
- Bytte av retning eller rutevariant nullstiller avgangen. Rader i verste/beste
  velger avgangen, ruller til grafen og bytter variant hvis den går en annen.
- **`endPairs` i `useJourneysForLine`**: avganger slås sammen per klokkeslett,
  og navnene er bare `MAX`. 01:04 på linje 3 går både til Toppe og Støbotn, så
  et filter på navnene skjulte den fra Støbotn-varianten. **Kjent svakhet**:
  profilen for et klokkeslett blander fortsatt alle turene på det klokkeslettet,
  også når varianten er valgt (`useJourneyProfile` matcher bare på tid).
- Dekningstallet («X av Y avganger») vises ikke som datahull når dagtypefilteret
  er på: da er færre avganger meningen, ikke manglende sanntidsdata.
- Fjernet teksten «— dem kan du ikke rekke» fra kortet «Gikk for tidlig» her og
  i stoppanalysen. Forklaringene i Oversikt og Metode er urørt.
- `ScrollableChart` hadde ingen brukere igjen og er slettet. Ruteprofilen har
  zoom-Brush og autoskalert akse, så den dra-bare Y-aksen forsvant med de gamle
  kortene. `useYAxisDrag` står igjen for timesgrafen og dagstrenden.
- Knappen fra stoppanalysen heter nå «Linjeanalyse», siden kortet den pekte på
  ikke lenger finnes.

## Endringslogg — 2026-11-01: gammel og ny linjeanalyse på samme side (`feat/linjeanalyse`)

Emilie ville ha den nye linjeanalysen ØVERST i den gamle, uten at noe
forsvant, og begge i nettstedets stil. Rekkefølgen er nå: svaret (4 av 5),
fordeling, varmekart, dag for dag, zoombar ruteprofil — så «Flere detaljer»:
de seks nøkkeltallskortene, beste/verste dag, timesgrafen og dagstrenden med
min/maks-bånd, kart, verste stopp, den rullbare ruteprofilen (alle stoppnavn,
min/maks-bånd, dra-bar Y-akse) og enkeltavgangene. «Min/maks-bånd»-bryteren
er tilbake i filterkortet. «Analyser»-knappen er fortsatt borte (linja lastes
når den velges).

- **Ingen ekstra DuckDB-spørring.** Timesgrafen og dagstrendens min/maks
  kommer fra en fjerde radtype i `/distribution` (kind 3, per dato × time) —
  ikke fra `/hourly` og `/daily`.
- **⚠️ DuckDB 1.5.1 henger i optimereren** på enkelte UNION-former: med tre
  ekstra kolonner (am/mn/mx), eller fem grener, gikk spørringen fra 0,1 s til
  > 10 min (både i nettleseren og i Python; `PRAGMA disable_optimizer` fikk
  den gjennom på 1,4 s). Kind 3 gjenbruker derfor p50/p80-kolonnene til
  laveste/høyeste måling. Ikke legg til kolonner eller grener uten å måle.
- **«Høyst 2 min forsinket»** heter det gamle «Andel i rute»-kortet nå. Det
  teller med de som gikk for tidlig (som Oversikt), mens «I rute» øverst
  ikke gjør det — to ulike tall med samme navn på samme side ville forvirret.
- **Stil**: kortene har `shadow-sm`, seksjonstitler har ikon (som Topplister
  og Passasjerer), nøkkeltallene har farget venstrekant (som Oversikt). Hele
  siden bruker norsk tallformat (`+1,9 min`, `62,8 %`).
- **Rettet**: den rullbare ruteprofilen tegnet tallene på Y-aksen fra 0 mens
  grafen selv brukte `"auto"` som bunn — når båndet gikk under 0 stemte ikke
  aksen med linja. Nå bruker begge samme bunn. Båndet er min–maks igjen
  (den nye ruteprofilen øverst har P20–P80).

## Endringslogg — 2026-10-31: nattjobben publiserer i biter

**Problem:** sentur.no sto på 27.10 fra 28. til 31.10. 29.10: jobben startet
aldri (PC-en sov; oppgavehistorikken i Windows er slått av, så årsaken kan ikke
ses). 30.10: drept 10:22 av en Windows Update-omstart, 16 min inn. 31.10:
startet 13:09 og måtte hente tre dager. En hel kjøring for ÉN dag tar ~2 t
(28.10: ingest 18, eksport 2, overgangsfiler 35, oversikt 11, stoppfiler 43,
linjenavn 12, opplasting 5 min), og ALT ble lastet opp først til slutt — PC-en
brukes ofte bare 2–3 timer om gangen.

**Nå** (`scripts/nightly_reise.ps1`):
- Alle manglende dager hentes først, så én eksport. (Første utkast lastet opp
  per dag, men en ukefil skrives om i sin helhet hver gang — fire dager i samme
  uke ville gitt fire eksporter og opplastinger av ~150 MB, og hentede dager er
  uansett trygge i `reise.db`.)
- `aggregate_stats.py` er delt i fire steg (`--only transfer|summary|stops|names`),
  hvert lastet opp med en gang (`upload_to_r2.py --only parquet,transfer|stats|stops`).
  Ukefilene går opp sammen med overgangsfilene, så reiseplanleggeren aldri ser
  et manifest som er nyere enn `transfer/index.json` (da faller den til DuckDB).
- `--skip-fresh`: steg som alt er bygget fra de samme ukefilene hoppes over
  (`.aggregate_state.json`; fingeravtrykk = ukefilenes navn/størrelse/mtime +
  `stop_coords.json` + koden), så en avbrutt kjøring fortsetter der den slapp.
  Opplastingen kjøres uansett og hopper selv over uendrede filer.
- Feil i ett steg (også gårsdagens ingest) stopper ikke resten; natten meldes
  som feilet til slutt.

**Den egentlige tidstyven var lukket lokk.** 31.10 og 1.11 ble kjøringene
fullført for hånd med lokket åpent: transfer ~8, summary ~5, stops 7, names
6 min — mot 35/11/43/12 min i nattkjøringene. Med lukket lokk går maskinen i
«moderne ventemodus», der prosessene kjører videre men strupet (én omgang
overgangsfiler: ~2 t mot 1,5 min). 1.11 døde PC-en i tillegg midt i
aggregeringen (Kernel-Power 41, trolig tomt batteri).

**Også funnet:** DuckDB 1.5.1 svarer `MAX(date)` fra radgruppe-statistikken,
som for strenger bare har 8 tegn — én enkelt ukefil gav `'2026-10-'`. Med
flere filer ble svaret riktig, så produksjonen var ikke rammet. `aggregate_stats`
og `transfer_shards` bruker nå `MAX(CAST(date AS DATE))`.

**Disk:** `data/bussforsinkelser.db` (fullbygget, 22 GB, nattjobben avslått)
slettet etter avtale — C: fra 10,5 til 35 GB ledig.

## Endringslogg — 2026-10-27: ny linjeanalyse (branch `feat/linjeanalyse`, forhåndsvisning)

Forhåndsvisning: **https://feat-linjeanalyse-reiseplanlegger.emiliemoldestad.workers.dev/journey**
(Cloudflare Workers Builds lager URL per branch; produksjon deployes bare fra `reise`).

Bygget etter skissen fra 26.10, men stilen er holdt nær resten av siden
(shadcn-kort, samme farger og tallformat). Emilies ønsker: tall ved hover i
alle grafer, zoom i forsinkelsesoppbyggingen eller en stor visning med alle
stoppnavn, og «for tidlig» høyere opp.

- **Svaret først** (`LineSummaryCard`): «4 av 5 ganger var linja mindre enn
  +3,8 min forsinket», median og P95 i en setning, og en egen linje når mer
  enn 1 % gikk for tidlig. Fire tall: I rute (−1..+2 min, UTEN de tidlige —
  artefaktens `pctOnTime` er ≤ 2 min og inkluderer dem), Gikk for tidlig,
  Median, Kraftig forsinket. Snitt/σ/avganger/datadekning i en linje under.
- **Fordeling** (`DelayHistogram`): én søyle per minutt fra ≤ −4 til ≥ 20,
  farget etter sone, med «for tidlig»-feltet skravert og P50/P80/P95-streker.
  ⚠️ Søylene står på en skjult KATEGORI-akse og strekene på en numerisk akse
  over samme bredde — med bare tall-aksen traff tooltipen feil søyle.
- **Varmekart ukedag × time** (`WeekHourHeatmap`): P80 / snitt / i rute,
  hover eller trykk for tall, «Alle dager»-rad nederst (erstatter timesgrafen).
- **Dag for dag**: median og P80 per dag i stedet for min/maks-båndet som
  strakk aksen fra −15 til +45 min.
- **Ruteprofil**: én graf for de tre visningene, `Brush` for zoom, «Zoom inn
  hit» på strekningen med størst økning, P20–P80-bånd og stiplet P80 i
  stedet for min/maks, og «Vis alle N stopp» (dialog med fulle navn, snitt,
  endring, stopptid og lenke til stoppanalysen). Brush leser start/slutt bare
  ved montering, så knappene bytter `key` på grafen.
- «Analyser»-knappen er borte — linja lastes når den velges.

**Datagrunnlag**: ny `/api/line/:ref/distribution` (`apiLineDistribution` i
`stats-adapter.ts`, tolket av `lib/line-distribution.ts`) — ÉN DuckDB-
spørring med `WITH … AS MATERIALIZED` og tre radtyper: kvartersbøtter per
(ukedag, time), eksakte tall per dato, og eksakte P50/P80/P95/σ for hele
utvalget. Den erstatter `/daily` og `/hourly`, så siden har én spørring
mindre enn før. Avganger telles per (dato, avgang): Skyss gjenbruker
`service_journey_id` over flere dager, og `COUNT(DISTINCT sj)` ga 2 102 i
stedet for 5 743 for linje 3. `useLineStopProfile` henter nå også P20/P50/P80
per stopp.

## Endringslogg — 2026-10-27: overgangsfiler for alle operatører

`pipeline/transfer_shards.py` bygger nå overgangsfiler for ALLE operatører i
dataene (`TRANSFER_OPERATORS=*`, ny default), ikke bare Ruter. Frontenden
trenger ingen endring: den leser operatørlista fra `transfer/index.json`.

Målt på 35 dager (2026-09-22 → 10-26):

| | Ruter (før) | Alle (nå) |
|---|---|---|
| Operatører | 1 | 28 |
| Rader | — | 49,9 mill. |
| Størrelse | ~243 MB | 799 MB (største fil 1,1 MB) |
| Tid | ~2 min | ~11 min |
| Minne (topp RSS) | 1,7 GB | 5,2 GB |

**Første forsøk feilet to ganger:**
1. OOM — `main()` (frittstående kjøring) manglet `configure_duckdb()` og
   dermed spill-mappe. Bruker nå samme oppsett som `aggregate_stats.py`.
2. Disk full — GROUP BY med LIST-er + ORDER BY over alle radene i én spørring
   spilte 17,7 GiB (`max_temp_directory_size`) med 8 GB minnegrense. Løst ved
   å bygge i `TRANSFER_PASSES` (6) omganger over disjunkte shard-områder
   (`SEMI JOIN` mot en quay→shard-tabell regnet i Python), og ved å sette
   `preserve_insertion_order = false` eksplisitt — `build_stop_detail_shards`
   slår den på før dette steget på samme tilkobling.

Kontroll: med `TRANSFER_OPERATORS=RUT` gir den nye koden byte-identiske filer
med nattjobbens (tom `diff -r`).

**Paritet mot alle operatører avdekket to gamle avvik** (fantes før denne
endringen, men Ruter-utvalget traff dem aldri). Første kjøring: 93/95
overganger, 276/285 legg-tider. Filene hadde rett begge gangene, så
DuckDB-veien er rettet til å gi samme svar:
1. **Legg-tid «samme avgang»** (`legTimingSql` i `trip-planner.tsx`) matchet
   på HELE `service_journey_id`. For Skyss endres den nesten daglig, så
   DuckDB fant 2–3 dager der filene (stabil id) fant 15–22. Bruker nå
   `stableSjPredicate(stableSjId(...))`, som overgangs-SQL-en alltid har gjort.
2. **Gap på nøyaktig 2,00 min** kom ut som 1,9999999 fra DuckDB (float32) og
   telte som «rakk ikke» med 2 min buffer. `gapResultFromRows` runder nå
   gapet til hundredeler.

Etter rettingen: 95/95 overganger (fra 12 operatører; RUT 31, ATB 19, SKY 13, KOL 11, …),
190/190 persentilpar, 285/285 legg-tider.

Også: metodeboksen sa «T-bane vises uten statistikk» — feil siden
2026-10-26 (`metro` i `MODES_WITH_DELAY_DATA`).

**Disk**: C: har ~19 GB ledig. Nattjobben trenger nå ~0,8 GB ekstra output og
spill-plass per omgang. Faller ledig plass mye, øk `TRANSFER_PASSES`.

## Endringslogg — 2026-10-26: T-bane hadde «ingen data»; Kringsjå via forelder-StopPlace; stopplista månedlig

**Overgangsanalysen sa «Mangler forsinkelsesdata» og viste 22 dager med målte
tider rett under** (meldt med skjermbilde, linje 4 → 3). Årsak: `metro`
manglet i `MODES_WITH_DELAY_DATA`. Ruter sender ikke vehicleMode, så T-banen
ligger hos oss som `bus`; Entur kaller den `metro`. Tabellen («Vis data») slår
opp på linje/stopp og fant dataene, sannsynlighetsberegningen stoppet på
transportmiddelet. Konsekvensen var større enn dialogen: ALLE T-bane-legg fikk
ingen P80, forsinkelsesgraf eller kartfarger. Rettet ved å legge til `metro`,
og overgangen regnes nå ut når det finnes målte dager uansett lista.
Verifisert: Storo → Hellerud (5 → 2 på Majorstuen) viser 12/22 dager og
sannsynligheter.

**Kringsjå (Oslo) — den egentlige årsaken:** ikke ID-drift. Stoppsøket gir
foreldre-StopPlace 59706, sanntidsdataene peker på barna 6211 (T-bane) og
6213 (buss). `populate_stops.py` henter nå `parentRef` (4 938 quays, 1 105
knutepunkt), `stats_stops_map.json` har ny siste kolonne `spParent`, og
klienten indekserer quays under forelderen også.

**Stopplista oppdateres månedlig:** `populate_stops.py --if-stale` i
nattjobben før `aggregate_stats` (henter når cachen er >30 dager). Første
oppdatering siden 28.06: 112 028 quays (+242), 7 med ny StopPlace-ID.

## Endringslogg — 2026-10-23: Kringsjå (Oslo) viste Bergen-linjer igjen — radius-sjekken virket aldri uten koordinater

Meldt: Stoppanalyse for Kringsjå viste både Oslo- og Bergen-linjer, selv om
dette ble «fikset» 2026-08-15. Reprodusert på sentur.no: via søket (som
legger ved `lat`/`lng`) var alt riktig; uten koordinater i adressen (gamle
favoritter, delte lenker) kom Bergens linje 20 og 6 med.

**Rotårsak:** `parseCoordHint` gjorde `Number(params.get("lat"))`, og
`Number(null) === 0`. En adresse uten koordinater ble dermed hint (0, 0) i
Guineabukta, radius-sjekken fant ingen stopp i nærheten, og falt tilbake til
ALLE likt navngitte stopp. Augustfiksen virket altså bare når søket la ved
koordinater — det ble aldri testet uten.

Rettet:
- `parseCoordHint` gir null når parameteren mangler.
- Mangler koordinaten, slås den opp i Entur-geocoderet for ID-en
  (`coordForStopPlace`) — i både `resolveStopQuays` og `apiStopsLookup`.
- Uten koordinat, og treff som spenner over flere steder: ingen data heller
  enn feil bys data.
- Favoritter lagret koordinatene til det stoppet som var VALGT, ikke det som
  ble stjernemerket (stjerne i søkelista uten valgt stopp = ingen koordinater).
- Samme `Number(null)`-felle i `functions/api/geocoder/reverse.ts`.

Verifisert lokalt mot R2: Oslo uten koordinater → bare RUT 3919 og 5; Bergen
→ bare 20 og 6; ukjent ID uten koordinater → tom.

Gjenstår: ID-driften selv. `data/stop_coords.json` er fra 2026-06-28, så Oslo
Kringsjå (i dag `NSR:StopPlace:59706`) finnes bare under de gamle 6211/6213.
TODO-en fra 2026-08-15 om å kjøre `populate_stops.py --refresh` jevnlig står.

## Endringslogg — 2026-10-23: passasjertall — september, og dobbelttelling rettet

Ny kjøring etter at samferdselsdata-bøtta ble oppdatert 08.10. Kolumbus har
nå september (2 835 325 påstigninger, 298 linjer); Svipper september.

`passenger_stats.py` dedupliserte med `DISTINCT` over alle filer. Det sviktet
på to måter, målt mot `aggregert/detail` (kildens egen fasit):
- TRO 2026-09 ligger i to ULIKE øyeblikksbilder (fil 5 = 1 594 134 = fasit,
  fil 6 = 1 404 111). Begge ble telt → 2 739 477 ville blitt publisert.
- Rader som bare skilte seg i en beskrivende kolonne ble telt dobbelt
  (OST 2026-08: 662 173 mot 658 852; TRO 2026-08: +1 719 — også i tallene
  som lå ute fra 06.10).

Nå velges per (operatør, måned) den ene fila hvis sum treffer fasiten; ellers
dedupliseres på (tur, stopp, stoppsekvens). Alle åtte måneder stemmer eksakt.

## Endringslogg — 2026-10-20: knapp-audit (død «Del reisen»), nattjobben tar igjen hull, passasjertall med periode

### Døde kontroller — funnet ved å klikke ALT

Emilie fant «Del reisen» død i produksjon. Rotårsak, målt med et ekte
musklikk: `navigator.clipboard.writeText` → `NotAllowedError: Write
permission denied`, svelget av en tom `catch {}`. Samme mønster i «Del»
(Uka som gikk) og «Kopier tekst/lenke» (Passasjerer). Nå bruker alle
`<ShareButton>` (`components/share-button.tsx`, logikk i `lib/share.ts`):
delingsark → `execCommand("copy")` (synkront i klikket; virket der den
moderne API-en ble avvist) → clipboard-API → popover med teksten markert.

Deretter et sveip over hver side i reise-bygget: hver knapp/fane klikkes,
og det registreres om NOE skjer (DOM, URL, nettverk, dialog, fokus).
Reelle funn, alle rettet:

- **ⓘ (`InfoTip`, 22 steder) var død på mobil** — Radix Tooltip åpnes ikke
  ved trykk. Ny `components/tap-tip.tsx`: hover viser (mus), klikk/trykk
  fester, Escape/klikk utenfor lukker. Også «Hvor full er bussen?»-merket
  (`crowd-badge.tsx`), som hadde «Se hele avgangen →» i en tooltip på et
  `<span>`.
- «Les mer →» (`/metode#…`) landet øverst på siden — wouter scroller ikke til
  ankere. `methodology.tsx` scroller nå selv.
- Favoritt kunne ikke fjernes når localStorage er sperret (`stop-history.ts`
  leste alltid tom liste). Minne-fallback.
- «↺» (Y-akse) inaktiv når det ikke er noe å tilbakestille.
- Datovelgeren var engelsk (skjermleser: «Tuesday, November 10th») og
  startet uka på søndag → `locale={nb}`.

Falske positiver å kjenne til ved neste sveip: Radix Tabs/Select aktiveres
på `mousedown`, ikke `click`; Leaflet-zoom og lukke-animasjoner står stille
i et skjult nettleservindu (rAF), så lukket innhold blir liggende i DOM-en.

### Nattjobben tar igjen manglende dager

`pipeline/missing_dates.py` finner dager uten rader de siste 7 dagene (klemt
til `JSD_RETENTION_DAYS - 1`). `nightly_reise.ps1` henter gårsdagen først
(kritisk) og deretter **eldste hull først** (best effort) — nyeste-først lot
2026-10-14 bli skjøvet bakerst seks netter på rad. Eldre uker re-eksporteres
eksplisitt med `--week`. Budsjettet for etterfylling leses fra oppgavens
`ExecutionTimeLimit` (minus 120 min), som ble hevet fra 3 t til 6 t.
`-DryRun` viser planen uten å hente noe.

### Passasjerer: periode og datagrunnlag

Siden viste tre perioder uten å si det (siste måned per selskap, forrige
måned i sammenlikningen, påstigninger fra 2022 i grafen). Ny
«Tallene under gjelder»-boks øverst: måned, periode, påstigninger telt,
linjer, andel koblet til forsinkelser, ikke-telte avganger, hvorfor
selskapene ligger på ulike måneder, og når tallene sist ble oppdatert.
Kortene merker måneden; «Alle tre» lister måned per selskap.

## Endringslogg — 2026-10-10: overgangsfiler — reiseplanleggerens statistikk uten DuckDB (Ruter)

Branch `feat/overgangsfiler`. Mål: fjerne ventetida på «rekker jeg
overgangen?» (DuckDB-WASM: ~30 s varmt, ~80 s kaldt for et vanlig søk).

### Hvorfor rådata per plattform, ikke per overgang

Alle tre matche-nivåene i `computeTransferGap` (stabil avgangs-id, eksakt
rutetid, ±60 min-pool) trenger bare én plattform om gangen: hvilke avganger
som passerte, med linje, retning, rutetider og forsinkelse per dato. En
overgang er to plattformer stilt opp dato for dato — det gjør nettleseren på
millisekunder. Antall filer vokser derfor med plattformer, ikke med
kombinasjoner. Persentilene per (stopp, linje) og estimert avgang/ankomst per
legg regnes av de samme filene.

### Pipeline

- `pipeline/transfer_shards.py` → `transfer/<N>/<shard>.json` +
  `transfer/index.json`. Kalles sist i `aggregate_stats.py` (feil der feller
  ikke steget) — `nightly_reise.ps1` er uendret. Shardnøkkel
  `crc32(quayRef) % N` (MÅ matche `transferShardOf` i
  `client/src/lib/transfer-data.ts`); mappa heter N, så et bytte av N er
  atomisk når `index.json` lastes opp sist.
- `upload_to_r2.py` laster opp shardene (parallelt, md5-sjekk) og DERETTER
  `index.json`; `--prune` rydder shards som ble tomme og mapper for gammel N.
- Env: `TRANSFER_OPERATORS` (default `RUT`), `TRANSFER_DAYS` (35),
  `TRANSFER_SHARDS` (2000), `TRANSFER_OUT_DIR` (kun testing).
- Målt 2026-10-10, RUT, 35 dager: 14,3 mill. rader → 2,68 mill.
  avgangsgrupper, 6 936 plattformer, 1 930 filer. 234 MB rå JSON / 60 MB
  gzip; median-fil 23 KB gzip, største 203 KB. Bygging 163 s, opplasting 77 s.
  Cloudflare leverer filene Brotli-komprimert.

### Klient

`client/src/lib/transfer-data.ts` leser index + shards og speiler SQL-en.
`transferCovers()` avgjør per forespørsel: dekkede operatører, og et vindu med
startdato innenfor filene (standardvinduet og «Siste 7/30 dager» — ikke
«Alle hverdager», «Siste 90 dager» eller eldre egendefinerte datoer). Er
parquet-manifestets `maxDate` nyere enn filene (pipelinen feilet halvveis),
brukes DuckDB så ingen dag faller stille ut. Alt utenfor → DuckDB som før.

I `trip-planner.tsx` venter overgangs-prefetchen ikke lenger på DuckDB eller
persentilene når filene dekker reiseforslaget; persentil- og legg-tid-hookene
bruker filene når de dekker (modusen er med i query-nøkkelen). Standardvinduet
løses opp med `index.to` som siste fallback, så alt kan regnes før DuckDB er
lastet.

### Paritet (ikke anta — kjør `pipeline/check_transfer_parity.py`)

142 ekte Ruter-overganger (hverdag/lørdag/søndag, standardvindu og «Siste 7
dager», hver sjette med ukjent avgangs-id): **142/142 overganger, 284/284
persentilpar, 426/426 legg-tider like**. Rådata sammenlignes rad for rad før
sluttsvaret.

To funn underveis:

1. **DuckDB-svaret var ikke deterministisk.** Har to avganger samme rutetid
   (nivå 2), eller er to naboavganger like nær planlagt tid (nivå 3: 08:33 og
   08:43 mot 08:38), velger SQL-en vilkårlig rad — svaret kan variere fra
   kjøring til kjøring. Filene velger nå tidligste rutetid ved uavgjort.
2. **Nivå 1 (stabil avgangs-id) slår nesten aldri inn for Ruter.** Ruters
   id-er er 32 hex-tegn uten «-», og hver (plattform, id) har i snitt bare 5,3
   observasjoner over 35 dager — id-en byttes jevnlig. I utvalget ble ingen
   overgang avgjort på nivå 1 (93 eksakt rutetid, 49 pool). Ikke rettet her;
   eget arbeid å finne en stabil nøkkel for Ruter (jf. `paxDepKey`).

Avvik fra DuckDB-veien, bevisst: «eksakt avgangs-id» i persentil-/legg-tid-
oppslaget bruker den stabile id-en. For Ruter (ingen «-») er det identisk.

### Utvide til flere operatører

Sett `TRANSFER_OPERATORS=RUT,SKY,…` for nattjobben. Størrelsen skalerer med
rader: Ruter er ~30 % av alle rader, så hele landet blir ~200 MB gzip og
~800 MB rå opplasting per natt med dagens format — vurder da `Content-Encoding:
gzip` ved opplasting og flere shards. R2-skrivinger skalerer med antall
shards (2000 per natt ≈ 60 000/mnd), ikke med plattformer.

## Endringslogg — 2026-10-05: passasjertellinger (beta) — «hvem rammes av forsinkelsene?»

Branch `feat/passasjertall`. Ikke pushet, ikke lastet opp, og **av som
standard** i bygget: alt er skjult med mindre `VITE_PAX_BASE_URL` er satt.
Grunn: samferdselsdata.no oppgir **ingen lisens** for passasjertallene, og
dokumentasjonen ber om at man sjekker med dataeier før publisering. Send
Entur en e-post før dette går ut.

### Datakilden

Enturs «Passasjertellinger» på samferdselsdata.no. Utforskeren der leser en
**offentlig GCS-bøtte**: `https://storage.googleapis.com/ent-sdno-prd-paxcount-public/`
(`?max-keys=1000` lister den). Rå-filene per operatør (`kol/`, `ost/`, `tro/`)
har mer enn CSV-nedlastingen: `trip_id` er ekte `ServiceJourney`-id, pluss
`stop_sequence` → månedlige på-/avstigninger **per avgang per stopp**.

Dekning (oktober 2026): Kolumbus, Østfold kollektivtrafikk, Svipper (Troms)
og Vy-tog. **Ikke Skyss, ikke Ruter.** Vy har ingen avgangs-id
(`JDIR:operating_date:…`) og er ikke med.

### Tre datafeller (målt — ikke gjenta uten å lese dette)

1. **Bøtta har hele eksport-shards flere ganger.** `kol/…016` og `…018` er
   identiske; juli 2026 ligger i tre filer. Naiv `SUM` gir 2–3x for mange
   passasjerer. Pipelinen dedupliserer eksakt like rader (IKKE bare
   (avgang, stopp) — ringruter passerer samme stopp to ganger) og sjekker
   summen mot `aggregert/detail.parquet`, som er riktig. Etter fiks: eksakt
   lik for alle tre operatører og alle måneder.
2. **Avgangs-id-ens midtledd bytter 1,4–1,75 ganger i måneden**
   (`KOL:ServiceJourney:1003_<datasettversjon>_1001`). Nøkkelen er
   (linje, siste `_`-ledd); kolliderer på <0,06 % av (linje, dato).
   `stableSjId()` i trip-shared.ts splitter på `-` og virker IKKE for disse
   operatørene — derfor egen `paxDepKey()`. Kobling: >99 % av passasjerene.
3. **0 på og 0 av hele måneden = utelt buss, ikke tom buss.** 12 % av
   KOL-avgangene i august (0,9 % i juli), 1–2 % for OST/TRO. På KOL-linje 52
   var bare skoleavgangene telt. Holdes utenfor belegg; vises som advarsel.
   Påstigningstallet for KOL august er derfor for lavt.

### Det som er bygget

- **`pipeline/passenger_stats.py`**: speiler bøtta til `data/pax-cache/`,
  velger måneder der både passasjertall og våre forsinkelser er komplette,
  og skriver `summary.json`, `stops_<OP>.json` og `lines/<ref>.json` til
  `PAX_OUT_DIR` (default `data/pax-out/`, bevisst IKKE `PARQUET_DIR`).
  ~1 min. Belegg per tur = månedstall / turer, der turer = observerte datoer
  skalert for hele dager vi mangler (`day_scale`).
- **Ny side `/passasjerer`**: merket forsinkelse (vektet med avstigende),
  passasjertimer tapt, toppliste etter timer tapt med plassering på vanlig
  liste, «fulle busser er senere», linjeutforsker (timesprofil, belegg og
  forsinkelse langs ruten per avgang, delbart «Din buss»-kort), stoppkart,
  fulleste avganger, kommuner, historikk fra 2022, metodeboks.
- **Belegg-merker** i reiseplanleggeren (per legg + kompakt i kortet) og på
  avgangstavla («~N» om bord når bussen kjører fra stoppet). Matcher samme
  avgang, ellers nærmeste avgang samme dagtype ±6 min. Ingen DuckDB.
- **`pipeline/upload_pax.py`**: laster opp til `pax/` på R2, nekter uten
  `--confirm-license`.

### Funn (august 2026; Svipper september)

| Operatør | Påstigninger | Merket forsinkelse | Snittbussen | Timer tapt |
|---|---|---|---|---|
| Kolumbus | 2 486 874 | 4,8 min | 3,9 min | 205 771 |
| Østfold | 658 852 | 5,4 min | 3,6 min | 55 798 |
| Svipper (sep) | 1 173 846 | 3,1 min | 2,6 min | 64 006 |

Passasjerene merker mer forsinkelse enn snittbussen viser hos alle tre — folk
reiser der og når bussene er mest forsinket. Fulle busser går senere også
innenfor og utenfor rush (snitt per avgang, alle tre operatører):

| Om bord på det fulleste | Utenom rush | Rush |
|---|---|---|
| < 10 | 2,6 min | 3,1 min |
| 10–25 | 3,0 min | 4,3 min |
| 25–50 | 4,4 min | 4,5 min |
| 50+ | 5,9 min | 5,0 min |

Sammenheng, ikke årsak (travle linjer har også mer trafikk).

### Samme branch: raske forbedringer fra produktgjennomgangen

- **Mobil**: kompakt sticky topplinje med «Meny»-skuff. Før tok
  menyknappene ~630 av 812 px over søkefeltet.
- **Oversikt**: linjetopplistene viser busslinjer med minst 5 avganger/dag
  uten datafeil (>120 min), og «Beste» er byttet med «Mest presise» (andel
  fra −1 til +2 min). Før: fergerute med 6 avganger/uke på +163 min øverst,
  og fly/buss som går for tidlig som «beste». Kjent rest: noen båtruter
  (TEL 8711, INN 900) er merket `bus` fordi `vehicleMode` mangler. Togoperatørenes
  `bus`-rader er derimot ekte **buss for tog** (uke 39: VYG R12 hadde 4 589
  rail- og 752 bus-rader) og vises nå som det.
- **«Uka som gikk»** (`/uke`): siste 7 mot forrige 7 dager per region, dag for
  dag, og busslinjer som ble tydelig verre/bedre (7 mot 30 dager). Fra
  stats_summary.json, ingen ny pipeline.
- **UUID-linje-id-er** (Flixbus) vises som operatørkode, og navnene renses.
- **Stoppanalysens Y-akse** starter rundt snittet i stedet for på verste
  enkeltavgang (Bergen busstasjon: 450 min → 14 min).

### Reiseplanleggeren (samme branch, uavhengig av passasjertallene)

- **«Tryggest · HH:MM»**: når alle forslagene er ferdig beregnet, merkes det
  med tidligst overgangsjustert P80-ankomst. Merket venter til ALLE er
  ferdige, så det ikke hopper mellom kort. Testet Bergen busstasjon → Åsane
  terminal tirsdag 08:00: direkte 300 kl. 08:10 (P80 08:28) slår 39→3 kl.
  08:00 (P80 08:30), selv om sistnevnte er planlagt framme før.
- **Sortering «Avgang | Trygg ankomst»** på samme tall.
- **«Når må jeg dra?»** ved ankomst-søk: senest avgang som er framme innen
  fristen minst 4 av 5 dager («Dra senest 08:10 for å være framme innen
  08:30 …»), eller beskjed om at ingen på lista er trygge nok.
- **«Del reisen»**: delingsark/utklippstavle med tekstoppsummering + lenke.
- Linjeanalyse har fått et passasjerkort for linjer med tellinger, og
  /passasjerer har «Spill av dagen» (animerer belegg per avgang, fast skala).

### Overgangssannsynligheten: veid snitt i stedet for hard terskel (backtestet)

Før: din egen avgang fra 5 dager, ellers sammenlignbare. Ny leave-one-day-out-
test (`pipeline/backtest_transfer.py`, ~146 600 måldager, ~4 080 ekte
overgangspar ved 21 knutepunkter, hverdager, ~30 s) viste at den regelen var
dårligst nettopp der den byttet kilde. Nå:
`p = (k·p_egen + 10·p_sammenlignbare) / (k + 10)` (`shrunkProb`,
`POOL_PRIOR_DAYS` i trip-shared.ts).

| Egne dager | Kun egen | Sammenlignbare | Gammel regel | Veid, m=10 |
|---|---|---|---|---|
| 3 | 0,1375 | 0,1116 | 0,1116 | 0,1105 |
| 5 | 0,1232 | 0,1116 | 0,1232 | 0,1097 |
| 10 | 0,1136 | 0,1116 | 0,1136 | 0,1087 |
| 20 | 0,1078 | 0,1114 | 0,1078 | 0,1066 |
| 30 | 0,1048 | 0,1095 | 0,1048 | 0,1045 |

Brier, buffer 3 min. Samme rangering med 2 og 5 min; m=10 var best eller
innenfor 0,0004 av best overalt (m=2, 5, 20 også testet). Den eldre
notat-påstanden om m=5 (2026-07-24) stemte ikke med egne tall.

Også: «ingen sanntid» for Bybanen har nå en forklaring — Entur sender
realtime=false for alle bybaneavganger, og SIRI ET har ingen bybanerader.
«Siste reiser»-brikker på reiseplanleggeren (ett trykk, motsatt vei).

### Topplister og tester

- **Topplister**: stopp-listene bruker et nytt `quality=1`-filter (minst 5
  avganger/dag, snitt ≤ 120 min, σ ≤ 60 min, flyplasser bare når Avinor er
  valgt; «Mest punktlige» = færrest > 2 min forsinket blant stopp som ikke går
  for tidlig). Før: hurtigbåtkaier med σ 110–144 min øverst og flyplasser med
  −48 min som «mest punktlige». Etter: Jernbanetorget, Lysaker og Asker
  stasjon øverst. Linjelistene der har samme filtre som Oversikt.
- `npm run test:pax`: 14 selvsjekker (avgangsnøkkel, belegg-oppslag,
  beleggsnivå, veid overgangsestimat). Repoet har ellers ingen tester.
- Prod-bygg verifisert begge veier: med `VITE_PAX_BASE_URL` virker side, kart
  og merker; uten gir /passasjerer 404 og ingen menylenke.

### Beta-forhåndsvisning (2026-10-06)

Branchen er pushet, og Cloudflare Workers Builds lager en egen URL:
**https://feat-passasjertall-reiseplanlegger.emiliemoldestad.workers.dev**
(sentur.no/beta som sti er ikke mulig uten egen ruting — produksjon deployes
bare fra `reise`). Etter beslutning fra Emilie vises passasjerfunksjonen der:
den slås på automatisk på `*.workers.dev`-verter, og filene er lastet opp til
R2 under `pax/` (563 filer). På sentur.no forblir den av, også etter en merge,
til `VITE_PAX_BASE_URL` settes. Siden har fått kortet «Om passasjertallene»
med samferdselsdata.no sine egne forbehold (beta/pilot, tellemetoder,
feilkilder, ansvarlig bruk, personvern, dataeiere) med egne ord, og lenker til
datasettet, dokumentasjonen og datastrukturen. Belegg-merkene oppgir kilden.

### I produksjon (2026-10-07)

Emilie fikk tillatelse til å bruke passasjertallene. Etter en siste gjennomgang
(tsc 0 feil, 14/14 selvsjekker, prod-bygg, kart-stabling mot den nye sticky
mobilheaderen sjekket, R2 serverer pax-filene Brotli-komprimert — største
linjefil ~120 KB) ble branchen flettet inn i `reise-preview` og `reise`.
Passasjerfunksjonen er nå på overalt der `VITE_PARQUET_BASE_URL` er satt;
`VITE_PAX_DISABLED=1` slår den av. Flettet inn `origin/reise` først
(adressefavoritt-fiksen 9bafaf1) — ingen konflikter.

### Gjenstår

- Månedlig: `passenger_stats.py` + `upload_pax.py --confirm-license` når
  samferdselsdata.no har publisert en ny måned (ikke automatisert).
- Månedlig kjøring: `passenger_stats.py` + `upload_pax.py` (bøtta oppdateres
  rundt den 25.). Ikke lagt inn i nattjobben med vilje.
- Belegg bruker siste måned; ruteendringer (august: sommer → høst) gir to
  avganger på samme klokkeslett — siden viser den med flest turer.


## Endringslogg — 2026-09-02: nattjobben feilet tre netter på rad — to ulike feil, begge fra stoppdetalj-shardene

R2 (og dermed reise-siten) ble stående på 2026-08-30 mens maskinen var på
2026-09-02. Ingest og export gikk fint hver natt; det var de to siste stegene
som feilet, av to helt forskjellige grunner. Funnet ved å lese
`logs/reise-YYYY-MM-DD.log` (Task Scheduler kjører `scripts/nightly_reise.ps1`
lokalt) og sjekke `https://parquet.sentur.no/stats_summary.json` direkte.

### Feil 1 (31.08): `upload_to_r2.py` «hang» 40 min, tre forsøk — det var et rør-deadlock

Loggen viste at hvert forsøk lastet opp **nøyaktig 32 shardfiler** og så ble
stille i ~37 min til fristen drepte det. Ingen henging: `Invoke-PythonStepOnce`
i `nightly_reise.ps1` omdirigerte stdout/stderr, men leste dem først
**etter** at barnet avsluttet. Et omdirigert rør har ~4 KB buffer; når barnet
har skrevet 4 KB uten at noen leser, blokkerer neste `write()` for alltid.
Reprodusert med et barn som skriver 200 logglinjer: drept på fristen med
**4094 byte** mottatt. 40 linjer: ferdig på 1 s. Stegene som gikk bra logger
under 4 KB; opplastingen begynte å logge 2000+ linjer da shardene kom 27.08.

Fiks: `ReadToEndAsync()` på begge rørene startes **før** venteløkka, så de
tømmes fortløpende. Verifisert med 3000 linjer (176 KB): ferdig på 1 s, alle
linjer fanget. Gjelder alle steg — ethvert framtidig skript som logger mye
ville ellers truffet det samme.

I tillegg, i `upload_to_r2.py`:
- **Uendret-sjekken virket ikke for ukefilene.** Den sammenlignet lokal md5
  med ETag, men `s3.upload_file` bruker multipart over 8 MB og da er ETag
  ikke md5. Alle 22 ukefilene (29–92 MB, ~1,4 GB) ble lastet opp på nytt hver
  natt. Nå lagres md5 som objekt-metadata ved opplasting og sammenlignes
  mot den (ETag som fallback for gamle små objekter). Første kjøring laster
  alt opp én gang til; deretter hoppes uendrede filer over.
- Shardene lastes opp **8 i parallell** (`R2_UPLOAD_WORKERS`) med
  `put_object` for filer under 8 MB, og logger én linje per 250 shards i
  stedet for 2000 linjer. Sekvensielt lå det på ~2 filer/s ≈ 17 min.
- Enhetstest mot en falsk S3-klient (6 tilfeller: metadata-treff, ETag-treff,
  multipart-ETag uten metadata, 404 liten/stor fil, force, 403) — alle OK.

### Feil 2 (01.09 og 02.09): `aggregate_stats.py` døde av minne, begge forsøk begge netter

`_duckdb.OutOfMemoryException … (12.4 GiB/12.5 GiB used)` i `det_daily`-
spørringen i `build_stop_detail_shards`. 12,5 GiB er DuckDBs standardgrense
(80 % av 15,7 GB RAM), og tilkoblingen var en ren `duckdb.connect()` uten
`memory_limit`/`temp_directory` — grensa var en vegg, ikke en terskel for å
bruke disk. Tre endringer:

1. **`configure_duckdb()`**: `memory_limit` (`STATS_DUCKDB_MEMORY`, default
   8GB), eksplisitt `temp_directory` (`STATS_DUCKDB_TEMP`, default
   `<PARQUET_DIR>/.duckdb_tmp`) så aggregater og sorteringer spiller til disk,
   `preserve_insertion_order=false`, og valgfri `STATS_DUCKDB_THREADS`.
2. **`COUNT(*)` i stedet for `COUNT(DISTINCT service_journey_id)`** i
   det_daily. (date, service_journey_id, stop_ref) er primærnøkkelen i
   `journey_stop_daily` og eksporten bevarer den — målt: 0 duplikater over
   11,8 mill. rader i W35+W36. Innenfor en (stopp, dato)-gruppe er hver rad
   sin egen avgang, så tallet er identisk; DISTINCT-varianten holdt et
   hash-sett per gruppe og var det som sprengte minnet.
3. **3 parquet-skann i stedet for 14.** Før: én skanning per (tabell ×
   vindu) med alle fire vindusresultatene i minnet samtidig via UNION ALL.
   Nå: én per-dato-basistabell per aggregat, og vinduene skjæres ut med
   `WHERE date >= cutoff` (et vindu er en delmengde av dager — eksakt samme
   tall, sum/antall bæres per dag så snitt kan slås sammen). Sluttabellene
   sorteres fysisk på shard, så `WHERE shard = ?` i shard-løkka treffer
   1–2 radgrupper via zonemaps i stedet for å skanne alt 2000 ganger.

**Ekvivalenstest** (gammel vs ny `build_stop_detail_shards` på samme to
ukefiler, W35+W36 = 11,8 mill. rader, samme `stop_coords`, alle 2000
shardfiler sammenlignet felt for felt, 85 775 stopp):
- Første pass: 1968 av 2000 filer «ulike» — men alle avvikene var linjer
  med samme antall (`n`) i ulik rekkefølge i `l`-lista. Lesingen sorterte på
  `n DESC` uten sekundærnøkkel, så rekkefølgen var vilkårlig i BEGGE
  versjoner, også fra natt til natt på identiske data. Det ville gjort
  md5-sjekken i `upload_to_r2.py` verdiløs for de shardene. Fikset:
  `ORDER BY … n DESC, line_ref`.
- Med kanonisk rekkefølge: **3 stopp av 85 775 avviker**, alle i én
  timesverdi hver, med 0,01 min (f.eks. 3,38 mot 3,37) — flyttalls-
  summeringsrekkefølge på en avrundingsgrense (sum-av-dagssummer mot ett
  løpende snitt). Ikke semantisk. Alt annet identisk.
- Tid på to uker: gammel 155,5 s, ny 133,8 s, med 4 GB-grense og 0 MB
  spilt til disk.

Nattjobben plukker opp endringene automatisk (den kjører fra arbeidstreet).

**Kjørt mot produksjon 02.09 kl. 14:39–15:14** (`logs/catchup-2026-09-02.*`,
90 dager, `STATS_DUCKDB_MEMORY=4GB` fordi maskinen bare hadde 1,2 GB ledig):
- `aggregate_stats.py`: 1888 s totalt, exit 0. Shard-basistabellene på
  9,5 min (det_daily 3,97 mill. rader, det_linehour 4,29 mill.), shard-løkka
  5,5 min (mot ~11 før — sorteringen på shard virker), 2000 filer / 449 MB.
- `upload_to_r2.py --prune`: 2028 filer opp, shardene på **1 min 42 s**
  (~20 filer/s mot ~2 før), exit 0.
- Verifisert direkte mot R2 etterpå: `stats_summary.json` `dates.max` =
  2026-09-01, manifestet 24 filer t.o.m. W36, `stops/1286.json` HTTP 200
  (262 KB) — **første gang shardene faktisk ligger i produksjon**.
  Stoppanalysen bruker dermed artefakt-veien (`stopStatsFromArtifact`) fra nå.

## Endringslogg — 2026-08-29: forsinkelseskart på Linjeanalyse

Linjeanalysen har nå samme kart som reiseplanleggeren: ruten tegnet over OSM,
farget etter gjennomsnittlig forsinkelse per stopp.

### Entur eier geometrien OG variantlista — ikke vi

Det mest overraskende funnet: **rutevariantene vi kan utlede fra parquet er
delvis falske.** Målt på `RUT:Line:5` retning 1:

| Vår «variant» | Kjøringer | Finnes hos Entur? |
|---|---|---|
| Sognsvann → Vestli, 33 stopp | 1706 | ja — men Entur har 43 stopp |
| Stortinget → Vestli, 19 stopp | 3187 | ja, men bare 28 avganger |
| Stortinget → Nydalen, 8 stopp | 3196 | **nei** |

Entur har ingen variant som starter på Stortinget. Kjøretøyet begynner bare å
rapportere sanntid der. Samme årsak til 33 vs 43 stopp: de 10 resterende
rapporterer ikke. Tegnet vi «våre» varianter, tegnet vi ruter som ikke finnes.

Derfor: geometri og variantliste fra Entur, farger fra våre data.

### journeyPatterns, ikke serviceJourneys

Et `journeyPattern` ER en rutevariant. `RUT:Line:5` har **51 patterns mot 2798
serviceJourneys** — samme informasjon, ~50x mindre. Nytt endepunkt
`/api/line-geometry` (Pages Function + Express) henter alle patterns i ett kall
og filtrerer server-side til de mest kjørte før klienten ser dem: fullt
Entur-svar er ~400 kB for RUT:Line:5, klienten får ~3 varianter. Cachet 24 t —
rutegeometri endres bare ved ruteendring.

> ⚠️ `pointsOnLink.length` er **antall punkter, ikke meter**. Feltet sa «1520»
> for en rute jeg målte til 37,3 km ved å dekode polylinja. Ikke bruk det som
> lengde.

### «Vanligste variant» — begge de åpenbare målene er feil

Rangeringen bruker Enturs avgangstelling, ikke våre observasjoner. To feller:

- **Observasjoner** = rader = kjøringer × stopp. Måler dels rutelengde.
- **Unike `service_journey_id`** måler ID-CHURN, ikke trafikk. Målt på
  RUT:Line:5: 33-stoppsvariantens IDer lever 1,44 dager hver, 19-stoppsvariantens
  4,6 dager. Den «har flest avganger» kun fordi IDene roterer raskere.

Riktig mål i våre data ville vært `COUNT(DISTINCT service_journey_id || date)`.
Vi slipper unna med Enturs ruteplantelling, som er upåvirket av begge deler.

### Gjenbruk

Tegnekjernen er trukket ut av `trip-route-map.tsx` (301 → 149 linjer) til
`route-map-canvas.tsx`: fargeskala, `MIN_OBS_FOR_COLOR`, stoppprikker,
klikk-for-å-zoome, attribusjon. Begge kartene bruker den, så de leser likt.
Reiseplanleggeren er verifisert uendret (stiplede gangelegg, fotnote, 10 paths).

Fargene kommer fra `useWorstStopsForLine`, som allerede hentes for «Verste
stopp» — grensen er hevet fra 15 til 400 (visningen slicer uansett til 5), så
kartet koster **null nye DuckDB-spørringer**. Stopp under 20 observasjoner
faller ut av spørringen og vises grå, i tråd med `MIN_OBS_FOR_COLOR`.

Verifisert i nettleseren: 43 stopp tegnet, 2 grønne / 17 gule / 7 oransje /
7 røde, og variantbryteren gikk 65 → 129 segmenter ved å slå på variant to.

## Endringslogg — 2026-08-27: Stoppanalyse ferdig aggregert i pipelinen

**Hvorfor: ~40 av 43 sekunder var HTTP-rundturer, ikke beregning.** Målt mot
R2 (Kringsjå, «Siste måned», de fem ukefilene vinduet berører):

| kjøring | fem spørringer totalt |
|---|---|
| lokale parquet-filer (ingen nett) | 3,3 s |
| R2, metadata cachet (varm) | 4,8 s |
| R2, kald — det brukeren faktisk møter | **43,2 s** |

Footerne er små (100–117 KB per fil), så det er ANTALL rangeforespørsler som
koster: 5 filer × ~70 radgrupper × 14 kolonner, og DuckDB henter kolonnebiter
etter hvert som spørringene trenger nye kolonner. Kostnaden fulgte da også
antall NYE kolonner per spørring (5,4 s → 21,7 s → 11,8 s → 3,2 s → 1,1 s),
og falt til 4,8 s totalt ved umiddelbar gjenkjøring.

**Løsning: `stops/<shard>.json`, bygget i samme DuckDB-pass som kartet.**
Dagstrend, timesprofil, linjer ved stoppet, linje×time og retninger ferdig
aggregert. Samme pass og samme `coords` som `stats_stops_map.json`, slik at
de to artefaktene ikke kan si ulike ting om samme stopp.

**Hvorfor shardet og ikke én fil per stopp** — filene har DAGLIGE rader, så
hvert stopp med avganger i går endres hver natt. Målt ~70 683 aktive stopp
per dag ⇒ 2,12 mill. skriv/mnd selv med endringsdeteksjon, altså OVER R2s
gratisgrense på 1 mill. Class A. Shardet skalerer skrivingen med antall
shards i stedet: **2000 × 30 = 60 000 skriv/mnd ≈ 6 %**. Lagring ~90 MB
gzippet av 10 GB (0,9 %). Lesing er Class B (10 mill./mnd) — neglisjerbart.

**Hvorfor `crc32(stopPlaceRef)` og ikke `stopRef`** — Stoppanalyse slår opp et
StopPlace og trenger alle medlems-quays. Hashes quayene hver for seg havner de
i ulike shards. Med stoppestedet som nøkkel ligger de sammen. Balansen holder:
45 113 stoppesteder → median 38 quays/shard, maks 70. (Noen fysiske stopp er
delt på FLERE StopPlace — Oslo Kringsjå ligger på både 6211 og 6213 — og da
hentes to shards. Fortsatt to små filer mot titalls sekunder.)

**Verifisert mot DuckDB**: 32 kontroller (dagstrend, timesprofil, linjer,
retninger) på fire Kringsjå-quays — 0 avvik. crc32 i `lib/stop-detail.ts` gir
identiske verdier som Pythons `zlib.crc32`, også for æøå.

**Fallback beholdt**: DuckDB brukes fortsatt ved dagtypefilter, retnings- og
operatørfilter og egendefinerte datointervall — artefakten har ingen slike
dimensjoner, og ville ellers svart på feil spørsmål.

> ⚠️ **Sidefunn: `aggregate_stats.py` leste alle rader TO ganger.**
> `PARQUET_DIR.glob("*.parquet")` fanget begge filfamiliene (`-by-line` og
> `-by-stop` er samme rader, ulikt sortert — verifisert: 8 791 994 rader i
> begge, alle felles). Kostet dobbelt minne (OOM på 11 uker) og dobbel tid.
> De eksisterende artefaktene overlevde det: alle synlige tellinger bruker
> `COUNT(DISTINCT …)`, og snitt/vekter er skala-uavhengige. Men
> stoppdetaljene teller med `COUNT(*)` og ville vist doble tall. Nå leses
> kun én familie.

## Ytelsesarbeid i reiseplanleggeren — oppsummering (2026-08-15 → 08-21)

> **Status: trenger videre testing.** Alt under ligger på `reise-preview`, ikke
> i produksjon. Måletallene er fra kald sidelast mot ekte R2 (Lagunen→Åsane og
> Ullevål stadion→Tøyenparken), og varierer en del med R2-latens — samme
> spørring er målt både 54 s og 96 s. Les tallene som størrelsesorden.

### Verktøyet som gjorde resten mulig

`window.__duckTimings` i `use-parquet-query.ts` (`runQueryOnConn` — ett
choke point for alle DuckDB-spørringer). Gir `entries` (label, ms, tidspunkt,
SQL-utdrag) og `summary()` per type. **Bruk denne før du optimaliserer noe
her** — vi gjettet feil to ganger før den fantes, og begge gangene på ting som
viste seg å være uvesentlige.

### Rettet

| # | Hva | Effekt |
|---|---|---|
| 1 | **Overgangs-gap ble tidsavbrutt i KØEN.** `withTimeout()` lå rundt hele `duckQuery`-løftet, så 15 s-fristen løp fra spørringen ble lagt i kø — ikke fra den begynte å kjøre. Med ~55 s priming foran seg rakk de aldri å starte. Målt kjøretid er dessuten 15,8–17,7 s, altså over grensen uansett. | **Rotårsaken til at nesten alle buss-til-buss-overganger viste «mangler forsinkelsesdata».** Ny `QueryOptions.timeoutMs` starter klokka etter muteksen; grense 45 s |
| 2 | **Datagrunnlag-spørringen** hentet `COUNT(DISTINCT date)` + `MIN`/`MAX` i én. `MIN`/`MAX` er gratis fra row group-statistikk; `COUNT(DISTINCT)` må skanne datokolonnen over ~64 mill. rader | **81,6 s → 2,1 s.** Dagantallet telles nå opp via `whenDuckIdle()`, altså først når worker'en er helt ledig |
| 3 | **«Hele avgangen» prefetchet mot `by-line`** ved hvert utvidet kort. Siden bare `by-stop` primes, betalte den første slike spørringen hele footer-lesingen på nytt for den andre filfamilien | Fjernet en spørring på **46–73 s** fra vanlige søk. Gates nå på `open`, ikke `active` |
| 4 | Samme panel hentet persentiler for **hele linjen ved alle dens stopp**, alltid | Smal per-avgang-spørring først; linje-fallback bare for stopp som fortsatt mangler tall, begrenset til avgangens egne stopp |
| 5 | `duckPairs` hentet **begge endepunkter for hvert legg** i alle reiseforslag, men et sammenslått kort leser bare første leggs påstigning | Færre distinkte `stop_ref` — og kostnaden er lineær i nettopp det |

### Avkreftet (ikke prøv på nytt uten nye målinger)

- **«Kjør overgangssannsynligheten først.»** Testet: synlige tall gikk fra
  **101 s → 149 s**, altså ~48 s tregere. Worker'en tar én spørring om gangen
  og kan ikke avbrytes, så gapet betaler kaldstarten og persentilene — som
  driver alt brukeren ser — havner bak i køen. En timeout-basert
  «sikkerhetsventil» hjalp ikke: den kan flippe et `enabled`-flagg, men ikke ta
  worker'en fra en spørring som allerede kjører.
- **«`prepareView` betaler footer-kostnaden på nytt per datovindu.»** Målt med
  `changed`-flagg: uendret filsett 23,5 s vs. endret 4,1 s — altså motsatt av
  hypotesen. (Med mindre kø: endret ≈ 3–6 s, uendret ≈ 0,4 s. De 23,5 s var
  hovedsakelig køventing.)
- **Manglende data som forklaring på «ingen overgangsdata».** Alle 14
  overganger i et reelt søk HAR dekning: 7 dager på eksakt rutetid-match, 27 i
  ±60-min-poolen. Også avkreftet: `delay_arrival_min` er ikke systematisk NULL
  (RUT: 96,1 % ankomst / 96,6 % avgang), og Enturs quay-ID-er finnes hos oss.
- **Forhåndsaggregerte persentiler som YTELSESTILTAK.** Persentil-spørringen
  er 7–9 s av ~250 s. Å fjerne den helt sparer under 4 %. Scopingen i
  NOTES.md punkt 4 er riktig regnet, men rettet mot feil flaskehals.

### Kaldstart: 83 s → 31 s (målt 2026-08-22)

Punkt 1 under er LØST. Kostnaden var verken `MAX(date)` eller radgrupper, men
antall ukefiler som åpnes: **~6 sekvensielle HTTP-kall per fil** (målt med en
lokal tellende HTTP-server). Standardvinduet hadde ingen datogrense, så hver
spørring åpnet alle 11.

Nå: standardvindu = samme dagtype + siste 30 dager, vinduet sendes videre som
`QueryOptions.fromDate` (det er dét som styrer filantallet), og den kosmetiske
`MIN/MAX`-spørringen er flyttet bak `whenDuckIdle()`.

| | før | etter |
|---|---|---|
| første estimat på kortet | 83 s | **31 s** |
| ukefiler åpnet | 11 | 5 |
| priming | 48,0 s | 14,2 s |
| `data-range` | 28,1 s i køen | utsatt til ledig |
| overgangs-gap | ~16 s per forslag | ~9,8 s |

Statistisk pris, målt på samme datagrunnlag (68 dager mot 30): alle 14 testede
overganger holdt seg over 5-dagersterskelen (median 19→13 dager eksakt match,
49→22 pool), og andelen (stopp × linje × dagtype)-celler med ≥20 observasjoner
falt fra 59,5 % til 53,4 %.

Avkreftet underveis: større radgrupper hjelper ikke (42 mot 6 radgrupper ga
identisk antall kall — duckdb-httpfs-patologien med `kolonner × radgrupper`
gjelder filer med hundrevis av kolonner, vi har 14).

### Gjenstår — i rekkefølge etter antatt gevinst

1. **Overgangs-gap ~9,8 s per reiseforslag** (var ~16 s før vinduet). Ti
   forslag ≈ 100 s, og de er nå den klart største gjenstående posten. Fiksen
   over gjør at de kommer fram, ikke at de kommer raskt. Retninger: regn bare for
   synlige/utvidede kort (samme prinsipp som mellomstoppene alt følger),
   begrens antall reiseforslag det regnes for, eller gjør selve spørringen
   billigere. Å forhåndsberegne alle overganger er ikke farbart — det er
   kombinatorisk i avgangs-PAR, og vi har ikke Enturs bruksdata til å vite
   hvilke som er verdt å regne.
2. **Uforklart:** ett legg (linje 28) viste ingen persentilkolonner mens
   nabolegene i samme kort viste alle fire. Linje 28 HAR data (27 dager ved
   alle tre overgangsstoppene), så det er ikke datamangel. Ikke reprodusert.
   Neste gang det sees: noter `(line_ref, stop_ref)`-parene med kortet utvidet.
3. **Bussanimasjonen som fremdriftsindikator.** En ubestemt stripe ble bygget
   og fjernet igjen samme dag — den sa ingenting bussen ikke alt sa. Riktig
   rekkefølge er å skaffe TELLBARE steg først, så animere dem. Gapene er
   allerede tellbare (N av M reiseforslag ferdig).

Detaljene, med alle måletall, ligger i [NOTES.md](NOTES.md) punkt 4 og 8.

## Endringslogg — 2026-08-27: «Datadekning» på Linjeanalyse var alltid tom

**Symptom**: stat-kortet «Datadekning» viste «—» for hver eneste linje i
reise-bygget.

**Årsaken var ikke en regnefeil — tallet nådde aldri nettleseren.** Tre ledd,
og det røk i det siste:

1. `coverage_daily` i `ingest_lite.py` måler dekningen KORREKT, per
   `(date, line_ref)` — 90 109 rader. Den *må* måles ved ingest: parquet
   inneholder bare sanntidsobserverte rader, så nevneren (planlagte
   passeringer) finnes ikke der og kan ikke utledes i etterkant.
2. `aggregate_stats.py` grupperte bort linjedimensjonen
   (`GROUP BY date, operator`) og la resultatet kun i `daily`-radene.
   `lines`-radene hadde ingen dekning i det hele tatt.
3. `apiLineDaily` i stats-adapteren returnerte derfor `pctRealtimeCoverage:
   null` hardkodet.

Derfor viste Oversikt «Sanntidsdekning: 96,8 %» helt fint (den leser `daily`),
mens Linjeanalyse sto tom.

**Fiks**: ny `coverage`-seksjon i `stats_summary.json`,
`{lineRef: [w7, w30, w90]}`, lest av `apiLineSummary`.

> **Per VINDU, ikke per dato — bevisst.** En per-dato-variant ble målt til
> 1,09 MB (+29 % på artefakten), 437 kB selv med sparsom koding. Denne koster
> **126 kB (+3,3 %)**. `stats_summary.json` hentes ved HVER sidelast på hele
> reise-siten, så ett stat-kort er ikke verdt 1 MB. Den sparsomme varianten
> hadde dessuten en felle: den kan ikke skille «100 % dekning» fra «linja
> kjørte ikke den dagen» uten en per-linje datomaske som spiser gevinsten.

Prisen er at egendefinerte datointervall ikke får dekningstall — der står
kortet med «—», etter samme regel som resten av summary-svaret: eksakt eller
ingenting, aldri en tilnærming. Dekningen har heller ingen retnings- eller
dagtypedimensjon (`coverage_daily` er per dato+linje), så den vises bare når
de filtrene står på «alle». Full-bygget er uendret: Express-`/summary`
returnerer `null`, og klienten faller tilbake til dagsnittet fra SQLite.

**Dette avdekket noe reelt**: 366 av 3 790 linjer har under 70 % dekning i
30-dagersvinduet. Verst er `SKY:Line:2` med **0,1 %** — 53 av 67 054 planlagte
passeringer. Forsinkelsestallene for den linja har hele tiden vært bygget på
0,1 % av trafikken, uten at noe sa fra. Advarselsbanneret (som fantes, men
aldri kunne utløses) slår nå inn.

**Felle for neste gang**: `coverage_daily` prunes ALDRI, mens parquet-uker
ruller av etter 14 uker. Vindusfilteret har derfor både nedre OG øvre grense
(`max_date_s`) — uten den ville dekningen dekket flere dager enn tallene den
står ved siden av, de dagene ingest har kjørt men `export_parquet` ikke.

## Endringslogg — 2026-08-24: ukedagsfilter, delt linjespørring, og en uendelig render-løkke

### 1. Uendelig render-løkke tømte Linjeanalyse-siden (eldre feil, funnet nå)

**Symptom**: siden ble helt blank når du hadde analysert en linje og så byttet
operatør bort fra den linjas operatør. Konsollen: «Maximum update depth
exceeded».

**Løkka**, mellom to useEffect-er i `journey-details.tsx` som ikke visste om
hverandre:

1. «tøm linja når den ikke finnes hos valgt operatør» satte `fetchedLine = ""`
   — men lot `?line=` stå i URL-en, og endret `?direction`/`?stopProfileDir`.
2. Endringen av `search` vekket «pre-select line from ?line=», som så at
   `lineParam` fantes og `fetchedLine` var tom — og satte linja tilbake.
3. Som trigget 1 igjen. I ring, til React ga opp.

**Fiks**: steg 1 fjerner nå `line` fra URL-en samtidig som state tømmes, slik
at de to effektene ikke kan dra i hver sin retning. Verifisert: feilen
reproduserer på committed HEAD uten endringene, og er borte med dem.

> **Beslektet, IKKE fikset**: `?direction=1` i en delt URL overlever ikke
> sidelasten. Effekten som validerer retningsvalget kjører før
> `directionOptions` er lastet, ser at «1» ikke finnes i en tom liste, og
> faller tilbake til «Begge». Samme familie som over (URL-parameter mot
> asynkront lastet data). Å klikke retning virker fint.

### 2. Linjeanalyse: stat-kortene henter fra artefakten, grafene laster hver for seg

`/api/line/:ref` er delt i `/summary`, `/daily` og `/hourly` — i både
stats-adapteren og Express. `/summary` leser `stats_summary.json` og koster
INGEN DuckDB-spørring, så stat-kortene står med tall mens grafene fortsatt
regnes. Daily og hourly var allerede to separate spørringer i én `Promise.all`;
nå rendres de hver for seg etter hvert som de blir ferdige.

DuckDB kjører fortsatt én spørring om gangen (jf. kostnadsmodellen i
CLAUDE.md), så dette gjør dem ikke parallelle — gevinsten er at ingenting
venter på det treigeste.

**`apiLineSummary` returnerer null — aldri en tilnærming — når artefakten ikke
kan svare eksakt**: egendefinert datointervall, vindu utenom 7/30/90,
retningsfilter, ukedagsfilter, eller linje under `MIN_JOURNEYS_LINE` (5).
Da regnes kortene fra dagsserien som før. Å snappe «Siste 2 uker» til nærmeste
artefaktvindu ville vist 7-dagerstall under feil overskrift.

### 3. Ukedagsfilter (day_type) på de DuckDB-drevne sidene

`day_type` lå allerede i parquet-filene fra `export_parquet.py` — filtrering
var derfor bare en WHERE-betingelse, ikke en pipeline-endring.

Lagt til på **Linjeanalyse** og **Stoppanalyse** (alle seksjoner: stat-kort,
dagstrend, timesprofil, verste stopp, stoppprofil, linjer/timer ved stopp, rå
avganger). **Ikke** på Oversikt/Topplister/Kart — de leser ferdigaggregerte
artefakter uten dagtype-dimensjon; å legge den til ville grovt firedoblet
`stats_summary.json` (3,8 → ~15 MB) og `stats_stops_map.json` (10,5 → ~40 MB).

Hjelpefunksjonene ligger i `lib/day-type.ts` (som allerede eide domenet), ikke
i komponenten — hvitelista brukes av både stats-adapteren og
use-journey-queries, og en whitelist i tre kopier spriker før eller siden.

Bare Hverdag/Lørdag/Søndag er knapper. `holiday` og `may17` finnes ikke i det
rullerende 90-dagersvinduet store deler av året (målt: 0 rader av 75,5 mill.
2026-06-19 → 08-23), så de ville stått tomme; de er med under «Alle dager».

**Verifisert mot fasit regnet direkte i DuckDB** (RUT:Line:5, siste måned):

| Dagtype | Fasit | UI |
|---|---|---|
| alle | 1,80m / 83,4 % | 1,8m / 83,6 % |
| hverdag | 2,05m / 82,0 % | 1,9m / 82,9 % |
| lørdag | 0,94m / 85,7 % | 0,9m / 86,7 % |
| søndag | 0,91m / 90,2 % | 0,9m / 90,2 % |

Bjørvika (stoppanalyse): ufiltrert 2,58m/47,6 % → UI 2,6m/46,6 %; søndag
1,93m/38,1 % → UI 1,9m/38,3 %. Småavvikene er fordi kortene snitter
dagsgjennomsnitt uvektet mens fasiten snitter alle rader.

## Endringslogg — 2026-08-21: stoppsøket manglet fokuspunkt (og var for kort)

**Symptom**: «Kongleveien» ga Halden, Arendal, Aurskog-høland … mens entur.no
ga Oslo-stoppet. Det så ut som et hull i datagrunnlaget. Det var det ikke —
stoppet finnes (`NSR:StopPlace:6208`), det ble bare rangert bort.

To parametre skilte oss fra entur.no:

1. **Vi sendte ikke noe fokuspunkt.** Uten `focus.point.lat/lon` rangerer
   Entur nasjonalt. Kongleveien Oslo lå da på **12. plass** — vi ba om 8.
2. **`size=8`.** For et navn med mange gatetreff spiste adressene hele vinduet.

Fikset (`server/routes.ts`, `functions/api/geocoder/autocomplete.ts`,
`trip-planner.tsx`, `departures.tsx`): proxyene tar valgfrie `lat`/`lng`, og
`size` er hevet til 20. Fokuspunktet er avrundet til 2 desimaler (~1 km) i BÅDE
klientens queryKey og proxyens cachenøkkel — ellers ville hver lille GPS-drift
gitt en ny nøkkel og cachen vært verdiløs.

**Hvor punktet kommer fra** (samme design som entur.no): stedet som allerede er
valgt i det ANDRE feltet. Søker du i Til, vektes treffene mot Fra-stoppet, og
omvendt. Fallback er posisjonen brukeren eventuelt selv har hentet via «Min
posisjon» (`getLastKnownPosition()` i `stop-history.ts`, kun i minnet). Søket
ber ALDRI om posisjonstillatelse på egen hånd.

Verifisert i dev: med Fra = Jernbanetorget sendte Til-feltet
`&lat=59.91&lng=10.75`, og Kongleveien Oslo kom på 6. plass med stoppikon.

**Sidegevinst på Avganger**: den siden filtrerer bort adressetreff ETTER
henting, så «Kongleveien» ga tidligere **ett** stoppested av 8 rader. Nå gir
den fire (Halden, Nordre Follo, Sandnes, Oslo).

> **Uutnyttet**: entur.no bruker `geocoder/v3` (`q=`, `limit=`, `lat=`, `lon=`),
> ikke v1 som oss. v3 uten fokuspunkt rangerer *identisk* med v1 — versjonen var
> altså ikke årsaken her. Men v3 gir `names.display` ferdig disambiguert
> («Kongleveien, Halden») pluss `transportModes` og `stopPlaceRole`, som ville
> forenklet `client/src/lib/disambiguate-stops.ts` betydelig. Ikke gjort:
> responsformatet er annerledes, så det er en egen jobb.

## Endringslogg — 2026-08-19: VACUUM drepte tre kjøringer, nå betinget

Nattjobben hang tre ganger (12., 17. og 19. august), hver gang på nøyaktig
samme sted: RETT etter «Pruned … rader», altså med bare `VACUUM` igjen.
90-minutters vakten drepte prosessen. Dataene var for lengst skrevet og
committet — vi mistet publiseringen, ikke dataene.

`VACUUM` bygger HELE basen på nytt: leser hver side, skriver en komprimert
kopi ved siden av, bytter den inn. For reise.db er det ~8,5 GB lest og skrevet
med eksklusiv lås. Ingen delvis variant finnes (`auto_vacuum` er NONE).

**Det lønte seg ikke.** Vi sletter ~1,2 mill. rader og setter inn ~1,7 mill.
hver natt, så sidene pruningen frigjør spises opp av samme natts innsetting.
Filen legger seg på et platå av seg selv. Målt midt i en kjøring: **0 ledige
sider av 1 822 787** — VACUUM ville skrevet om 7,47 GB og frigjort ingenting.

`maybe_vacuum()` i `ingest_lite.py` kjører nå kun når andelen ledige sider
overstiger `VACUUM_MIN_FREE_PCT` (default 25 %).

> ⚠️ **Terskelen er målt, ikke gjettet — og første forsøk var feil.** Jeg satte
> først 10 %. Men freelist er på sitt STØRSTE nettopp når VACUUM kalles (rett
> etter pruningen), og én dag er ~7,1 % av basen (2 067 667 sider / 14 dager).
> Med 4,9 % allerede ledig ville en normal natt havnet rundt 12 % — altså over
> 10 %, og VACUUM ville kjørt hver natt som før. 25 % tilsvarer ~3,5 dager og
> nås aldri i den daglige syklusen.

Verifisert mot ekte SQLite-baser: 7,1 % ledig → hopper over; 14 % (to dager
pruned samtidig) → hopper over; 40 % → kjører, og filen krympet 10 025 → 6 016
sider.

**Retry-logikken beviste seg samtidig**: 19. august hang første forsøk, det
andre gikk gjennom («gikk gjennom pa forsok 2»), og dagen ble publisert uten
inngripen. Uten den ville 18. august krevd manuell opprydding slik 16. august
gjorde.

## TODO — la bussanimasjonen SELV være fremdriftsindikatoren

En UBESTEMT fremdriftsstripe under bussen ble bygget og **fjernet igjen samme
dag**: den fortalte ingenting bussen ikke allerede fortalte, og to elementer
som begge bare sier «det jobbes» er verre enn ett. Ikke bygg den på nytt.

Ønsket løsning: **bussen ER fremdriftsindikatoren.** Bussen ser omtrent ut som
i dag, men animasjonsvinduet gjøres bredere, og bussen kjører SAKTE fra venstre
mot høyre gjennom vinduet i stedet for å bare bobbe på stedet mens veien
scroller. Da leses «hvor langt bussen har kommet» direkte som «hvor langt
lastingen har kommet».

Forutsetningen er at det finnes ekte fremdrift å vise. Det gjør det ikke i
dag (se kostnadsmodellen i CLAUDE.md — vi vet ikke på forhånd hvor lenge en
DuckDB-spørring tar), og det er nettopp derfor stripen ble meningsløs.
Rekkefølgen bør altså være: **først få tellbare steg, så animer dem.** Ett
tellbart steg finnes allerede: overgangs-gapene kjøres én spørring per
reiseforslag (N av 12 ferdig), så «buss X % av veien» kunne vært ekte der.

Relevante filer: `client/src/components/bus-loading.tsx`,
keyframes `st-busbob`/`st-roadscroll` i `client/src/index.css`.

## Endringslogg — 2026-08-15: to stale-liste-bugs + StopPlace-navnekollisjon i reise-bygget

**To forekomster av samme feilmønster: kanonisk liste utvidet ett sted, ikke
et annet.** `MODES_WITH_DELAY_DATA` ble utvidet i `mode-icon.tsx` (db66d4e)
til å inkludere `rail`/`tram`/`water`/`air`, men tre andre filer
(`trip-planner.tsx`, `trip-route-map.tsx`, `plan-delay-chart.tsx`) hadde hver
sin egen, aldri-oppdaterte kopi `{bus, coach, ferry}`. Reiseplanleggeren
sjekket `leg.mode` mot den gamle lokale kopien FØR den i det hele tatt
forsøkte en DuckDB-spørring — toglegg (f.eks. RE10/RE11 Vy) ble derfor stille
hoppet over selv når dataene fantes. Fikset ved å importere fra `mode-icon.tsx`
i alle tre i stedet for lokale konstanter. Samme mønster funnet i
`server/routes.ts`: `VALID_OPERATORS`-whitelisten (kommentert som speil av
`_ALL_OPERATORS` i `pipeline/ingest.py`) manglet `AVI`/`BFO`/`TEL` etter at
pipelinen fikk dem 14. august — `?operator=AVI` ble stille filtrert bort som
"ukjent". Begge rettet; ingen andre kopier av noen av listene funnet ved søk.

**StopPlace-navnekollisjon i reise-bygget: Kringsjå (Oslo) viste Bergen-linjer.**
Meldt inn som «linje 20 Haukeland og linje 6 Birkelundstoppen dukker opp under
Kringsjå (Oslo), som bare har 5B i virkeligheten». Årsak: `reise` er statisk
og kan ikke spørre live SQLite, så `stats-adapter.ts` faller tilbake til
navnematch når en `NSR:StopPlace`-ref ikke finnes i `stats_stops_map.json`
(kjent NSR-ID-drift — se CLAUDE.md). Bekreftet konkret via Enturs geocoder
14. august: Oslo Kringsjå heter i dag `NSR:StopPlace:59706`, mens artefakten
(BQ-snapshot) fortsatt har `6211`/`6213` — IDen er byttet ut siden artefakten
sist ble bygget. Navnematchen har INGEN geografisk sperre, og Norge har minst
4 steder som heter nøyaktig «Kringsjå» (Oslo, Bergen, Fredrikstad, Vennesla),
så fallbacken plukket opp Bergens `NSR:StopPlace:31836` (bekreftet i
`gtfs-legacy/sky/stops.txt`, ~300 km unna) i tillegg til Oslos egne kvaier.

Fikset med en 1,5 km radius-sjekk mot søketreffets koordinat (fra
Entur-geocoderet) når en navnematch spenner over mer enn ett stoppested —
`NAME_MATCH_RADIUS_M` i `stats-adapter.ts`. Quay-koordinater er stabile
(fysisk plassering), i motsetning til StopPlace-IDer (administrativ
gruppering som NSR bytter ut uavhengig av om noe fysisk har flyttet seg), så
radius-sjekken degraderer gradvis ved evt. koordinat-unøyaktighet i stedet
for å feile helt slik eksakt ID-match gjør. Verifisert mot faktisk R2-data:
med Oslo-koordinat filtreres Bergens to kvaier bort korrekt; med
Bergen-koordinat filtreres Oslos fire kvaier bort korrekt. `lat`/`lng` tredd
gjennom hele kjeden: `departures.tsx` (søk → valgt stopp → URL-persistering)
→ `StopAnalysisSection` → `useLinesAtStop`/`useLineHourlyAtStop`/
`useLineDeparturesAtStop` → `/api/stops/lookup`, `/api/stop/:ref`,
`/api/stop/:ref/directions`. Kun `departures.tsx` bruker denne oppslagsveien
(trip-planner/journey-details løser alltid mot konkrete quay-refs fra
Entur-reiseleggene, aldri via navnesøk) — ingen andre sider berørt.

> 📌 **TODO: `populate_stops.py --refresh` bør kjøres ukentlig i pipelinen,
> ikke kun manuelt/sjelden som i dag.** Kilden (`national_stop_registry.
> quays_last_version`/`stop_places_last_version`) er en liten, dedikert
> registertabell — billig å scanne, ikke i nærheten av kostnaden ved
> SIRI ET-realtidstabellen. En jevnlig oppdatert artefakt krymper vinduet der
> StopPlace-ID-drift i det hele tatt kan oppstå, men fjerner IKKE behovet for
> radius-sjekken over: ekte navnekollisjoner (som Kringsjå) oppstår uansett
> hvor fersk artefakten er.

## Endringslogg — 2026-08-14: fly inn, alle kilder kartlagt, og to døde regionvalg

**Fly (AVI/Avinor) er med.** Dataene har ligget i samme SIRI ET-feed hele
tiden; `AVI` manglet bare i operatørlista. Mode-verdien er `air` — samme som
SIRI og Entur Journey Planner, bevisst for å slippe et alias-par som
`ferry`/`water`. `vehicleMode` er ALLTID NULL for AVI, så fly settes fra
`dataSource` FØR den generelle `fillna("bus")`; en generell fillna til fly
ville stemplet >1 mill. bussrader per dag som fly.

**Etterfylt 2 uker fly** (31. juli–13. august) med nye
`pipeline/backfill_operator.py`: 13 169 rader, 46 flyplasser, ~455–511
avganger per dag. Snitt avgangsforsinkelse varierte fra −0,8 min til +3,8 min.

> ⚠️ **W31 måtte flettes, ikke re-eksporteres.** `export_parquet` nekter å
> overskrive en ukefil med færre dager enn den har fra før (vern mot datatap),
> og basens 14-dagersvindu hadde bare 3 av W31s 7 dager. Flyradene ble derfor
> lest inn i den eksisterende fila med pyarrow og skrevet tilbake
> (7 690 502 → 7 692 826 rader, alle gamle rader beholdt). Samme situasjon vil
> oppstå ved neste etterfylling — se oppskrift i CLAUDE.md.

**Alle kilder med data er nå med.** Kartla BigQuery 31. juli–13. august: 22
`dataSource`-verdier finnes, vi hentet 20. Lagt til `BFO` og `TEL`, to små
fergefeeder som sender hver dag.
> 📌 **TODO: `BFO` og `TEL` er IKKE etterfylt** — de virker bare framover fra
> 14. august. Oppskrift står i CLAUDE.md under `backfill_operator.py`:
> `--operator BFO,TEL --from <dato> --to <dato>`, så export + upload.

**To regionvalg var døde.** `REGION_OPERATOR` mappet region → ÉN kode, og
filteret kjører mot `split_part(line_ref, ':', 1)`. Men `dataSource` og
linje-prefiks er ulike navnerom: `VOT` og `BNR` publiserer under HELT andre
linje-prefikser og forekommer aldri selv som prefiks. Resultat: «Vestfold og
Telemark» og «Bane NOR» ga tomme lister, og ~865 000 rader (uke 32–33) var
uleselige gjennom regionvelgeren.

Mappingen er nå én-til-mange:
`vot → VKT, TEL` · `bnr → SJN, SJV, TM, Vy` · `ost → OST, BOR`.
Ny region `avi → AVI` (fly), som ellers ikke hadde vært synlig noe sted.

Verifisert i nettleser: med region `vot` viser Topplister nå KUN TEL- og
VKT-linjer (ingen RUT/SKY/KOL lekker inn) — lista var tom før.

**Linjeanalysen viste forrige operatørs linje etter operatørbytte.** Meldt inn
som «hvorfor står det Nesttun–Storavatnet på en flylinje, og hvorfor dukker
20-bussen opp?». Årsaken var ikke flydataene: `fetchedLine` (linja som faktisk
er analysert) settes bare av «Analyser»-knappen, og ingenting nullstilte den
ved operatørbytte. Nedtrekket og overskriften fulgte den nye operatøren, mens
tall, retningsknapper og grafer under fortsatt tilhørte den forrige linja.

Bekreftet ved å måle mot dataene i stedet for å gjette: skjermbildets
«1,8 min / 619 avganger» er EKSAKT `SKY:Line:20` (flylinja `AVI:Line:WF_OSL-BGO`
har −0,7 min / 12 avganger). Selve journeys-spørringen for flylinja returnerer
korrekt «Bergen lufthavn → Oslo lufthavn».

Fikset i `journey-details.tsx`: analysen tømmes når den valgte linja ikke
finnes i operatørens linjeliste. Tømmer kun når lista faktisk er lastet, så et
tomt mellomresultat under lasting ikke nullstiller et gyldig valg.

**Retningsvelgeren skjules når linja bare har én retning.** `directionRef` er
NULL for flere kilder og fylles med "0", så begge reiseveier havner under samme
retning — linja `WF_OSL-BGO` inneholder både «Bergen lufthavn → Oslo lufthavn»
og motsatt. En knapp merket «A → B» ville da påstått at tallene gjelder én vei
når de dekker begge. Nå vises kun «Begge».

Dette er ikke et fly-særtilfelle. Målt uke 32–33 gjelder det ALLE linjer hos
AVI (94), VYG (22), FLI (8) og NBU (3) — Emilie gjettet riktig på Connect Bus
Flybuss — samt 124 av 129 linjer hos KOL, og et titalls linjer hos de fleste
andre. Gjelder begge retningsvelgerne (topplinja og profilen langs ruten), og
et retningsvalg som henger igjen fra en annen linje faller tilbake til «Begge».

> 📌 **Fortsatt uløst**: vi VET ikke hvilken vei disse avgangene går. Skal
> retning utledes fra første/siste stopp i avgangen, er det en egen jobb —
> her er den bare skjult, ikke gjenopprettet.

> ⚠️ **Lærdom om etterfylling**: parquet og aggregatene oppdateres av HVER SIN
> jobb. Etter en backfill må `aggregate_stats.py` kjøres på nytt, ellers viser
> Linjeanalyse/kart de nye radene mens Oversikt/Topplister fortsatt er tomme —
> og `upload_to_r2` laster opp de gamle JSON-filene uten å si fra. Oppdaget
> nettopp slik: region `avi` ga tomme topplister rett etter fly-backfillen.

## Endringslogg — 2026-08-12

## Endringslogg — 2026-08-12: to nattjobb-feil på rad, og en frist som var i ferd med å ryke

Nattjobben feilet to ganger 12. august, av to ULIKE årsaker. 11. august manglet
derfor på R2 til den ble hentet inn manuelt.

**1. Hang i BigQuery-hentingen (08:04-kjøringen).** `ingest_lite.py` blokkerte i
en socket-lesing uten å motta en eneste rad, og ble drept av 90-minutters
vakten. Wall-clock var 178 min for en 90-minutters frist — pollingløkka kan
ikke telle mens maskinen sover, så PC-en sov nesten sikkert midt i hentingen og
HTTPS-forbindelsen døde stille. Ingen kodefeil; miljø.

**2. `aggregate_stats.py` drept på 15-minutters fristen (11:15-kjøringen).**
Steget hang IKKE — det holdt på (`stats_stops_map.json` ble ferdig 11:54) — men
det har vokst forbi fristen. Målt over åtte kjøringer: 454, 631, 532, 775, 794,
799, 818 og 842 sekunder. Steget har altså ligget rundt 800 s i ukevis, under
ett minutt fra 900 s-grensa hver eneste natt, mens kommentaren i skriptet påsto
«aggregate ~1 min». Fristen er hevet til 45 min, og alle fire tallene i
kommentaren er erstattet med målte verdier.

**Innhenting**: ingest + export lyktes i kjøring 2 og lå allerede på disk, så
bare `aggregate_stats.py` + `upload_to_r2.py --prune` ble kjørt på nytt (ingen
ny BigQuery-henting). Verifisert etterpå: R2 `maxDate = 2026-08-11`, 18 filer
alle med maxDate, og ingen hull:

| 8. aug (lør) | 9. aug (søn) | 10. aug | 11. aug |
|---|---|---|---|
| 830 819 | 603 765 | 1 436 473 | 1 427 971 |

> ⚠️ **RestartCount/RestartInterval på Task Scheduler-oppgaven redder ikke
> disse feilene.** Oppgaven avslutter med exit 1, og restart-on-failure gjelder
> uventet terminering — ikke exitkode. `NextRun` hoppet rett til neste døgn.
> Ekte selvreparasjon må ligge INNE i `nightly_reise.ps1` (nytt forsøk på
> steget etter en pause). Ikke gjort ennå.

## Endringslogg — 2026-08-09

## Endringslogg — 2026-08-09: «Siste N dager» ankret på feil dato

`resolveStatsWindow()` brukte `latestAvailableDate()` som ankerpunkt for
«Siste N dager». Den funksjonen leser ikke data — den tar nyeste ukefil og
returnerer ISO-ukens SØNDAG, altså en dato som kan ligge opptil seks dager
ETTER siste faktiske datadag. Siden `fra = anker − (N−1)`, skjøv det
vindusstarten like langt fram og ga stille færre dager enn brukeren ba om.

Målt søndag 9. august (data t.o.m. 7. august): «Siste 7 dager» ga 3.–7. august
= 5 dager. Avviket er (ukas søndag − i går) og svinger gjennom uka: 0 på
mandag, 6 på tirsdag (så «Siste 7 dager» = 1 dags data), ned til 1 på søndag.

**Fikset**: `primeParquetMetadata()` henter nå `MAX(date)` sammen med
`COUNT(*)` — samme spørring, samme kostnad, begge besvares fra parquetens row
group-statistikk — og lagrer den. Ny `useLatestDataDate()`-hook eksponerer den,
og `resolveStatsWindow()` ankrer på den målte datoen. Filnavn-anslaget brukes
kun i det korte vinduet før primingen lander, og retter seg selv når den kommer
(verifisert: etiketten gikk fra «3. aug.» til «1. aug.»).

Filterpanelet viser nå også hvilket vindu som FAKTISK brukes («…regnes fra
f.o.m. 1. aug.»), slik at det kan etterprøves i stedet for å måtte stoles på.

**Samme feil finnes fortsatt i `daysAgoFromLatest()`** (`lib/stats-adapter.ts`)
for dashboard/topplister/kart — se NOTES.md punkt 7b for hvorfor den ikke bare
kunne rettes med samme grep.

### Oppfølging samme dag: maxDate i manifestet, nattjobb-tid, og 8. aug. hentet inn

**Rotårsaken fikset ordentlig**: manifestet oppgir nå `maxDate` per fil
(`upload_to_r2.py`, lest fra parquetens radgruppe-statistikk — metadata-only,
målt 6–23 ms per 50–70 MB fil, hele manifestet 1,9 s). `latestAvailableDate()`
bruker den, og faller kun tilbake på filnavn-utledningen for manifester fra før
feltet fantes. Feltet er valgfritt i begge ender, så gammel/ny klient mot
gammelt/nytt manifest virker i alle fire kombinasjoner.

Siden `daysAgoFromLatest()` i `stats-adapter.ts` kaller samme funksjon, ble
dashboard/topplister/kart riktig **uten endringer der** — derfor ble
manifest-varianten valgt framfor å måle `MAX(date)` per side.

Verifisert etter kjøring: manifestet på R2 har `maxDate` på alle 16 filer, og
klienten leser `latestAvailableDate() = 2026-08-08` (ikke filnavn-anslaget
2026-08-09). «Siste 7 dager» ankrer nå på 2. aug. → 2.–8. aug. = 7 hele dager.

**Nattjobben kjørte 03:00, ikke 06:30 som `register_tasks.ps1` sa** — endret
manuelt i Task Scheduler 24. juli uten at skriptet ble oppdatert, så repo og
maskin hadde drevet fra hverandre. 03:00 er for tidlig: BigQuery har ofte ikke
landet gårsdagen, og vaktbikkja avbryter. Observert: 03:00-kjøringer fikk
32 000–70 000 rader, mens 11:21 og 23:01 fikk 1,3 mill.
Skriptet setter nå **06:00 + RestartCount 3 / RestartInterval 2t**, så en for
tidlig kjøring retter seg selv.
> ⚠️ **Krever manuelt steg**: selve oppgaven må registreres på nytt fra en
> ADMIN-PowerShell (`scripts/register_tasks.ps1`). Oppgaven bruker S4U-
> prinsipal, så endring uten elevering gir «Ingen tilgang». Inntil det er
> gjort kjører den fortsatt 03:00. Merk også at 06:00 er et anslag — tidligste
> *bekreftet* vellykkede kjøring er 11:21; det er retry-en som gjør den robust.

**8. august hentet inn** (kjørt manuelt 16:34–17:05): 867 365 rader fra BQ,
830 819 skrevet, `day_type=saturday`, sanntidsdekning 96,5 %. Datagrunnlaget
er nå 19. juni → 8. august uten hull. Kontrollert per dag mot R2:

| 3. aug | 4. aug | 5. aug | 6. aug | 7. aug | 8. aug (lør) |
|---|---|---|---|---|---|
| 1 231 537 | 1 228 455 | 1 232 229 | 1 232 489 | 1 240 560 | 830 819 |

(Lørdager ligger normalt på ~850 000 og søndager ~610 000 — de lave
helgetallene er ekte, ikke hull.)

## Endringslogg — 2026-08-08 (2): tidsvindu-filteret koblet opp + dagtype-bug

**🔴 `computeDayType()` returnerte «weekday» for ALT.** Funnet mens
tidsvindu-filteret ble koblet opp. Funksjonen gjorde `new Date(input +
"T12:00:00")` uansett input-form; reiseplanleggeren sender Enturs
`expectedStartTime` («2026-08-08T08:00:00+02:00»), som da ble
«…+02:00T12:00:00» → Invalid Date → NaN i alle felt → fall-through til
`"weekday"`. **All dagtype-filtrering i reiseplanleggeren traff dermed
ukedagsdata uansett reisedato** — lørdags-, søndags- og 17. mai-reiser viste
ukedagsstatistikk for både overgangssannsynlighet og per-avgang-estimater.
Stille feil: ingen feilmelding, bare litt feil tall.
Rettet i `lib/day-type.ts` (ren dato vs. tidsstempel parses hver for seg;
uparsebar input kaster nå i stedet for å falle tilbake på «weekday»).
Verifisert: Entur-formatert lørdag → `saturday`, søndag → `sunday`, 17. mai →
`may17`, 1. juledag → `holiday`.

**Tidsvindu-filteret virker nå — med overstyrings-semantikk.** Filteret skrev
til state ingen leste. Det er nå koblet til alle spørringsveiene, og alt annet
enn «Samme dagtype» OVERSTYRER dagtype-låsen; UI-et bytter da ordlyd til
«valgte datoer» tre steder (filterpanel, overgangsforklaring, metodeboks).
Nye byggeklosser: `ResolvedStatsWindow` + `statsWindowSql()` i
`lib/trip-shared.ts`, `resolveStatsWindow()` i `trip-planner.tsx`. «Siste N
dager» regnes fra ferskeste tilgjengelige data, ikke dagens dato (ingesten
henger etter). `fromDate`/`toDate` sendes videre til `QueryOptions`, så et
smalt vindu også begrenser hvilke ukefiler DuckDB åpner — filteret er dermed
en ytelsesknapp, jf. den uløste tregheten i forrige oppføring.
Verifisert mot data: ett stopp ga 3589 rader uten filter, 2817 med
`day_type='weekday'`, 772 med helg — 2817 + 772 = 3589, eksakt partisjonering.

## Endringslogg — 2026-08-08: reisesøket blokkerte på statistikk (målt 53 s → 3 s)

**Symptom**: «Finn reise» føltes ekstremt tregt. Målt (Lagunen→Åsane, 12
reiseforslag): INGENTING vist på skjermen før 53,6 s.

**Rotårsak**: `tripMutation.mutationFn` i `trip-planner.tsx` ventet på en
DuckDB-spørring FØR den returnerte reiseforslagene, så `tripPatterns` ble satt
først når statistikken var ferdig. Entur svarte på ~3 s; resten var venting.
Spørringen var i tillegg en nesten-duplikat av persentil-spørringen
(`useTripDelayDistribution`) — to fulle skann av samme datasett på én
DuckDB-worker — og ga bare snitt-tall som brukes som *fallback* når
persentilene mangler.

Dette er samme klasse feil som `9125b91` (juli) ryddet opp i for
overgangs-/tidsspørringene; den blokkerende spørringen i `mutationFn`
overlevde den runden.

**Fikset**:
- `mutationFn` returnerer nå `{ patterns, cursors }` — ingen DuckDB. Statistikk
  beregnes reaktivt etterpå, som for overgangs-gapene.
- `delayStats`-state + `stats`-propen fjernet. Fallback i `estimatedTimes`
  leser nå P50/P80 fra `duckStats` (persentil-spørringen) i stedet for snitt.
  **Merk tallendring**: P80-fallbacken var `snitt × 1,5` (heuristikk som kun
  fantes fordi den blokkerende spørringen ga snitt); nå brukes det faktisk
  målte aggregerte P80-et. Fortsatt merket «~» siden det gjelder alle avganger
  på linjen ved stoppet, ikke din spesifikke avgang.
- `duckPairs` henter ikke lenger mellomstopp for ALLE reiseforslag på forhånd,
  kun endepunkter (som de sammenslåtte kortene viser) + fulle stopplister for
  UTVIDEDE kort. Målt: 38 → 17 ulike stopp for standardvisningen.
- `placeholderData: keepPreviousData` på persentil-spørringen, så allerede
  hentede tall ikke forsvinner mens det utvidede settet lastes.
- Overgangs-gap-løkken venter nå på `duckStatsFetching`. Den la 12 tunge
  spørringer i kø foran persentil-spørringen; målt ble til og med en
  `SELECT 1` liggende >17 s bak den køen.
- `primeParquetMetadata(family)` (ny, `use-parquet-query.ts`): leser
  parquet-footerne når brukeren velger et stopp, så metadata-kostnaden
  overlapper med utfylling av skjemaet. Tar familie som argument — å prime
  begge legger en unødvendig tung spørring foran den brukeren venter på.

**Resultat (målt, dev mot R2)**: reiseforslag vises etter ~3 s i stedet for
53,6 s. Andre søk i samme økt: statistikken er der nesten umiddelbart.

**⚠️ Fortsatt tregt — ikke løst**: selve statistikken bruker ~30 s (varm
DuckDB) til ~83 s (kald sidelast) før den er komplett. Målingene som forklarer
hvorfor:

| Måling | Tid |
|---|---|
| Første spørring etter sidelast (leser footere for 8 ukefiler) | 45,7 s |
| Samme spørring varm | ~5 s |
| `SELECT COUNT(*)` over 53,9 mill. rader | 1,7 s |
| Ett enkelt `stop_ref` | 1,3 s |
| 38 ulike `stop_ref` | 23 s |

Kostnaden er tilnærmet **lineær i antall ulike stopp** (egne HTTP range-kall
per stopp per ukefil, serielt på én worker), med et gulv på ~5 s per spørring.
Undersøkt og **avkreftet** som årsak: manglende row group-pruning (å legge til
`stop_ref IN (...)` foran OR-kjeden endret ingenting: 23,8 s vs 25,1 s) og
DuckDBs `enable_object_cache` (5,0 s vs 4,9–5,2 s). `by-stop`-ukefilene er
35–71 MB hver.

Ekte fiks krever trolig et pipeline-grep, ikke flere frontend-triks: forhånds-
aggregerte persentiler per (stop_ref, line_ref) som en liten artefakt, slik at
nettleseren slår opp i stedet for å regne over 54 mill. rader.

## Endringslogg — 2026-07-27: produksjonsfix (parquet-URL), Min posisjon, «mulig datafeil»-merking

**🔴 Produksjonsutfall ved overgang til `parquet.sentur.no`**: `VITE_PARQUET_BASE_URL`
hadde et etterslepende mellomrom → `https://parquet.sentur.no%20/manifest.json`
→ `ERR_NAME_NOT_RESOLVED` på alle parquet-/manifest-kall. Eneste synlige symptom
var «Statistikk utilgjengelig». R2-oppsettet var korrekt hele tiden (verifisert
200 + 206 range + `Access-Control-Allow-Origin: *` + `Access-Control-Expose-Headers`).
Fikset i kode: `PARQUET_BASE` gjør nå `.trim()` FØR skråstrek-strippingen, så et
mellomrom i env-variabelen ikke lenger kan velte datalasting.
**Lærdom**: env-variabler som blir til URL-er må trimmes — UI-et for
miljøvariabler i Cloudflare Pages gjør det ikke for deg.

**Kart (rutekart i reiseplanleggeren)**:
- **Start-/målmarkører forvekslet med forsinkelsesfarge**: de var grønn/rød —
  nøyaktig forsinkelsesskalaens ytterpunkter — så endestoppet så «forsinket» ut
  og startstoppet «i rute», uavhengig av om vi hadde data. Nå nøytrale (hvit
  fyll, mørk ring; mål stiplet). Dette var den faktiske årsaken til at bruker så
  «rød» Bergen busstasjon og «grønn» start; ikke få observasjoner, som først antatt.
- Stopp fargelegges kun ved ≥ 5 observasjoner (`MIN_OBS_FOR_COLOR`); tooltip
  viser antall obs. og sier eksplisitt fra ved for få/ingen data.
- Fjernet tooltip på selve rutelinjene (svart felt ved klikk).
- Rullehjul-zoom: var helt av (`scrollWheelZoom={false}`), så desktop-brukere
  kunne i praksis ikke zoome. Nå «klikk i kartet for å aktivere», med
  hint-overlegg — unngår at kartet kaprer sidescrollingen i resultatlista.

**Min posisjon + favoritter/nylige** (`client/src/lib/stop-history.ts`, ny):
Stoppsøket har nedtrekksliste med «Min posisjon» (Geolocation API, norske
feilmeldinger), favoritter (stjerne) og nylig søkte steder. Lagres i
localStorage — **ingen innlogging, ingen server, ingen cookie-banner**: dette er
førsteparts *funksjonell* lagring, ikke sporing. «Min posisjon» lagres bevisst
ikke i historikken (koordinaten er ferskvare).

**«Mulig datafeil»-merking** (`components/data-quality-flag.tsx`, ny):
Etter brukerens prinsipp — *vi filtrerer ikke bort tall som ser urimelige ut, vi
merker dem*, siden det ikke er vår vurdering å gjøre på leserens vegne.
Forsinkelser ≥ 120 min (samme terskel som pipelinens uteligger-logging) merkes nå
med varselikon/tekst på dashboardets «Dårligste linje»-kort, i
dårligste-linjer-grafen, og i topplistenes stopp- og linjetabeller.
Løser audit-punkt #2 (Linje `1_5` med +226,2 min) uten å skjule tallet.

> ⚠️ **Ubesvart spenning**: filteret fra 2026-07-26 som *utelater* ufullstendige
> ingest-dager fra beste/verste-listene er strengt tatt samme «vi bestemmer hva
> som vises»-mønster. Det filtrerer på datamengde (ikke på om verdien ser
> urimelig ut), men bør vurderes gjort om til en merking i stedet.

## Endringslogg — 2026-07-26: Brukervennlighetstest — fikser + kjente svakheter

Omfattende brukervennlighets-/sannhetsaudit av reise-bygget (branch `reise` @
`ce7e015`, testet desktop 1280 + mobil 375). **Metodebegrensning**: skjermbilder
og CSS-animasjoner rendrer ikke i testmiljøet (panelet komposerer ikke frames),
så auditen brukte DOM/computed styles/tekst/nettverk/layout-mål — ikke piksler.

**Fikset (pushet til reise-preview):**
- **#1 Metodeboks utdatert (sannhet):** «Slik beregner vi tallene» på /reise
  beskrev fortsatt det GAMLE 2-nivå overgangssystemet («under 5 dager på
  avgangs-ID → statistikk per linje/stopp»). Omskrevet til dagens 3-nivå
  (stabil id → eksakt rutetid → nabo-pool) + to-spors «Din avgang /
  Sammenlignbare», i tråd med /metode.
- **#3 Ufullstendige dager skjevfordelte beste/verste-lister (sannhet):** en
  halvferdig ingest-dag (f.eks. 24. juli: 0,1 min / 97,6 % i rute / 1
  kansellering) framsto som «Mest punktlige dag». `apiWorstBestDays` i
  `stats-adapter.ts` utelater nå dager med `totalJourneys < 0.5 × median` for
  vinduet (filtrerer på datamengde, ikke forsinkelse — ekte dårlige dager
  beholdes). InfoTip-ene på /worst forklarer utelatelsen.
- **#5 Mobilnav (mobil):** navigasjonen var en horisontal scroll-rad med skjult
  scrollbar (`no-scrollbar`) — 5 av 7 lenker lå usynlig utenfor skjermen.
  Endret til `flex-wrap` på mobil, så alle 7 er synlige.
- **#6 Attribusjon manglet på mobil (NLOD-krav):** NLOD 2.0/Entur-attribusjonen
  var `hidden md:block`. Lagt til en mobil-attribusjonslinje i footeren
  (`md:hidden`), så lisens+kilde vises på alle skjermstørrelser.
- **#8 Intern kilde lekket:** sidemenyen viste «Kilde: ent-data-sharing-ext-prd»
  (rå BigQuery-prosjektnavn). Erstattet med «Historiske sanntidsdata (SIRI ET)
  fra Entur.»
- **#9 Sjargong i metodeboks:** statuspill «DuckDB klar/starter/…» → «Statistikk
  klar/…»; «Beregnet med DuckDB-WASM fra Parquet-filer» → «Regnet ut direkte i
  nettleseren din». Den eksplisitt merkede «Teknisk:»-fotnoten beholder
  DuckDB/Parquet/R2-detaljene (rett sted for det).

**Kjente svakheter — IKKE fikset (skrevet ned etter brukerens ønske):**
- **#2 Dashboard «Dårligste linje: Linje `1_5` +226,2m snitt»:** urimelig
  uteligger (3,7 timer snitt) + misdannet linje-id (`1_5` med understrek = rå
  identifikator lekker gjennom), vist som topp-KPI uten fornuftsfilter.
  Undergraver tillit. Bør filtreres/saneres (sannsynligvis i
  `populate_line_names.py`/`aggregate_stats.py` eller med et
  min-observasjons/max-snitt-filter i leaderboard).
- **#4 Fortidsdato-søk gir misvisende tom-melding:** «Ingen reiseforslag funnet.
  Prøv andre stoppesteder eller juster filtrene» — egentlig fordi Entur ikke
  planlegger reiser bakover i tid. Bør si det.
- **#7 Overgangsanalyse-dialogens sentrering på mobil — UVERIFISERT:** målinger
  antydet at tittel/lukkeknapp lå delvis utenfor skjermen, men entré-animasjonen
  var frosset (panelet komposerer ikke frames), så inkonklusivt. Sjekk på ekte
  mobil.
- **#10 Kart-attribusjonsspråk:** /map bruker engelsk «OpenStreetMap
  contributors», rutekartet norsk «OpenStreetMap-bidragsytere». Triviell.
- **#11 Mørk modus er død kode:** `.dark`-variabler finnes, men ingenting setter
  klassen (ingen bryter, ingen `prefers-color-scheme`) → lys modus i praksis.

**Verifisert OK i auditen:** ingen horisontal sideoverflow på noen av 7 sidene
på mobil; /metode er korrekt og oppdatert; estimater er ærlig merket (~P50);
tom-resultat-melding og feilbanner finnes; datafriskhet vises; rutekartet virker.

## Endringslogg — 2026-07-24: Overgangsanalyse-fikser (henge-bug, feilmelding, ordlyd) + P95/std.avvik på avganger-siden

**🔴 Rotårsak funnet for "henge"-bugen fra i går**: Cloudflare R2 sin offentlige
`.r2.dev`-bucket svarer **429 Too Many Requests** ved høyt volum, og
`duckdb-wasm` sin httpfs-klient ser IKKE ut til å overføre 429-en videre som
en avvist promise — kallet blir stående uten å verken løse seg eller feile.
Reprodusert direkte: samme SQL kjørt i ren Python/DuckDB mot samme R2-URL
feilet raskt og tydelig med `HTTP 429`, mens `duckdb-wasm` i nettleseren hang
på akkurat den spørringen. Trigget i dag av uvanlig høyt automatisert
testvolum (mange sideinnlastninger på kort tid under denne økten) — men
samme sårbarhet kan i prinsippet ramme en vanlig bruker også ved nok samtidig
trafikk, så fiksen under er ment som generell beskyttelse, ikke bare en
engangsløsning. **Kjent begrensning**: tidsavbruddet slutter bare å VENTE på
løftet; det avbryter ikke selve nettverkskallet inni duckdb-wasm sin worker,
så belastningen på R2 reduseres ikke i seg selv — bare det at UI-et står fast
for alltid.

- **Tidsavbrudd på overgangs-gap-spørringer** (`client/src/lib/trip-shared.ts`
  `computeTransferGap`): 15 sek `withTimeout`-wrapper rundt DuckDB-kallet.
  `computeTransferGaps` fanger tidsavbrudd/feil PER overgang (ikke per
  reiseforslag) og setter `source: "none"` for akkurat den — resten av
  reiseforslagets overganger beregnes fortsatt, i stedet for at hele
  reiseforslaget mister sin `gapMap`-oppføring og blir stående på "beregner…"
  for alltid.
- **"Mangler forsinkelsesdata" viste feilaktig mens det egentlig lastet**:
  `TransferAnalysisDialog` sjekket bare om sannsynligheten var beregnet, ikke
  om sidenivå-prefetchen (`gapMap`) i det hele tatt hadde nådd dette
  reiseforslaget ennå. Ny `isPending`-prop (`!gapMap` på kallestedet) viser nå
  "Beregner overgangsdata …" med spinner mens man venter, og reserverer
  "Mangler forsinkelsesdata" til det faktisk er bekreftet tomt. Verifisert i
  nettleser: dialogen åpnet rett før prefetchen var ferdig viste riktig
  lastetekst, ikke feilmeldingen.
- **"Gap" oversatt til "Margin" + "Rakk?" omformulert** i «Vis data»-tabellen:
  kolonnen viser nå `margin = gap − gangtid` (samme størrelse som
  «Overgangsmargin»-filteret, så tallene er direkte sammenlignbare), og
  «Rakk?» er erstattet med et to-linjers kolonnehode «Innenfor / din margin?»
  som eksplisitt viser til margin-kolonnen ved siden av. Dialogens
  toppseksjon endret fra "Planlagt gap X min, hvorav Y min gange" til
  "Planlagt margin X min utover gange (Y min)".
- **«Reiseanalyse» → «Overgangsanalyse»**: knapp, dialogtittel og
  kommentarer i `trip-planner.tsx` samt én referanse i `methodology.tsx`
  omdøpt — navnet beskriver bedre at funksjonen gjelder ett enkelt bytte,
  ikke hele reisen.
- **P95 + standardavvik på avganger-siden** (`client/src/pages/departures.tsx`
  `JourneyDetail`): «hele reisen»-visningen har nå samme
  avkryssingsboks-mønster som reiseplanleggeren (P50/P80/P95/σ, alle på som
  standard). DuckDB-spørringen utvidet med `PERCENTILE_CONT(0.95)` og
  `STDDEV_SAMP` for både avgang og ankomst. Verifisert i nettleser (lokalt
  full-bygg, ingen R2-avhengighet): P95- og σ-kolonnene vises, og
  av-/påslåing av P95-boksen fjerner/viser kolonnen korrekt.

**Verifisert**: `tsc` og `npm run build` rene. Overgangsanalyse-dialogens
tittel, margin-ordlyd og lasteindikator bekreftet i nettleser mot R2-data
(Lagunen→Åsane). «Vis data»-tabellens faktiske tallinnhold (margin-kolonnen
med ekte rader) kunne IKKE reverifiseres i denne økten — R2 var fortsatt
429-rate-limitet ved commit-tidspunktet, mest sannsynlig fra denne øktens
egen høye testvolum. Koden er lest gjennom og typechecker; bør sjekkes
manuelt når R2 har roet seg (normalt innen kort tid uten videre automatisert
trafikk).

**ET-Client-Name → `emiliemoldestad-sentur`**: byttet fra `emiliemoldestad-bussprosjekt` i `functions/api/_entur.ts` (`DEFAULT_ET_CLIENT_NAME`) og de fire hardkodede stedene i `server/routes.ts` (trip/geocoder/departures/servicejourney-proxyene). Docs oppdatert (CLAUDE.md, README uendret, STATUS "gjeldende"-seksjoner). Den daterte 2026-04-12-endringen i historikken beholdt som den var.

**Reiseplanlegger (`client/src/pages/trip-planner.tsx` + nye filer)**:
- **Delt modul `client/src/lib/trip-shared.ts` (ny)**: flyttet trip-typene (`TripLeg`/`TripPattern`/`DuckDelayRow`), gap-SQL (`specificGapSql`/`fallbackGapSql`), `legStops()`, `probFromGaps()` og `minutesToHM()` hit så plan-graf-komponenten og reiseanalyse-dialogen kan gjenbruke dem. Gap-SQL-ene returnerer nå også `date`/`arr_min`/`dep_min` (per-dag-observasjoner, ikke bare rå gap), og primær+fallback UNION-es i **én DuckDB-rundtur** per overgang (`computeTransferGap`) — halverer antall spørringer mot forrige to-sekvensielle mønster.
- **Persentilvelger**: erstattet «Vis reiseanalyse»-knappen (som gjemte P95 bak en per-kort-toggle) med tre avkryssingsbokser (P50/P80/P95) over resultatlista — **alle på som standard**. Styrer hvilke estimatkolonner som vises per stopp på alle kort samtidig. Kollaps av lange stopplister er nå uavhengig av persentilvalget.
- **Reiseanalyse-popup** (`TransferAnalysisDialog`): den store inline-blokken per overgang er krympet til én kompakt rad (%-merke + gangtid + linjer + «Reiseanalyse»-knapp). Dialogen viser de tre sannsynlighetene (2 min / brukermargin / spurt), datakilde, og en **«Vis data»**-tabell med de siste inntil 10 faktiske forekomstene (dato, ankomst, avgang, gap, rakk?). For «specific»-kilde vises faktiske klokkeslett; for «fallback» vises «—» (tallene er fra sammenlignbare naboavganger, ikke akkurat dine avganger).
- **Plan-tre** (`TransferFallbacks` omskrevet): flat Plan B/C/D-liste erstattet med en rekursiv gren-visning (Plan A-rot → «↳ hvis du mister overgangen» → Plan B → «↳ hvis du også mister plan B» → Plan C …), med sannsynlighet på hver gren. Hver plan-node har «Vis graf» som åpner en **forsinkelse-langs-ruten-graf** (`client/src/components/plan-delay-chart.tsx`, ny) — P50/P80/P95 per stopp langs hele reisen med leggegrenser markert, en forbedret utgave av stopp-profilen i avgangsanalysen. Fallback-plan-statistikken tar nå med mellomstopp (ikke bare første/siste) så grafen får full profil.
- **Gap-prefetch for alle forslag**: overgangs-gapene beregnes nå på sidenivå for **alle** reiseforslag, sekvensielt i bakgrunnen, med utvidede kort prioritert først. Kollapsede kort får %-merket fylt inn topp-til-bunn etter hvert som beregningen fullfører (tidligere ventet hvert kort til det ble utvidet). Verifisert i nettleser: utvidelse av et kort som prefetchen alt har nådd viser resultater umiddelbart (ingen «beregner…»).
- **Klikkbart linjenummer → hele avgangen** (`client/src/components/service-journey-detail.tsx`, ny): klikk på linjenr./-navn i et legg åpner HELE avgangens stoppliste (ikke bare reisens delstrekning — f.eks. linje 760 viser alle 88 stopp fra Odda), med rutetid, sanntid og P50/P80/P95 per stopp (samme avkryssingsbokser). Reisens på-/avstigning markeres «(på)»/«(av)». Data (Entur `/api/servicejourney/:id` + DuckDB per-stopp-persentiler) prefetches i bakgrunnen for alle legg i et utvidet kort (`active={expanded}`), så visningen er umiddelbar ved klikk. Rendrer bare tabellen når åpnet.
- **Perrong tydeliggjort**: trip-spørringene (`functions/api/trip.ts` + `server/routes.ts`) henter nå `quay.publicCode`. Perrong vises som badge på på-/avstigningsstopp i leggvisningen og på hvert stopp i «hele avgangen»-visningen. `TripLeg`/`StopEntry`/`legStops()` i trip-shared.ts bærer `platform`.

### 🔴 Rotårsak: overgangs-statistikken har ALDRI brukt de faktiske avgangene

**Symptom**: «Ankomst»/«Avgang» i reiseanalysens «Vis data» sto alltid tomt, og kilden var alltid `fallback` (±60 min-pool av naboavganger) — aldri `specific`.

**Rotårsak**: `specificGapSql` matchet på hele `service_journey_id`. **Skyss' SJ-id er ikke stabil over dager.** Formatet er `SKY:ServiceJourney:{linje}-{datasettversjon}-{avgang}`, og MIDTERSTE ledd endres nesten daglig når ruteplanen republiseres:

```
2026-04-20  SKY:ServiceJourney:20-198135-19135528
2026-04-21  SKY:ServiceJourney:20-200353-19135528
2026-04-22  SKY:ServiceJourney:20-200567-19135528
```

Målt: samme 10:00-avgang på linje 20 hadde **23 ulike SJ-id-er over 35 dager**; 38,9 % av alle SJ-id-er finnes på kun én dato. Terskelen `SPECIFIC_MIN_DAYS = 5` ble derfor nesten aldri nådd, og koden falt stille tilbake til poolen. Dette har vært tilfelle så lenge funksjonen har eksistert — ikke en ny regresjon.

**Siste ledd er derimot stabilt**: `19135528` = hverdagsavgangen 10:00 (13 dager), `19141661` = lørdagsavgangen. Det bytter kun ved ekte ruteendring, som er ønsket — en omlagt avgang skal ikke slås sammen med sin gamle utgave.

**Fiks — tre matche-nivåer** (`computeTransferGap`, UNION-et i én DuckDB-rundtur):
| Nivå | Kilde | Match | Klokkeslett |
|---|---|---|---|
| 1 | `sj` | stabil avgangs-id (`stableSjId()`) + stopp + dagtype | faktisk målte |
| 2 | `aimed` | eksakt rutetid + linje + stopp + retning + dagtype | faktisk målte |
| 3 | `pool` | ±60 min naboavganger (som før) | vises ikke |

Nivå 1 og 2 krever ≥5 dager. Poolen er nå eksplisitt merket i UI med et gult varsel («Ikke dine avganger») både i dialogen og på den kompakte overgangsraden, så den aldri kan forveksles med faktiske observasjoner.

Predikatet bruker `ENDS_WITH(service_journey_id, '-<stabil>')` framfor `REGEXP_EXTRACT` (målt 204 ms mot 235 ms over 7 ukefiler, identisk resultat). Det kan ikke brukes til radgruppe-pruning — pruningen kommer fra `stop_ref`, som er sorteringsnøkkel i by-stop-familien, så disse spørringene MÅ kjøre mot den familien.

**Verifisert**: overgang 760→2080 gikk fra `fallback`/8 dager/tomme tider til `sj`/7 dager med ekte målte klokkeslett (17:20→17:27 mot gap 7,9 min), og sannsynligheten endret seg 88 % → 86 %.

**Verifisert**: `tsc` rent, `npm run build` OK, og manuell nettlesertest mot R2-data (Lagunen→Åsane, 6 forslag): badges fyller inn i bakgrunnen, reiseanalyse-dialog + «Vis data»-tabell + persentil-avkryssing + plan-tre-graf fungerer alle.

## Endringslogg — 2026-07-20: Loading-states, historiske avganger, Parquet-ytelse, og en kort produksjons-outage

**Kontekst**: fortsettelse av en tidligere økt som satt fast (ventet ubesvart på et spørsmålswidget). Startet med opprydding av gjenstående punkter, endte med et ytelsesdykk i Parquet/DuckDB og et rotårsaksfunn for en demo som hang seg opp hos en bruker — som i sin tur avdekket en reell, kortvarig outage forårsaket av denne økten selv (se "Deploy-hendelsen" nederst).

**Loading-states og avganger**:
- `client/src/pages/departures.tsx` + `journey-details.tsx`: fullførte en tidligere økts isLoading-gating (samme mønster som retningsvelgeren) — "laster"-melding i stedet for "ingen data" mens trege DuckDB-spørringer pågår.
- `client/src/pages/departures.tsx`: historisk avgangssøk (dato tilbake i tid) hentet før ingenting, siden Enturs sanntidstavle ikke har data så langt tilbake. Bygger nå en avgangsliste fra egne målte data (`journey_stop_daily` via DuckDB) for valgt dato — faktisk avgangstid, faktisk registrert forsinkelse for dagen, og P50/P80 som normalt. Henter quay-settet ved stoppet fra en live Entur-spørring (ikke fra `stop_coords`-cachen, som kan ha utdaterte StopPlace-IDer — se kjent avvik lenger ned).
- `client/src/lib/RegionContext.tsx`: default operatørfilter endret fra "Skyss" til "Alle operatører". Multi-select-velgeren (`region-selector.tsx`) var allerede på plass.
- `client/src/lib/RegionContext.tsx`: 7 operatørnavn rettet mot Enturs offisielle codespace-liste (Fram, Snelandia, Troms fylkestrafikk, Brakar/Buskerud — Viken er avviklet, Vy Group, Østfold kollektivtrafikk, Nordland fylkeskommune).
- `client/src/components/layout.tsx`: header-tekst i reise-bygget endret fra "reise" til "SenTur.no".
- `client/src/pages/dashboard.tsx`: "Snitt forsinkelse", "Andel i rute" og "Totale avganger" var bundet til `/api/summary` (alltid siste enkeltdag) uavhengig av Uke/Måned/90-dager-velgeren rett over — tallene sto stille ved periodebytte. Bruker nå et vektet snitt over samme `trend`-data som grafen henter for valgt periode.

**Parquet-ytelse — dobbeltsortert eksport (`by-line` / `by-stop`)**:
- Målt: en typisk linje- eller stopp-spørring måtte laste hele ukefiler (~9–12 MB, 23 HTTP-kall) fordi Parquets radgruppestatistikk (min/max) ikke var nyttig for `line_ref`/`stop_ref`-filtre — filene var bare sortert etter innsettingsrekkefølge (~dato). Testet fire alternativer (usortert, stop-sortert, line-sortert, z-order) med en range-loggende HTTP-server foran DuckDBs httpfs; z-order viste seg ubrukelig (ødelegger min/max-clustering på strengkolonner). Riktig sortert familie henter ~0.3 MB i 4–5 HTTP-kall — en ~25–40x reduksjon.
- `pipeline/export_parquet.py`: hver uke skrives nå som to filer med identiske rader, `ORDER BY line_ref/stop_ref`, radgruppestørrelse 122880 (finere pruning enn pyarrows default på ~1M).
- `pipeline/migrate_parquet_sort.py` (ny): engangsmigrering av gamle enkeltfil-uker — kjører mot eksisterende Parquet (ikke SQLite), siden de eldste ukenes kilderader for lengst er prunet fra `journey_stop_daily`. Krever ingen BigQuery-kvote.
- `pipeline/upload_to_r2.py`: `KEEP_WEEKS` teller nå uker, ikke enkeltfiler.
- `client/src/hooks/use-parquet-query.ts`: registrerer begge filfamilier, eksponerer `delays_by_line`/`delays_by_stop`-views. Ny `options`-parameter (`family`, `fromDate`, `toDate`) på `query()`/`standaloneDuckQuery()` lar spørringer begrense hvilke ukefiler som i det hele tatt registreres.
- Alle DuckDB-spørringer i `use-journey-queries.ts`, `stats-adapter.ts`, `departures.tsx`, `trip-planner.tsx`, `delay-percentiles.tsx` oppdatert til å velge riktig familie ut fra sitt primære `WHERE`-filter.

**Rotårsak: demo hang seg opp — manglende retry-beskyttelse**:
- Bruker rapporterte at reise-bygget hang seg opp under en demo. Reprodusert direkte på sentur.no (ikke bare lokalt): `useParquetQuery()`s fil-registreringseffekt satte `initDone.current = true` uansett utfall — ett eneste forbigående nettverksglipp (treg R2-kaldstart, wifi-hikk) låste `ready` på `false` resten av siden, uten retry-vei siden DuckDB-singletonen (`db`) aldri ble `null` igjen for å trigge effekten på nytt.
- Verre for stoppanalyse/linjeanalyse: disse går via `stats-adapter.ts` sine `apiStopStats`/`apiLineStats`, som kaller en egen funksjon (`standaloneDuckQuery`) uten hookens retry-logikk. React Query er satt opp med `retry:false` og `staleTime:Infinity` globalt (`queryClient.ts`) — én mislykket kjøring ble en **permanent cachet feiltilstand** for akkurat det stoppet/linjen, uten noen selvhelbredelse i det hele tatt.
- `client/src/hooks/use-duckdb.ts`: 20s timeout rundt hele DuckDB-init-kjeden (jsDelivr → worker → instantiate), nullstiller `initPromise`/`initError` uansett utfall slik at neste `warmupDuckDB()` faktisk prøver på nytt.
- `client/src/hooks/use-parquet-query.ts`: retry-logikken brakt ut til en delt `registerFilesWithRetry()`-hjelper (backoff 2s/5s/10s), brukt av **alle tre kodeveier**: hooken (reiseplanlegger, avganger), `standaloneDuckQuery` (stoppanalyse, linjeanalyse via adapteren), og `ensureParquetFilesRegistered`. Ny `retry()`-funksjon eksponert fra hooken for manuelt nytt forsøk.
- `client/src/pages/trip-planner.tsx`: "Prøv igjen"-knapp i DuckDB-statusbadgen når automatiske forsøk er brukt opp.
- Verifisert ved å simulere 2 og 4 påfølgende manifest-feil direkte i en levende fane, både lokalt og på selve sentur.no: appen selvhelbreder på ~7s uten brukerhandling, og "Prøv igjen" gjenoppretter umiddelbart selv etter vedvarende feil.

**Deploy-hendelsen (viktig driftslærdom)**:
- Bekreftet at `reise`-branchen har automatisk deploy til Cloudflare på push — ingen GitHub Actions-workflow i repoet (`gh api .../actions/workflows` gir 0 registrerte), sannsynligvis en Cloudflare Workers Builds/Pages-integrasjon som ikke rapporterer tilbake til GitHub sitt Deployments-API. Bekreftet empirisk: JS-bundlenavnet på sentur.no endret seg umiddelbart etter push.
- Dette betyr at kode og data (R2-innhold) **må synkroniseres i riktig rekkefølge** når filnavnformat endres. Denne økten traff akkurat dette: Parquet-sorteringsarbeidet ble pushet og auto-deployet FØR de nye `-by-line`/`-by-stop`-filene ble lastet opp til R2. Den nye frontend-koden hopper stille over filnavn den ikke kjenner igjen (`parseFileName()` returnerer `null`), så `registeredFiles` ble tom — **alle DuckDB-avhengige sider (reiseplanlegger, linjeanalyse, stoppanalyse) var helt nede** med feilen "Ingen parquet-filer tilgjengelig" i noen minutter, inntil R2 ble oppdatert (`python pipeline/upload_to_r2.py --prune` med `R2_ENV_FILE=r2.reise.env`).
- **Lærdom**: ved endringer som krever at frontend og R2-filformat henger sammen, last opp data til R2 FØR koden pushes/deployes — ikke etter. Motsatt rekkefølge (kode før data) gir et vindu med total nedetid for reise-siten siden auto-deploy er umiddelbar.

**Kjent avvik, ikke rettet — NSR StopPlace-ID mismatch**:
- Entur geocoder resolver "Bergen busstasjon" til `NSR:StopPlace:62356`, men `stats_stops_map.json` (generert fra `stop_coords`, populert via `populate_stops.py`/BigQuery) har fortsatt den samme fysiske plassen under en eldre ID, `NSR:StopPlace:30810`. NSR-IDer slås periodisk sammen/erstattes; cachen har ikke fanget opp endringen. Gir "Ingen data funnet for dette stoppestedet" i stoppanalysen for akkurat dette søket, selv om data faktisk finnes under den gamle IDen. `departures.tsx` sitt historiske avgangssøk unngår problemet ved å hente quay-settet fra en live Entur-spørring i stedet for `stop_coords`-cachen (se over) — samme løsning kunne vurderes for stoppanalyse ved en senere anledning. Krever trolig en `populate_stops.py --refresh` for å friske opp cachen permanent.

## Endringslogg — 2026-05-21: Fase 1 — blockers før offentlig promotering

**Mål**: gjøre nettsiden klar til å deles med bussselskaper og publikum. Tre Explore-agenter gikk gjennom hele kodebasen og identifiserte blockers — denne iterasjonen dekker dokumentasjon, data-freshness, backend-sikkerhet og pipeline-rapportering. Plan i `C:\Users\emili\.claude\plans\hi-i-have-recently-async-panda.md`.

**Dokumentasjon — ny `/metode`-side**:
- `client/src/pages/methodology.tsx` (ny): tre-nivå dokumentasjon — "Hva viser nettsiden?" (alle), "Hvordan beregnes tallene?" (lett teknisk: P50/P80/P95, dwell time, dagtype, empirisk overgang, punktlighet), "Detaljert metodikk" (datakjede, aggregeringsnivåer, kvalitetssikring, DuckDB-WASM), pluss en "Begrensninger"-seksjon for kjente svakheter. Ankerseksjoner: `#hva-vises`, `#persentiler`, `#dwell-time`, `#day-type`, `#overgang`, `#punktlighet`.
- `client/src/App.tsx`: ny `/metode`-rute.
- `client/src/components/layout.tsx`: ny "Metode"-lenke i navigasjonen.

**Info-ikoner som lenker til /metode**:
- `client/src/components/info-tip.tsx` (ny): delt `<InfoTip>` med valgfri `learnMoreHref` for "Les mer →"-lenke.
- `client/src/pages/dashboard.tsx`: info-ikoner på "Snitt forsinkelse" og "Andel i rute" → /metode-anker.
- `client/src/pages/journey-details.tsx`: info-ikon på stopprofile-toggle (forklarer Forsinkelse / Forsinkelsesendring / Stopptid) → `#dwell-time`.
- `client/src/pages/departures.tsx`: info-ikon på avgangsliste-headeren forklarer Sanntid-badge og P80-badge → `#persentiler`. P80-badge har nå title-attributt.
- `client/src/pages/worst-lists.tsx`: lokal `<InfoTip>` erstattet med delt komponent. Sentrale tooltips fikk `learnMoreHref`.
- `client/src/pages/trip-planner.tsx`: info-ikon ved overgangs-indikatoren → `#overgang`.

**Data-freshness-indikator**:
- `client/src/components/freshness-badge.tsx` (ny): viser "Sist oppdatert: DD. mmm" i sidebar; hvis data >2 dager gammelt vises oransje varsel "Data ikke oppdatert siden ...".
- `server/routes.ts`: nytt `GET /api/health` returnerer `{ status: "ok"|"stale"|"no_data"|"error", lastIngestDate, staleDays }`. Bruker `getLatestStopDate()` fra storage.

**Backend-sikkerhet og robusthet** (`server/routes.ts`):
- In-memory sliding-window rate limiter (per IP, X-Forwarded-For-aware): `/api/trip` (20/min), `/api/geocoder/autocomplete` (60/min), `/api/departures/:ref` (30/min). Returnerer 429 + `Retry-After`.
- Input-grenser: `text` på geocoder kuttes til 200 tegn, `q` på `/api/stops/search` til 100.
- Operator-whitelist: ny `VALID_OPERATORS` (Set av 19 kjente koder); `parseOperator()` og `parseOperators()` filtrerer mot dette (defense-in-depth selv om alle SQL-queries bruker parameterbinding).
- Sanitering av Entur-feilrespons: erstattet `detail: err.message` / `detail: text` med generiske norske meldinger. Originalfeil logges fortsatt server-side via `console.error`.

**Pipeline — per-operatør coverage-rapport** (`pipeline/ingest.py`):
- Ny `write_ingest_diagnostics()` skriver `data/diagnostics/YYYY-MM-DD-ingest.json` med rader-per-operatør, runtime og advarsler. Logger en synlig WARNING per operatør med 0 rader, slik at Railway-cron-loggen avslører silent partial failures.

**Polish**:
- `client/src/pages/not-found.tsx`: oversatt til norsk ("404 — Siden finnes ikke") + lenke tilbake til forsiden.
- `client/src/pages/trip-planner.tsx`: to `console.warn` gates bak `import.meta.env.DEV`.
- `.env.example`: lagt til R2-vars (`R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `R2_PUBLIC_URL`) og `VITE_PARQUET_BASE_URL` for frontend-konfig.

**Bevisst utelatt**:
- R2-cron-integrasjon (krever Railway-konfig + bekreftelse på hvor cron er definert).
- Loading skeletons på journey-details profile-chart (lav prio, kan gjøres i ny økt).
- Strukturelle skaleringstiltak (Railway volume, drop av mellomdata-tabeller) — håndteres i fase 2.

## Endringslogg — 2026-05-13: Frontend-tilpasninger for nye datakilder

- `client/src/lib/RegionContext.tsx`: utvidet med støtte for flere nye operatører og regioner.
- `client/src/lib/regionCoords.ts`: lagt til kartsentrum + zoom for nye regioner.
- `client/src/components/layout.tsx`: oppdatert nav og regionvelger for nye datakilder.
- `client/src/pages/delay-map.tsx`: mindre justeringer for multi-operator-visning.
- `client/src/pages/trip-planner.tsx`: videre forbedringer av overgangsanalyse og UI.
- `pipeline/ingest.py`: mindre justering.
- `pipeline/upload_to_r2.py`: refaktorert opplasting til Cloudflare R2.

## Endringslogg — 2026-05-08: Empirisk dag-for-dag overgangssannsynlighet i reiseplanleggeren

Erstatter pooled (stopp, linje) percentil-baserte estimater med per-dag historisk paring:

- **Primær**: matcher BÅDE arriving + departing `service_journey_id` eksakt pluss riktig `day_type`. Gir én observert "gap" per historisk dag der begge avgangene gikk.
- **Fallback**: pooler per `(line, stop, day_type)` når SJ-paret har under 5 observasjoner. Velger rad med aimed-tid nærmest planlagt tid (±60 min).
- Sannsynlighet er nå empirisk: andel historiske dager der faktisk avstand >= gangtid + margin.
- `client/src/lib/day-type.ts` (ny): klient-side `day_type`-beregning (matcher `pipeline/day_type.py`), inkl. hardkodet liste over norske helligdager 2024–2028.
- `client/src/pages/trip-planner.tsx`: UI viser "Snitt over X dager" + kilde. Fjernet utdaterte pooled-helpere (`transferProbabilityFromDist`, `transferProbability`, `transferChance`, `transferColor`).

## Endringslogg — 2026-05-07: Ny avgangsvisning (/avganger)

Ny side: sanntidsavganger fra et valgfritt stoppested, med historisk delay-overlay.

**Backend**:
- `server/routes.ts`: ny `GET /api/departures/:stopPlaceRef?minutes=90&limit=50`. Proxer Entur `stopPlace(id:){estimatedCalls}` GraphQL-query. Støtter både `NSR:StopPlace:` og `NSR:Quay:`-refs. 60s server-cache (LRU, max 200 entries).

**Frontend** (`client/src/pages/departures.tsx`, ny):
- Stopp-søk med 300ms debounce (gjenbruker `/api/stops/search`).
- Tidsvindu-velger (30/60/90/180 min, default 90 min).
- 4 stat-kort fra `/api/stop/:ref` (snitt, σ, % >2 min, totale avganger).
- Avgangsliste: planlagt tid, linjeikon + nummer + destinasjon, sanntid-badge (grønn/gul/rød), P80-badge fra DuckDB-WASM, klikkbar → `/journey`.
- Auto-refresh hvert 60. sekund.
- `client/src/App.tsx`: ny `/avganger`-rute. `client/src/components/layout.tsx`: ny nav-lenke.

## Endringslogg — 2026-05-06: Bugrensing — multi-operator-overgang + diverse opprydding

**Iterasjon A — kritiske funksjonsbugs**:
- `server/storage.ts` `getStopStats` / `getStopHourlyProfile` / `getStopDirections`: tar nå `operators: string[]` med dynamisk `IN (...)` i stedet for enkelt-`operator = "SKY"`. Stoppanalyse viser nå data ved "Alle regioner" og multi-region (ble før 404).
- `server/storage.ts` `getAllLines`: tar `operators[]` og bruker `operatorsLineFilter` for OR-prefix-LIKE. Linjepicker i journey-details + stop-analysis fungerer for "Alle" og kombinasjoner som SKY+RUT.
- `server/routes.ts` `/api/best-days`: tar nå `?dayType=` i symmetri med `/api/worst-days`. Ny `dayTypeDateFilter()` bruker SQLite strftime for `weekday/saturday/sunday/may17` (holiday krever day_type-kolonne på dailySummary, ikke støttet).
- `client/src/pages/dashboard.tsx`: URL-konstruksjon med `?` vs `&` (tidligere fix), DataQualityBanner får `operators[0]`.
- `client/src/pages/journey-details.tsx` + `stop-analysis.tsx`: bruker `operators[]` fra useRegion, sender `opStr` riktig formatert.

**Iterasjon B — robusthet**:
- `client/src/pages/worst-lists.tsx`: URL-konstruksjon refaktorert til `join()`-helper i stedet for `&`-prefix-streng — robust mot framtidige endepunkter.
- `pipeline/populate_stop_places.py`: `UPDATE` bruker nå `COALESCE(eksisterende, ny)` slik at NSR-data fra `populate_stops.py` ikke overskrives. NSR (BQ) er kanonisk; GTFS-fila fyller bare NULL-felter. Docstring + CLAUDE.md oppdatert.
- `server/routes.ts` trip cache-key: `?? null` på alle valgfrie felter i `filterFingerprint` slik at `undefined` ikke kolliderer med `null`.
- `pipeline/ingest.py:87`: stale `journey_stop_weekly`-kommentar oppdatert.

**Iterasjon C — opprydding**:
- `client/src/pages/trip-planner.tsx`: useEffect synkroniserer `sprintSpeedKmh` opp når `walkSpeedKmh` overstiger den. `transferProbabilityFromDist` returnerer nå 0.97 ved p50=p80=p95=0 (perfekt punktlighet) i stedet for 0.10.
- `client/src/pages/delay-map.tsx`: error overlay vises ved nettverksfeil mot `/api/stops/map`.
- `client/src/lib/utils.ts`: ny `RechartsTooltipProps<T>`-type. Fire navngitte tooltip-funksjoner (DailyTrendTooltip + HourlyTooltip på journey-details og stop-analysis) er typet i stedet for `any`.
- `server/routes.ts`: ny `parseIntQuery(raw, fallback)`-helper validerer `Number()`-resultat. Erstattet usikre `Number(req.query.X) || N` på fem steder (limit, hourMin/Max, windowDays, size).

**Bonus-fiks — linjer-per-stopp på plattform-løse stopp**:
- `client/src/hooks/use-journey-queries.ts` `useLinesAtStop` kalte `/api/stops/lookup?expand=stopplace`, men endepunktet støttet ikke `expand`-parameteren. Resultat: stopp med en `NSR:StopPlace`-ref men uten plattformbokstav (ikke terminaler) viste tom linjeliste.
- Ny `getStopsByRefsExpanded()` i `server/storage.ts`: splitter refs etter prefix og kjører to spørringer (`WHERE stop_ref IN (...)` for quays + `WHERE stop_place_ref IN (...)` for stop places). `/api/stops/lookup?expand=stopplace` aktiverer dette.

## Endringslogg — 2026-05-05: Multi-regionvelger + modus-filter + stop place-berikelse

**Regionvelger (multi-select)**:
- `client/src/lib/RegionContext.tsx`: endret fra enkelt `region: Region` til `regions: Region[]` + `operators: string[]`. Tom array = "Alle regioner". localStorage migreres automatisk fra gammelt streng-format.
- `client/src/components/layout.tsx`: `<Select>` erstattet med `<Popover>` + checkboxer. Knapp viser "Alle regioner", enkelt navn, eller "X +N" for flervalg. Alle 11 operatører tilgjengelige.

**Dashboard-fix (global stats bug)**:
- `client/src/pages/dashboard.tsx`: `queryKey` for `/api/summary` og `/api/summary/trend` mangler operator. Nå inkludert via `opParam`. Alle brukere ser korrekt regionfiltrert data.

**Kart-fix (viste kun Skyss)**:
- `client/src/pages/delay-map.tsx`: sender nå `operator=SKY,RUT,...` eller ingenting (alle) til `/api/stops/map`.

**Backend — multi-operator + modus**:
- `server/routes.ts`: ny `parseOperators()` (kommaseparert → `string[]`) og `parseMode()` helper. Alle summary-, kart- og leaderboard-endepunkter bruker dem.
- `server/storage.ts`: `getDailySummary/Range/Latest` bruker `inArray` + ny `aggregateSummaryRows()` (vektet avg på tvers av operatører). `getStopsForMap/Filtered`, `getLeaderboardLines/Stops/ByReliability/Period`, `getWorstDays`, `getBestDays` — alle støtter nå `operators: string[]` + `mode`-parameter.

**Topplister — modus-filter + språk**:
- `client/src/pages/worst-lists.tsx`: Tabs "Alle / Buss / Trikk / T-bane / Båt" for stopp- og linjeleaderboard. "Verste dager" → "Mest forsinkede dager", "Beste dager" → "Mest punktlige dager", tilsvarende for stopp.

**Favicon + domene**:
- `client/index.html`: fjernet alle `bussforsinkelser.no`-referanser og Replit OG-tags. Tittel: "Bussforsinkelser".
- `client/public/favicon.svg`: ny blå buss-favicon (SVG, laget fra scratch). Erstatter Replit-favicon.png.

**Stop place-berikelse (alle operatører)**:
- `pipeline/populate_stops.py`: BQ-spørringen henter nå også `q.publicCode AS platform_code`. Cache-format endret fra 6-tuple til 7-tuple med bakover-kompatibilitet. Alle operatørers quays får nå `platform_code` fra NSR direkte — uten å være avhengig av Skyss GTFS-fila.
- `populate_stop_places.py` kjøres fortsatt som valgfri Skyss-override, men er ikke lenger nødvendig for `stop_place_ref` eller `platform_code` hos andre operatører.
- Kjør: `del data\stop_coords.json && python pipeline/populate_stops.py --refresh` for å ta i bruk ny 7-kolonne-cache.

**Stoppsøk — Jernbanetorget-dedup**:
- `server/storage.ts` `searchStops()`: `GROUP BY` endret fra `COALESCE(stop_place_ref, stop_ref)` til `COALESCE(stop_place_name, stop_name)`. Store knutepunkter (f.eks. Jernbanetorget) med 7 distinkte `NSR:StopPlace`-IDer men samme navn kollapser nå til én søketreff. `MIN(stopRef)` velger én representativ stop-place ref.

## Endringslogg — 2026-05-03: DuckDB-WASM full migrering + R2 + stripped prod-DB

**Arkitektur**:
- `journey_stop_daily` fjernet fra prod-DB. Tabellen lever kun lokalt for Parquet-eksport og pipeline.
- 11 storage-funksjoner + server-endepunkter mot `journey_stop_daily` er fjernet fra server.
- Klienten kjører nå alle per-avgang-per-stopp queries direkte i DuckDB-WASM mot Parquet på R2.
- Ny arkitektur: Railway har kun aggregert DB (uten `journey_stop_daily`), R2 har Parquet-filer.

**Pipeline**:
- `pipeline/strip_for_prod.py` (ny): kopierer full DB, dropper `journey_stop_daily`, kjører VACUUM → liten Railway-DB.
- `pipeline/export_parquet.py`: bug-fiks — arrays-lista manglet `vehicle_mode` og `day_type` (kolonne 11 og 12), krasjet med "Schema and number of arrays unequal". Fikset.
- `pipeline/upload_to_r2.py` (ny): boto3-basert opplasting av Parquet-filer + `manifest.json` + `bussforsinkelser_prod.db` til Cloudflare R2. Skipper uendrede filer via ETag-sammenligning.

**Infrastruktur**:
- Cloudflare R2 bucket `bussforsinkelser-parquet` med public access og CORS for range requests.
- `scripts/download-db.mjs` (ny): Node.js startup-script som laster ned prod-DB fra R2 ved Railway-oppstart. Bruker `DB_DOWNLOAD_URL` + `DATABASE_PATH` env-variabler. Exits 0 hvis URL ikke satt.
- Railway start-kommando: `node scripts/download-db.mjs && npm start`
- Railway env-vars: `DB_DOWNLOAD_URL`, `DATABASE_PATH`, `VITE_PARQUET_BASE_URL`

**Klient**:
- `client/src/hooks/use-journey-queries.ts` (ny): 11 DuckDB-hooks som speiler de fjernede server-funksjonene. Stop-navn berikkes via `useStopLookup` → `/api/stops/lookup`.
- `client/src/pages/journey-details.tsx`: 7 React Query-kall byttet fra `/api/...` til DuckDB-hooks.
- `client/src/pages/stop-analysis.tsx`: `useLinesAtStop` + `useLineHourlyAtStop` erstatter server-kall.
- `client/src/pages/trip-planner.tsx`: `/api/trip/stats` POST erstattet med inline `duckQuery` i mutasjon. Wrapped i try/catch for graceful degradation (trip vises selv om DuckDB feiler).
- `server/routes.ts` + `server/storage.ts`: 11 endepunkter + funksjoner fjernet. Ny `GET /api/stops/lookup?refs=...` lagt til for stop-navn batch-oppslag.

**Topplister — stopp σ-kolonne**:
- `server/storage.ts` `getLeaderboardStops()`: `stddevDelayMin` lagt til i select (vektet snitt).
- `worst-lists.tsx`: `LeaderboardStop` type + σ-kolonne i både verste og beste stopp-tabell.

**Layout**:
- Entur-logo i sidebar: økt fra `h-4` til `h-10` (2.5x større).

**Brukeransvar for full oppsett**:
```powershell
python pipeline/export_parquet.py --all
python pipeline/upload_to_r2.py
python pipeline/strip_for_prod.py
# Sett DB_DOWNLOAD_URL, DATABASE_PATH, VITE_PARQUET_BASE_URL på Railway
# Start-kommando på Railway: node scripts/download-db.mjs && npm start
```

## Endringslogg — 2026-04-30: Multimodal + day_type-filter (backend)

**Pipeline + DB**:
- `pipeline/db_setup.py`: `vehicle_mode` lagt til på 7 tabeller (PK på `daily_summary`, `line_hourly_raw`, `line_hourly_profile`, `stop_hourly_raw`, `stop_hourly_profile`, `worst_days`; kolonne på `journey_stop_weekly`/`journey_stop_daily`/`leaderboard_lines`).
- `day_type` lagt til (i PK på `line_hourly_profile` + `stop_hourly_profile`; som kolonne på `journey_stop_daily`, `worst_days`, samt raw-tabellene som hjelpekolonne for profile-rebuild).
- Indekser `idx_jsd_day_type` + `idx_jsd_line_day_type` på `journey_stop_daily`.
- Ny modul `pipeline/day_type.py` — `compute_day_type(date) → 'weekday'|'saturday'|'sunday'|'holiday'|'may17'`. Bruker `holidays>=0.50` (lagt til i `requirements.txt`). Prioritetsrekkefølge: may17 > holiday > sunday > saturday > weekday.
- `pipeline/ingest.py` + `pipeline/backfill.py`: `INCLUDED_MODES = {bus, coach, tram, metro, rail, water}` brukt på tvers av alle upserts; bus-only-filtre fjernet; `compute_day_type` kalt én gang per ingest-dag og pushet ned til upsert-funksjonene.

**Backend**:
- `server/storage.ts`: `INCLUDED_MODES` + `INCLUDED_MODES_SQL` + `parseModes()` + `parseDayTypes()` hjelpere. 9 query-locations bruker nå `inArray(vehicleMode, INCLUDED_MODES)` / `vehicle_mode IN (...)`. Day_type-filter (`?dayType=weekday[,saturday]` eller `all`) på `getLineHourlyProfile`, `getStopHourlyProfile`, `getJourneyProfile` (faller tilbake til `journey_stop_daily` når filter er aktivt), `getWorstDays`.
- `server/routes.ts`: `?dayType=` parses på `/api/line/:lineref`, `/api/journey`, `/api/stop/:stopref`, `/api/worst-days`.

**Frontend**:
- `client/src/components/mode-icon.tsx` (ny) — `<ModeIcon mode>` + `MODES_WITH_DELAY_DATA = {bus, coach}`. Ennå ikke wired inn på sidene (krever at API-responser eksponerer `vehicleMode` — defererert).
- `trip-planner.tsx`: `MODES_WITH_DELAY_DATA` utvidet fra `["bus"]` til `["bus", "coach"]`.

**Brukeransvar**: `pip install -r pipeline/requirements.txt` + DB-recreate (slett `data/bussforsinkelser.db`, kjør `db_setup.py` + `populate_stops.py` + `populate_stop_places.py` + ingest siste 10 dager + `populate_line_names.py` + `export_parquet.py --all`).

## Endringslogg — 2026-04-30: Reisesjekk — tre overgangssannsynligheter

`client/src/pages/trip-planner.tsx`:
- Hver transit→[gange]→transit-overgang vises nå med tre separate sannsynligheter:
  - **Med 2 min margin** (gangtid + 2 min) — headline i kortlista
  - **Med brukervalgt margin** (ny slider «Overgangsmargin», 0–15 min, default 5)
  - **Spurt** — gangtid skalert med walkSpeed/sprintSpeed + 30 sek margin (ny slider «Spurt-tempo»; default = vanlig ganghastighet)
- Bug-fiks: tidligere logikk regnet ikke gangtid med i bufferet (foot-leg mellom transit ble hoppet over). Ny formel: `effektiv buffer = totalGap − walkTime − margin`, fed inn i `transferProbabilityFromDist`.
- Headline-prosenten i forslagslista bruker 2-min-scenariet. Ekspandert kort viser alle tre per overgang.

---

## 1. Funksjonsstatus

| Side / Komponent | Sti | Status | Notat |
|---|---|---|---|
| Dashboard | `/` | ✅ Live | Daglige nøkkeltall, trend, linje-leaderboard |
| Linjeanalyse | `/journey` | ✅ Live | Stat-kort, dagstrend, timesprofil, stopp-profil med 3 modi, reiseprofil, beste/verste avganger |
| Stoppanalyse | `/stops` | ✅ Live | Stop-stats, timesprofil, linjer ved stopp |
| Topplister | `/worst` | ✅ Live | Verste/beste dager + stopp + pålitelighet (linjer) |
| Forsinkelseskart | `/map` | ✅ Live | Geo-kart med filter |
| Reiseplanlegger | `/reise` | 🟡 Beta | Entur JP v3 + Geocoder + DuckDB-WASM. Adressesøk, multi-modal, filtre, empirisk delay overlay, overgangsanalyse, P80-badge, estimert tid, metodeboks |
| `journey_stop_daily` pipeline | — | ✅ Live | 1.2M rader. Tabell + ingest + 90d vindu. |
| Parquet-eksport | — | ✅ Live | `export_parquet.py` — 2 uker generert (1.2M rader). Krever `--all` for første gang. |
| DuckDB-WASM | klient | ✅ Live | P50/P80/P95 persentiler. Brukes i `<DelayPercentiles>` og trip planner (overgangsanalyse, estimert tid). |
| Entur Geocoder | server | ✅ Live | `/api/geocoder/autocomplete` — stoppesteder + adresser |

**Status-koder**: ✅ Live  ·  🟡 Delvis  ·  🐛 Bug  ·  📋 Planlagt  ·  ⚠️ Tekn.gjeld

---

## 2. API-katalog

### Sammendrag (`/api/summary*`)
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `GET /api/summary` | `getDailySummary` / `getLatestSummary` | dashboard | Siste dag eller `?date=` |
| `GET /api/summary/trend` | `getDailySummaryRange` | dashboard | 30-dagers trend |

### Linjer (`/api/lines*`, `/api/line/:ref*`)
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `GET /api/lines` | `getAllLines` | dashboard | Lines med data siste 30d |
| `GET /api/lines/all` | `getAllLines` | journey-details | Alle bus-linjer (operator-filter) |
| `GET /api/line/:ref` | `getLineStats` + `getLineHourlyProfile` | journey-details | Daily + hourly |
| `GET /api/line/:ref/journeys` | `getJourneysForLine` | journey-details | Velgbare avganger |
| `GET /api/line/:ref/stops` | `getWorstStopsForLine` | journey-details | Topp 5 verste stopp |
| `GET /api/line/:ref/worst-journeys` | `getWorstJourneysForLine` | journey-details | Top N verste enkeltavganger |
| `GET /api/line/:ref/best-journeys` | `getBestJourneysForLine` | journey-details | Top N beste enkeltavganger |
| `GET /api/line/:ref/route-variants` | `getRouteVariants` | journey-details | Linjer med >1 variant (linje 99 = 62) |
| `GET /api/line/:ref/stop-profile` | `getLineStopProfile` | journey-details | Stopp-for-stopp langs ruten |
| `GET /api/journey` | `getJourneyProfile` | journey-details | Reiseprofil for én avgang |

### Stopp (`/api/stop*`, `/api/stops*`)
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `GET /api/stop/:ref` | `getStopStats` + `getStopHourlyProfile` | stop-analysis | |
| `GET /api/stop/:ref/directions` | `getStopDirections` | stop-analysis | Tilgjengelige retninger |
| `GET /api/stop/:ref/lines` | `getLinesAtStop` | stop-analysis | Linjer som passerer |
| `GET /api/stop/:ref/lines/hourly` | `getLineHourlyAtStop` | stop-analysis | Heat-map data |
| `GET /api/stops/search` | `searchStops` | flere | Typeahead |
| `GET /api/stops/map` | `getStopsForMap` / `getStopsForMapFiltered` | delay-map | Geo + filter |
| `GET /api/stops/corridor-search` | `searchStopsForCorridor` | trip-planner | Returnerer StopPlace-gruppert, med `stopPlaceRef` |

### Topplister (`/api/leaderboard*`, `/api/worst-days`, `/api/best-days`)
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `GET /api/leaderboard/lines?type=worst\|best` | `getLeaderboardLines/Period` | worst-lists, dashboard | Sortert på snitt forsinkelse |
| `GET /api/leaderboard/lines?type=reliable\|unreliable` | `getLeaderboardLinesByReliability` | worst-lists | Sortert på stddev, min 500 avg. |
| `GET /api/leaderboard/stops?type=worst\|best` | `getLeaderboardStops` | worst-lists | |
| `GET /api/worst-days` | `getWorstDays` | worst-lists | |
| `GET /api/best-days` | `getBestDays` | worst-lists | |

### Reiseplanlegger (`/api/trip*`)
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `POST /api/trip` | — (Entur proxy) | trip-planner | Cachet 5 min, `ET-Client-Name: emiliemoldestad-sentur` |
| `POST /api/trip/stats` | `getTripStopStats` | trip-planner | Delay overlay per (stopRef, lineRef) fra `journey_stop_weekly` |

### Korridor & datakvalitet
| Endpoint | Storage-fn | Frontend | Notat |
|---|---|---|---|
| `POST /api/corridor` | `getCorridorComparison` | (planlagt /reise) | Multi-linje sammenligning |
| `GET /api/data-quality` | `getDataQuality` | data-quality-banner | Outliers, missing-time |

---

## 3. Datakilder

| Kilde | Type | Bruk | Oppdatering |
|---|---|---|---|
| `ent-data-sharing-ext-prd.realtime_siri_et.realtime_siri_et_last_recorded` | BigQuery | Sanntids ankomst/avgang fra Skyss SIRI ET | Daglig ingest |
| `netex/sky/` | NeTEx XML | Linjenavn (operatør=SKY) | Manuelt nedlastet, sjelden |
| `gtfs-legacy/sky/` | GTFS | Stopp-navn fallback | Sjelden |
| NSR via BQ | API | GPS-koordinater for stoppesteder | `populate_stops.py --refresh` |
| Entur Journey Planner v3 | GraphQL API | Reiseforslag for `/reise` | Sanntid, cachet 5 min server-side |

**Entur API-vilkår**: NLOD 2.0-lisens. `ET-Client-Name: emiliemoldestad-sentur`. ~30 req/min rate limit for trip-queries. Attribusjon lagt til i sidebar.

**Operatør-info**: `dataSource = "SKY"` filtrerer Skyss. Ghost-linjer (gamle Rutebanken-stopp) filtreres bort av `NSR:`-sjekken. `vehicleMode = NULL` betyr buss for Skyss (kun ferge er eksplisitt tagget).

---

## 4. Database-skjema (oversikt)

| Tabell | PK | Formål | Historikk |
|---|---|---|---|
| `daily_summary` | (date, operator) | Daglig oversikt for kort/trend | Ubegrenset |
| `line_daily` | (date, line_ref, direction_ref) | Per linje per dag per retning | Ubegrenset |
| `line_hourly_raw` | (date, line_ref, direction_ref, hour) | Time-bucket per dag | Ubegrenset |
| `line_hourly_profile` | (line_ref, direction_ref, hour) | 30-dagers rullende snitt | Roller |
| `stop_daily` | (date, stop_ref, operator) | Per stopp per dag | Ubegrenset |
| `stop_hourly_raw` | (date, stop_ref, hour, operator) | Time-bucket per dag | Ubegrenset |
| `stop_hourly_profile` | (stop_ref, hour, operator) | 30-dagers rullende snitt | Roller |
| `journey_stop_weekly` | (week_start, line_ref, direction_ref, service_journey_id, stop_ref) | Per avgang per stopp per uke | 13 uker |
| `journey_stop_daily` | (date, service_journey_id, stop_ref) | Rå per-avgang per-stopp per-dag | 90 dager |
| `leaderboard_lines` | (line_ref) | All-time linjerangering | Materialisert |
| `worst_days` | (date) | Topp 100 verste dager | Materialisert |
| `stop_coords` | (stop_ref) | GPS-koordinater | Manuelt refresh |
| `data_quality_log` | (id auto) | Outliers, missing-time | Per ingest |

Detaljert kolonnebeskrivelse: se `shared/schema.ts`.

---

## 5. Mappestruktur

```
client/src/
  pages/         dashboard, journey-details, stop-analysis, worst-lists, delay-map, trip-planner
  components/    layout (med NLOD-attribusjon), ui/, charts, data-quality-banner, delay-percentiles
  lib/           utils, date-utils
  hooks/         useRegion, useDuckDB, useParquetQuery

server/
  index.ts       Express bootstrap
  routes.ts      Alle API-endepunkter
  storage.ts     Alle DB-spørringer (Drizzle + raw sqlite)
  vite.ts        Dev-mode integrering

shared/
  schema.ts      Drizzle ORM-definisjoner

pipeline/        (Python)
  db_setup.py            Skjema-opprettelse
  ingest.py              Daglig BQ → SQLite
  populate_stops.py      NSR coords → stop_coords
  populate_stop_places.py
  populate_line_names.py NeTEx XML eller DB-derived
  backfill.py            Historisk ingest
  export_parquet.py      Ukentlig SQLite → Parquet (ZSTD)
  check_data.py          Sanity-sjekker

netex/sky/       NeTEx XML for Skyss
gtfs-legacy/sky/ Gammel GTFS (stopp-navn fallback)
data/
  bussforsinkelser.db    Hovedbase
  stop_coords.json       Cache for populate_stops.py
  diagnostics/           Logging-output
```

---

## 6. Audit 2026-04-21 — Omfattende gjennomgang

> Systematisk gjennomgang av alle sider + brukerønsker. Ingen kodeendringer gjort ennå.
> Brukerens liste: (1) Entur-logo, (2) tidsvindu/rush overalt, (3) toppliste-sortering + stddev, (4) stddev i flere sider, (5) scrollable y-akse bug, (6) avgangsanalyse visning, (7) labels, (7b) reiseplanlegger endestopp, (8) gangtid/overgang, (9) Plan B/avansert analyse.

### 6.1 Brukerens liste — funn per punkt

| # | Brukerpunkt | Funn | Kompleksitet | Avklaring trengs |
|---|---|---|---|---|
| 1 | Entur-logo "ikke riktig" | `layout.tsx:80` rendrer kun `<text>entur</text>` i systemfont — ikke offisiell logo. NLOD-attribusjon er korrekt. | Lav (last ned SVG fra brand.entur.no eller be bruker om fil) | Hvilken form vil du ha (SVG inline, PNG, fra CDN)? |
| 2 | Tidsvindu + rush på alle sider | `/map` har begge. `/journey` har nå tidsvindu (lagt inn i dag). `/stops` har tidsvindu (7/30/90/365) men *ingen rush-filter*. `/worst` har *ingen av delene*. Dashboard har kun periode-tabs (uke/mnd/år). | Middels | OK at vi bruker samme 4 alternativer (7/14/30/90 d) overalt? Dashboard har egne tabs i dag. |
| 2b | Rush-filter på `/stops` og `/worst` | Mulig: `stop_hourly_profile` og `line_hourly_profile` har per-time data. For `/worst` må vi aggregere `line_hourly_raw`/`stop_hourly_raw` i en ny storage-fn. | Middels–høy | Skal "Siste uke + rush" kombineres, eller enten/eller? |
| 3 | Toppliste — sortering på kanselleringer/punktlighet/stddev | `worst-lists.tsx`: Dager har sort delay/kanselleringer ✓. Stopp har delay/pct>2m. Pålitelighet (linjer) har *ingen sort-UI* (alltid etter stddev). `leaderboard_lines` har `pctOnTime`, `stddevDelayMin` — kan enkelt legges til. Kanselleringer pr linje: **finnes ikke i DB** (`line_daily` har ikke `num_cancellations`). | Middels. Kanselleringer pr linje krever ingest-endring. | Vil du ha kanselleringer pr linje? Det krever pipeline-endring + full DB-recreate. |
| 3b | Forbedre toppliste-siden | Savner: filtre (tidsvindu, region/operatør er allerede via sidebar, men ikke trådet til `/leaderboard/lines?type=reliable` — **bug**, linje mixes på tvers av operatør), delay distribution graf (nevnt i seksjon 6). Asymmetri: `getWorstDays()` bruker materialisert tabell, `getBestDays()` live daily_summary — kan gi ulik dekning. | — | — |
| 4 | Stddev i linje/stopp-analyse | Linjeanalyse har *"Pålitelighet (σ)"* kort ✓. Stoppanalyse mangler. `stop_daily` har `stddevDelayMin` allerede (schema.ts). | Lav | — |
| 5 | Scrollable y-akse "henger igjen" ved modus-bytte | **Bekreftet**: `journey-details.tsx:470-512`. `stopProfileDataMax` beregnes alltid fra `avgDelayMin`, men modi bruker ulike felter: `cumulative`→avgDelayMin (min), `derivative`→delayGain (min, kan være negativ), `dwell`→dwellTimeSec (sekunder!). Y-akse blir feil når man bytter. Ekstra: i dwell-modus er `setYMax={() => {}}` (no-op) — brukeren kan ikke dra. | Lav (beregn dataMax per modus) | — |
| 6 | Avgangsanalyse viser "enkelt avgang" selv om label sier snitt | **Usikker**. `getJourneyProfile` (storage.ts:485-529) velger én `bestJourney` (mest data) og aggregerer over ALLE uker for den SJID-en (`SUM(avg_delay * num_samples) / SUM(num_samples)`). Det ER snitt — men kun over én `service_journey_id`, ikke alle varianter med samme klokkeslett. Med stale DB (kun 2 uker) blir `num_samples` lavt → ser ut som én observasjon. | — | Har du et konkret eksempel (linje + klokkeslett) der du ser dette? Mulig det er a) stale data, b) forvirrende label "snitt av X avganger". |
| 7 | "Målinger totalt" uklart | **Bekreftet ambiguøst**: `journey-details.tsx:884` "X stopp · Y målinger totalt" — Y = SUM av `num_samples` over stoppene, dvs. stoppbesøk, ikke avganger. Også `ProfileTooltip` linje 139 "målinger" uklart. Begrepet "observasjoner av stoppbesøk" ville vært klarere. | Lav | Foretrekker du "stoppbesøk", "observasjoner", eller "avganger × stopp"? |
| 7b | Reiseplanlegger: endestopp mangler avgangstid | `trip-planner.tsx:673-686` har allerede fallback `pt.departure ?? pt.arrival`. Men hvis *både* `departure` og `arrival` mangler for et intermediate stop, eller hvis `passingTimes` ikke inkluderer endestoppet i det hele tatt, faller den tilbake til `leg.expectedEndTime`. Må bekreftes om dette faktisk fungerer for endestopp — skjema-introspection i Entur viste at endestopp ofte bare har `arrival`. | Lav–middels | Har du et konkret reise-eksempel? Da kan jeg sjekke passingTimes-svaret. |
| 8 | Gangtid/overgangstid-logikk | `transferAnalysis` (trip-planner.tsx:459-476): `bufferMin = totalAvailMin - walkMinutes`. Hardkodete terskler (0.50, 0.80, 0.97) interpolerer mot P50/P80/P95. **Ingen forklaring i UI**. Terskler er ikke konfigurerbare. `transferSlack` (Entur-input) påvirker *bare* ruteplanleggingen, ikke sannsynligheten. | Middels | Vil du vise selve utregningen (bufferMin, walkTime, P50/P80/P95) i UI, eller bare dokumentere den? |
| 9 | Plan B / rekursjon / avansert analyse | Ingen scaffolding finnes — kun nevnt i TODO. "Avanserte filtre" (linje 1095) viser transport-modi/gange/maks overganger, ikke råtall. | Høy | OK at vi starter med en "avansert-panel" som viser råtall før vi bygger Plan B-rekursjonen? |

### 6.2 Tilsvarende forbedringspunkter / bugs funnet under gjennomgangen

| Sted | Funn | Severity |
|---|---|---|
| `worst-lists.tsx:47` | `/api/leaderboard/lines?type=reliable` sender *ikke* `operator`-param → pålitelighet-topplisten mikser regioner på tvers av sidebar-valg. | 🐛 Bug |
| `storage.ts:1007-1025` | `getWorstDays` (materialisert) vs `getBestDays` (live fra daily_summary) — inkonsistens kan gi "beste dag" fra ufullstendig dekningsperiode. | ⚠️ Design-smell |
| `journey-details.tsx:1069-1070` | Dwell-modus: `setYMax={() => {}}` (no-op) → brukeren kan ikke justere y-aksen. | 🐛 Bug |
| `journey-details.tsx` (nytt) | Time-window bruker både `days=` (lineStats) og `weeks=ceil(days/7)` (journey_stop_weekly-endepunkter). Fungerer, men asymmetrisk API-flate. | ⚠️ API-smell |
| `stop-analysis.tsx:212` | Sender `direction=all` når "begge" er valgt, selv om serveren håndterer det. Ren støy i URL/cache-key. | ⚠️ Støy |
| `dashboard.tsx:60-62` | `/api/summary/trend` har hardkodet 7/30/365 via period-tabs, men leaderboard under bruker `period=`-param. Inkonsistent mental modell. | ⚠️ UX |
| `trip-planner.tsx` | Ingen "show raw data" / calculation breakdown-panel. P80-badge viser bare tallet, ikke hvor det kommer fra. | 📋 Manglende feature |
| **Databasefriskhet** | Inneholder nå 18 april - 6. mai med mange tilgjengelige operatører, samt 11. mai med enda flere tilgjengelige oppdateringer.


`ingest.py` selv er oppdatert — **ikke drift mellom schema.ts, db_setup.py, ingest.py**. Problemet er bare at pipeline ikke har kjørt. | 🛈 Operasjonelt |
| `routes.ts` (fiks gjort i dag) | Default `weeks=4` på alle journey_stop_weekly-endepunkter → tom respons når data >28 d gammel. Endret til default 13. | ✅ Fikset 2026-04-21 |
| **Schema-gap** | `line_daily` har *ikke* `num_cancellations` (bare `daily_summary` og `worst_days` har det). Kan ikke sortere linjer på kanselleringer uten pipeline-endring. | 🛈 Info |
| **Schema-gap** | `stop_daily` har `stddevDelayMin` allerede — UI bruker det bare ikke ennå. | 📋 Kvikk-fiks |

### 6.3 Scope/prioritering — forslag til rekkefølge

1. **Kvikk-fikser (lav risiko, høy verdi)**: Y-akse-bug (punkt 5), operator-param på reliability-leaderboard, dwell-modus no-op setter, sortering på reliability-toppliste (pct/stddev).
2. **Tidsvindu overalt**: `/stops`, `/worst`, og vurdere om dashboard skal ha samme 4-opsjon (eller beholde uke/mnd/år).
3. **Entur-logo**: Last ned offisiell SVG fra brand.entur.no.
4. **Stddev på stoppanalyse** (DB har feltet).
5. **Label-klargjøring** ("målinger" → "observasjoner av stoppbesøk" eller tilsvarende).
6. **Rush-filter på /stops og /worst** (krever ny storage-fn for `/worst`).
7. **Reiseplanlegger — endestopp-timing** (krever konkret reise-eksempel å feilsøke mot).
8. **Avansert analyse-panel i reiseplanlegger** (råtall + utregning).
9. **Kanselleringer per linje** (pipeline-endring + full DB-recreate).
10. **Plan B-rekursjon**.

---

## 7. Kjente svakheter / forbedringspunkter

### UX-uklarheter ("hva betyr egentlig dette tallet?")
| Sted | Problem | Fiks-status |
|---|---|---|
| Verste/beste enkeltavganger | "Målinger" var SUM over alle stopp = misforståelig | ✅ Fikset → `observedDepartures` (MAX per stopp) |
| Rutevariant-velger (dropdown) | Viser "X målinger" som er samme sumeringsproblem | ⚠️ Til audit |
| "Verste stopp på linje" | Aggregeres over alle retninger uten at det er tydelig | ⚠️ Til audit |
| Direction picker | To uavhengige velgere på linjeanalyse — uklart for bruker hva hver styrer | ⚠️ Til audit |

### Tekniske svakheter
| Sted | Problem | Prio |
|---|---|---|
| `getWorstJourneysForLine`/`getBestJourneysForLine` | 3 korrelerte subqueries per rad (departureTime, firstStopName, lastStopName) | Medium — vurdere window-funksjon eller én join |
| `stop-analysis.tsx` søk | Manglet debounce — fyrte request per tastetrykk | ✅ Fikset 2026-04-12 — 300ms debounce |
| `populate_stops.py --refresh` | Henter fra BQ uten cache-bruk hvis cache eksisterer | Lav — fungerer men ikke ideelt |
| `vehicleMode = NULL → "bus"` | Hardkodet fallback for Skyss; bryter om annen operatør har samme NULL-mønster | Dokumentert i CLAUDE.md |
| SQLite kan ikke ALTER PK | Hver PK-endring krever full DB-recreate | Strukturell, ikke fiksbar i SQLite |
| Statistikk-tidsvindu i trip planner | UI for tidsvindu-filter finnes, men DuckDB-query filtrerer ennå ikke på valgt vindu | Medium — SQL WHERE-clause trenger dato/ukedag-filter |
| Plan B for tapte bytter | Hvis overgang < 90%: nytt søk fra byttestopp 1 min etter tapt buss. P80 i reisevisning bør inkorporere sannsynlighet for å miste bytte. | Høy — se TODO |

### Planlagte endringer

#### Reiseplanlegger (stegvis)
1. ✅ **`journey_stop_daily`** — rå pipeline-tabell (SQLite 90d) — live, 1.2M rader
2. ✅ **Parquet-eksport** — ukentlig ZSTD Parquet (~300KB/uke SKY). Lokal serving (R2 ikke satt opp)
3. ✅ **DuckDB-WASM** — klient-side SQL over Parquet (~6MB WASM, jsDelivr CDN)
4. ✅ **/reise frontend** — Entur JP v3, Geocoder, filtre, multi-modal, delay overlay
5. ✅ **Persentiler** — P50/P80/P95 per (line, stop) via DuckDB. Tidsvindu-UI finnes, men SQL-filter ikke koblet ennå
6. ✅ **Transfer-sannsynlighet** — empirisk fra DuckDB P50/P80/P95 med interpolering + heuristisk fallback
7. 📋 **Historisk enkeltreise** — oppslag på spesifikk dato + avgang
8. 📋 **Scatter-plot** i stoppanalyse — tid på dag vs forsinkelse, farge = linje
9. 📋 **PWA** — offline-støtte via cached Parquet

#### Andre forbedringer
- **Delay distribution graph** på Topplister
- **Stopp-plattform-sammenslåing** (NSR:Quay → NSR:StopPlace) for leaderboard og søk

---

## 8. Endringslogg (hierarkisk per komponent)

> Format: `| Dato | Endring | Filer | Begrunnelse |`
> Hver endring i kode/skjema skal legges inn under riktig seksjon.

### Database

#### Skjema
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-22 | `num_cancellations` på `line_daily`, `total_cancellations` på `leaderboard_lines` (**krever DB-recreate**) | `db_setup.py`, `schema.ts`, `ingest.py` | Kanselleringer per linje for toppliste-sortering |
| 2026-04-04 | Lagt til `aimed_arrival_time`, `aimed_departure_time`, `avg_delay_arrival_min`, `avg_delay_departure_min`, `avg_dwell_time_sec` på `journey_stop_weekly` | `db_setup.py`, `schema.ts`, `ingest.py` | Muliggjør derivat-graf, stopptid, transfer-analyse |
| 2026-03-30 | `stddev_delay_min` på `line_daily`, `stop_daily`, `leaderboard_lines` | `db_setup.py`, `schema.ts` | Variance/pålitelighet |
| 2026-03-30 | `pct_realtime_coverage` på `line_daily` | `db_setup.py`, `ingest.py` | GPS-dekning per dag |

### Pipeline (`pipeline/`)

#### `ingest.py`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-12 | `upsert_journey_stop_daily()` lagt til — rå per-avgang-per-stopp-per-dag, 90d vindu | `ingest.py`, `db_setup.py`, `schema.ts` | Grunnlag for Parquet, persentiler, reiseplanlegger |
| 2026-04-04 | `compute_delays()` skiller ankomst- og avgangsforsinkelse, beregner dwell time | `ingest.py` | Forutsetning for nye DB-kolonner |

#### `populate_stops.py`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-12 | BQ-query henter nå `stop_place_ref` og `stop_place_name` direkte. Cache utvidet til 6 felter. | `populate_stops.py` | StopPlace-ref for alle quays (ikke bare GTFS-dekning). Reiseplanlegger trenger StopPlace. |

### Backend (`server/`)

#### `storage.ts`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-22 | `getWorstDays`/`getBestDays` støtter nå `fromDate`/`toDate` — bruker live aggregering fra `daily_summary` når tidsvindu er oppgitt (materialisert tabell ellers) | `storage.ts` | TimeWindowPicker på /worst |
| 2026-04-22 | `getLeaderboardStops` støtter `toDate` parameter | `storage.ts` | TimeWindowPicker på /worst |
| 2026-04-24 | `getJourneyProfile` SELECT utvidet med 4 nye kolonner: `avgDelayArrivalMin`, `avgDelayDepartureMin` (vektede snitt), `avgDwellTimeSec` (AVG), `stddevDelayMin` (SQLite population stddev via `SQRT(MAX(0, AVG(x²)-AVG(x)²))`) | `storage.ts` | Avgangsanalyse 3-modus + σ-bånd |
| 2026-04-22 | `getJourneyProfile` støtter `fromWeek` parameter (kapper til 13 uker) | `storage.ts` | TimeWindowPicker på /journey (avgangsanalyse) |
| 2026-04-12 | `getTripStopStats()` — delay-stats for array av (stopRef, lineRef) par | `storage.ts` | Delay overlay på reiseforslag |
| 2026-04-12 | `searchStopsForCorridor()` — filtrerer nå på `stop_place_ref IS NOT NULL`, grupperer per StopPlace | `storage.ts` | Unngå NSR:Quay i trip planner (Entur trenger StopPlace) |
| 2026-04-07 | `getWorstJourneysForLine` returnerer `observedDepartures` (MAX) i stedet for `totalSamples` (SUM). Dette matcher `numSamples` i reiseprofil og er det brukeren faktisk vil vite | `storage.ts`, `journey-details.tsx` | Bug — tallet stemte ikke med reiseprofilen |
| 2026-04-07 | `getBestJourneysForLine` lagt til (speilbilde av worst, ASC) | `storage.ts` | Topp 5 beste avganger på linjeanalyse |
| 2026-04-07 | `getLeaderboardLinesByReliability(type)` lagt til | `storage.ts` | Pålitelighet-toppliste |
| 2026-04-04 | `getRouteVariants` + `variant`-param til `getLineStopProfile` | `storage.ts` | Linjer med flere ruter (linje 99 = 62 varianter) |
| 2026-04-04 | `getJourneyProfile` velger nå én beste serviceJourneyId | `storage.ts` | Stoppene var feilsortert pga. mix av varianter |
| 2026-04-04 | `getCorridorComparison` + `searchStopsForCorridor` lagt til | `storage.ts` | Forberedelse for /reise |

#### `routes.ts`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-12 | `GET /api/parquet/manifest` + statisk Parquet-serving med Accept-Ranges | `routes.ts` | DuckDB-WASM HTTP range requests |
| 2026-04-12 | `GET /api/geocoder/autocomplete` — Entur Geocoder proxy (stopp + adresser) | `routes.ts` | Adressesøk i reiseplanlegger |
| 2026-04-12 | `POST /api/trip` — multi-modal, filtre, koordinat-støtte, cache inkl. filtre | `routes.ts` | Reisesjekk, NLOD-compliant |
| 2026-04-12 | `POST /api/trip/stats` — delay overlay for trip-stopp | `routes.ts` | Historisk forsinkelse per stopp på reisen |
| 2026-04-12 | `accessMode: foot` / `egressMode: foot` som default i modes-blokk | `routes.ts` | Koordinat-baserte søk feilet uten eksplisitt accessMode |
| 2026-04-12 | `ET-Client-Name` satt til `emiliemoldestad-bussprosjekt` | `routes.ts` | Entur API-krav |
| 2026-04-22 | `parseTimeWindow()` og `parseWeeksWindow()` helpers — alle endepunkter støtter `?days=N` og `?from=YYYY-MM-DD&to=YYYY-MM-DD` | `routes.ts` | Gjenbrukbar tidsvindu-parsing |
| 2026-04-21 | Default `weeks=13` (ikke 4) på `/api/line/:ref/journeys`, `/stops`, `/route-variants`, `/stop-profile` | `routes.ts` | `journey_stop_weekly` har kun 13-ukers vindu; 4 ga tom respons når data >28d gammel |
| 2026-04-07 | `/api/line/:ref/best-journeys` + `?limit=` på worst-journeys | `routes.ts` | Speilbilde av worst-journeys |
| 2026-04-07 | `/api/leaderboard/lines?type=reliable\|unreliable` | `routes.ts` | Pålitelighet-toppliste |
| 2026-04-04 | `/api/line/:ref/route-variants` | `routes.ts` | Variantvelger |
| 2026-04-04 | `POST /api/corridor`, `GET /api/stops/corridor-search` | `routes.ts` | Korridor-backend |

### Frontend (`client/src/pages/`)

#### `journey-details.tsx` (Linjeanalyse)
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-27 | Avgangsanalyse kumulativ-modus: båndet er nå korrekt definert. Ytre bånd kappes til snitt ± 2σ (filtrerer outlier-uker både opp og ned). Indre bånd er symmetrisk snitt ± 1σ (≈ 68 % hvis normalfordelt). Faktiske min/max-uker tegnes som stiplet faint linje slik at ekstrem-uker (snø, streik) fortsatt er synlige. Inline forklaring under grafen: hva snittet er (vektet mean, ikke median), hva symmetrisk-i-verdi vs symmetrisk-i-prosentil betyr, og at høyreskeive forsinkelser gir litt skjev dekning | `journey-details.tsx` | Brukerønske: filtrere outliers begge veier + tydelig forklare statistikken + vise faktiske ekstremer |
| 2026-04-27 | `niceAxisTicks()` i `scrollable-chart.tsx`: Y-akse-ticks på fast steg (1/2/5/10×10ⁿ), 0 alltid med når range krysser. Slipper ujevne ticks som "8, 6, 4, 3, 1, -1" | `scrollable-chart.tsx` | Y-aksen viste rare avstander når range delt i 5 og rundet |
| 2026-04-27 | `padding={{ left: 20, right: 10 }}` på alle 6 XAxis-blokker — første datapunkt var presset opp mot 55px Y-akse-overlay | `journey-details.tsx` | Første stopp "krasjet" inn i Y-aksen |
| 2026-04-27 | `<TimeWindowPicker>` på /map (var siste side uten den) | `delay-map.tsx` | Konsekvent filter-UI |
| 2026-04-24 | Avgangsanalyse: 3-modus toggle (Forsinkelse / Forsinkelsesendring / Stopptid) lik stopp-profil-systemet. Kumulativ-modus: ytre min/max-bånd (fillOpacity 0.12) + indre avg±σ-bånd (fillOpacity 0.28). `ProfileTooltip` viser σ-verdi. Per-modus Y-akse-states (`profileDerYMax/Min`, `profileDwellYMax`) med auto-reset ved modusbytte | `journey-details.tsx`, `storage.ts` | Brukerønske: dwell/derivert i avgangsanalyse + P80-lignende bånd |
| 2026-04-24 | `getWorstJourneysForLine`/`getBestJourneysForLine`: `HAVING observedDepartures >= 3` → `HAVING numStops >= 3`. Daterte SJIDs har alltid `num_samples = 1` → alle avganger ble filtrert bort | `storage.ts` | Bug: tabellene viste alltid "Ingen data" |
| 2026-04-24 | Info-ikon (`InfoTip`) i `worst-lists.tsx` flyttet til modul-nivå. Komponent definert inne i render-funksjonen → ny type per render → Radix Tooltip unmountet før hover fullførte | `worst-lists.tsx` | Bug: tooltip-hover virket ikke |
| 2026-04-24 | Verste/beste enkeltavganger vises nå alltid når retning er satt (ikke bare ved ikke-tom respons). Viser "Ingen data i valgt tidsvindu" ved tom, med hint om å prøve lengre vindu | `journey-details.tsx` | UX: seksjonen forsvant stille ved gammel data |
| 2026-04-24 | Avgangsanalyse-header viser sanntidsdekning: "X av Y avganger" i ravfarge når X < Y, med "Z% dekning"-hint. Full dekning = dempet grå | `journey-details.tsx` | Brukerønske: synliggjøre sanntidsdekning per avgang |
| 2026-04-24 | `getJourneyProfile` aggregerer nå over ALLE matching service_journey_ids for avgangstiden (ikke bare LIMIT 1). numSamples stemmer nå med "snitt av X avganger" i headeren | `storage.ts` | Bug: SIRI ET lager ny SJID per dag — LIMIT 1 viste kun én dags data |
| 2026-04-24 | Dobbel Y-akse fjernet: Recharts `<YAxis>` satt til `hide width={0}` i alle 4 ScrollableChart-grafer. Kun sticky SVG-overlay vises | `journey-details.tsx` | Visuell duplikat (overlay + Recharts-akse stod side om side) |
| 2026-04-24 | Negative verdier i avgangsanalyse og forsinkelsesendring-modus vises nå korrekt: `profileYMin`/`stopProfileDerYMin` state + `yMin` prop til ScrollableChart | `journey-details.tsx`, `scrollable-chart.tsx` | Tidlig ankomst (negativ forsinkelse) ble klippet ved y=0 |
| 2026-04-24 | `margin.left` økt fra 35 til 60px i alle ScrollableChart-grafer — første stopp var skjult under 55px-bred Y-akse-overlay | `journey-details.tsx` | Første datapunkt uklikkbart/usynlig |
| 2026-04-24 | `ProfileTooltip` viser "X stoppbesøk (av Y)" i ravfarge når dekning er lavere enn numVariants | `journey-details.tsx` | Forklarer diskrepans mellom header-tall og tooltip-tall |
| 2026-04-21 | Tidsvindu-velger (7/14/30/90d, default 30) — gjenbrukt fra `/map`. Trås som `days=` (lineStats) og `weeks=ceil(days/7)` (journey_stop_weekly-endepunkter) | `journey-details.tsx` | Brukerønske — samme filter-UI på flere sider |
| 2026-04-21 | Fallback i `directionLabels`: retninger uten first/last-stopnavn får generisk "Retning X"-label | `journey-details.tsx` | Defensiv — sikrer at retningsvelger og stop-profil-graf vises selv ved manglende navn |
| 2026-04-07 | Click handler i verste/beste enkeltavganger overfører `firstStopName/lastStopName` til selectedJourney | `journey-details.tsx` | Bug — reiseprofil-velger viste "? → ?" |
| 2026-04-07 | "Beste enkeltavganger"-tabell side-om-side med verste, top 5 av hver | `journey-details.tsx` | Brukerønske |
| 2026-04-07 | Pålitelighet (σ)-kort lagt til i stat-rad (5 kort) | `journey-details.tsx` | Synliggjøre stddev fra DB |
| 2026-04-04 | 3-modus toggle på stopp-profil: forsinkelse / endring / stopptid | `journey-details.tsx` | Bruke nye DB-kolonner |
| 2026-04-04 | Rutevariant-velger (dropdown) | `journey-details.tsx` | Linjer med flere ruter |
| 2026-04-04 | Verste enkeltavganger-tabell med "Rute"-kolonne | `journey-details.tsx` | Identifisere avgang |

#### `worst-lists.tsx` (Topplister)
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-22 | `TimeWindowPicker` lagt til — alle dags/stopp-topplister filtreres på tidsvindu | `worst-lists.tsx` | Brukerønske |
| 2026-04-22 | Info-ikoner (Lucide `Info` + shadcn Tooltip) på alle toppliste-titler og sort-kontroller | `worst-lists.tsx` | Forklarer sortering og kolonner |
| 2026-04-22 | `lineSort`-state: pålitelighet-topplisten kan sorteres på σ / punktlighet / kanselleringer | `worst-lists.tsx` | Brukerønske |
| 2026-04-22 | `operator`-param lagt til på `reliableLines`/`unreliableLines` query — fikset at pålitelighet-topplisten mikset regioner | `worst-lists.tsx` | Bug |
| 2026-04-22 | Kansellerings-kolonne ("Kans.") i pålitelighet-tabellene | `worst-lists.tsx` | Del av Fase 3 (krever DB-recreate) |
| 2026-04-07 | Vis linjenummer + lineName i pålitelighet-tabellene | `worst-lists.tsx` | Bug — bare destinasjon var vist, ikke linjenummer |
| 2026-04-07 | Pålitelighet-seksjon (Mest/minst pålitelig) | `worst-lists.tsx` | Bruke stddev fra DB |

#### `dashboard.tsx`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| _Ingen endringer i denne syklusen_ | | | |

#### `trip-planner.tsx` (Reiseplanlegger) — NY
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-24 | Endestopp viser nå oransje estimert ankomsttid: DuckDB-query endret fra `WHERE delay_departure_min IS NOT NULL` til `WHERE (delay_departure_min IS NOT NULL OR delay_arrival_min IS NOT NULL)`. Displaykoden bruker `p50_arr`/`p80_arr` for siste stopp | `trip-planner.tsx` | Siste stopp har aldri departure-data → null rader → ingen estimat |
| 2026-04-12 | Ny side: StopSearch (debounced), TripCard med expandable legs, delay badges, overgangsanalyse | `trip-planner.tsx`, `App.tsx`, `layout.tsx` | Statistisk reiseplanlegger |
| 2026-04-12 | Filtre: avgangstid, arriveBy, transportmodus-toggle, ganghastighet, maks overganger, overgangstid (inkl. negativ), rullestol | `trip-planner.tsx` | Entur-lignende filteropplevelse |
| 2026-04-12 | Multi-modal: bus, tram, rail, metro, water, coach. "ingen forsinkelsesdata"-badge for ikke-buss | `trip-planner.tsx` | Støtte for alle transportmidler |
| 2026-04-12 | Entur Geocoder-søk: stoppesteder + adresser, koordinat-baserte reiser | `trip-planner.tsx` | Adressesøk som entur.no |
| 2026-04-12 | Feilmeldinger fra Entur vises nå i UI (var stille `[]` før) | `trip-planner.tsx` | Feilsøking |
| 2026-04-13 | DuckDB-WASM koblet til: `useTripDelayDistribution()` henter P50/P80/P95 per (line, stop) | `trip-planner.tsx` | Empirisk data erstatter heuristikk |
| 2026-04-13 | Estimert avgangs-/ankomsttid (median-basert, oransje) per leg | `trip-planner.tsx` | Vise forventet reell tid |
| 2026-04-13 | Overgangs-sannsynlighet: empirisk fra DuckDB persentiler med interpolering | `trip-planner.tsx` | Pålitelig transfer-analyse |
| 2026-04-13 | P80-punktlighets-badge per buss-leg | `trip-planner.tsx` | Rask visuell pålitelighetsindikator |
| 2026-04-13 | Metodeboks: full transparens om beregningsmetoder (vises under reiseforslag + før søk) | `trip-planner.tsx` | Brukerønske om gjennomsiktighet |
| 2026-04-13 | Retningsbytte-knapp (swap fra/til) | `trip-planner.tsx` | UX-forbedring |
| 2026-04-13 | Filtre: flybuss-toggle, ganghastighet-slider (0-20 km/t), overgangstid-slack, statistikk-tidsvindu | `trip-planner.tsx` | Avanserte filtre |
| 2026-04-14 | DuckDB-init fikset: cross-origin Worker → Blob URL; relativ URL → absolut URL i registerFileURL | `use-duckdb.ts`, `use-parquet-query.ts` | Worker krasjet stille pga same-origin policy |
| 2026-04-14 | BigInt-feil fikset: DuckDB COUNT(*) returnerer BigInt → konvertert til Number i Arrow-parsing | `use-parquet-query.ts` | Krasj ved DuckDB-spørring |
| 2026-04-14 | "ingen forsinkelsesdata" → "mangler data for linje XX" med linjenummer | `trip-planner.tsx` | Tydeligere melding |
| 2026-04-14 | Overgangsanalyse for gange-i-mellom: walk-leg buffer trekkes fra, sannsynlighet vises for alle overgangstyper | `trip-planner.tsx` | Transfers med gange mellom hadde ingen sannsynlighet |
| 2026-04-14 | Overgang til transportmiddel uten data: antar foregående i rute, viser % med "antar foregående i rute" | `trip-planner.tsx` | Bybane/tog/etc. fikk ikke sannsynlighet |
| 2026-04-14 | Per-stopp tider: rutetid (grå) + P50 estimert (oransje) + P80 (rød) langs hele ruten | `trip-planner.tsx`, `routes.ts` | Brukerønske — synliggjøre forsinkelse per stopp |
| 2026-04-14 | Henter estimatedCalls (med aimedDepartureTime) fra Entur API for nøyaktige rutetider per stopp | `routes.ts` | Nødvendig for per-stopp timing |
| 2026-04-21 | H2-heading "Reisesjekk" → "Reiseplanlegger" | `trip-planner.tsx` | Riktig navn — siden er en reiseplanlegger, ikke en reisesjekk |

#### `stop-analysis.tsx`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-22 | `TimeWindowPicker` erstatter hardkodet periode-velger | `stop-analysis.tsx` | Konsistens med andre sider |
| 2026-04-22 | Plattform-prioritering: terminaler der alle quays har platformCode viser kun plattform-picker, retning skjules | `stop-analysis.tsx` | Lagunen/Åsane: plattform A/B/C er mer meningsfylt enn retning |
| 2026-04-22 | σ-stat-kort (vektet snitt av daglig stddev) | `stop-analysis.tsx` | Bruke `stddev_delay_min` fra `stop_daily` |
| 2026-04-21 | Knapp "Reisesjekk" → "Avgangsanalyse" (navigerer til `/journey`, ikke `/reise`) | `stop-analysis.tsx` | Riktig navn — knappen åpner linjeanalysen, ikke reiseplanleggeren |
| 2026-04-12 | 300ms debounce på stoppesøk (`debouncedQuery` state + useEffect) | `stop-analysis.tsx` | Fyrte request per tastetrykk |

#### `layout.tsx`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-21 | Nav-label for `/reise`: "Reisesjekk" → "Reiseplanlegger" | `layout.tsx` | Riktig navn |
| 2026-04-12 | NLOD 2.0-attribusjon + Entur-logo i sidebar. Nav-item for `/reise` | `layout.tsx` | Entur lisenskrav |

#### Nye komponenter og hooks
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| 2026-04-24 | `<TimeWindowPicker>` — gjenbrukbar tidsvindu-velger (5 presets + custom kalender-popover). Brukes på /journey, /stops, /worst, /map | `time-window-picker.tsx` | Konsekvent filter-UI på tvers av sider |
| 2026-04-24 | `ScrollableChart`: ny `yMin` prop (default 0) — støtter negative Y-verdier i overlay. Tick-generering og posisjonering oppdatert | `scrollable-chart.tsx` | Nødvendig for forsinkelsesendring-graf og tidlig-ankomst-visning |
| 2026-04-12 | `<DelayPercentiles>` — DuckDB-WASM P50/P80/P95 persentilkort | `delay-percentiles.tsx` | Klient-side persentiler uten server-roundtrip |
| 2026-04-12 | `useDuckDB()` — singleton DuckDB-WASM initialisering (EH bundle, jsDelivr CDN) | `use-duckdb.ts` | Delt instans for alle komponenter |
| 2026-04-12 | `useParquetQuery()` — manifest, fil-registrering, `query(sql)` funksjon | `use-parquet-query.ts` | Generisk SQL-grensesnitt mot Parquet-data |

#### `delay-map.tsx`
| Dato | Endring | Filer | Begrunnelse |
|---|---|---|---|
| _Ingen endringer i denne syklusen_ | | | |

---

## 9. Refresh-/recreate-prosedyre

### Full recreate (etter skjema-endring)
```powershell
# 1. Slett og opprett
del data\bussforsinkelser.db
python pipeline/db_setup.py

# 2. Stoppesteder (fra cache — ingen BQ-kall)
python pipeline/populate_stops.py
python pipeline/populate_stop_places.py          # GTFS → stop_place_ref/platform_code

# 3. Ingest historiske dager
foreach ($d in @("2026-03-07","2026-03-08",...)) {
    Write-Host "Ingesting $d..."; python pipeline/ingest.py $d
}

# 4. Linjenavn (etter ingest, trenger journey_stop_weekly for DB-deriverte navn)
python pipeline/populate_line_names.py --operator SKY --apply  # NeTEx-basert
python pipeline/populate_line_names.py --apply                 # DB-derivert for resten

# 5. Parquet-eksport (etter ingest, trenger journey_stop_daily)
python pipeline/export_parquet.py
```

### Daglig nightly-jobb
```powershell
python pipeline/ingest.py                        # gårsdagens dato (default)
python pipeline/export_parquet.py                # nye/ufullstendige uker
```

### Kun stopp-oppdatering (sjelden)
```powershell
python pipeline/populate_stops.py --refresh      # BQ → cache → DB
python pipeline/populate_stop_places.py          # GTFS → plattform-metadata
```

**Merk**: PK-endringer i `shared/schema.ts` krever full recreate (SQLite mangler `ALTER TABLE … MODIFY PK`).
**Merk**: `populate_line_names.py` MÅ kjøres etter ingest pga. avhengighet til `journey_stop_weekly`.
**Merk**: `populate_stop_places.py` MÅ kjøres etter `populate_stops.py` pga. avhengighet til `stop_coords`.


## §10 — Framtidige forbedringer (TODO)

Flagget 2026-04-22 under audit-implementering:

1. **Konfigurerbare terskler i trip-planner**: Overgangs-sannsynlighets-tersklene (P50/P80/P95-interpolering i `transferProbabilityFromDist()`) er hardkodet. Bør eksponeres som bruker-justerbar slider eller via feature-flag. Relevant fil: `client/src/pages/trip-planner.tsx`.

2. **Plan B-rekursjon**: Trip-planner bør ha "avansert analyse"-panel som viser rådata, og automatisk generere alternative reiseforslag (Plan B) når sannsynlighet for missed transfer overstiger terskel.

3. **Entur-logo i NLOD-attribusjon**: Bruker vil legge til Entur-logo i sidebar-attribusjonen når filen er klar. Plass er reservert i `client/src/components/layout.tsx`.

4. **Rush-tidsfilter**: Utsatt — bruker vurderer en bedre løsning enn ren timefilter (nattbuss vs rushtid-stat passer ikke samme verktøy). Relevant for /stops, /worst, /map.

5. **DB-recreate kreves** etter Fase 3-endringer i denne sesjonen (`num_cancellations`-kolonne i `line_daily` og `leaderboard_lines`). Frontend viser "—" til recreate er kjørt.
