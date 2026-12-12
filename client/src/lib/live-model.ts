// ---------------------------------------------------------------------------
// Sanntid i reisemodellen (2026-11-25).
//
// Enturs `expected*` er rutetid når legget ikke har sanntid, og en PROGNOSE når
// det har det. Våre historiske forsinkelser er målt mot RUTETIDEN. Før dette
// ble historikken lagt oppå expected uansett — en buss som allerede var 6 min
// sen fikk 6 min + sin vanlige forsinkelse (telt to ganger), og byttesjansen
// visste ikke at bussen var sen akkurat nå.
//
// Regelen:
//   - Legg UTEN sanntid: historisk fordeling, forankret i rutetiden
//     (= expected − (expected − aimed); uten sanntid er de like).
//   - Legg MED sanntid: Enturs prognose + prognosefeilen for så lang tid før
//     (PROGNOSIS_ERROR). Fra 2026-12-12 for buss også delt på hvor sen
//     avgangen VANLIGVIS er (PROGNOSIS_ERROR_GIVEN_USUAL): «i rute» langt fram
//     fanger ikke opp at en avgang pleier å være sen. Påstigningsmarginen
//     (boardingBufferMin) bruker fortsatt bare PROGNOSIS_ERROR — der er det
//     verre å stole på at bussen pleier å være sen.
//
// Alle fordelinger her er minutter RELATIVT TIL legets expected-tid, slik at
// resten av modellen (slack = expected B − expected A) kan stå uendret.
// ---------------------------------------------------------------------------

import { GRID, type QGrid, referenceFor } from "@/lib/trip-model";
import type { TripLeg } from "@/lib/trip-shared";
import { TYPE_DELAY, type TypeGroup } from "@/lib/type-delay";

export type PrognosisGroup = "bus" | "tram" | "metro";

/**
 * Faktisk − prognose (min) for Enturs expectedDepartureTime, etter
 * transportmiddel, hvor forsinket prognosen allerede sier at avgangen er
 * (minPred ≤ expected − aimed < maxPred) og hvor lang tid før avgang prognosen
 * ble gitt (≤ maxMin). 20 kvantiler, nivå 0,025, 0,075 … 0,975.
 *
 * Målt 24.–30.11.2026, 6 dager, 35 000 prognoser
 * (pipeline/triplab/entur_estimates.py snapshot + `evaluate --quantiles`):
 * 60 plattformer i Oslo, Bergen, Trondheim, Stavanger og Kristiansand, hvert
 * 10. min, mot faktisk avgang fra SIRI ET. Bare realtime = true.
 *
 * Før 2026-12-07 var tabellen én dag, alle transportmidler i én pott og bare
 * delt på horisont: «hver femte går > 1 min før skjermen». Det gjelder bare
 * busser som ALLEREDE er ≥ 2 min sene (de tar igjen, 22 %); en buss skjermen
 * sier er i rute, går så tidlig 2 % av gangene, og T-banen 1 %. Et T-bane-bytte
 * på samme plattform med 3 min margin fikk derfor 76 % (målte dager: 100 %).
 * Tog, båt og ekspressbuss er ikke målt og bruker buss.
 */
