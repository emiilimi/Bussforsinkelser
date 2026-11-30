# Slakk ved endestoppet — flybusser, ekspressbusser og lange ruter

Utredet 2026-11-30 for beslutning I (når et forslag uten data kan anbefales).
Skript: `pipeline/analysis/endestopp_slakk.py` (turene) + Enturs linjeregister
(transportmiddel og undertype, hentet 30.11 med én `lines`-spørring mot
Journey Planner).

> **Rettet 30.11 (kveld)**: første versjon kalte alle busser som ender på en
> flyplass «flybuss» (f.eks. Skyss 23, Ruter 4xx) og tok med Oslo-trikken,
> Bybanen, T-banen og 41 båt-/fergelinjer, fordi de er merket «bus» i
> SIRI-dataene. Nå brukes **Enturs egen klassifisering** av hver linje.

## Antagelsene (Emilie, 30.11)

1. **Flybusser og ekspressbusser har lengre ruter og mer slakk**, så det skal
   mer til før de blir veldig forsinket. Vi vet ikke hvor ofte det holder.
2. **Uforholdsmessig mye tid mellom nest siste og siste stopp**: bussen er i
   rute til nest siste stopp og ~15 min tidlig til siste. Kjent (eller
   tidligere) for NW (Nor-Way) til Sogndal.

## Datagrunnlaget

- Ukefilene `2026-W45`–`W48`, **2.–29. november 2026 (28 dager)**.
- En tur er med når vi har forsinkelse ved siste stopp, den har minst 3 stopp,
  og første og siste stopp er ulike (ringlinjer utelatt).
- **Bare linjer Entur klassifiserer som buss (`bus`) eller langdistansebuss
  (`coach`).** Utelatt fordi Entur sier noe annet, selv om SIRI-dataene sier
  «bus»:

  | Entur sier | Linjer | Turer | Eksempler |
  |---|---|---|---|
  | trikk | 8 | 32 703 | Oslo-trikken 12, 13, 15, 17, 18, 19; Bybanen 1 og 2 (bare 21 turer — se Bybane-notatet i CLAUDE.md) |
  | T-bane | 5 | 24 526 | Ruter 1–5 |
  | tog | 26 | 6 076 | Vy RE11, R31, RE30 …, Go-Ahead, SJ Norge |
  | båt/ferge | 41 | 1 567 | Kolumbus 800, Ruter B1, Agder 91/194/195, Telemark 710–712, Tromsø- og Nordland-hurtigbåter og ferjer |
  | ukjent (ikke i registeret nå) | 19 | 5 221 | Ruter 3002/3003, 4071–4074 (trolig buss for bane), Innlandet 4995 |

- Igjen: **1 380 589 turer på 3 300 linjer**.
- Typene under er Enturs `transportSubmode`:
  - **flybuss** = `airportLinkBus`
  - **ekspressbuss** = `expressBus`
  - **langdistanse** = `nationalCoach` / `internationalCoach`
  - **vanlig buss** = alt annet (`localBus`, `regionalBus`, `schoolBus`, `nightBus` …)
- «Hentet inn på siste ledd» = forsinkelse ved avgang fra nest siste stopp
  minus forsinkelse ved ankomst til siste stopp.

**Det vi IKKE har**: av Entur sine 28 flybusslinjer har vi sanntid for bare 5
(FB1, FB3, FB5 Flybussen Connect; FB58, FB59 Skyss). Flybussen Bergen (FB50),
Stavanger (FB40), Værnes (FB73), Tromsø, Ålesund, Torp m.fl. mangler. Av
langdistansebussene har vi bare FlixBus (6 linjer) — ingen Nor-Way (NW) eller
Vy-bussene (VY…). **NW til Sogndal kan derfor ikke sjekkes**; Skyss-linjene som
ender i Sogndal (800, 801, 810, 820, 860, FB58) har ikke innlagt tid på siste
ledd (hentet inn ≤ 1,5 min i median). Ekspressbussene vi har, er 19 Ruter
E-linjer og 10 Snelandia-ruter i Finnmark.

