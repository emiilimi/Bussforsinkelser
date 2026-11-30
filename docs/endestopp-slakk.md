# Slakk ved endestoppet — flybusser, ekspressbusser og lange ruter

Utredet 2026-11-30 for beslutning I (når et forslag uten data kan anbefales).
Skript: `pipeline/analysis/endestopp_slakk.py`.

## Antagelsene (Emilie, 30.11)

1. **Flybusser og ekspressbusser har lengre ruter og mer slakk**, så det skal
   mer til før de blir veldig forsinket. Vi vet ikke hvor ofte det holder.
2. **Uforholdsmessig mye tid mellom nest siste og siste stopp**: bussen er i
   rute til nest siste stopp og ~15 min tidlig til siste. Kjent (eller
   tidligere) for NW (Nor-Way) til Sogndal.

## Datagrunnlaget

- Ukefilene `2026-W45`–`W48` (by-line), **2.–29. november 2026, 28 dager**.
- Alle turer med `vehicle_mode` bus/coach der vi har forsinkelse ved siste stopp,
  minst 3 stopp og ulikt første/siste stopp (ringlinjer utelatt).
- **Utelatt**: tog og T-bane som feilaktig er merket «bus» i dataene
  (`VYG`, `GOA`, `SJN`, `FLT`, `RUT:Line:1–5`) og fly (`AVI`).
- Etter utelatelser: **~1,42 mill. turer på ~3 400 linjer**.
- «Flybuss» = endestoppet heter noe med lufthavn/flyplass/Torp (41 linjer under
  40 min, 30 på 40–90 min, 10 over 90 min; 23 linjer med minst 50 turer, se
  tabellen under).
- «Hentet inn på siste ledd» = forsinkelse ved avgang nest siste stopp minus
  forsinkelse ved ankomst siste stopp.

**Det vi IKKE har**: Vy Ekspress/Flybussen (`VYX`), Nor-Way (`NWY`) og Vy Buss
(`VYB`) sender ikke sanntid i SIRI ET og finnes ikke i dataene. **Påstanden om
NW til Sogndal kan derfor ikke sjekkes** — Sogndal-linjene vi har (Skyss 800,
801, 810, 820, 860, FB58) har ikke innlagt tid på siste ledd (median 1–3 min,
hentet inn ≤ 1,5 min). Ekspressbussene vi HAR er FlixBus (`FLI`) og
flybussekspressene til Oslo lufthavn (`NBU`).

## Resultater

### Etter rutens planlagte lengde

| Planlagt tid | Turer | Linjer | Median forsinkelse | P95 | Før rutetid | > 5 min | **> 12 min** | > max(12 min, 10 %) | Hentet inn ≥ 5 min på siste ledd |
|---|---|---|---|---|---|---|---|---|---|
| < 40 min | 941 349 | 3 076 | 1,6 | 10,4 | 26 % | 19 % | **3,7 %** | 3,7 % | 2 % |
| 40–60 | 351 989 | 1 543 | 2,4 | 13,4 | 23 % | 28 % | **6,3 %** | 6,3 % | 3 % |
| 60–90 | 103 925 | 678 | 2,5 | 16,1 | 26 % | 32 % | **9,8 %** | 9,8 % | 11 % |
| 90–150 | 16 528 | 185 | 2,1 | 14,4 | 31 % | 29 % | **7,3 %** | 7,0 % | 9 % |
| 150+ | 6 216 | 73 | 2,2 | 23,6 | 36 % | 35 % | **15,2 %** | 5,3 % | 17 % |

### Flybusser mot andre busser av samme lengde