export const PROGNOSIS_ERROR: ReadonlyArray<{
  group: PrognosisGroup; minPred: number; maxPred: number; maxMin: number; n: number; q: readonly number[];
}> = [
  { group: "bus", minPred: -Infinity, maxPred: 0.5, maxMin: 4, n: 588, q: [-0.5, -0.2, -0.1, -0.0, 0.0, 0.0, 0.1, 0.2, 0.2, 0.3, 0.5, 0.6, 0.9, 1.0, 1.3, 1.6, 1.8, 2.3, 3.1, 8.6] },
  { group: "bus", minPred: -Infinity, maxPred: 0.5, maxMin: 14, n: 1482, q: [-0.8, -0.3, -0.0, 0.1, 0.2, 0.3, 0.4, 0.6, 0.7, 0.9, 1.1, 1.3, 1.5, 1.7, 1.9, 2.1, 2.5, 3.1, 4.3, 8.0] },
  { group: "bus", minPred: -Infinity, maxPred: 0.5, maxMin: 29, n: 2461, q: [-0.7, -0.1, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.5, 1.7, 2.0, 2.3, 2.7, 3.3, 3.8, 4.4, 5.2, 6.3, 9.4] },
  { group: "bus", minPred: -Infinity, maxPred: 0.5, maxMin: 60, n: 3854, q: [-0.8, -0.2, 0.0, 0.1, 0.3, 0.4, 0.7, 0.9, 1.1, 1.3, 1.6, 1.9, 2.3, 2.8, 3.3, 4.0, 4.8, 5.9, 7.6, 13.6] },
  { group: "bus", minPred: 0.5, maxPred: 2, maxMin: 4, n: 905, q: [-0.7, -0.4, -0.3, -0.1, -0.0, -0.0, 0.0, 0.0, 0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 1.1, 1.6, 2.7, 6.6] },
  { group: "bus", minPred: 0.5, maxPred: 2, maxMin: 14, n: 1913, q: [-1.2, -0.7, -0.5, -0.3, -0.2, -0.0, 0.1, 0.2, 0.4, 0.5, 0.7, 0.8, 1.0, 1.2, 1.5, 1.8, 2.3, 2.9, 4.2, 7.9] },
  { group: "bus", minPred: 0.5, maxPred: 2, maxMin: 29, n: 2704, q: [-1.4, -0.9, -0.5, -0.3, -0.2, -0.0, 0.2, 0.3, 0.5, 0.6, 0.8, 1.0, 1.3, 1.6, 1.9, 2.4, 3.1, 3.8, 5.1, 8.8] },
  { group: "bus", minPred: 0.5, maxPred: 2, maxMin: 60, n: 4634, q: [-1.4, -0.9, -0.6, -0.4, -0.2, -0.0, 0.1, 0.3, 0.4, 0.6, 0.8, 1.0, 1.2, 1.6, 2.0, 2.5, 3.3, 4.4, 6.4, 12.4] },
  { group: "bus", minPred: 2, maxPred: Infinity, maxMin: 4, n: 1866, q: [-6.1, -1.7, -0.7, -0.4, -0.2, -0.1, -0.0, -0.0, 0.0, 0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.8, 1.0, 1.6, 3.0, 7.1] },
  { group: "bus", minPred: 2, maxPred: Infinity, maxMin: 14, n: 3025, q: [-6.4, -2.3, -1.3, -0.8, -0.6, -0.3, -0.1, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.3, 1.6, 2.0, 2.4, 3.2, 5.0, 10.1] },
  { group: "bus", minPred: 2, maxPred: Infinity, maxMin: 29, n: 3598, q: [-8.3, -3.5, -2.3, -1.7, -1.1, -0.8, -0.4, -0.1, 0.2, 0.5, 0.8, 1.2, 1.6, 2.1, 2.6, 3.3, 4.2, 5.4, 7.8, 12.8] },
  { group: "bus", minPred: 2, maxPred: Infinity, maxMin: 60, n: 5721, q: [-8.6, -4.3, -2.9, -2.1, -1.5, -1.1, -0.6, -0.3, 0.1, 0.5, 0.9, 1.3, 1.9, 2.5, 3.3, 4.2, 5.3, 6.8, 9.5, 16.2] },
  { group: "tram", minPred: -Infinity, maxPred: 0.5, maxMin: 60, n: 683, q: [0.4, 0.7, 1.0, 1.2, 1.3, 1.5, 1.8, 2.0, 2.2, 2.3, 2.5, 2.7, 3.1, 3.5, 3.9, 4.5, 4.8, 5.5, 6.3, 7.9] },
  { group: "tram", minPred: 0.5, maxPred: Infinity, maxMin: 60, n: 945, q: [-1.6, -0.6, -0.1, 0.0, 0.1, 0.2, 0.3, 0.5, 0.7, 0.8, 1.0, 1.3, 1.4, 1.8, 2.1, 2.5, 3.0, 3.6, 4.6, 6.6] },
  { group: "metro", minPred: -Infinity, maxPred: Infinity, maxMin: 60, n: 1090, q: [-0.2, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.1, 0.2, 0.5, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0, 1.1, 1.6, 2.2, 6.8] },
];

/** Enturs transportMode → gruppe i PROGNOSIS_ERROR (må matche
 *  prognosis_group() i pipeline/triplab/entur_estimates.py). */
export function prognosisGroup(mode: string | null | undefined): PrognosisGroup {
  return mode === "metro" || mode === "tram" ? mode : "bus";
}