## Resultater

### Vanlige busser etter planlagt lengde

| Planlagt tid | Turer | Linjer | Median forsinkelse | P95 | Før rutetid | > 5 min | **> 12 min** | > max(12 min, 10 %) | Hentet inn ≥ 5 min på siste ledd |
|---|---|---|---|---|---|---|---|---|---|
| under 40 min | 904 025 | 3 014 | 1,5 | 10,2 | 27 % | 18 % | **3,6 %** | 3,6 % | 2 % |
| 40–60 | 337 599 | 1 514 | 2,4 | 13,4 | 23 % | 28 % | **6,3 %** | 6,3 % | 3 % |
| 60–90 | 100 127 | 658 | 2,6 | 15,9 | 25 % | 32 % | **9,7 %** | 9,7 % | 10 % |
| 90–150 | 16 360 | 171 | 2,0 | 14,2 | 31 % | 29 % | **7,2 %** | 6,9 % | 9 % |
| 150+ | 4 672 | 55 | 2,3 | 18,5 | 33 % | 33 % | **11,8 %** | 3,9 % | 14 % |

### Flybuss, ekspressbuss og langdistanse mot vanlige busser av samme lengde

| Planlagt tid | Type | Turer | Linjer | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt (median) | Hentet inn på siste ledd (median) |
|---|---|---|---|---|---|---|---|---|---|
| under 40 min | vanlig buss | 904025 | 3014 | 1,5 | 10,2 | 27 % | 3,6 % | 2 min | 0,4 min |
| under 40 min | **flybuss** | 456 | 5 | 3,3 | 28,0 | 24 % | 18,0 % | 1 min | 0,2 min |
| under 40 min | **ekspressbuss** | 7072 | 19 | 4,5 | 22,5 | 6 % | 16,5 % | 2 min | 0,1 min |
| 40–90 | vanlig buss | 437726 | 1607 | 2,4 | 14,1 | 24 % | 7,1 % | 2 min | 0,5 min |
| 40–90 | **flybuss** | 3892 | 4 | -0,0 | 15,2 | 51 % | 8,2 % | 25 min | 2,8 min |
| 40–90 | **ekspressbuss** | 4817 | 15 | 3,1 | 18,4 | 27 % | 12,5 % | 2 min | 0,3 min |
| 90+ | vanlig buss | 21032 | 178 | 2,1 | 15,1 | 31 % | 8,2 % | 3 min | 0,8 min |
| 90+ | **ekspressbuss** | 624 | 7 | 5,9 | 26,2 | 19 % | 26,3 % | 2 min | 0,3 min |
| 90+ | **langdistanse** | 945 | 6 | 0,0 | 40,1 | 53 % | 25,2 % | 15 min | 3,2 min |

Samme tall som andel av reisen («mer enn 12 min eller 10 % av reisetiden for
sent», det luftkravet i appen bruker), alle lengder samlet:

| Type | Turer | P90 forsinkelse | > max(12 min, 10 %) | > max(15 min, 15 %) |
|---|---|---|---|---|
| vanlig buss | 1 362 783 | 8,4 min | **4,7 %** | 2,8 % |
| flybuss | 4 348 | 11,3 min | **9,2 %** | 6,1 % |
| ekspressbuss | 12 513 | 15,4 min | **14,8 %** | 9,7 % |
| langdistanse (FlixBus) | 945 | 29,1 min | **8,8 %** | 4,2 % |

Ekspressbuss uten Ruter (Snelandia): 9,2 %. Ruter E-linjer: 15 % i rushet,
20 % utenom (få turer utenom rush).

## Tolkning

**Antagelse 1 — ikke støttet i absolutte minutter, delvis relativt.**
- Flybusser, ekspressbusser og langdistansebusser er **oftere veldig forsinket**
  enn vanlige busser av samme lengde, ikke sjeldnere: mer enn 12 min for sent
  på 16–18 % av de korte fly-/ekspressturene mot 3,6 % for vanlige busser.