| Planlagt tid | | Turer | Linjer | > 12 min | P95 | Siste ledd planlagt (median) | Hentet inn på siste ledd (median) |
|---|---|---|---|---|---|---|---|
| < 40 min | andre | 933 356 | 3 075 | 3,7 % | 10,4 | 2 min | 0,4 min |
| | **flybuss** | 7 993 | 41 | 5,3 % | 13,0 | 3 min | 1,6 min |
| 40–90 | andre | 450 276 | 1 644 | 7,1 % | 14,2 | 2 min | 0,5 min |
| | **flybuss** | 5 629 | 30 | 7,9 % | 15,8 | 5 min | 1,8 min |
| 90+ | andre | 21 939 | 205 | 9,5 % | 17,0 | 3 min | 0,8 min |
| | **flybuss** | 805 | 10 | 9,4 % | 15,6 | 5 min | −1,0 min |

FlixBus samlet: 984 turer, **54 % før rutetid, men 25 % mer enn 12 min for sent**.

## Tolkning

**Antagelse 1 — delvis.**
- Lange ruter kommer **oftere for tidlig** (36 % før rutetid over 150 min mot
  26 % under 40) og har slakk mot slutten.
- Men halen vokser **i minutter**: mer enn 12 min for sent skjer på 3,7 % av
  korte turer og 15 % over 150 min. FlixBus er tydeligst: oftest tidlig, men
  når den er sen, er den veldig sen.
- **Relativt til reisetiden** er lange ruter derimot stabile: mer enn 10 % av
  reisetiden for sent skjer bare på 5 % over 150 min.
- **Flybusser er ikke mer punktlige** enn andre busser av samme lengde
  (litt dårligere under 40 min) — selv om de har mer tid på siste ledd.
  Stor spredning mellom linjer: Ruter 440 til Gardermoen er > 12 min for sen
  på 25 % av turene, flybussekspressene (`NBU`) på ~4 %.

**Antagelse 2 — ja, men mest på lange ruter.**
- Flybusser har lengre planlagt siste ledd (3–5 min mot 2) og henter inn mer
  der (1,6–1,8 min mot 0,4–0,5 i median).
- Andelen turer som henter inn ≥ 5 min på siste ledd vokser med lengden:
  2 % (< 40 min) → 17 % (150+).
- Tydelige eksempler: buss for tog RE11 Tønsberg → Stokke (19 min planlagt,
  henter inn 19 min, 75 % mer enn 3 min tidlig), Møre 901 til Oppdal (henter
  inn 12 min), Bodø 12_8100 til lufthavnen (henter inn 10 min — men er
  likevel 5 min forsinket i median), FlixBus Mortavika → Stavanger (henter inn 7).
- NB: slakken ved endestoppet hjelper bare den som skal AV der. Går du av
  midt på ruta, har bussen ikke fått tatt den igjen ennå.

## Hva det betyr for regelen (lagt inn 30.11)

- **Gevinst-kravet (10 % av reisetiden senere)** er et spørsmål om hva man
  synes det er verdt — dataene sier ingenting imot.
- **Luft-kravet var for svakt på lange reiser**: fast 12 min gir 3,7 % > 12 min
  for sent på korte, men 15 % på ruter over 150 min. Endret til
  **max(12 min, 10 % av reisens typiske tid)** (`noDataMinSlackMin` i
  `lib/trip-model.ts`) — da er det ~5 % også på de lange. Dette endrer bare
  reiser over 120 min.
- Altså: 10 % holder, når det brukes på begge kravene.

## Videre: SIRI-VM («hvor er bussen»)

Vy og Nor-Way sine ekspressbusser har posisjonsdata (SIRI-VM), men ikke ET.
Et lite testprosjekt kunne samle VM for disse linjene en periode og regne
forsinkelse ved stoppene (prototype fra før: ~5 s median feil, se minnet
«Posisjoner → forsinkelse»). Det trengs fordi det ikke finnes VM-historikk i
BigQuery — det må samles live, og krever disk (venter på ekstra plass).
Da kan antagelse 1 og NW-Sogndal sjekkes direkte.

## Linjene det er målt på

Alle tall er for turer 2.–29.11.2026. «Endestopp» er siste stopp i turen slik
den ligger i dataene; en linje kan ha flere endestopp (retninger), og tabellen
viser ett av dem. Tid i minutter.