/**
 * Faktisk − prognose (min) for en BUSS skjermen viser i rute eller litt sen
 * (prognosert < 2 min), delt på hvor mye senere avgangen VANLIGVIS er enn
 * prognosen: over = vanlig forsinkelse (median, målt mot rutetid) − prognosert
 * forsinkelse. 20 kvantiler som PROGNOSIS_ERROR.
 *
 * Hvorfor (Emilie 11.12): «i rute» 20 min før betyr lite for en avgang som
 * pleier å være 6 min sen — den kommer som vanlig ~6 min sent. Dagens tabell
 * ga samme margin til alle, så P80 holdt for 2–4 av 10 slike avganger og
 * 9 av 10 presise. Testet på dagene vi ikke tilpasset på (begge halvdeler):
 * P80 holder 50–99 % i gruppene mot 22–96 % i dag, bedre tap (pinball) i
 * alle gruppene, og «går før»-halen holder seg (P5 2–17 %). Dagene varierer
 * mye: på de verste dagene holder P80 for presise avganger 75 % (i dag 89–92 %).
 *
 * Målt på de samme prognosene som PROGNOSIS_ERROR (24.–30.11, 35 000 med
 * sanntid og ≥ 5 målte dager for avgangen), mot avgangens egen median ved
 * stoppet (samme dagtype, opptil 20 dager før). Bygget og testet av
 * pipeline/triplab/prognosis_given_usual.py (STATUS.md 2026-12-12). Over
 * 3 min: alle horisonter i én bøtte; over 5 min: også begge prognosebøttene
 * (få avganger).
 * Busser som alt vises ≥ 2 min sene bruker PROGNOSIS_ERROR: der ga dette ikke
 * noe bedre (prognosen vet da at bussen er sen).
 */
export const PROGNOSIS_ERROR_GIVEN_USUAL: ReadonlyArray<{
  minPred: number; maxPred: number; minOver: number; maxOver: number; maxMin: number; n: number; q: readonly number[];
}> = [
  { minPred: -Infinity, maxPred: 0.5, minOver: -Infinity, maxOver: 1, maxMin: 14, n: 933, q: [-0.9, -0.4, -0.2, -0.1, 0.0, 0.0, 0.1, 0.2, 0.2, 0.3, 0.3, 0.4, 0.5, 0.7, 0.8, 1.0, 1.3, 1.7, 2.4, 4.6] },
  { minPred: -Infinity, maxPred: 0.5, minOver: -Infinity, maxOver: 1, maxMin: 60, n: 2652, q: [-1.2, -0.6, -0.3, -0.1, 0.0, 0.1, 0.2, 0.2, 0.3, 0.4, 0.5, 0.7, 0.8, 1.0, 1.2, 1.5, 1.8, 2.3, 3.5, 8.2] },
  { minPred: -Infinity, maxPred: 0.5, minOver: 1, maxOver: 3, maxMin: 14, n: 821, q: [-0.4, -0.1, 0.0, 0.2, 0.4, 0.6, 0.8, 1.0, 1.1, 1.4, 1.5, 1.6, 1.8, 1.9, 2.0, 2.2, 2.5, 2.9, 3.6, 6.4] },
  { minPred: -Infinity, maxPred: 0.5, minOver: 1, maxOver: 3, maxMin: 60, n: 2274, q: [-0.3, 0.1, 0.3, 0.6, 0.7, 0.9, 1.1, 1.3, 1.5, 1.6, 1.8, 2.0, 2.2, 2.5, 2.9, 3.2, 3.7, 4.4, 5.4, 9.0] },
  { minPred: -Infinity, maxPred: 0.5, minOver: 3, maxOver: 5, maxMin: 60, n: 1126, q: [0.1, 1.2, 1.5, 1.9, 2.1, 2.4, 2.9, 3.2, 3.5, 3.8, 4.0, 4.3, 4.6, 4.9, 5.2, 5.7, 6.2, 7.2, 8.4, 11.5] },
  { minPred: 0.5, maxPred: 2, minOver: -Infinity, maxOver: 1, maxMin: 14, n: 1716, q: [-1.1, -0.7, -0.5, -0.3, -0.2, -0.1, -0.0, 0.0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.8, 0.9, 1.2, 1.5, 2.2, 4.8] },
  { minPred: 0.5, maxPred: 2, minOver: -Infinity, maxOver: 1, maxMin: 60, n: 4883, q: [-1.6, -1.0, -0.7, -0.5, -0.4, -0.2, -0.1, 0.0, 0.2, 0.3, 0.4, 0.5, 0.7, 0.9, 1.1, 1.4, 1.8, 2.5, 3.6, 7.3] },
  { minPred: 0.5, maxPred: 2, minOver: 1, maxOver: 3, maxMin: 14, n: 685, q: [-1.0, -0.5, -0.2, -0.0, 0.0, 0.1, 0.3, 0.4, 0.6, 0.7, 0.9, 1.1, 1.4, 1.7, 2.0, 2.4, 2.8, 3.6, 4.8, 8.9] },
  { minPred: 0.5, maxPred: 2, minOver: 1, maxOver: 3, maxMin: 60, n: 1861, q: [-1.0, -0.4, -0.1, 0.2, 0.4, 0.6, 0.8, 1.0, 1.2, 1.5, 1.7, 2.0, 2.3, 2.7, 3.2, 3.7, 4.3, 5.3, 6.9, 16.6] },
  { minPred: 0.5, maxPred: 2, minOver: 3, maxOver: 5, maxMin: 60, n: 606, q: [-0.8, -0.2, 0.1, 0.4, 0.7, 1.1, 1.5, 1.7, 2.1, 2.5, 2.8, 3.2, 3.6, 4.1, 4.5, 5.0, 5.6, 6.6, 8.2, 10.4] },
  { minPred: -Infinity, maxPred: 2, minOver: 5, maxOver: Infinity, maxMin: 60, n: 822, q: [0.0, 0.8, 1.8, 2.6, 3.2, 3.9, 4.4, 5.0, 5.2, 5.7, 6.1, 6.5, 6.9, 7.8, 8.4, 9.5, 11.3, 12.6, 15.1, 23.6] },
];