- Men **lange flybuss- og langdistanseturer kommer oftere for tidlig**
  (51–53 % før rutetid mot 24–31 %) — de har slakk, men den redder ikke de
  dårlige dagene. Halen er det som teller for «rekker jeg det».
- Regnet **relativt til reisetiden** er langdistansebussene ok (8,8 % over
  max(12 min, 10 %), 2 % over max(12 min, 20 %)).
- Ruter-ekspressene trekker opp: de kjører i rushtrafikk inn mot Oslo.
  Snelandia-ekspressene alene ligger på flybuss-nivå (9 %).
- Forbehold: bare 5 flybuss- og 6 langdistanselinjer; de som faktisk
  mangler data (Flybussen Bergen/Stavanger/Værnes, NW, Vy) kan oppføre seg
  annerledes.

**Antagelse 2 — ja, for noen linjer; vokser med rutens lengde.**
- Andelen turer som henter inn ≥ 5 min på siste ledd: 2 % (< 40 min) → 14 %
  (150+) for vanlige busser.
- Langdistanse henter inn 3,2 min i median på siste ledd (15 min planlagt);
  lange flybussturer 2,8 min. Flybussen Connect sitt siste ledd er 14–30 min
  planlagt, men det er motorveien til Gardermoen, ikke nødvendigvis slakk.
- Tydeligst: se tabellen «Siste ledd: mest innlagt tid» nederst.
- NB: slakken ved endestoppet hjelper bare den som skal AV der.

## Hva det betyr for regelen (endret 30.11 kveld)

Første versjon brukte max(12 min, 10 %) for begge nivåene. Emilie: for strengt
på en vanlig dag, der fire av fem er nok og den reisende vet at lange reiser
kan bli mer forsinket. Nå følger luftkravet samme mål som resten av
anbefalingen (`NO_DATA_SLACK` i `lib/trip-model.ts`):

| Nivå | Mål | Luftkrav | Vanlig buss | Flybuss | Ekspressbuss | Langdistanse |
|---|---|---|---|---|---|---|
| Vanlig dag | fire av fem | max(10 min, 5 %) | 7,0 % for sen | 12,3 % | 20,0 % | 19,5 % |
| Viktig avtale | nesten alltid | max(20 min, 15 %) | 1,4 % | 3,6 % | 5,6 % | 4,2 % |

(Andel turer mer enn kravet for sent ved endestoppet.) Reiselaboratoriet
(reiser med frist) peker samme vei: forslag med 8–12 min luft holdt ~0,83 av
dagene, med 20–30 min 0,97.

Mulig videre: hente `transportSubmode` i reisesøket og kreve litt mer for
flybuss/ekspress — men tallene over er allerede innenfor målene, så det er
ikke gjort.

## Videre: SIRI-VM («hvor er bussen»)

Vy, Nor-Way og flere flybusser har posisjonsdata (SIRI-VM), men ikke ET. Et
lite testprosjekt kunne samle VM for disse linjene en periode og regne
forsinkelse ved stoppene (prototype fra før: ~5 s median feil). Det finnes
ingen VM-historikk i BigQuery — det må samles live, og krever disk (venter på
ekstra plass). Da kan antagelse 1 og NW-Sogndal sjekkes direkte.

## Linjene det er målt på

Alle tall er for turer 2.–29.11.2026. Tid i minutter. Navn og undertype fra
Enturs linjeregister.
### Flybusser (Entur: airportLinkBus) (5 linjer)

