# Forenkling av reiseplanleggeren — beslutningsgrunnlag (30.11.2026)

**Problemet:** svaret i reiseplanleggeren styres i dag av rundt 30 knotter,
mange lagt til én for én for å rette en enkelt reise vi så i en test. Hver av
dem er fornuftig alene, men sammen er de vanskelige å forklare, og flere er
innstilt og vurdert på de samme 200 testreisene. Da vet vi ikke om de virker
på reiser vi ikke har sett.

**Prinsippet vi foreslår:** hver regel skal være enten

1. **et mål på hva som er sant** (hvor ofte bussen er sen), målt på data med
   én åpenbar metode, eller
2. **et valg om hva du vil** (hvor sikker du vil være), sagt rett ut til brukeren.

Ingen regel skal finnes bare fordi den rettet én reise. Og ingen regel skal
innstilles på de samme reisene den vurderes på.

---

## 1. Hva som finnes i dag

| # | Hva | Knotter | Hvorfor den finnes |
|---|---|---|---|
| **Søk** |||
| S1 | Ekstra søk med 5 min overgangsmargin når et bytte har < 4 min | 300 s, 4 min | Lyderhornsveien → Øvsttun: Entur viste ikke den gode reisen |
| S2 | «Knappe bytter»: ekstra søk med 0 min margin, «med flaks»-tall | 0 s, 0,9 (tvilling), av/på | Vise bytter Entur kaster. **Endret aldri beste valg i avspillingen.** Står PÅ som standard (koden sier av i én kommentar, på i en annen) |
| S3 | Like forslag slås sammen, dårligere-på-begge legges bakerst | — | Ryddigere liste |
| **Hvor ofte holder et legg** |||
| L1 | Historikk for din avgang, 30 dager, samme dagtype | 30 d, ±3 min, 5 dager før neste matchnivå | Grunnmuren |
| L2 | Sanntid: Enturs forventede tid + målt bom (4 tidsbøtter) | 30 «dager» vekt | Telte forsinkelse to ganger før |
| L3 | Bybanen: operatørens tall | 60 d, 10 min | Feeden har ingen ekte målinger |
| L4 | Legg uten data: rutetiden, «vi vet ikke» | — | Ellers ingen anbefaling |
| **Bytter** |||
| T1 | Dine dager veid mot «sammenlignbare» (nærmeste avgang ±60 min) | 10 dager, ±60 min | Få egne dager |
| T2 | …så veid mot et anslag fra hver buss for seg (uavhengighet) | 10 dager | Ingen felles dager |
| T3 | «Viktig avtale»: forsiktig nedre grense | z = 1,28 | Tynne data koster mest der |
| T4 | ⓘ under 10 dager; 1 min margin i tabellen; spurt 10 s | 10, 1 min, 10 s | Visning |
| **Plan B** |||
| B1 | Hent plan B bare når byttet kan ryke | 0,97 | Sparer Entur-kall |
| B2 | Gå i stedet, hvis byttestedet er nær | 2 500 m | Nesttun → Øvsttun |
| B3 | Plan Bs ankomst = plan A sin forsinkelse på siste strekning | — | Sparer spørringer |
| B4 | **Full visning har en egen plan B-kjede**: P80 + 5 min, plan C/D til < 5 %, maks 4 | 5 min, 5 %, 4 | Eldre modell, aldri slått sammen med B3 |
| B5 | «Regn med at du mister byttet»-tekst | 0,5 | Ordvalg |
| **Ankomst** |||
| A1 | Blanding av plan A og B; viser 80 %- / 95 %-tid | 0,8 / 0,95 | — |
| A2 | **Full visning bruker i tillegg en eldre regel** (P80 / P(rekker), maks 0,95) | 0,8, 0,95 | Eldre modell |
| **Valget** |||
| V1 | Forslag med data for hele reisen går foran | — | Rutetid ser alltid presis ut |
| V2 | Laveste sjanse som kan anbefales | 0,6 / 0,85 | — |
| V3 | Kostnad = minutter fra avreise til frist + 60/300 × P(for sent) | 60, 300 | «Fire av fem» ved kvartersruter |
| V4 | Plan B-tillegg: max(3 min, 20 % av typisk reisetid) × P(miste) **+ vern** | 3, 0,2, vern | Kristiansand → Arendal |
| V5 | Unntak for forslag uten data: ≥ 10 % senere OG fremme ≥ max(10 min, 5 %) / max(20 min, 15 %) før frist, trygt alternativ vises | 0,1, 10, 0,05, 20, 0,15 | Trondheim S → Værnes |
| V6 | Uten frist: tidligst 80 %-ankomst | — | — |
| **Holdeplassen** |||
| H1 | Vær der tidligere hvis bussen har gått før tiden | 5 % / 2 %, 0,5 min, 15 / 40 dager | Målt per avgang |