/** Hvor mange dager et sanntidsbasert bytte-estimat teller som i «Viktig
 *  avtale»-grensen (lowerBound). Prognosefeilen er målt på hundrevis av
 *  avganger, men bare én dag — derfor ikke mer enn noen uker. */
export const LIVE_NEFF = 30;

const LEVELS = PROGNOSIS_ERROR[0].q.map((_, i) => 0.025 + 0.05 * i);

function gridFromQuantiles(q: readonly number[]): QGrid {
  const n = q.length;
  return GRID.map((u) => {
    if (u <= LEVELS[0]) return q[0] - ((q[1] - q[0]) * (LEVELS[0] - u)) / 0.05;
    if (u >= LEVELS[n - 1]) return q[n - 1] + ((q[n - 1] - q[n - 2]) * (u - LEVELS[n - 1])) / 0.05;
    const k = Math.floor((u - LEVELS[0]) / 0.05);
    const f = (u - LEVELS[k]) / 0.05;
    return q[k] + (q[k + 1] - q[k]) * f;
  });
}

// ---------------------------------------------------------------------------
// Legg uten egen historikk (fra 2026-12-01, docs/forenkling.md M1): målt
// forsinkelse for linjer av samme type og lengde (lib/type-delay.ts, generert
// av pipeline/analysis/type_delay_table.py). Erstatter «regn etter rutetiden»,
// som alltid så presis ut.
// ---------------------------------------------------------------------------

/** Enturs transportMode + transportSubmode → gruppen i TYPE_DELAY (null = ikke målt, f.eks. fly). */
export function typeGroupOf(leg: TripLeg): TypeGroup | null {
  const sub = leg.transportSubmode ?? "";
  switch (leg.mode) {
    case "bus":
      if (sub === "airportLinkBus") return "airportBus";
      if (sub === "expressBus") return "expressBus";
      return "bus";
    case "coach": return "coach";
    case "tram": case "metro": return "tramMetro";
    case "rail": return "rail";
    case "water": return "water";
    default: return null;
  }
}

export const TYPE_GROUP_WORDS: Record<TypeGroup, string> = {
  bus: "vanlige busser", airportBus: "flybusser", expressBus: "ekspressbusser",
  coach: "langdistansebusser", tramMetro: "trikk og T-bane", rail: "tog", water: "båter",
};

const TYPE_GRIDS = TYPE_DELAY.map((r) => ({ ...r, grid: gridFromQuantiles(r.q) }));

/** Forsinkelsesfordeling (min, relativt til rutetid) for et legg ut fra linjetype
 *  og planlagt lengde. null = typen er ikke målt. */
export function typeDelayGrid(leg: TripLeg): QGrid | null {
  const group = typeGroupOf(leg);
  if (!group) return null;
  const s = new Date(leg.aimedStartTime ?? leg.expectedStartTime).getTime();
  const e = new Date(leg.aimedEndTime ?? leg.expectedEndTime).getTime();
  const dur = (e - s) / 60000;
  const cells = TYPE_GRIDS.filter((r) => r.group === group);
  const cell = cells.find((r) => dur < r.maxDurMin) ?? cells[cells.length - 1];
  return cell ? cell.grid : null;
}