| Linje | Kode | Navn (Entur) | Operatør | Entur-undertype | Turer | Planlagt tid | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt | Hentet inn siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `NBU:Line:a7c15243-8873-4aee-a8b4-8d22e8ad31dc` | FB5 | Oslo sentrum via Helsfyr-Hasle-Bislett | Flybussen Connect | airportLinkBus | 1489 | 64 | -1,1 | 14,3 | 58 % | 7,9 % | 30 | 4,0 |
| `NBU:Line:cb7b555c-f96e-42d5-84bf-a5e08c0145c2` | FB3 | Radiumhospitalet via Økern-Storo-Tåsen | Flybussen Connect | airportLinkBus | 1381 | 63 | 0,6 | 19,5 | 46 % | 11,2 % | 29 | 1,1 |
| `NBU:Line:a7cafc59-feaf-4e61-9fa1-b7dce4ffe970` | FB1 | Majorstuen via Torshov-Sagene | Flybussen Connect | airportLinkBus | 1048 | 70 | -0,0 | 12,1 | 51 % | 5,2 % | 14 | 1,6 |
| `SKY:Line:FB59` | FB59 | Flybuss Førde-Bringeland | Skyss | airportLinkBus | 220 | 40 | 4,2 | 25,5 | 17 % | 17,7 % | 2 | -0,1 |
| `SKY:Line:FB58` | FB58 | Buss Sogndal-Haukåsen | Skyss | airportLinkBus | 210 | 26 | 4,0 | 24,4 | 13 % | 16,7 % | 15 | -0,3 |

### Ekspressbusser (Entur: expressBus) (29 linjer)