### Flybusser (endestopp på lufthavn/flyplass/Torp) (23 linjer)

| Linje | Navn (fra linjenavn-fila) | Endestopp i målingen | Turer | Planlagt tid (min) | Median forsinkelse | P95 | Før rutetid | > 12 min for sen | Siste ledd planlagt | Hentet inn på siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|
| `NOR:Line:12_8002` | Bodø lufthavn - Universitetet | Bodø lufthavn | 1826 | 32 | -0,4 | 4,7 | 58 % | 0,5 % | 4 | 2,7 |
| `NOR:Line:12_8001` | Bjørndalslia - Bodø lufthavn | Bodø lufthavn | 1819 | 31 | 1,2 | 8,3 | 30 % | 1,9 % | 3 | 1,7 |
| `RUT:Line:440` | Nordkisa skole - Oslo lufthavn (Heimvard) | Oslo lufthavn | 1448 | 39 | 4,8 | 21,4 | 3 % | 24,6 % | 3 | 1,2 |
| `MOR:Line:802` | Kristiansund lufthavn Kvernberget - Kristiansund trafikkterminal | Kristiansund lufthavn Kvernberget | 914 | 18 | 2,3 | 11,5 | 16 % | 4,4 % | 2 | 1,1 |
| `MOR:Line:801` | Kristiansund lufthavn Kvernberget - Kristiansund trafikkterminal | Kristiansund lufthavn Kvernberget | 811 | 19 | 2,3 | 12,1 | 19 % | 5,3 % | 4 | 1,4 |
| `KOL:Line:8_1012` | Prestaskjersveien - Sandnes bussterminal Ruten (Stavanger lufthavn) | Stavanger lufthavn | 773 | 43 | 3,2 | 16,6 | 27 % | 11,1 % | 3 | 1,7 |
| `VKT:Line:4` | Kysthospitalet - Sandefjord lufthavn Torp | Sandefjord lufthavn Torp | 752 | 93 | 1,0 | 11,3 | 23 % | 4,4 % | 5 | -1,5 |
| `NBU:Line:a7c15243-8873-4aee-a8b4-8d22e8ad31dc` | Oslo lufthavn - Radisson Blu Scandinavia (Oslo bussterminal) | Oslo lufthavn | 750 | 64 | -1,8 | 10,6 | 64 % | 4,1 % | 30 | 4,9 |
| `NBU:Line:cb7b555c-f96e-42d5-84bf-a5e08c0145c2` | Huseby skole - Oslo lufthavn (Smestad, Radiumhospitalet) | Oslo lufthavn | 710 | 63 | -0,3 | 10,5 | 53 % | 3,5 % | 29 | 4,0 |
| `RUT:Line:420` | Jessheim stasjon - Kopperud (Herstukrysset, Oslo lufthavn, Kløvberget) | Oslo lufthavn | 709 | 36 | 1,1 | 6,3 | 23 % | 1,7 % | 3 | 1,3 |
| `RUT:Line:400` | Oslo bussterminal - Oslo lufthavn (Åsenhagen, Veståsen skole) | Oslo lufthavn | 597 | 82 | 3,7 | 18,5 | 2 % | 9,7 % | 2 | 0,4 |
| `RUT:Line:425` | Kløfta stasjon - Oslo lufthavn (Frogner stasjon) | Oslo lufthavn | 527 | 20 | 0,6 | 3,9 | 35 % | 0,6 % | 3 | 1,3 |
| `NBU:Line:a7cafc59-feaf-4e61-9fa1-b7dce4ffe970` | Majorstuen - Oslo lufthavn | Oslo lufthavn | 518 | 72 | 0,1 | 10,3 | 49 % | 3,9 % | 25 | 4,5 |
| `RUT:Line:450` | Oslo lufthavn - Årnes stasjon (Aktivitetsvegen) | Oslo lufthavn | 498 | 49 | 3,7 | 12,7 | 8 % | 6,0 % | 8 | 1,9 |
| `FIN:Line:6042` | Alta lufthavn - Finnmarkshallen (Løkkeveien, Alta hurtigbåtterminal) | Alta lufthavn | 295 | 47 | -0,6 | 6,8 | 60 % | 0,3 % | 4 | 2,1 |
| `SKY:Line:23` | Storavatnet-Dolvik-Sandslimarka-Birkelandskrysset | Bergen lufthavn | 272 | 53 | 2,4 | 11,9 | 27 % | 4,8 % | 1 | 0,1 |
| `NOR:Line:12_8100` | Bodø lufthavn - Fauske stasjon (Bognes ferjekai, Lødingen ferjekai, Storjord, UNN Narvik, Oppeid, Sortland bussterminal) | Bodø lufthavn | 211 | 70 | 4,8 | 24,1 | 15 % | 19,0 % | 12 | 10,1 |
| `NOR:Line:12_8400` | Bodø lufthavn - Festvåg ferjekai | Bodø lufthavn | 104 | 42 | 4,6 | 14,9 | 4 % | 9,6 % | 2 | 0,1 |
| `ATB:Line:2_670` | Meråker sentrum - Trondheim lufthavn (Meråker videregånde skole, Stjørdal stasjon, Kopperå stasjon) | Trondheim lufthavn | 91 | 53 | 4,0 | 15,1 | 0 % | 13,2 % | 5 | -0,9 |
| `NOR:Line:12_8200` | Bodø lufthavn - Forøy ferjekai (Kulturhuset) | Bodø lufthavn | 79 | 199 | 5,1 | 16,7 | 11 % | 17,7 % | 8 | 6,2 |
| `INN:Line:495` | Dokka skysstasjon - Torpa barne- og ungdomsskole (Harstad, Harstadkrysset, Dokka sentrum, Lunde) | Torpa barne- og ungdomsskole | 63 | 37 | -0,3 | 12,4 | 56 % | 6,3 % | 3 | 1,5 |
| `NOR:Line:12_8300` | Bodø lufthavn - Moldjord (Tvervik kai, Marvold kryss, Bodø sentrum regionbuss, Straumøya, Misvær, Misvær skole, Aspåsen, Storjord, Vesterli bru) | Bodø lufthavn | 61 | 99 | 8,4 | 22,9 | 15 % | 36,1 % | 9 | 6,9 |
| `TRO:Line:1_200` | Harstad Byterminal - Tjeldsund Kro (Harstad/Narvik lufthavn) | Harstad/Narvik lufthavn | 58 | 45 | 5,4 | 10,7 | 12 % | 5,2 % | 8 | 2,0 |