const ERROR_GRIDS = PROGNOSIS_ERROR.map((b) => ({ ...b, grid: gridFromQuantiles(b.q) }));

/** Prognosefeilen som fordeling for en avgang i `group` som prognosen sier er
 *  `predMin` min forsinket, gitt `horizonMin` før hendelsen. Over 60 min
 *  brukes 60-min-bøtta (ikke målt lenger fram). */
export function prognosisErrorGrid(horizonMin: number, group: PrognosisGroup = "bus", predMin = 0): QGrid {
  const h = Math.max(0, horizonMin);
  const cells = ERROR_GRIDS.filter((b) => b.group === group && predMin >= b.minPred && predMin < b.maxPred);
  return (cells.find((b) => h <= b.maxMin) ?? cells[cells.length - 1] ?? ERROR_GRIDS[ERROR_GRIDS.length - 1]).grid;
}

export type LegSide = "start" | "end";

const minutes = (a: string, b: string) => (new Date(a).getTime() - new Date(b).getTime()) / 60000;

/** Har legget en sanntidsprognose vi skal bruke? Kildebelagte linjer
 *  (Bybanen) aldri — feeden deres har ikke ekte sanntid. */
export function isLive(leg: TripLeg): boolean {
  return leg.realtime === true && !referenceFor(leg.line?.id);
}

/** expected − aimed (min) for avgang/ankomst. 0 når rutetiden mangler. */
export function liveDelayMin(leg: TripLeg, side: LegSide): number {
  const exp = side === "start" ? leg.expectedStartTime : leg.expectedEndTime;
  const aim = side === "start" ? leg.aimedStartTime : leg.aimedEndTime;
  if (!aim) return 0;
  const d = minutes(exp, aim);
  return Number.isFinite(d) ? d : 0;
}

const GIVEN_USUAL_GRIDS = PROGNOSIS_ERROR_GIVEN_USUAL.map((b) => ({ ...b, grid: gridFromQuantiles(b.q) }));

/** Prognosefeilen når vi vet hvor sen avgangen VANLIGVIS er (usualMin, median
 *  mot rutetid). null = ikke målt for denne kombinasjonen → PROGNOSIS_ERROR. */
export function prognosisErrorGivenUsual(
  horizonMin: number, group: PrognosisGroup, predMin: number, usualMin: number,
): QGrid | null {
  if (group !== "bus" || !(predMin < 2) || !Number.isFinite(usualMin)) return null;
  const over = usualMin - predMin;
  const h = Math.max(0, horizonMin);
  const cells = GIVEN_USUAL_GRIDS.filter((b) =>
    predMin >= b.minPred && predMin < b.maxPred && over >= b.minOver && over < b.maxOver);
  if (cells.length === 0) return null;
  return (cells.find((b) => h <= b.maxMin) ?? cells[cells.length - 1]).grid;
}

/** Medianen i en fordeling på GRID. */
export function gridMedian(g: QGrid): number {
  const m = g.length >> 1;
  return g.length % 2 ? g[m] : (g[m - 1] + g[m]) / 2;
}

/** Prognosefeilen for én side av et legg med sanntid: transportmiddel,
 *  hvor sen prognosen sier den er, og hvor lenge det er til. Med `usualMin`
 *  (avgangens vanlige forsinkelse mot rutetid) også hvor mye senere den
 *  pleier å være enn prognosen (PROGNOSIS_ERROR_GIVEN_USUAL, 2026-12-12). */
export function legErrorGrid(leg: TripLeg, side: LegSide, nowMs = Date.now(), usualMin?: number | null): QGrid {
  const exp = side === "start" ? leg.expectedStartTime : leg.expectedEndTime;
  const h = (new Date(exp).getTime() - nowMs) / 60000;
  const group = prognosisGroup(leg.mode);
  const pred = liveDelayMin(leg, side);
  return (usualMin != null ? prognosisErrorGivenUsual(h, group, pred, usualMin) : null)
    ?? prognosisErrorGrid(h, group, pred);
}

/**
 * Forsinkelsesfordelingen for én side av et legg, i minutter relativt til
 * legets EXPECTED-tid.
 *   hist = historisk forsinkelse målt mot rutetid (null = ingen data)
 * Med sanntid: prognosefeilen (finnes alltid). Uten: historikken flyttet så
 * den måles fra expected (uten sanntid er expected = rutetid, flytt 0).
 */