| Linje | Kode | Navn (Entur) | Operatør | Entur-undertype | Turer | Planlagt tid | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt | Hentet inn siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `RUT:Line:80` | 80E | Jernbanetorget - Åsbråten | Ruter | expressBus | 1477 | 29 | 4,4 | 25,6 | 10 % | 32,8 % | 4 | -0,7 |
| `RUT:Line:3969` | 70E | Nationaltheatret - Skullerud | Ruter | expressBus | 900 | 27 | 3,8 | 17,1 | 14 % | 13,9 % | 2 | 0,1 |
| `RUT:Line:3125` | 125E | Ahus - Økern | Ruter | expressBus | 878 | 23 | 6,7 | 20,8 | 0 % | 20,5 % | 2 | 0,8 |
| `RUT:Line:2250` | 250E | Slemmestad - Nationaltheatret | Ruter | expressBus | 875 | 43 | 6,9 | 20,0 | 14 % | 20,3 % | 3 | 0,3 |
| `RUT:Line:2031` | 31E | Fornebu - Kalbakken | Ruter | expressBus | 780 | 44 | 3,7 | 14,0 | 3 % | 9,1 % | 2 | 1,4 |
| `OST:Line:264_111` | 111 | Grensependel | Västtrafik AB | expressBus | 776 | 55 | 0,0 | 0,0 | 100 % | 0,0 % | 13 | 0,0 |
| `RUT:Line:2390` | 390E | Hellerudhaugen - Oslo bussterminal | Ruter | expressBus | 760 | 49 | 1,6 | 10,6 | 26 % | 3,0 % | 1 | 0,5 |
| `RUT:Line:3110` | 110E | Sørlihavna - Helsfyr | Ruter | expressBus | 699 | 22 | 3,1 | 11,8 | 5 % | 4,7 % | 2 | 0,7 |
| `RUT:Line:3115` | 115E | Vallerudtoppen - Helsfyr | Ruter | expressBus | 678 | 17 | 3,4 | 10,6 | 1 % | 3,2 % | 1 | -0,1 |
| `RUT:Line:2160` | 160E | Rykkinn - Nationaltheatret | Ruter | expressBus | 600 | 34 | 5,2 | 13,8 | 0 % | 8,3 % | 2 | -0,0 |
| `RUT:Line:2505` | 505E | Skorkeberg - Oslo | Ruter | expressBus | 480 | 44 | 4,9 | 13,0 | 1 % | 10,6 % | 2 | -0,2 |
| `RUT:Line:2850` | 150E | Gullhaug - Nationaltheatret | Ruter | expressBus | 478 | 32 | 7,2 | 18,3 | 2 % | 17,8 % | 2 | 0,1 |
| `RUT:Line:2400` | 400E | Eltonåsen - Oslo Ekspress | Ruter | expressBus | 438 | 50 | 4,2 | 14,5 | 2 % | 9,6 % | 1 | 0,4 |
| `RUT:Line:2840` | 140E | Hosle - Nationaltheatret | Ruter | expressBus | 400 | 25 | 7,6 | 15,5 | 0 % | 17,8 % | 2 | -0,2 |
| `RUT:Line:84` | 84E | Jernbanetorget-Oppegård st. | Ruter | expressBus | 390 | 39 | 2,5 | 22,2 | 4 % | 9,0 % | 3 | 0,2 |
| `RUT:Line:2265` | 265E | Nesøya - Nationaltheatret | Ruter | expressBus | 320 | 38 | 0,8 | 7,9 | 39 % | 1,6 % | 3 | 0,1 |
| `RUT:Line:2255` | 255E | Sætre - Slemmestad - Nationaltheatret | Ruter | expressBus | 280 | 71 | 4,8 | 22,1 | 19 % | 18,6 % | 3 | 0,4 |
| `RUT:Line:2470` | 470E | Eidslia - Helsfyr | Ruter | expressBus | 200 | 68 | 14,6 | 29,0 | 5 % | 61,5 % | 2 | 0,7 |
| `RUT:Line:2300` | 300E | Ekspress Blystadlia - Helsfyr | Ruter | expressBus | 196 | 20 | 2,1 | 21,0 | 13 % | 11,2 % | 1 | 0,5 |
| `FIN:Line:6150` | 150 | Vardø-Varangerbotn-Kirkenes | Snelandia | expressBus | 180 | 260 | 7,9 | 32,1 | 11 % | 32,8 % | 1 | 0,3 |
| `RUT:Line:5260` | 260E | Bødalen - Slemmestad - Holmen - Sandvika- Ullevål | Ruter | expressBus | 180 | 62 | 7,1 | 23,4 | 3 % | 32,8 % | 1 | -0,4 |
| `FIN:Line:6110` | 110 | Alta - Nordkapp | Snelandia | expressBus | 117 | 201 | 9,9 | 29,7 | 19 % | 45,3 % | 1 | -0,1 |
| `FIN:Line:6140` | 140 | Karasjok - Hammerfest | Snelandia | expressBus | 84 | 235 | 7,6 | 23,9 | 5 % | 28,6 % | 3 | 0,6 |
| `FIN:Line:6100` | 100 | Alta - Hammerfest | Snelandia | expressBus | 84 | 147 | 7,1 | 18,0 | 8 % | 21,4 % | 1 | -0,3 |
| `FIN:Line:6170` | 170 | Alta - Kautokeino | Snelandia | expressBus | 79 | 142 | 0,3 | 15,0 | 48 % | 8,9 % | 3 | 1,2 |
| `FIN:Line:6207` | 207 | Havøysund - Olderfjord | Snelandia | expressBus | 72 | 85 | 21,5 | 36,6 | 0 % | 80,6 % | 3 | -1,4 |
| `FIN:Line:6120` | 120 | Alta - Karasjok - Varangerbotn | Snelandia | expressBus | 48 | 393 | 3,4 | 18,3 | 2 % | 14,6 % | 4 | 1,2 |
| `FIN:Line:6130` | 130 | Varangerbotn - Hammerfest | Snelandia | expressBus | 45 | 417 | -0,1 | 10,6 | 53 % | 2,2 % | 3 | 0,4 |
| `RUT:Line:9074` | 74X | Bjørvika - Bekkelagshjemmet | Ruter | expressBus | 19 | 13 | 2,9 | 5,5 | 0 % | 0,0 % | 2 | 0,6 |

### Langdistanse (Entur: nationalCoach / internationalCoach) (6 linjer)