### Lange ruter (median planlagt tid ≥ 90 min) (41 linjer)

| Linje | Navn (fra linjenavn-fila) | Endestopp i målingen | Turer | Planlagt tid (min) | Median forsinkelse | P95 | Før rutetid | > 12 min for sen | Siste ledd planlagt | Hentet inn på siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|
| `VKT:Line:1` | Bromsveien - Huvik | Tønsberg rutebilstasjon | 1772 | 124 | 2,3 | 19,3 | 28 % | 11,2 % | 2 | 0,8 |
| `VKT:Line:4` | Kysthospitalet - Sandefjord lufthavn Torp | Sandefjord vgs. | 1728 | 92 | 2,1 | 13,7 | 19 % | 6,9 % | 3 | 0,0 |
| `MOR:Line:100` | Kristiansund trafikkterminal - Skateflukaia | Sjukehuset NR Hjelset | 1039 | 225 | 3,0 | 17,2 | 36 % | 11,3 % | 2 | 0,3 |
| `TEL:Line:8181` | Seljord skysstasjon - Skien stasjon (Bø stasjon) | Seljord skysstasjon | 863 | 98 | 3,1 | 15,2 | 34 % | 12,2 % | 2 | 0,1 |
| `MOR:Line:101` | Skateflukaia - Volda rutebilstasjon (Moa trafikkterminal) | Volda rutebilstasjon | 709 | 115 | 4,4 | 15,4 | 8 % | 8,6 % | 1 | -0,5 |
| `MOR:Line:821` | Aure - Kristiansund trafikkterminal (Tømmervåg ferjekai) | Kristiansund trafikkterminal | 402 | 95 | 1,1 | 7,5 | 37 % | 0,7 % | 1 | 0,2 |
| `OST:Line:1_640` | Mysen stasjon - Sarpsborg bussterminal (Sykehuset Østfold Kalnes, Askim stasjon, Rakkestad stasjon, Folkenborgveien) | Mysen stasjon | 397 | 142 | 3,7 | 13,2 | 21 % | 7,6 % | 3 | 2,6 |
| `INN:Line:110` | Fagernes skysstasjon - Gjøvik skysstasjon (Dokka skysstasjon) | Fagernes skysstasjon | 397 | 103 | 2,6 | 10,4 | 26 % | 3,8 % | 2 | 0,7 |
| `TRO:Line:1_100` | Narvik bussterminal - Tromsø Prostneset (UNN, Setermoen) | UNN | 342 | 185 | 7,3 | 22,8 | 10 % | 24,9 % | 2 | -0,5 |
| `INN:Line:126` | Dokka skysstasjon - Oslo bussterminal (Brandbu skysstasjon, Gran stasjon) | Brandbu skysstasjon | 318 | 117 | 5,6 | 31,5 | 21 % | 29,9 % | 2 | 0,2 |
| `BRA:Line:4_6420` | Geilo stasjon - Kongsberg knutepunkt (Rødberg) | Flesberg | 293 | 115 | 0,4 | 10,1 | 45 % | 3,8 % | 4 | 2,0 |
| `FLI:Line:c9fe23e3-b373-426e-bed3-5d34f281e94f` | Kristiansand rutebilstasjon - Oslo bussterminal | Kristiansand rutebilstasjon | 268 | 255 | 9,4 | 52,7 | 29 % | 44,4 % | 12 | 2,2 |
| `FLI:Line:af6f4af6-4ca0-4030-bee2-6f1a5a5b601f` | Dybbølsbro fjernbussterminal - Oslo bussterminal (Göteborg Nils Ericsonterminalen) | Oslo bussterminal | 256 | 353 | 0,4 | 39,3 | 48 % | 27,0 % | 23 | 2,6 |
| `INN:Line:180` | Koppang stasjon - Tynset bussterminal | Tynset bussterminal | 251 | 98 | 0,7 | 10,2 | 45 % | 3,6 % | 2 | 0,5 |
| `FLI:Line:7dd17ff6-3457-4c43-b088-934b118f5a8a` | Bergen busstasjon - Stavanger bussterminal | Stavanger bussterminal | 243 | 285 | -5,6 | 11,0 | 85 % | 4,9 % | 35 | 5,4 |
| `INN:Line:142` | Bismo - Lillehammer skysstasjon (Sykehuset Lillehammer, Dønfoss rv. 15, Otta skysstasjon, Vinstra vegpark, Ringebu skysstasjon) | Ringebu skysstasjon | 243 | 110 | 2,4 | 10,1 | 26 % | 2,9 % | 2 | 0,0 |
| `OST:Line:1_9` | Oslo bussterminal - Ramstadkrysset | Ramstadkrysset | 240 | 95 | -2,1 | 12,2 | 59 % | 5,4 % | 9 | 8,3 |
| `MOR:Line:901` | Kristiansund trafikkterminal - Oppdal skysstasjon | Sunndalsøra | 232 | 195 | -2,3 | 10,9 | 65 % | 3,4 % | 10 | 5,4 |
| `MOR:Line:905` | Molde trafikkterminal - Trondheim S (Kristiansund trafikkterminal, Skei) | Trondheim S | 224 | 265 | -1,7 | 9,5 | 63 % | 3,1 % | 4 | 0,5 |
| `KOL:Line:8_2040` | Hauge i Dalane - Sandnes bussterminal Ruten | Sandnes bussterminal Ruten | 200 | 100 | 0,0 | 11,8 | 52 % | 4,5 % | 2 | -0,0 |
| `NOR:Line:12_3760` | Leknes sentrum - Narvik bussterminal (Å i Lofoten, Svolvær sentrum Lofotgata) | Svolvær sentrum Lofotgata | 198 | 100 | 7,9 | 37,6 | 16 % | 33,3 % | 3 | -0,0 |
| `NOR:Line:12_8200` | Bodø lufthavn - Forøy ferjekai (Kulturhuset) | Bodø lufthavn | 187 | 198 | 2,8 | 18,4 | 34 % | 16,6 % | 3 | 1,3 |
| `ATB:Line:2_420` | Sistranda skole - Trondheim S (Orkanger skysstasjon, Fillan busstasjon) | Orkanger skysstasjon | 184 | 116 | 2,1 | 15,7 | 29 % | 9,2 % | 5 | 1,5 |
| `FIN:Line:6150` | Pasvikveien - Vardø havn (Thon Senter Kirkenes) | Vardø havn | 180 | 260 | 7,9 | 32,1 | 11 % | 32,8 % | 1 | 0,3 |
| `SKY:Line:930` | Bergen-Norheimsund-Jondal-Odda-Røldal | Norheimsund terminal | 173 | 180 | 2,6 | 31,1 | 25 % | 13,9 % | 1 | 0,4 |
| `ATB:Line:2_440` | Røros skysstasjon - Trondheim S | Røros skysstasjon | 160 | 182 | 2,1 | 14,8 | 38 % | 9,4 % | 5 | 3,7 |
| `INN:Line:103` | Gjøvik skysstasjon - Meieriet undergang (Sand, Universitetet i Innlandet Storhove, Sykehuset Gjøvik Sverdrups gate, Hadeland videregående skole, Sykehuset Lillehammer, Brandbu skysstasjon, Jevnaker skole) | Universitetet i Innlandet Storhove | 159 | 128 | 5,1 | 16,1 | 15 % | 20,8 % | 3 | 0,9 |
| `TRO:Line:1_150` | Alta lufthavn - Tromsø Prostneset (Løkkeveien, Storslett terminal, UNN) | Tromsø Prostneset | 126 | 250 | 2,6 | 15,1 | 29 % | 7,9 % | 4 | 2,2 |
| `NOR:Line:12_8742` | Leknes sentrum - Å i Lofoten | Å i Lofoten | 121 | 100 | 8,2 | 20,1 | 23 % | 23,1 % | 3 | 0,0 |
| `FIN:Line:6110` | Løkkeveien - Nordkapp rådhus | Løkkeveien | 117 | 201 | 9,9 | 29,7 | 19 % | 45,3 % | 1 | -0,1 |
| `MOR:Line:681` | Skateflukaia - Åndalsnes stasjon | Skateflukaia | 116 | 124 | 7,1 | 19,1 | 16 % | 24,1 % | 1 | -0,4 |
| `SKY:Line:180` | Skateflukaia - Stryn rutebilstasjon | Skateflukaia | 96 | 202 | 2,8 | 7,3 | 14 % | 0,0 % | 1 | -0,6 |
| `FLI:Line:ce96d970-bcdf-435c-b7ba-5f9299ea8ea6` | Oslo bussterminal - Stockholm Cityterminalen | Oslo bussterminal | 90 | 440 | 5,4 | 40,1 | 33 % | 32,2 % | 80 | 2,7 |
| `FIN:Line:6100` | Hammerfest sykehus - Løkkeveien | Hammerfest sykehus | 84 | 147 | 7,1 | 18,0 | 8 % | 21,4 % | 1 | -0,3 |
| `FIN:Line:6140` | Hammerfest sykehus - Sámi klinihkka | Hammerfest sykehus | 84 | 235 | 7,6 | 23,9 | 5 % | 28,6 % | 3 | 0,6 |
| `AKT:Line:175` | Arendal bussterminal - Evje sentrum | Tingberget | 83 | 95 | 0,7 | 15,0 | 45 % | 7,2 % | 5 | 4,3 |
| `NOR:Line:12_8641` | Harstad Byterminal - Narvik bussterminal (Fagernes) | Framnes torg | 80 | 115 | 7,0 | 20,5 | 4 % | 13,8 % | 3 | 0,6 |
| `FIN:Line:6170` | Alta lufthavn - Kautokeino Cirkle K | Betongveien | 79 | 142 | 0,3 | 15,0 | 48 % | 8,9 % | 3 | 1,3 |
| `FLI:Line:0a73c829-ebbd-40e3-923e-393c512bf1e9` | Bergen busstasjon - Oslo bussterminal | Oslo bussterminal | 56 | 810 | -1,2 | 18,6 | 68 % | 8,9 % | 13 | 3,9 |
| `SKY:Line:110` | Førde rutebilstasjon - Stryn rutebilstasjon | Stryn rutebilstasjon | 55 | 145 | 3,9 | 9,3 | 18 % | 1,8 % | 1 | -0,4 |
| `NOR:Line:12_8640` | Narvik bussterminal - Svolvær sentrum Lofotgata | Svolvær sentrum Lofotgata | 54 | 245 | 11,3 | 36,7 | 0 % | 46,3 % | 2 | 1,0 |