export function anchoredGrid(leg: TripLeg, side: LegSide, hist: QGrid | null, nowMs = Date.now()): QGrid | null {
  if (isLive(leg)) return legErrorGrid(leg, side, nowMs, hist ? gridMedian(hist) : null);
  if (!hist) return null;
  const d = liveDelayMin(leg, side);
  return d === 0 ? hist : hist.map((v) => v - d);
}

// ---------------------------------------------------------------------------
// Rekker du FØRSTE buss? (2026-11-25)
//
// «Dra kl.» var legets avgangstid: står du på holdeplassen akkurat da, rekker
// du bussen bare hvis den ikke går før. Målt uke 46–47 (buss): Skyss går
// > 1 min før rutetid i 5,6 % av avgangene, Nordland 5,1 %, Kolumbus 4,5 %,
// Ruter 0,1 %. Sanntidsprognosen bommer også nedover, mest for busser som
// allerede er sene (se PROGNOSIS_ERROR).
//
// Regelen: vær på holdeplassen så tidlig at bussen har gått før deg høyst
// EARLY_LEVEL av dagene (1 av 20 vanlig dag, 1 av 50 viktig avtale). Et halvt
// minutt før er ikke å «gå før deg» (måleoppløsning, og du står ikke på
// sekundet) — derfor EARLY_TOLERANCE_MIN.
// ---------------------------------------------------------------------------

export const EARLY_LEVEL = { normal: 0.05, high: 0.02 } as const;
export const EARLY_TOLERANCE_MIN = 0.5;
/** Færre observasjoner enn dette: nedre persentil er bare den laveste verdien. */
export const EARLY_MIN_N = { normal: 15, high: 40 } as const;

/** Historisk nedre persentil for nivået, eller null når grunnlaget er for tynt.
 *  «Viktig avtale» faller tilbake til P5 når det er for få dager for P2. */
export function earlyQuantile(
  r: { p02?: number | null; p05?: number | null; n: number } | null | undefined,
  certainty: keyof typeof EARLY_LEVEL,
): number | null {
  if (!r) return null;
  if (certainty === "high" && r.n >= EARLY_MIN_N.high && r.p02 != null) return r.p02;
  return r.n >= EARLY_MIN_N.normal && r.p05 != null ? r.p05 : null;
}

/**
 * Hele minutter før legets EXPECTED avgang du bør stå på holdeplassen.
 *   histQ = historisk forsinkelse ved nivået (negativ = gikk før rutetid),
 *           null = ukjent
 * Uten sanntid: −histQ (forankret i rutetiden).
 * Med sanntid: prognosefeilen ved nivået, men aldri mer enn bussen har gått
 * før RUTETIDEN historisk — en sen buss kan ta igjen, men går sjelden før
 * rutetid (uten historikk: antatt ikke før rutetid).
 */
export function boardingBufferMin(
  leg: TripLeg, histQ: number | null, level: number, nowMs = Date.now(),
): number {
  if (referenceFor(leg.line?.id)) return 0;
  const d = liveDelayMin(leg, "start");
  let b: number;
  if (isLive(leg)) {
    const g = legErrorGrid(leg, "start", nowMs);
    const q = g[Math.min(g.length - 1, Math.max(0, Math.round(level * g.length - 0.5)))];
    b = Math.min(-q, d - Math.min(histQ ?? 0, 0));
  } else {
    if (histQ == null) return 0;
    b = d - histQ;
  }
  return Math.max(0, Math.ceil(b - EARLY_TOLERANCE_MIN - 1e-9));
}

/** Ett tall på samme måte: minutter å legge til expected-tiden.
 *  `histMin` er den historiske persentilen på nivå `level` (0,5 = median).
 *  `usualMin` = historisk median; utelatt brukes histMin når level er 0,5. */
export function anchoredMinutes(
  leg: TripLeg, side: LegSide, histMin: number | null | undefined, level = 0.5, nowMs = Date.now(),
  usualMin?: number | null,
): number | null {
  if (isLive(leg)) {
    const usual = usualMin !== undefined ? usualMin : level === 0.5 ? histMin ?? null : null;
    const g = legErrorGrid(leg, side, nowMs, usual);
    return g[Math.min(g.length - 1, Math.max(0, Math.round(level * g.length - 0.5)))];
  }
  if (histMin == null) return null;
  return histMin - liveDelayMin(leg, side);
}