| Linje | Kode | Navn (Entur) | Operatør | Entur-undertype | Turer | Planlagt tid | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt | Hentet inn siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `FLI:Line:c9fe23e3-b373-426e-bed3-5d34f281e94f` | FX651 | Oslo - Kristiansand | FlixBus | nationalCoach | 268 | 255 | 9,4 | 52,7 | 29 % | 44,4 % | 12 | 2,2 |
| `FLI:Line:af6f4af6-4ca0-4030-bee2-6f1a5a5b601f` | 613 | Oslo - Copenhagen | FlixBus | internationalCoach | 256 | 352 | 0,4 | 39,2 | 48 % | 27,0 % | 23 | 2,6 |
| `FLI:Line:7dd17ff6-3457-4c43-b088-934b118f5a8a` | FX652 | Stavanger - Bergen | FlixBus | nationalCoach | 243 | 285 | -5,6 | 11,0 | 85 % | 4,9 % | 35 | 5,4 |
| `FLI:Line:ce96d970-bcdf-435c-b7ba-5f9299ea8ea6` | 600 | Stockholm - Oslo | FlixBus | internationalCoach | 90 | 440 | 5,4 | 40,1 | 33 % | 32,2 % | 80 | 2,7 |
| `FLI:Line:0a73c829-ebbd-40e3-923e-393c512bf1e9` | FX650 | Oslo - Stavanger - Bergen | FlixBus | nationalCoach | 56 | 810 | -1,2 | 18,6 | 68 % | 8,9 % | 13 | 3,9 |
| `FLI:Line:188f4609-2c23-48f8-9c85-020e36511116` | N132 | Oslo - Prague | FlixBus | internationalCoach | 32 | 1240 | 0,0 | 30,5 | 88 % | 12,5 % | 190 | 8,5 |

### Lange vanlige bussruter (median planlagt tid ≥ 90 min, minst 50 turer) (31 linjer)