### FlixBus (FLI) (7 linjer)

| Linje | Navn (fra linjenavn-fila) | Endestopp i målingen | Turer | Planlagt tid (min) | Median forsinkelse | P95 | Før rutetid | > 12 min for sen | Siste ledd planlagt | Hentet inn på siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|
| `FLI:Line:c9fe23e3-b373-426e-bed3-5d34f281e94f` | Kristiansand rutebilstasjon - Oslo bussterminal | Oslo bussterminal | 268 | 255 | 9,4 | 52,7 | 29 % | 44,4 % | 12 | 2,2 |
| `FLI:Line:af6f4af6-4ca0-4030-bee2-6f1a5a5b601f` | Dybbølsbro fjernbussterminal - Oslo bussterminal (Göteborg Nils Ericsonterminalen) | Göteborg Nils Ericsonterminalen | 256 | 353 | 0,4 | 39,3 | 48 % | 27,0 % | 23 | 2,6 |
| `FLI:Line:7dd17ff6-3457-4c43-b088-934b118f5a8a` | Bergen busstasjon - Stavanger bussterminal | Stavanger bussterminal | 243 | 285 | -5,6 | 11,0 | 85 % | 4,9 % | 35 | 5,4 |
| `FLI:Line:ce96d970-bcdf-435c-b7ba-5f9299ea8ea6` | Oslo bussterminal - Stockholm Cityterminalen | Oslo bussterminal | 90 | 440 | 5,4 | 40,1 | 33 % | 32,2 % | 80 | 2,7 |
| `FLI:Line:0a73c829-ebbd-40e3-923e-393c512bf1e9` | Bergen busstasjon - Oslo bussterminal | Bergen busstasjon | 56 | 810 | -1,2 | 18,6 | 68 % | 8,9 % | 13 | 3,9 |
| `FLI:Line:fc418218-12b0-437d-b333-7bd4d46d8422` | Hamburg ZOB - Oslo bussterminal | Oslo bussterminal | 39 | 895 | 0,0 | 19,0 | 72 % | 10,3 % | 23 | 0,0 |
| `FLI:Line:188f4609-2c23-48f8-9c85-020e36511116` | Oslo bussterminal - Prague ÚAN Florenc (Berlin ZOB) | Oslo bussterminal | 32 | 1240 | 0,0 | 30,5 | 88 % | 12,5 % | 190 | 8,5 |