---

## 2. Forslag

### Det som er sant (målinger)

**M1. Legg uten data får en ærlig fordeling i stedet for rutetiden.**
Bruk forsinkelsen for linjer av samme type og lengde (Enturs linjeregister:
vanlig buss, flybuss, ekspressbuss, langdistanse, tog …), målt på alle linjene
vi har data for. Da får forslag uten data en vanlig «N av 10» — litt mer
usikker — og går gjennom samme valg som alle andre.
*Fjerner:* V1, V5 (fem knotter), «trygt alternativ»-unntaket, og hele
diskusjonen om «hvor mange minutter før fristen» (3.3 i overleveringen).
*Risiko:* linjene som mangler data (Nor-Way, Vy-ekspress, Flybussen Bergen)
kan være annerledes enn de vi har målt. Det er samme antagelse som i dag, bare
sagt med et tall i stedet for skjult i en terskel.

**M2. Én vekting for bytter, ikke to.** T1 og T2 er to lag av samme idé
(«få egne dager → len deg på noe bredere»). Behold det som gir best spådom på
reiser vi ikke har innstilt på. Begge backtestene finnes
(`backtest_transfer.py`, `backtest_marginal.py`) — kjør dem på samme sett.

**M3. Én plan B-modell.** Full visning bruker sin egen eldre kjede (B4, A2).
La den bruke det samme som enkel visning. *Fjerner:* 5 knotter og en
forklaring på metodesiden.

**M4. Plan Bs egen historikk** der vi har den (B3 blir en reserve, ikke regelen).

### Det du vil (valg)

**V-a. Hvordan velger vi avgang?** Tre muligheter:

| | Regel | Forklaring for brukeren | Knotter |
|---|---|---|---|
| 1 | **Seneste avgang som er i tide minst 8 av 10 dager** (19 av 20 for viktig avtale) | «Vi anbefaler den seneste som holder 8 av 10 dager.» | 2 |
| 2 | Som i dag: kostnad (60/300 min) + laveste sjanse (0,6/0,85) | «Vi veier venting mot risiko …» | 4 |
| 3 | 1, men hvis en avgang ≤ 10 min tidligere er mye sikrere, sier vi det i tekst (ikke i valget) | Som 1, pluss et råd | 3 |

Kostnadsregelen er smartere når bussen går ofte (å dra 5 min tidligere for 99 %
i stedet for 85 % er billig), men den er det vanskeligste å forklare, og det er
den som har trengt plan B-tillegget og vernet.

**V-b. Plan B-tillegget.** Hvis vi velger regel 1: dropp tillegget og vernet,
og regn i stedet bare med plan B når byttet holder minst halvparten av dagene —
ellers sier vi «regn med plan B» og bruker plan B som selve reisen. Med regel
2: behold 20 %, men vurder om vernet trengs.

**V-c. Knappe bytter (S2).** Endret aldri beste valg. Forslag: av som standard
(slik kommentaren i koden og forrige beslutning sier), eller fjern søket helt og
behold bare tallet «med flaks» der vi allerede har det.

### Hvordan vi tester

1. **Frys** dagens konstanter som «før».
2. **Nytt testsett:** trekk 200 nye reiser (`sample_od.py --seed 2`). Det er
   aldri brukt til å velge noe. Hver endring prøves på seed 1, bekreftes på
   seed 2 — og innstilles aldri på seed 2.
3. **Løfteloggen** (`pipeline/promises/`, daglig fra 1.12.2026) er den endelige
   dommeren: holder «8 av 10» på dagene etter at vi sa det? Etter 2–3 uker har
   vi ~1 000 løfter.

Resultatet: fra rundt 30 knotter til rundt 12, der hver enten er målt eller et
uttalt valg.

---

## 3. Beslutninger (fylles inn)