| Linje | Kode | Navn (Entur) | Operatør | Entur-undertype | Turer | Planlagt tid | Median | P95 | Før rutetid | > 12 min | Siste ledd planlagt | Hentet inn siste ledd |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| `VKT:Line:1` | 1 | Horten-Tønsberg-Sandefjord | VKT | localBus | 1772 | 124 | 2,3 | 19,3 | 28 % | 11,2 % | 2 | 0,8 |
| `VKT:Line:4` | 4 | Torp-Sandefjord-Larvik-Stavern | VKT | localBus | 1728 | 92 | 2,1 | 13,7 | 19 % | 6,9 % | 3 | 0,0 |
| `MOR:Line:100` | 100 | FRAM Ekspress Ålesund-Molde-Kristiansund | FRAM | regionalBus | 1039 | 225 | 3,0 | 17,2 | 36 % | 11,3 % | 2 | 0,3 |
| `TEL:Line:8181` | R1 | Seljord-Bø-Skien | Farte | regionalBus | 863 | 98 | 3,1 | 15,2 | 34 % | 12,2 % | 2 | 0,1 |
| `MOR:Line:101` | 101 | FRAM Ekspress Volda-Ålesund | FRAM | regionalBus | 709 | 115 | 4,4 | 15,4 | 8 % | 8,6 % | 1 | -0,5 |
| `MOR:Line:821` | 821 | Kristiansund-Tømmervåg-Aure | FRAM | regionalBus | 402 | 95 | 1,1 | 7,5 | 37 % | 0,7 % | 1 | 0,2 |
| `INN:Line:110` | 110 | Gjøvik - Dokka - Fagernes | Innlandstrafikk | regionalBus | 397 | 103 | 2,6 | 10,4 | 26 % | 3,8 % | 2 | 0,7 |
| `OST:Line:1_640` | 640 | Sarpsborg-Askim-Mysen | Østfold kollektivtrafikk | localBus | 397 | 142 | 3,7 | 13,2 | 21 % | 7,6 % | 3 | 2,6 |
| `TRO:Line:1_100` | 100 | Tromsø-Buktamoen-Narvik | Svipper | localBus | 342 | 185 | 7,3 | 22,8 | 10 % | 24,9 % | 2 | -0,5 |
| `INN:Line:126` | 126 | Dokka-Hov-Brandbu-Oslo | Innlandstrafikk | regionalBus | 318 | 117 | 5,6 | 31,5 | 21 % | 29,9 % | 2 | 0,2 |
| `BRA:Line:4_6420` | 420 | Kongsberg - Geilo | Brakar | localBus | 293 | 115 | 0,4 | 10,1 | 45 % | 3,8 % | 4 | 2,0 |
| `INN:Line:180` | 180 | Koppang - Rendalen - Tynset | Innlandstrafikk | regionalBus | 251 | 98 | 0,7 | 10,2 | 45 % | 3,6 % | 2 | 0,5 |
| `INN:Line:142` | 142 | Lillehammer - Otta - Bismo | Innlandstrafikk | regionalBus | 243 | 110 | 2,4 | 10,1 | 26 % | 2,9 % | 2 | 0,0 |
| `OST:Line:1_9` | 9 | Timekspress linje 9 | Østfold kollektivtrafikk | localBus | 240 | 95 | -2,1 | 12,2 | 59 % | 5,4 % | 9 | 8,3 |
| `MOR:Line:901` | 901 | FRAM Ekspress Kristiansund-Oppdal | FRAM | regionalBus | 232 | 195 | -2,3 | 10,9 | 65 % | 3,4 % | 10 | 5,4 |
| `MOR:Line:905` | 905 | FRAM Ekspress Ålesund-Molde-Trondheim | FRAM | regionalBus | 224 | 265 | -1,7 | 9,5 | 63 % | 3,1 % | 4 | 0,5 |
| `KOL:Line:8_2040` | E90 | E90 | Kolumbus | localBus | 200 | 100 | 0,0 | 11,8 | 52 % | 4,5 % | 2 | -0,0 |
| `NOR:Line:12_3760` | 300 | Å-Leknes-Svolvær-Narvik | Nordland fylkeskommune | regionalBus | 198 | 100 | 7,9 | 37,6 | 16 % | 33,3 % | 3 | -0,0 |
| `NOR:Line:12_8200` | 200 | Bodø - Ørnes - Glomfjord - Halsa | Nordland fylkeskommune | regionalBus | 187 | 198 | 2,8 | 18,4 | 34 % | 16,6 % | 3 | 1,2 |
| `ATB:Line:2_420` | 420 | Trondheim - Orkanger - Hitra - Frøya | AtB | regionalBus | 184 | 116 | 2,1 | 15,7 | 29 % | 9,2 % | 5 | 1,5 |
| `SKY:Line:930` | 930 | Bergen-Norheimsund-Jondal-Odda-Røldal | Skyss | localBus | 173 | 180 | 2,6 | 31,1 | 25 % | 13,9 % | 1 | 0,4 |
| `ATB:Line:2_440` | 440 | Støren - Røros | AtB | regionalBus | 160 | 182 | 2,1 | 14,8 | 38 % | 9,4 % | 5 | 3,7 |
| `INN:Line:103` | 103 | Lillehammer-Gjøvik-Hønefoss | Innlandstrafikk | regionalBus | 159 | 128 | 5,1 | 16,1 | 15 % | 20,8 % | 3 | 0,9 |
| `TRO:Line:1_150` | 150 | Tromsø-Lyngs.-Storslett-Alta | Svipper | localBus | 126 | 250 | 2,6 | 15,1 | 29 % | 7,9 % | 4 | 2,2 |
| `NOR:Line:12_8742` | 742 | Leknes - Å i Lofoten | Nordland fylkeskommune | regionalBus | 121 | 100 | 8,2 | 20,1 | 23 % | 23,1 % | 3 | 0,0 |
| `MOR:Line:681` | 681 | FRAM Ekspress  Ålesund-Åndalsnes | FRAM | regionalBus | 116 | 124 | 7,1 | 19,1 | 16 % | 24,1 % | 1 | -0,4 |
| `SKY:Line:180` | 180 | Stryn-Ålesund | Skyss | localBus | 96 | 202 | 2,8 | 7,3 | 14 % | 0,0 % | 1 | -0,6 |
| `AKT:Line:175` | 175 | Arendal-Evje | Agder Kollektivtrafikk AS | localBus | 83 | 95 | 0,7 | 15,0 | 45 % | 7,2 % | 5 | 4,3 |
| `NOR:Line:12_8641` | 200 | Narvik-Evenes-Harstad | Nordland fylkeskommune | regionalBus | 80 | 115 | 7,0 | 20,5 | 4 % | 13,8 % | 3 | 0,6 |
| `SKY:Line:110` | 110 | Førde-Stryn | Skyss | localBus | 55 | 145 | 3,9 | 9,2 | 18 % | 1,8 % | 1 | -0,4 |
| `NOR:Line:12_8640` | 300 | Narvik - Svolvær - Leknes - Å | Nordland fylkeskommune | regionalBus | 54 | 245 | 11,3 | 36,7 | 0 % | 46,3 % | 2 | 1,0 |