| | Spørsmål | Beslutning |
|---|---|---|
| V-a | Regel for valg av avgang | **Seneste avgang som holder 8 av 10 (19 av 20)**, pluss tekstråd når en litt tidligere avgang er mye sikrere (Emilie 30.11) |
| V-b | Plan B-tillegget | Følger av V-a: tillegg og vern fjernes; byttet som oftest ryker sies rett ut («regn med plan B») |
| V-c | Knappe bytter | **Beholdes PÅ** (Emilie 30.11). Kommentaren i koden som sier «av» rettes |
| M1 | Legg uten data: fordeling etter linjetype | **Ja** (Emilie 30.11) |
| M2–M4 | Én bytte-vekting, én plan B, plan Bs egen historikk | **Tallene først**: kjøres på seed 1 og seed 2 og legges fram før noe endres (Emilie 30.11) |
| | | M2-tallene og S1 ligger i del 4 (1.12). M3/M4 ikke målt ennå. |

---

## 4. Tallene (1.12.2026)

Brier = gjennomsnittlig kvadrert feil på «rakk du byttet?», lavere er bedre.
Mål: ekte overganger ved 17 knutepunkter, hverdager 19.6.–30.11., hver dag
spådd fra alle ANDRE dager. To uavhengige trekk av 6 000 overgangspar (seed 42
og seed 7). Kjøres med `pipeline/backtest_marginal.py` og
`pipeline/backtest_rich_pool.py` (`BT_SEED=…`); rå utskrift i
`data/analysis/m2_brier_runs.txt`.

### M2 — én vekting for bytter

| Egne dager | I dag (to lag) seed 42 / 7 | Bare «sammenlignbare»-laget | Bare «hver buss for seg»-laget |
|---|---|---|---|
| 1 | 0,1095 / 0,1134 | 0,1096 / 0,1135 | 0,1202 / 0,1241 |
| 3 | 0,1095 / 0,1136 | 0,1097 / 0,1138 | 0,1171 / 0,1212 |
| 5 | 0,1094 / 0,1135 | 0,1097 / 0,1138 | 0,1151 / 0,1191 |
| alle | 0,1066 / 0,1104 | 0,1066 / 0,1105 | 0,1066 / 0,1105 |

Uten egne dager (bare K sammenlignbare): K = 1 gir 0,2162 med bare
sammenlignbare, 0,1208 med begge lag (seed 42; seed 7 likt mønster); fra
K = 10 er forskjellen borte.

**Lesning:** de to lagene gjør jobb i hver sin situasjon. Når du har egne
dager, gjør «sammenlignbare» nesten all nytten, og laget oppå endrer bare
fjerde desimal. Når du har få eller ingen sammenlignbare dager, er det laget
«hver buss for seg» som redder spådommen. Å fjerne ett av dem gjør spådommen
dårligere et sted. Å slå dem sammen er derfor en omskriving, ikke en
forenkling: «egne dager, så sammenlignbare, så hver buss for seg, hver veid som
10 dager». Ingen av tallene ble brukt til å velge 10.

### Rikere «sammenlignbare» (spørsmålet fra metodesiden)

| | Seed 42 | Seed 7 |
|---|---|---|
| Nærmeste avgang per dag (i dag) | 0,1128 | 0,1104 |
| Alle naboavganger ±60 min (8 per dag) | 0,1148 | 0,1125 |
| Forskjell, 95 % bootstrap over overgangspar | +0,0020 [+0,0016, +0,0025] | +0,0021 [+0,0017, +0,0025] |

Den rikere poolen er dårligere i alle 2 000 trekk i begge seeds, så det er
ikke tilfeldigheter. Definisjonen fra juli er ikke lagret, så dette er en
gjenskaping; nivået (0,11 mot julis 0,055) er ikke sammenlignbart, men
retningen er den samme.

### S1 — ekstra søk med større overgangsmargin (bonusfunn fra seed 2)

| | Seed 1 (innstilt på) | Seed 2 (nye reiser) |
|---|---|---|
| Appens ekstra søk gir ≥ 5 min senere avreise, 80 % | 9 av 198 | 2 av 197 |
| Samme, 95 % | 9 av 197 | 5 av 196 |

Gevinsten krymper på reiser regelen ikke ble innstilt på, som prinsippet sier
den kan gjøre. Kandidat til å fjernes (sparer 2 Entur-kall per søk).

### M3 og M4 — ikke målt ennå

Avspillingen tar «neste buss fra samme plattform» som plan B, ikke Enturs plan
B, og den regner ikke appens plan B-spådom. For å sammenligne full visnings
kjede (P80 + 5 min, plan C/D) med blandingen, og blandingen med plan Bs egen
historikk, må appens to plan B-modeller skrives om i Python og spås per
mistet bytte, med samme måldager. Ikke startet.