### Siste ledd: mest innlagt tid (alle bussruter, minst 100 turer per strekning)

| Linje | Kode | Strekning | Turer | Planlagt tid hele turen | Siste ledd planlagt | Forsinkelse nest siste | Forsinkelse siste | Hentet inn | > 3 min tidlig |
|---|---|---|---|---|---|---|---|---|---|
| `MOR:Line:901` | 901 | Skulvegen → Oppdal skysstasjon | 100 | 200 | 14 | 9,0 | -3,0 | 12,0 | 50 % |
| `MOR:Line:31` | 31 | Kvervesenteret → Kverve | 184 | 27 | 11 | 6,9 | -1,9 | 10,2 | 32 % |
| `NOR:Line:12_8100` | 100 | Aspåsen → Bodø lufthavn | 211 | 70 | 12 | 14,8 | 4,8 | 10,1 | 5 % |
| `MOR:Line:32` | 32 | Skjongholmen → Ytterland | 352 | 30 | 11 | 4,8 | -5,0 | 9,9 | 77 % |
| `MOR:Line:4` | 4 | Torget → Lerheimskaia | 746 | 39 | 11 | 7,1 | -0,8 | 9,9 | 26 % |
| `MOR:Line:32` | 32 | Juv Godøyvegen → Juv snuplass | 182 | 25 | 12 | 6,4 | -1,9 | 9,8 | 41 % |
| `MOR:Line:250` | 250 | Sløgstad → Stranda kai | 152 | 85 | 11 | 9,5 | -0,1 | 9,3 | 12 % |
| `ATB:Line:2_340` | 340 | Dronningens gate → Trondheim S | 411 | 80 | 13 | 5,8 | -3,3 | 9,3 | 55 % |
| `MOR:Line:4` | 4 | Spjelkavikskiftet → Gatestopp Moa | 682 | 40 | 10 | 4,4 | -2,3 | 8,8 | 41 % |
| `OST:Line:1_34` | 34 | Halden stasjon → Halden bussterminal | 332 | 30 | 9 | 7,9 | -0,9 | 8,8 | 28 % |
| `OST:Line:1_32` | 32 | Halden stasjon → Halden bussterminal | 345 | 30 | 9 | 5,6 | -2,9 | 8,7 | 48 % |
| `OST:Line:1_9` | 9 | Bamsrud → Ramstadkrysset | 120 | 95 | 9 | 5,0 | -3,5 | 8,6 | 54 % |
| `MOR:Line:420` | 420 | Steinen → Øran øst | 209 | 90 | 13 | 4,8 | -3,7 | 8,6 | 64 % |
| `MOR:Line:338` | 338 | Volda ferjekai → Volda rutebilstasjon | 172 | 35 | 10 | 3,5 | -2,5 | 8,2 | 44 % |
| `MOR:Line:330` | 330 | Brekkane → Hareid bussterminal | 414 | 65 | 9 | 6,5 | -0,1 | 7,9 | 20 % |
