import { useQuery, useMutation, keepPreviousData } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import {
  useParquetQuery, primeParquetMetadata, prefetchManifestDates, useManifestDateRange, latestAvailableDate, useLatestDataDate,
  type QueryOptions,
} from "@/hooks/use-parquet-query";
import { warmupDuckDB } from "@/hooks/use-duckdb";
import Layout from "@/components/layout";
import { ShareButton } from "@/components/share-button";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { useState, useEffect, useLayoutEffect, useRef, useMemo, useId, Fragment } from "react";
import { useLocation, useSearch } from "wouter";
import {
  Navigation, Search, Clock, ArrowRight, AlertTriangle, CheckCircle,
  ArrowDown, ChevronDown, ChevronUp, Footprints, Bus, Train, Ship, TramFront,
  Accessibility, ArrowDownUp, ArrowUpDown, Calendar,
  Info, Database, BarChart3, Loader2, Map as MapIcon, LocateFixed, Star, History, X, Flag, SlidersHorizontal, Check,
} from "lucide-react";
import { BusLoading } from "@/components/bus-loading";
import { SectionLabel, StopRow } from "@/components/stop-picker";
import { cn, formatStopName } from "@/lib/utils";
import { computeDayType, DAY_TYPE_LABELS } from "@/lib/day-type";
import { InfoTip } from "@/components/info-tip";
import { TapTip } from "@/components/tap-tip";
import { TripSettings } from "@/components/trip-settings";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription,
} from "@/components/ui/dialog";
import { formatWeekdayDateNO } from "@/lib/date-utils";
import { ServiceJourneyDetail } from "@/components/service-journey-detail";
import { TripMapPanel } from "@/components/trip-route-map";
import { MODES_WITH_DELAY_DATA, lineChip } from "@/components/mode-icon";
import { LegCrowdBadge } from "@/components/crowd-badge";
import {
  getRecentStops, addRecentStop, getFavoriteStops, toggleFavorite,
  getRecentTrips, addRecentTrip, removeRecentTrip, type RecentTrip,
  getCurrentPositionAsStop,
  getLastKnownPosition,
} from "@/lib/stop-history";
import { transferStopOptions, rerouteTransfer,
  type TripLeg, type TripPattern, type DuckDelayRow, type StopEntry,
  type StopSearchResult,
  type TransferSpec, type TransferGapResult, type TransferGapObservation,
  type TransferGapSource, type DuckQueryFn, type ResolvedStatsWindow,
  legStops, minutesToHM, computeTransferGap, computeTransferGaps, gapResultFromRows, NO_DUCK,
  probFromGaps, shrunkProb, POOL_PRIOR_DAYS, isActualDepartureSource, SPECIFIC_MIN_DAYS,
  statsWindowSql, defaultWindowForDayType, stableSjId, stableSjPredicate, legEndPassing, aimedNearClause,
} from "@/lib/trip-shared";
import {
  useTransferIndex, useTransferIndexState, transferCovers, localTransferGapRows, localDelayDistribution, localLegTiming,
} from "@/lib/transfer-data";
import {
  type QGrid, type TransferBasis, type ReferenceReliability,
  referenceFor, referenceGrid, REFERENCE_DAYS, quantileGrid, maxGrid, shiftGrid, ZERO_GRID,
  transferProbFromMarginals, blendTransfer, lowerBound, mixtureCdf, mixtureQuantile, mixtureGrid,
  ON_TIME_TARGET, SAFER_HINT_LEVEL, SAFER_HINT_MAX_EARLIER_MIN, frequencyWords, MARGINAL_PRIOR_DAYS,
} from "@/lib/trip-model";
import { isLive, liveDelayMin, legErrorGrid, gridMedian, anchoredGrid, anchoredMinutes, LIVE_NEFF, boardingBufferMin, earlyQuantile, EARLY_LEVEL, typeDelayGrid } from "@/lib/live-model";

/** Linjebrikkens farge for et legg (operatørfarge for buss/Bybanen, ellers transportmiddel). */
const legChip = (leg: TripLeg) => lineChip(leg.mode, leg.line?.id, leg.line?.presentation?.colour);

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

/**
 * Brukerens valg i «Statistikkperiode»-filteret.
 *
 * `all` = ingen overstyring: statistikken låses til dagtypen for reisedatoen
 * (en onsdagsreise ser bare onsdagsdata). Alle andre valg OVERSTYRER den
 * låsen — da er det brukerens eget utvalg som gjelder, og UI-et sier
 * «valgte datoer» i stedet for «samme dagtype».
 */
type StatsTimeWindow = {
  type: "all" | "days" | "weekday" | "weekend" | "custom";
  value?: number;
  dateFrom?: string;
  dateTo?: string;
};

/** Overstyrer brukerens valg den automatiske dagtype-låsen? */
function windowOverridesDayType(w: StatsTimeWindow): boolean {
  return w.type !== "all";
}

/** Hvor mange dager bakover standardvinduet dekker. Se resolveStatsWindow for
 *  hvorfor det er begrenset i det hele tatt, og hva grensen koster statistisk. */
const DEFAULT_STATS_WINDOW_DAYS = 30;

/**
 * Gjør brukervalget om til et konkret vindu spørringene kan bruke.
 *
 * «Siste N dager» regnes fra FERSKESTE tilgjengelige data, ikke fra dagens
 * dato: ingesten kjører nattlig og kan henge etter, og da ville et vindu målt
 * fra i dag kunne bli helt tomt.
 *
 * `latestDataDate` skal være den FAKTISKE siste datadagen (MAX(date)).
 * `latestAvailableDate()` gir nå normalt det samme, siden manifestet oppgir
 * `maxDate` per fil. Kun for et manifest fra før det feltet fantes faller den
 * tilbake på å utlede datoen fra FILNAVNET, og da blir den ukefilens søndag —
 * opptil seks dager ETTER siste faktiske datadag. Som ankerpunkt ville det
 * skjøvet vindusstarten like langt fram og stille gitt færre dager enn
 * brukeren ba om (målt 9. august 2026: «Siste 7 dager» ga 5 dager, og tidlig
 * i uka ned mot 1). Rekkefølgen under er derfor målt → manifest → filnavn.
 */
function resolveStatsWindow(
  w: StatsTimeWindow,
  tripDayType: string,
  latestDataDate: string | null,
): ResolvedStatsWindow {
  switch (w.type) {
    case "days": {
      const latest =
        latestDataDate ?? latestAvailableDate("by-stop") ?? new Date().toISOString().slice(0, 10);
      const d = new Date(`${latest}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - Math.max((w.value ?? 7) - 1, 0));
      return { dayTypes: null, dateFrom: d.toISOString().slice(0, 10), dateTo: null };
    }
    // Samme dagtype-inndeling som resten av siten (stats-adapter.ts).
    case "weekday":
      return { dayTypes: ["weekday"], dateFrom: null, dateTo: null };
    case "weekend":
      return { dayTypes: ["saturday", "sunday"], dateFrom: null, dateTo: null };
    case "custom":
      return { dayTypes: null, dateFrom: w.dateFrom || null, dateTo: w.dateTo || null };
    case "all":
    default: {
      // Standardvinduet: samme dagtype som reisedagen, MEN nå også begrenset
      // bakover i tid (2026-08-22). Grunnen er kaldstartkostnaden: `dateFrom`
      // styrer `filesForFamily()`, altså hvor mange ukefiler DuckDB må åpne,
      // og hver fil koster ~6 sekvensielle HTTP-kall (målt, se NOTES.md
      // punkt 4). Uten grense åpnes ALLE ukefilene ved hvert søk.
      //
      // MERK at vi IKKE bruker `case "days"` til dette: den setter
      // `dayTypes: null` og ville dermed sluppet lørdags- og søndagsdata inn i
      // en onsdagsreise. Her beholdes dagtype-låsen; det eneste nye er
      // datogrensen.
      //
      // Kostnaden er målt, ikke antatt (samme datagrunnlag, 68 dager mot 30):
      //   overgangene:  alle 14 testede holdt seg over 5-dagersterskelen på
      //                 begge spor; median falt 19 → 13 dager (eksakt match)
      //                 og 49 → 22 (pool)
      //   persentiler:  andel (stopp × linje × dagtype)-celler med ≥20 obs
      //                 falt fra 59,5 % til 53,4 %
      //   filer:        5 av 11 ukefiler i stedet for alle
      const latest =
        latestDataDate ?? latestAvailableDate("by-stop") ?? null;
      if (!latest) return defaultWindowForDayType(tripDayType);
      const d = new Date(`${latest}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - (DEFAULT_STATS_WINDOW_DAYS - 1));
      return {
        dayTypes: [tripDayType],
        dateFrom: d.toISOString().slice(0, 10),
        dateTo: null,
      };
    }
  }
}

/** Stabil nøkkeldel for React Query, så et vindusbytte gir ny spørring. */
function statsWindowKey(w: ResolvedStatsWindow): string {
  return `${(w.dayTypes ?? []).join("+") || "-"}|${w.dateFrom ?? "-"}|${w.dateTo ?? "-"}`;
}

/** «3. aug.» — kort norsk dato for vindusetiketter. */
function shortDateNO(iso: string): string {
  const d = new Date(`${iso}T12:00:00`);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleDateString("nb-NO", { day: "numeric", month: "short" });
}

/**
 * Menneskelig beskrivelse av vinduet som FAKTISK brukes. Vises i filterpanelet
 * slik at «Siste 7 dager» kan etterprøves mot en konkret startdato — vinduet
 * regnes fra siste datadag, ikke fra i dag, og de to er sjelden like.
 */
function describeWindow(w: ResolvedStatsWindow): string {
  if (w.dayTypes && w.dayTypes.length > 0) {
    return w.dayTypes.length === 1 && w.dayTypes[0] === "weekday"
      ? "alle ukedager i datagrunnlaget"
      : "alle lørdager og søndager i datagrunnlaget";
  }
  if (w.dateFrom && w.dateTo) return `${shortDateNO(w.dateFrom)}–${shortDateNO(w.dateTo)}`;
  if (w.dateFrom) return `f.o.m. ${shortDateNO(w.dateFrom)}`;
  if (w.dateTo) return `t.o.m. ${shortDateNO(w.dateTo)}`;
  return "hele datagrunnlaget";
}

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const MODE_LABELS: Record<string, string> = {
  bus: "Buss",
  tram: "Trikk",
  rail: "Tog",
  metro: "T-bane",
  water: "Bat",
  coach: "Flybuss",
  foot: "Gange",
  bicycle: "Sykkel",
  scooter_rental: "Elsparkesykkel",
};

// Ikonene her skal stemme med components/mode-icon.tsx. Denne tabellen hadde
// `coach: Plane`, så ekspressbusser fikk FLYSYMBOL i reiseforslagene mens
// samme mode ble tegnet som buss ellers på siden. `coach` er ekspress-/
// langdistansebuss (Entur bruker den også for flybuss) — den kjører på veien,
// og skal ha buss-ikon. `ferry` er med fordi sanntidsdataene kaller båt det,
// mens Entur sier `water`.
const MODE_ICONS: Record<string, typeof Bus> = {
  bus: Bus,
  coach: Bus,
  tram: TramFront,
  metro: TramFront,
  rail: Train,
  water: Ship,
  ferry: Ship,
  foot: Footprints,
};

// Spurt-scenariet: gangtiden regnes om til spurt-tempo, pluss en liten
// sikkerhetsmargin for å komme seg av bussen og i gang.
const SPRINT_MARGIN_SEC = 10;
const SPRINT_MARGIN_MIN = SPRINT_MARGIN_SEC / 60;
/** «Rekker byttet» = fremme minst så mange minutter utover gangtiden før neste
 *  avgang. Var 2 min fram til 2026-12-02; Emilie: «trenger bare være 1 min».
 *  Brukes i prosenten på kortet, poengsummen, P80 og plan B. */
const TRANSFER_MARGIN_MIN = 1;
/** Enturs egen minste byttetid (min) — glideren står her som standard. */
const ENTUR_DEFAULT_SLACK_MIN = 2;

/** Marginen et bytte krever utover gangtiden. T-bane → T-bane uten gange
 *  (samme plattform eller rett over) krever 0 min (Emilie 2026-12-07: «Dersom
 *  det ikke er gange, kan margin for å rekke byttet på T-bane være 0 min»);
 *  alt annet TRANSFER_MARGIN_MIN. Fasiten i replay_trips.py teller allerede
 *  et bytte som rukket med 0 min, uansett transportmiddel. */
function requiredMarginMin(legA: TripLeg, legB: TripLeg, walkMin: number): number {
  return walkMin <= 0 && legA.mode === "metro" && legB.mode === "metro" ? 0 : TRANSFER_MARGIN_MIN;
}

/** Gangfart-glideren bak infoikonet i Filtre (Emilie 11.12: «for reisende med
 *  sykkel eller superkrefter»). Ikke 0: Entur kan ikke regne gange i 0 m/s. */
const WALK_SPEED_MIN = 1;
const WALK_SPEED_MAX = 30;

/** Valgene for gangfart i Filtre (km/t → navn). 5 km/t er vanlig gange. */
const WALK_SPEED_NAMES: Record<number, string> = { 3: "Sakte", 4: "Rolig", 5: "Vanlig", 6: "Rask", 7: "Svært rask" };

/** «Løp hvis du må» (Innstillinger, Emilie 9.12): løpefarten når krysset er
 *  på. Av = løpefart lik gangfart, og ingen spurt i regnestykket. */
const RUN_SPEED_KMH = 12;
const SPRINT_SPEED_LABEL = `${RUN_SPEED_KMH} km/t + ${SPRINT_MARGIN_SEC} sek`;

/** Tiden et bytte krever (min): gange + margin, eller — med «Løp hvis du
 *  må» (runRatio = gangfart / løpefart < 1) — løping + 10 sek, det som er
 *  minst (T-bane uten gange krever 0 min og blir ikke strengere av å løpe). */
function transferNeedMin(walkMin: number, marginMin: number, runRatio: number): number {
  const normal = walkMin + marginMin;
  return runRatio < 1 ? Math.min(normal, walkMin * runRatio + SPRINT_MARGIN_MIN) : normal;
}

/** requiredMarginMin per bytte i reisen, i samme rekkefølge som transferWalkTimes. */
function transferMargins(pattern: TripPattern): number[] {
  const transit = pattern.legs.filter((l) => l.mode !== "foot");
  const walks = transferWalkTimes(pattern);
  return walks.map((w, t) => requiredMarginMin(transit[t], transit[t + 1], w));
}

// ---------------------------------------------------------------------------
// DuckDB helpers
// ---------------------------------------------------------------------------

function esc(s: string) { return s.replace(/'/g, "''"); }

type LegTimingSpec = {
  key: string;
  serviceJourneyId: string;
  quayRef: string;
  lineRef: string;
  kind: "dep" | "arr";
  aimedHour: number;
  /** Rutetid på plattformen (min. siden midnatt). Samme-avgang-nivået krever
   *  at radens rutetid stemmer — ringlinjer passerer plattformen to ganger. */
  aimedMin?: number | null;
  dayType: string;
  /** Brukervalgt statistikkperiode; utelatt → lås til dayType. */
  statsWindow?: ResolvedStatsWindow;
};

type LegTimingResult = {
  p50: number | null;
  p80: number | null;
  n: number;
  method: "sj" | "aimed" | "hour1" | "hour2" | "none";
  /** Nedre hale (gikk FØR rutetid) og andel > 1 min før — for «vær på
   *  holdeplassen N min før» (live-model.boardingBufferMin). Bare «dep». */
  p02?: number | null;
  p05?: number | null;
  early1?: number | null;
};

/** Plukk nedre-hale-feltene fra et DuckDB- eller overgangsfil-svar. */
const lowTail = (r: { p02?: number | null; p05?: number | null; early1?: number | null } | undefined) =>
  ({ p02: r?.p02 ?? null, p05: r?.p05 ?? null, early1: r?.early1 ?? null });

// ---------------------------------------------------------------------------
// Empirisk overgangs-suksess: SQL og typer bor nå i lib/trip-shared.ts
// (delt med overgangsanalyse-dialogen og plan-grafene). Selve beregningen kjøres
// sekvensielt for ALLE reiseforslag på sidenivå — se gap-prefetch-effekten i
// TripPlanner.
// ---------------------------------------------------------------------------

/** Build SQL for per-SJ (delta=undefined) or hour-window (delta=1|2) leg timing query.
 *  aimed_departure / aimed_arrival columns in Parquet are "HH:MM:SS" time strings. */
function legTimingSql(s: LegTimingSpec, delta?: number | "aimed"): string {
  const col = s.kind === "dep" ? "delay_departure_min" : "delay_arrival_min";
  const aimedCol = s.kind === "dep" ? "aimed_departure" : "aimed_arrival";
  const win = statsWindowSql(s.statsWindow ?? defaultWindowForDayType(s.dayType));
  const where = delta === "aimed"
    // Samme rutetid på samme linje og plattform: «samme avgang» for
    // operatører der HELE id-en byttes med ruteplanen (Kolumbus:
    // 3009_250903…_1001 → 3009_260817…_1001). Uten dette nivået falt
    // buss 208 07:49 (12–22 min sen HVER dag) til linjens timespool og fikk
    // «to av tre dager» i stedet for ~1 av 8 (brukertest runde 7).
    ? `line_ref = '${esc(s.lineRef)}' AND stop_ref = '${esc(s.quayRef)}'
       ${win} ${aimedNearClause(aimedCol, s.aimedMin ?? null)}`
    : delta != null
    ? `line_ref = '${esc(s.lineRef)}' AND stop_ref = '${esc(s.quayRef)}'
       ${win}
       AND CAST(SUBSTR(${aimedCol}, 1, 2) AS INTEGER) BETWEEN ${s.aimedHour - delta} AND ${s.aimedHour + delta}`
    // Stabil id (siste ledd), som overgangs-SQL-en og overgangsfilene: hele
    // Skyss-id-en endres nesten daglig og ga 2–3 dager i stedet for ~20.
    : `${stableSjPredicate(stableSjId(s.serviceJourneyId))} AND stop_ref = '${esc(s.quayRef)}'
       ${win} ${aimedNearClause(aimedCol, s.aimedMin ?? null)}`;
  return `
    SELECT
      PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY ${col}) AS p50,
      PERCENTILE_CONT(0.80) WITHIN GROUP (ORDER BY ${col}) AS p80,
      PERCENTILE_CONT(0.02) WITHIN GROUP (ORDER BY ${col}) AS p02,
      PERCENTILE_CONT(0.05) WITHIN GROUP (ORDER BY ${col}) AS p05,
      AVG(CASE WHEN ${col} < -1 THEN 1.0 ELSE 0.0 END) AS early1,
      COUNT(*) AS n
    FROM delays_by_stop WHERE ${where} AND ${col} IS NOT NULL
  `;
}

/** "HH:MM:SS" fra en passering → minutter siden midnatt. */
function passingMin(p: { time: string } | null): number | null {
  const [h, m] = p?.time?.split(":").map(Number) ?? [];
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

/** Samme nivåtrapp som DuckDB-veien under, men fra overgangsfilene.
 *  null = ikke dekket (eller henting feilet) → bruk DuckDB. */
async function legTimingLocal(s: LegTimingSpec): Promise<LegTimingResult | null> {
  if (!s.statsWindow) return null;
  const spec = { ...s, window: s.statsWindow };
  const r0 = await localLegTiming(spec, undefined);
  if (!r0) return null;
  if (r0.n >= SPECIFIC_MIN_DAYS) return { p50: r0.p50, p80: r0.p80, n: r0.n, method: "sj", ...lowTail(r0) };
  if (s.aimedMin != null) {
    const ra = await localLegTiming(spec, "aimed");
    if (!ra) return null;
    if (ra.n >= SPECIFIC_MIN_DAYS) return { p50: ra.p50, p80: ra.p80, n: ra.n, method: "aimed", ...lowTail(ra) };
  }
  const r1 = await localLegTiming(spec, 1);
  if (!r1) return null;
  if (r1.n >= SPECIFIC_MIN_DAYS) return { p50: r1.p50, p80: r1.p80, n: r1.n, method: "hour1", ...lowTail(r1) };
  const r2 = await localLegTiming(spec, 2);
  if (!r2) return null;
  return { p50: r2.p50, p80: r2.p80, n: r2.n, method: r2.n > 0 ? "hour2" : "none", ...lowTail(r2) };
}

/**
 * Hvor statistikken for et sett linjer skal komme fra: overgangsfilene når de
 * dekker linjene og vinduet (ingen DuckDB nødvendig), ellers DuckDB når den er
 * klar. Modusen er med i query-nøkkelen, så et bytte gir ny beregning.
 */
type StatsSource = "local" | "duck" | "off";
function useStatsSource(
  window: ResolvedStatsWindow | undefined,
  lineRefs: string[],
  duckReady: boolean,
): StatsSource {
  const idx = useTransferIndex();
  if (lineRefs.length > 0 && transferCovers(idx, window, lineRefs)) return "local";
  return duckReady ? "duck" : "off";
}

/** Hook: per-SJ estimated departure/arrival delay with ±1h / ±2h fallback. */
function useEstimatedLegTimes(
  specs: LegTimingSpec[],
  active: boolean,
  duckReady: boolean,
  duckQuery: (sql: string, params?: unknown[], options?: QueryOptions) => Promise<any[]>,
) {
  const source = useStatsSource(specs[0]?.statsWindow, specs.map((s) => s.lineRef), duckReady);
  return useQuery<Map<string, LegTimingResult>>({
    queryKey: [
      "duck-leg-timing",
      source,
      // Med: faller overgangsfilene gjennom og DuckDB først startes da (den
      // lastes ikke lenger på forhånd), regnes det på nytt når den er klar.
      duckReady,
      // Vinduet MÅ være med: ellers gjenbrukes gamle tall når brukeren bytter
      // statistikkperiode (staleTime er Infinity).
      ...specs.map(s =>
        `${s.key}|${s.serviceJourneyId}|${s.quayRef}|${s.kind}|${s.aimedMin ?? ""}|${s.dayType}|` +
        statsWindowKey(s.statsWindow ?? defaultWindowForDayType(s.dayType))),
    ],
    enabled: active && source !== "off" && specs.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const out = new Map<string, LegTimingResult>();
      for (const s of specs) {
        // Bybanen: se useTripDelayDistribution — ingen ekte målinger.
        if (referenceFor(s.lineRef)) {
          out.set(s.key, { p50: null, p80: null, n: 0, method: "none" });
          continue;
        }
        if (source === "local") {
          const local = await legTimingLocal(s).catch(() => null);
          if (local) {
            out.set(s.key, local);
            continue;
          }
          if (!duckReady) {
            warmupDuckDB(); // filene svarte ikke — DuckDB tar det når den er klar
            out.set(s.key, { p50: null, p80: null, n: 0, method: "none" });
            continue;
          }
        }
        // Samme vindu som SQL-en filtrerer på, men her styrer det hvilke
        // UKEFILER som åpnes. Uten dette leste hver av disse spørringene alle
        // filene, og viewet ble bygget om fram og tilbake mellom 5 og 11 filer
        // mellom hver spørring (observert i __duckTimings).
        const opts: QueryOptions = {
          family: "by-stop",
          fromDate: s.statsWindow?.dateFrom ?? undefined,
          toDate: s.statsWindow?.dateTo ?? undefined,
        };
        const r0 = await duckQuery(legTimingSql(s), undefined, opts);
        if ((r0[0]?.n ?? 0) >= SPECIFIC_MIN_DAYS) {
          out.set(s.key, { p50: r0[0].p50, p80: r0[0].p80, n: r0[0].n, method: "sj", ...lowTail(r0[0]) });
          continue;
        }
        if (s.aimedMin != null) {
          const ra = await duckQuery(legTimingSql(s, "aimed"), undefined, opts);
          if ((ra[0]?.n ?? 0) >= SPECIFIC_MIN_DAYS) {
            out.set(s.key, { p50: ra[0].p50, p80: ra[0].p80, n: ra[0].n, method: "aimed", ...lowTail(ra[0]) });
            continue;
          }
        }
        const r1 = await duckQuery(legTimingSql(s, 1), undefined, opts);
        if ((r1[0]?.n ?? 0) >= SPECIFIC_MIN_DAYS) {
          out.set(s.key, { p50: r1[0].p50, p80: r1[0].p80, n: r1[0].n, method: "hour1", ...lowTail(r1[0]) });
          continue;
        }
        const r2 = await duckQuery(legTimingSql(s, 2), undefined, opts);
        const n2 = r2[0]?.n ?? 0;
        out.set(s.key, { p50: r2[0]?.p50 ?? null, p80: r2[0]?.p80 ?? null, n: n2, method: n2 > 0 ? "hour2" : "none", ...lowTail(r2[0]) });
      }
      return out;
    },
  });
}

/**
 * Det et reiseforslag-kort rapporterer opp til lista om sin P80-ankomst
 * (overgangsjustert, se arrivalQuantileLevel). Brukes til «Tryggest»-merket og
 * sorteringen «Trygg ankomst».
 *  - pending: overgangsanalysen/statistikken er ikke ferdig ennå
 *  - arrivalMs: planlagt ankomst + P80-forsinkelse; null = ukjent eller P80
 *    ligger i «mistet overgang»-grenen (beyond)
 */
type P80Report = {
  pending: boolean; arrivalMs: number | null; beyond: boolean;
  /** Samme for «nesten alltid» (19 av 20 dager) — enkel visning, «Viktig avtale». */
  p95ArrivalMs?: number | null;
  /** Sannsynligheten for å rekke alle overganger (1 = ingen overganger, null = ukjent). */
  pMakeAll?: number | null;
  /** P(fremme innen fristen) ved «Fremme kl.»-søk, per sikkerhetsvalg (null = ukjent).
   *  «Viktig avtale» bruker den forsiktige nedre grensen for byttene (lib/trip-model). */
  pOnTime?: Record<Certainty, number> | null;
  /** Median ankomst — ventetiden i beslutningsregelen. */
  medianMs?: number | null;
  /** Poengsummen på kortet: P(fremme høyst ON_SCHEDULE_SLACK_MIN etter
   *  tiden kortet viser), byttene regnet med (null = ukjent). */
  pInRute?: number | null;
  /** Svaret avhenger av hva som skjer om du mister et bytte → hent plan B. */
  wantsPlanB?: boolean;
  /** Byttet er ukjent og regnet som «du mister det» (verste fall, med plan B). */
  assumedMiss?: boolean;
  /** Kortet har fått plan B-svaret (også «fant ingen») og regnet det inn. */
  hasPlanB?: boolean;
  /** Det vi mangler data om — vises på kortet, skjuler aldri reisen. */
  missing?: string[];
  /** Strekninger uten egen historikk, anslått ut fra linjer av samme type og
   *  lengde (lib/type-delay.ts, docs/forenkling.md M1). */
  byType?: string[];
  /** Ingen strekning har egne målinger: alt er anslått ut fra lignende linjer
   *  (eller rutetiden for typer vi ikke har målt). Merkes på kortet og i svaret. */
  noData?: boolean;
  /** Linjer der tallene er operatørens egne (REFERENCE_LINES), ikke våre målinger. */
  references?: ReferenceReliability[];
  /** Hele minutter før første avgang du bør stå på holdeplassen (bussen går
   *  av og til før tiden) — trekkes fra «Dra kl.». Se live-model.boardingBufferMin. */
  boardBuffer?: Record<Certainty, number>;
  /** Andel dager første avgang gikk > 1 min før rutetid (null = ukjent). */
  earlyShare?: number | null;
  /** «buss 3» — linjen bufferen gjelder. */
  boardLabel?: string;
  /** Første legg har sanntid — bufferen kommer da (også) fra prognosefeilen. */
  boardLive?: boolean;
};

/** «Vær på holdeplassen 2 min før – …» eller null når det ikke trengs. */
function boardingSentence(r: P80Report | undefined, certainty: Certainty): string | null {
  const b = r?.boardBuffer?.[certainty] ?? 0;
  if (b <= 0) return null;
  const who = r?.boardLabel ?? "bussen";
  // Et fly «går ikke før tiden» på den måten — og ingen står på en holdeplass.
  if (/^fly/i.test(who)) return null;
  const share = r?.earlyShare;
  const why = r?.boardLive
    ? `${who} går av og til før tiden skjermen viser`
    : share != null && share >= 0.01
      ? `${who} har gått mer enn 1 min før rutetid ${Math.round(share * 100)} % av dagene`
      : `${who} går av og til før rutetid`;
  return `Vær på holdeplassen ${b} min før – ${why}. Det er regnet med i tiden.`;
}

/** «Dra kl.» for et forslag: avgangstid minus minuttene på holdeplassen. */
function leaveMs(p: TripPattern, r: P80Report | undefined, certainty: Certainty): number {
  return new Date(p.expectedStartTime).getTime() - (r?.boardBuffer?.[certainty] ?? 0) * 60000;
}

/** Alt i rapporten som kan endre anbefalingen — for å se om en ny rapport er lik den gamle. */
function reportKey(r: P80Report): string {
  return [
    r.pending, r.arrivalMs, r.beyond, r.p95ArrivalMs, r.pMakeAll, r.medianMs, r.pInRute,
    r.pOnTime ? `${r.pOnTime.normal}/${r.pOnTime.high}` : "",
    r.wantsPlanB, r.assumedMiss, r.hasPlanB, r.noData,
    (r.missing ?? []).join(";"), (r.byType ?? []).join(";"), (r.references ?? []).map((x) => x.name).join(";"),
    r.boardBuffer ? `${r.boardBuffer.normal}/${r.boardBuffer.high}` : "", r.earlyShare, r.boardLabel, r.boardLive,
  ].join("|");
}

/**
 * Hvor sikker brukeren vil være i enkel visning:
 *  - normal: «Vanlig dag» = framme innen tiden 4 av 5 dager (P80)
 *  - high:   «Viktig avtale» = nesten alltid, 19 av 20 dager (P95)
 */
type Certainty = "normal" | "high";
const SIMPLE_KEY = "sentur_enkel_visning";
/** fornerder.sentur.no (Emilie 2026-11-25): samme app, men den tekniske
 *  visningen (persentiler, alle forslag) er standard. Et eget valg brukeren
 *  har gjort på domenet huskes fortsatt (localStorage er per domene). */
const NERD_HOST = typeof location !== "undefined" && location.hostname.startsWith("fornerder.");
function readSimplePref(): boolean {
  try {
    const v = localStorage.getItem(SIMPLE_KEY);
    return v === null ? !NERD_HOST : v !== "0";
  } catch { return !NERD_HOST; }
}
function writeSimplePref(on: boolean) {
  try { localStorage.setItem(SIMPLE_KEY, on ? "1" : "0"); } catch { /* privat modus o.l. */ }
}

const SIMPLE_MODE_WORDS: Record<string, string> = {
  bus: "buss", tram: "trikk", rail: "tog", metro: "T-bane", water: "båt",
  coach: "ekspressbuss", air: "fly",
};
/** «buss 300 fra Åsane terminal, så 600 fra Bergen busstasjon» */
/** «buss 22», «tog R40», «fly DY750» — men «Flytoget», som folk sier (ikke «tog FLY2»). */
function simpleLegName(l: TripLeg): string {
  if (l.line?.id?.startsWith("FLT:")) return "Flytoget";
  // Bilferjer har rutenummer (Moss–Horten = 1000, Halhjem–Sandvikvåg = 1018)
  // som ingen bruker — «båt 1000» leser rart. Hurtigbåter beholder nummeret.
  if (l.mode === "water" && /carferry/i.test(l.transportSubmode ?? "")) return "ferja";
  return `${simpleModeWord(l)}${l.line?.publicCode ? ` ${l.line.publicCode}` : ""}`;
}
function simpleModeWord(l: TripLeg): string {
  // Bergen sier «Bybanen», resten av landet «trikk».
  if (l.mode === "tram" && l.line?.id?.startsWith("SKY:")) return "Bybanen";
  return SIMPLE_MODE_WORDS[l.mode] ?? l.mode;
}
/**
 * Varianter av samme reise (2026-11-30). Entur gir ofte flere forslag med
 * SAMME første avgang og samme linjer, som bare skiller seg i hvor eller
 * hvilken avgang du bytter til: T-bane 5 → 3 kan byttes på Majorstuen eller
 * Stortinget, og til T-bane 3 kl. 10:31 (knapt) eller 10:37. Kringsjå →
 * Mortensrud ga 16 kort. Vi viser ett per gruppe: det med mest tid til byttet
 * (Emilie: «bytt mellom x og y, men med en anbefaling»), og nevner de andre
 * på kortet. Unntak: holder et knappere bytte nesten alltid, er DET kortet.
 */
function variantGroupKey(p: TripPattern): string {
  const transit = p.legs.filter((l) => l.mode !== "foot");
  const first = transit[0];
  if (!first) return "";
  return `${first.serviceJourney?.id ?? `${first.line?.id}@${first.expectedStartTime}`}|${transit.map((l) => l.line?.id ?? l.mode).join(">")}`;
}
type TwinOther = { stop: string; minMargin: number; arrMs: number; boardMs: number; boardName: string; pMake: number | null };
type TwinInfo = { stop: string; minMargin: number; arrMs: number; others: TwinOther[] };
/** Holder byttet så ofte at den knappere varianten er like god å anbefale. */
const TWIN_TIGHT_OK = 0.9;
function minMarginOf(p: TripPattern): number {
  const m = transferMarginsMin(p);
  return m.length > 0 ? Math.min(...m) : Number.POSITIVE_INFINITY;
}
/** Byttestedene i et forslag (påstigning for hvert legg etter det første). */
function transferStops(p: TripPattern): string {
  return p.legs.filter((l) => l.mode !== "foot").slice(1)
    .map((l) => formatStopName(l.fromPlace.name ?? "")).join(" og ");
}

/** Reserve når du mister et bytte: planlagt ankomst med neste avgang. */
/** Reserven når du mister et bytte: neste avgang derfra — eller å gå, når
 *  det er raskere (2026-11-30: Nesttun → Øvsttun, 70-bussen går hver time). */
type PlanBInfo = {
  arrMs: number; depMs: number; label: string; walk?: boolean; from?: string;
  /** Reserven har selv bytter: P(de holder), og ankomsten med alternativet
   *  etter (eller gange) når de ryker. Før 2026-12-01 ble reserven regnet som
   *  sikker — Lyderhornsveien → Øvsttun lovet «fire av fem dager» med en
   *  reserve (610 → 70, 3 min bytte) som holdt 4 av 10 dager (brukertest). */
  pMake?: number; nextArrMs?: number;
  /** Reserven er å bli sittende på bussen du er på (2026-12-02). */
  stay?: boolean;
  /** Resten etter «blir sittende på X»: « til Nesttun og går derfra» /
   *  « og bytter til buss 29 på Heradshuset». */
  stayThen?: string;
};

/** «går buss 70 kl. 21:00» / «går du fra Nesttun (22 min)». */
function planBGoes(pb: PlanBInfo): string {
  if (pb.walk) return `går du fra ${pb.from ?? "byttestedet"} (${Math.round((pb.arrMs - pb.depMs) / 60000)} min)`;
  if (pb.stay) return `blir du sittende på ${pb.label}${pb.stayThen ?? ""}`;
  return `går ${pb.label} kl. ${formatTime(new Date(pb.depMs).toISOString())}`;
}

/** Byttene i et reiseforslag: indeksen til legget du bytter TIL. */
/** Lengste rene gåtur vi foreslår som plan B (gangvei, ~40 min). Var 2,5 km
 *  luftlinje før 2026-12-02, da gange ble hentet med et eget kall. */
const PLAN_B_WALK_MAX_ROUTE_M = 3250;

function transferTargetLegs(p: TripPattern): number[] {
  const transit = p.legs.map((l, i) => (l.mode !== "foot" ? i : -1)).filter((i) => i >= 0);
  return transit.slice(1);
}

/**
 * Trenger dette forslaget en «mister du byttet»-reserve? Kortet avgjør selv
 * (wantsPlanB): når byttet kan ryke så ofte at miss-grenen betyr noe for
 * svaret, eller når byttet er helt ukjent. Bytter vi rekker nesten alltid
 * trenger ingen reserve — det sparer Entur-kall (og ventetid).
 */
function needsPlanB(p: TripPattern, r: P80Report | undefined): boolean {
  if (!r || r.pending || transferTargetLegs(p).length === 0) return false;
  return r.wantsPlanB === true;
}

/** Under dette regnes byttet som så sikkert at plan B ikke hentes. */
const PLAN_B_BELOW = 0.97;

const fmtPct = (p: number) => `${(p * 100).toLocaleString("nb-NO", { maximumFractionDigits: 1 })} %`;

/** «Bybanen AS, bærekraftsrapport 2023: 99,3 % i rute, 4,1 % innstilt.» */
function referenceSentence(r: ReferenceReliability): string {
  return `Vi har ikke egne målinger av ${r.name} – sanntidsdataene for Bybanen er rutetider, ikke målinger. ` +
    `Vi bruker i stedet ${r.source}: ${fmtPct(r.punctuality)} av avgangene i rute, ` +
    `${fmtPct(1 - r.regularity)} innstilt (${r.year}).`;
}

/** Merke med forklaring som kan LESES på mobil: trykk åpner boblen
 *  (title-attributt vises bare ved musepeker — brukertest 2026-11-25). */
function TipBadge({ className, tip, children }: { className: string; tip: React.ReactNode; children: React.ReactNode }) {
  return (
    <TapTip content={tip}>
      <button type="button" className={cn(className, "cursor-help text-left decoration-dotted underline-offset-2 hover:underline")}>
        {children}
      </button>
    </TapTip>
  );
}

/**
 * Poengsummen på reisekortene (Emilie 2026-12-02): «N av 10» dager du er
 * fremme høyst så mange minutter etter tiden kortet viser, med risikoen for å
 * miste byttene regnet inn. Uavhengig av søketidspunktet — også ved «Fremme
 * kl.» (Emilie 2.12: fristen styrer rekkefølgen og anbefalingen, ikke tallet).
 */
const ON_SCHEDULE_SLACK_MIN = 2;

/** «N av 10» — 10 først fra 97,5 %, så 10 av 10 ikke lover mer enn tallet tåler. */
function scoreTenths(p: number): number {
  return Math.min(10, Math.max(0, Math.floor(p * 10 + 0.25)));
}

/** Klokkeslett som på Entur: sanntid i rødt og rutetiden strøket, når de er ulike.
 *  `live`: sanntid i rødt også når den er lik rutetiden («Vis estimert forsinkelse»). */
function LegTime({ expected, aimed, strong = false, live = false }: { expected: string; aimed?: string; strong?: boolean; live?: boolean }) {
  const base = cn("font-mono leading-tight tabular-nums", strong ? "text-[15px] font-semibold" : "text-[13px]");
  // Sammenlign klokkeslettene slik de vises — sekunder fra hverandre ga
  // «11:00» i rødt over en strøket «11:00».
  if (!aimed || formatTime(aimed) === formatTime(expected)) {
    return (
      <span className={cn(base, live && "text-red-700 dark:text-red-400")} aria-label={live ? `sanntid ${formatTime(expected)}` : undefined}>
        {formatTime(expected)}
      </span>
    );
  }
  return (
    <span className="flex flex-col items-start">
      <span className={cn(base, "text-red-700 dark:text-red-400")}>{formatTime(expected)}</span>
      <span className="font-mono text-[11px] leading-tight text-muted-foreground line-through" aria-label={`rutetid ${formatTime(aimed)}`}>
        {formatTime(aimed)}
      </span>
    </span>
  );
}

/**
 * Reisen som én linje, etter Entur sine resultatkort: linjebrikker med
 * avgangstid under, prikket strek fram til et flagg med ankomsttiden.
 * Gange vises bare når den tar minst 3 min.
 */
function TripTimeline({ pattern, est }: { pattern: TripPattern; est?: CardEstimates | null }) {
  const items = pattern.legs.filter((l) => l.mode !== "foot" || (l.duration ?? 0) >= 180);
  const firstTransit = pattern.legs.find((l) => l.mode !== "foot");
  const dash = "mt-[11px] border-t-2 border-dotted border-muted-foreground/40";
  return (
    <div className="flex flex-wrap items-start gap-y-2">
      <span className="sr-only">
        Avgang {formatTime(pattern.expectedStartTime)}, fremme {formatTime(pattern.expectedEndTime)}.
      </span>
      {items.map((leg, k) => (
        <Fragment key={k}>
          {k > 0 && <span aria-hidden className={cn(dash, "w-2 sm:w-3 mx-0.5")} />}
          {leg.mode === "foot" ? (
            <span className="flex h-[22px] items-center gap-0.5 text-xs text-muted-foreground" title="Gange">
              <Footprints className="h-3.5 w-3.5" aria-label="Gange" />
              {Math.round((leg.duration ?? 0) / 60)} min
            </span>
          ) : (
            <span className="flex flex-col items-start gap-1">
              <span className={cn("inline-flex h-[24px] items-center gap-1 rounded-md px-1.5 text-[13px] font-bold leading-none", legChip(leg).className)}
                style={legChip(leg).style}>
                <ModeIcon mode={leg.mode} className="h-3.5 w-3.5" />
                {leg.line?.publicCode || modeLabel(leg.mode)}
              </span>
              <EstLegTime est={est?.start.get(pattern.legs.indexOf(leg))}
                expected={leg.expectedStartTime} aimed={leg.aimedStartTime} strong={leg === firstTransit} />
            </span>
          )}
        </Fragment>
      ))}
      <span aria-hidden className={cn(dash, "flex-1 min-w-4 mx-1")} />
      <span className="flex flex-col items-end gap-1 ml-auto [&>span:last-child]:items-end">
        <span className="flex h-[22px] items-center"><Flag className="h-4 w-4" aria-label="Fremme" /></span>
        <EstLegTime est={est?.arrival} expected={pattern.expectedEndTime} aimed={pattern.aimedEndTime} strong />
      </span>
    </div>
  );
}

/**
 * Én rad i den loddrette tidslinjen (utvidet kort, enkel visning — som hos
 * Entur): tid til venstre, en strek med prikk i midten, innhold til høyre.
 * Streken over og under prikken styres hver for seg: hel = du sitter på,
 * prikket = gange eller bytte.
 */
type RailStyle = "solid" | "dotted" | null;
function TLRow({
  time,
  above = null,
  below = null,
  dot = null,
  compact = false,
  children,
}: {
  time?: React.ReactNode;
  above?: RailStyle;
  below?: RailStyle;
  dot?: "stop" | "small" | "flag" | null;
  compact?: boolean;
  children?: React.ReactNode;
}) {
  const seg = (st: RailStyle) =>
    st === "solid" ? "w-[3px] bg-foreground" : "w-0 border-l-2 border-dotted border-muted-foreground/50";
  return (
    <div className="flex gap-2" data-tl-dot={dot ?? undefined}>
      <div className="w-12 shrink-0">{time}</div>
      <div className="relative w-4 shrink-0" aria-hidden>
        {above && <span className={cn("absolute left-1/2 top-0 h-[10px] -translate-x-1/2", seg(above))} />}
        {below && <span className={cn("absolute left-1/2 top-[10px] bottom-0 -translate-x-1/2", seg(below))} />}
        {dot === "stop" && (
          <span className="absolute left-1/2 top-[10px] size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-foreground bg-background" />
        )}
        {dot === "small" && (
          <span className="absolute left-1/2 top-[8px] size-[7px] -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground bg-background" />
        )}
        {dot === "flag" && <Flag className="absolute left-1/2 top-[2px] h-4 w-4 -translate-x-1/2 bg-background" />}
      </div>
      <div className={cn("min-w-0 flex-1", compact ? "pb-1" : "pb-3")}>{children}</div>
    </div>
  );
}

/** Andre varianter av samme reise, slått sammen inn i dette kortet. */
function TwinLines({ twin }: { twin: TwinInfo }) {
  const faster = twin.others.filter((o) => o.arrMs < twin.arrMs - 60_000)
    .sort((a, b) => a.arrMs - b.arrMs);
  const t = (ms: number) => formatTime(new Date(ms).toISOString());
  const often = (p: number) =>
    p >= 0.95 ? "nesten alltid" : p < 0.1 ? "sjelden" : `ca. ${Math.round(p * 10)} av 10 dager`;
  return (
    <>
      {faster.slice(0, 1).map((o) => (
        <TipBadge key={o.arrMs} className="text-muted-foreground underline decoration-dotted underline-offset-2"
          tip={`Samme første avgang, men et knappere bytte på ${o.stop} (${Math.max(0, Math.round(o.minMargin))} min). Tidene på kortet regner med den tryggere.`}>
          Rekker du {o.boardName} kl. {t(o.boardMs)}{o.pMake != null ? ` (${often(o.pMake)})` : ""}: fremme {t(o.arrMs)}
        </TipBadge>
      ))}
    </>
  );
}

/** Forklaring (tooltip) på hva overgangstallet bygger på. */
function transferBasisTitle(transfers: TransferInfo[]): string {
  const parts = transfers.filter((t) => !t.broken).map((t) => {
    const name = `${t.fromLine ?? "?"} → ${t.toLine ?? "?"}`;
    switch (t.model.basis) {
      case "measured": return `${name}: målt over ${t.daysObserved} dager.`;
      case "blend": return `${name}: ${t.daysObserved} målte dager, supplert med hvor presise linjene er hver for seg.`;
      case "marginal": return `${name}: ingen felles målinger – anslått ut fra hvor presise linjene er hver for seg.`;
      case "reference": return `${name}: ${t.model.reference?.name ?? "linjen"} regnes etter ${t.model.reference?.source ?? "kilde"}.`;
      case "live": return `${name}: ut fra sanntid – tidene Entur viser nå, og hvor mye slike tider pleier å bomme.`;
      default: return `${name}: mangler data.`;
    }
  });
  return parts.join(" ");
}

/**
 * «Lite data» (2026-11-30, beslutning D): byttene der under halvparten av
 * tallet er målt — ingen felles dager, eller færre målte dager enn
 * MARGINAL_PRIOR_DAYS (anslaget ut fra hver linje for seg teller som så mange
 * dager, så under det veier anslaget tyngst). Vises som et lite ikon man kan
 * trykke på, ikke som tekst på kortet.
 */
function thinTransfers(transfers: TransferInfo[]): { name: string; days: number }[] {
  return transfers.filter((t) => !t.broken && t.probs.default >= 0 && (
    t.model.basis === "marginal" ||
    (t.model.basis === "blend" && t.model.nEff - MARGINAL_PRIOR_DAYS < MARGINAL_PRIOR_DAYS)
  )).map((t) => ({
    name: `${t.fromLine ?? "?"} → ${t.toLine ?? "?"}`,
    days: t.model.basis === "marginal" ? 0 : Math.round(t.model.nEff - MARGINAL_PRIOR_DAYS),
  }));
}

function ThinDataTip({ transfers }: { transfers: TransferInfo[] }) {
  const thin = thinTransfers(transfers);
  if (thin.length === 0) return null;
  return (
    <InfoTip ariaLabel="Lite data om byttet">
      <strong>Lite data.</strong>{" "}
      {thin.map((t) => t.days === 0
        ? `Byttet ${t.name} har vi ingen dager der begge avgangene er målt.`
        : `Byttet ${t.name} er målt bare ${t.days} ${t.days === 1 ? "dag" : "dager"}.`).join(" ")}
      {" "}Tallet er derfor mest anslått ut fra hvor presise linjene er hver for seg, og kan bomme mer enn ellers.
    </InfoTip>
  );
}

/** Under dette får reisekortet flagget «Knapt bytte» (samme grense som
 *  «Byttet ryker ca. N av 10 dager» i transferWords). */
const KNAPT_BYTTE_BELOW = 0.9;

/** Overgangsrisiko i vanlige ord — brukes i enkel visning i stedet for prosent. */
function transferWords(p: number): { text: string; tone: "good" | "warn" | "bad" } {
  if (p >= 0.97) return { text: "Du rekker byttet", tone: "good" };
  if (p >= 0.9) return { text: "Du rekker byttet nesten alltid", tone: "good" };
  if (p >= 0.75) {
    const n = Math.max(1, Math.round((1 - p) * 10));
    return { text: `Byttet ryker ca. ${n} av 10 dager`, tone: "warn" };
  }
  const n = Math.min(10, Math.max(1, Math.round((1 - p) * 10)));
  return { text: `Stramt bytte – ryker ca. ${n} av 10 dager`, tone: "bad" };
}

/**
 * «Del reisen»: delingsark på mobil, ellers kopiering — med synlig respons og
 * manuell reserve når nettleseren nekter (se ShareButton / lib/share.ts).
 * Teksten er laget for å limes inn i en melding: rute, linjer, tider og — når
 * statistikken er klar — når man er framme 4 av 5 dager. Lenken er søke-URL-en
 * (from/to/date/time), som gjenoppretter søket hos mottakeren.
 */
function ShareTripButton({ pattern, p80ArrivalMs, pMakeAll }: {
  pattern: TripPattern; p80ArrivalMs: number | null; pMakeAll: number | null;
}) {
  const transit = pattern.legs.filter((l) => l.mode !== "foot");
  const first = pattern.legs[0];
  const last = pattern.legs[pattern.legs.length - 1];
  const lines = transit.map((l) => `${modeLabel(l.mode).toLowerCase()} ${l.line?.publicCode ?? ""}`.trim()).join(" → ");
  const text =
    `${first?.fromPlace.name ?? ""} → ${last?.toPlace.name ?? ""}: ` +
    `${formatTime(pattern.expectedStartTime)}–${formatTime(pattern.expectedEndTime)}` +
    (lines ? ` med ${lines}` : "") + "." +
    (p80ArrivalMs != null ? ` Fremme innen ${formatTime(new Date(p80ArrivalMs).toISOString())} 4 av 5 dager.` : "") +
    (pMakeAll != null ? ` Rekker overgangen ${Math.round(pMakeAll * 100)} % av dagene.` : "");

  return (
    <ShareButton
      variant="outline"
      size="sm"
      className="h-7 px-2 text-[11px]"
      iconClassName="h-3 w-3 mr-1"
      label="Del reisen"
      payload={() => ({ title: "Reise fra Sen Tur", text, url: window.location.href })}
    />
  );
}

/** Stabil nøkkel for et reiseforslag — brukes til dedup ved paginering og som React key. */
/**
 * Feilen fra søket i klartekst. apiRequest kaster «429: {"error": …}»; vis
 * bare meldingen. 429 = Enturs kvote (delt av alle brukere) eller vår egen
 * grense per IP — begge betyr «for mye pågang», ikke at noe er galt.
 */
function tripErrorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err ?? "");
  const m = /^(\d{3}): ([\s\S]*)$/.exec(msg);
  if (!m) return msg;
  if (m[1] === "429") return "For mye pågang akkurat nå. Prøv igjen om et minutt.";
  try {
    const body = JSON.parse(m[2]);
    if (typeof body?.error === "string") return body.error;
  } catch { /* ikke JSON */ }
  return "Reisetjenesten er ikke tilgjengelig akkurat nå.";
}

function patternKey(p: TripPattern): string {
  // Byttestedet er med (2026-11-30): «Bytt på» endrer det uten å endre
  // start/slutt, og gap-/rapportkartene er nøklet på denne.
  let seenTransit = false;
  return `${p.expectedStartTime}|${p.expectedEndTime}|${p.legs
    .map((l) => {
      if (l.mode === "foot") return l.mode;
      const id = l.line?.id ?? l.mode;
      const s = seenTransit ? `${id}@${l.fromPlace.quay?.id ?? ""}` : id;
      seenTransit = true;
      return s;
    })
    .join(",")}`;
}

/** Ren gange fra to søk (hovedsøk + tryggere-søk) skiller seg bare på
 *  sekunder og ble vist som to like forslag (brukertest 1.12). */
function dedupeKey(p: TripPattern): string {
  if (p.legs.length > 0 && p.legs.every((l) => l.mode === "foot")) {
    const min = (iso: string) => Math.floor(new Date(iso).getTime() / 60000);
    return `walk|${min(p.expectedStartTime)}|${min(p.expectedEndTime)}`;
  }
  return patternKey(p);
}

/** Fjern duplikater (Entur-sider kan overlappe), bevarer rekkefølge. */
function dedupePatterns(patterns: TripPattern[]): TripPattern[] {
  const seen = new Set<string>();
  const out: TripPattern[] = [];
  for (const p of patterns) {
    const key = dedupeKey(p);
    if (!seen.has(key)) {
      seen.add(key);
      out.push(p);
    }
  }
  return out;
}

/**
 * Ekstra søk med større overgangsmargin (sekunder), i tillegg til Enturs
 * standard (120 s). Entur viser bare den raskeste kjeden inn mot hver avgang:
 * Lyderhornsveien → Øvsttun, fremme 20:15, ga 20-bussen 19:27 med 2 min bytte
 * til 70 (ryker ~9 av 10) og ellers bare reiser fremme 19:11 — og vi
 * anbefalte 18:14. Med 300/600 s kom 450-bussen 19:05 → Bybanen → 70 kl.
 * 20:00 med 15 min margin, som er den man faktisk vil ta (2026-11-18).
 * Forslagene slås sammen, og vår egen modell velger. Målt med
 * `pipeline/replay_trips.py`.
 */
const EXTRA_TRANSFER_SLACKS = [300];

/**
 * Når trengs ekstra-søket? (2026-11-30, avspilling av 10 søk mot faktiske
 * forsinkelser, 80 % og 95 %: `pipeline/replay_trips.py`.)
 *  - 300 s endret beste valg i 3 av 10 (Lyderhornsveien, Bergen busstasjon,
 *    Blindern) — alle hadde et bytte i hovedsvaret med < 4 min margin.
 *  - 600 s ga aldri noe 300 s ikke ga → fjernet.
 *  - 0 s endret aldri beste valg → bare i «knappe bytter»-modus.
 * Så: 300-søket kjøres bare når hovedsvaret har et bytte med mindre margin
 * enn dette. Uten bytter, eller med romslige bytter, er ett søk nok.
 */
const SAFER_SEARCH_IF_MARGIN_BELOW = 4;
const RISKY_KEY = "sentur_knappe_bytter";
function readRiskyPref(): boolean {
  // På som standard (Emilie 30.11); bare et uttrykkelig «av» slår det av.
  try { return localStorage.getItem(RISKY_KEY) !== "0"; } catch { return true; }
}
/**
 * «Tid til å bytte» (Emilie 8.12): ÉN innstilling i stedet for «Knappe bytter»
 * (Innstillinger) + glideren «Overgangstid» (Flere filtre), som styrte det
 * samme fra to steder. 0 = Enturs 2 min + ekstra-søket med 0 min (knappe
 * bytter vises «med flaks» — det gamle standardvalget); 2 = bare Enturs
 * standard (= knappe bytter av); alt annet sendes til Entur som transferSlack.
 * Uten lagret verdi arves det gamle «knappe bytter»-valget.
 */
const BYTTETID_KEY = "sentur_byttetid";
function readByttetidPref(): number {
  try {
    const raw = localStorage.getItem(BYTTETID_KEY);
    const n = raw == null ? NaN : Number(raw);
    if (Number.isInteger(n) && n >= 0 && n <= 10) return n;
  } catch { /* privat modus o.l. */ }
  return readRiskyPref() ? 0 : ENTUR_DEFAULT_SLACK_MIN;
}
function writeByttetidPref(v: number) {
  try { localStorage.setItem(BYTTETID_KEY, String(v)); } catch { /* privat modus o.l. */ }
}

/**
 * «Vis estimert forsinkelse» på reisekortene i enkel visning (Emilie 7.12):
 * tidene på kortet med historisk forsinkelse lagt på, på valgt nivå. Bruker
 * bare tall kortet alt har (linjens samletall ved stoppet, per-avgang-tallene
 * fra overgangsfilene og ankomstfordelingen) — ingen nye spørringer.
 * Av som standard; både av/på og nivået huskes per nettleser.
 */
type EstimateLevel = "p50" | "p80" | "p95";
const ESTIMATE_KEY = "sentur_vis_estimat";
const ESTIMATE_LEVEL_KEY = "sentur_estimat_niva";
const ESTIMATE_LEVELS: Record<EstimateLevel, { q: number; title: string; legend: string; sentence: string }> = {
  p50: {
    q: 0.5, title: "Estimat", legend: "estimat",
    sentence: "Slik det pleier å gå: halvparten av dagene er det senere enn tiden vi viser.",
  },
  p80: {
    q: 0.8, title: "1 av 5 dager", legend: "senere bare 1 av 5 dager",
    sentence: "Litt forsiktig: bare 1 dag av 5 er det senere enn tiden vi viser.",
  },
  p95: {
    q: 0.95, title: "1 av 20 dager", legend: "senere bare 1 av 20 dager",
    sentence: "Nesten alltid: bare 1 dag av 20 er det senere. For avtaler du ikke kan komme for sent til.",
  },
};
function readEstimatePref(): { on: boolean; level: EstimateLevel } {
  try {
    const lv = localStorage.getItem(ESTIMATE_LEVEL_KEY);
    return {
      on: localStorage.getItem(ESTIMATE_KEY) === "1",
      level: lv === "p80" || lv === "p95" ? lv : "p50",
    };
  } catch { return { on: false, level: "p50" }; }
}

/** Forsinkelsen (min) på nivået, fylt ut som i quantileGrid når noe mangler. */
function pctAt(
  p50: number | null | undefined, p80: number | null | undefined, p95: number | null | undefined,
  level: EstimateLevel,
): number | null {
  const vals = [p50, p80, p95].filter((v): v is number => v != null && Number.isFinite(v));
  if (vals.length === 0) return null;
  const a = p50 ?? vals[0];
  const b = Math.max(p80 ?? p95 ?? a, a);
  const c = Math.max(p95 ?? b, b);
  return level === "p50" ? a : level === "p80" ? b : c;
}

/** Én tid på kortet når «Vis estimert forsinkelse» er på. */
type EstTime =
  | { kind: "est"; iso: string } // rutetid + historisk forsinkelse på nivået
  | { kind: "live"; iso: string } // Enturs sanntidsprognose — ingen historikk oppå
  | { kind: "none" } // ingen målinger: rutetiden vises
  | { kind: "pending" }; // tallene er ikke lastet ennå
type CardEstimates = {
  start: Map<number, EstTime>;
  end: Map<number, EstTime>;
  arrival: EstTime;
  /** Linjer uten målinger / med sanntid — nevnes under tidslinjen. */
  noData: string[];
  /** Av dem: ankomsten anslått ut fra lignende linjer. */
  byType: string[];
  live: string[];
  /** Ankomsten kan ikke anslås (ukjent bytte uten reserve). */
  arrivalUnknown: boolean;
  /** Siste legg har sanntid: ankomst-anslaget er prognosen + feilmarginen
   *  (og byttene), ikke historikk. */
  arrivalLive: boolean;
};

/**
 * Tid på kortet: med estimat «~11:50» og rutetiden lite under, med sanntid
 * Enturs tid i rødt, uten målinger rutetiden og «rutetid».
 */
function EstLegTime({ est, expected, aimed, strong = false }: {
  est?: EstTime; expected: string; aimed?: string; strong?: boolean;
}) {
  if (!est || est.kind === "pending") return <LegTime expected={expected} aimed={aimed} strong={strong} />;
  // Sanntid: rødt, som hos Entur (Emilie 7.12) — ingen merknad under.
  if (est.kind === "live") return <LegTime expected={expected} aimed={aimed} strong={strong} live />;
  if (est.kind === "none") {
    return (
      <span className="flex flex-col items-start">
        <LegTime expected={expected} aimed={aimed} strong={strong} />
        <span className="font-sans text-[10px] leading-tight text-muted-foreground">rutetid</span>
      </span>
    );
  }
  const sched = formatTime(aimed ?? expected);
  const shown = formatTime(est.iso);
  return (
    <span className="flex flex-col items-start" data-est-time={shown}>
      <span className={cn("font-mono leading-tight tabular-nums whitespace-nowrap", strong ? "text-[15px] font-semibold" : "text-[13px]")}
        aria-label={`anslått ${shown}`}>
        <span className="font-sans font-normal">~</span>{shown}
      </span>
      {shown !== sched && (
        <span className="font-mono text-[11px] leading-tight text-muted-foreground" aria-label={`rutetid ${sched}`}>
          {sched}
        </span>
      )}
    </span>
  );
}

/**
 * Valget over kortlista: av/på + info-ikon med nivåene i vanlige ord.
 * Et nivå valgt i boblen slår også valget på (synlig svar med en gang).
 */
function EstimateToggle({ on, level, onChange }: {
  on: boolean; level: EstimateLevel; onChange: (on: boolean, level: EstimateLevel) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        onClick={() => onChange(!on, level)}
        className="inline-flex items-center gap-2 font-medium"
      >
        <span aria-hidden className={cn(
          "relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border-2 border-foreground transition-colors",
          on ? "bg-foreground" : "bg-background",
        )}>
          <span className={cn("block size-3 rounded-full transition-transform",
            on ? "translate-x-[18px] bg-background" : "translate-x-[2px] bg-foreground")} />
        </span>
        Vis estimert forsinkelse
      </button>
      <TapTip
        align="start"
        className="w-72 max-w-[calc(100vw-2rem)]"
        content={
          <div className="space-y-2" role="group" aria-label="Hvor forsiktig skal tidene være?">
            <p className="text-[13px] font-semibold">Hvor forsiktig skal tidene være?</p>
            {(Object.keys(ESTIMATE_LEVELS) as EstimateLevel[]).map((k) => {
              const L = ESTIMATE_LEVELS[k];
              const sel = on && level === k;
              return (
                <button
                  key={k}
                  type="button"
                  aria-pressed={sel}
                  onClick={() => onChange(true, k)}
                  className={cn("block w-full rounded border px-2 py-1.5 text-left",
                    sel ? "border-foreground bg-foreground text-background" : "border-border hover:bg-muted")}
                >
                  <span className="block text-[13px] font-semibold">{L.title}</span>
                  <span className={cn("block", sel ? "opacity-90" : "text-muted-foreground")}>{L.sentence}</span>
                </button>
              );
            })}
            <p className="text-muted-foreground">
              Tidene bygger på hvordan de samme avgangene har gått de siste ukene. Har et legg sanntid,
              viser vi Enturs sanntid i stedet.
            </p>
          </div>
        }
      >
        <button type="button" aria-label="Velg hvor forsiktig tidene skal være"
          className="inline-flex items-center text-muted-foreground hover:text-foreground">
          <Info className="h-4 w-4" />
        </button>
      </TapTip>
      {on && (
        <span className="text-[13px] text-muted-foreground">~ {ESTIMATE_LEVELS[level].legend}</span>
      )}
    </div>
  );
}
/** Tall- og av/på-innstillinger (Innstillinger-panelet), med standardverdi
 *  når nettleseren ikke husker noe eller nekter lagring. */
function readNumPref(key: string, def: number, min: number, max: number): number {
  try {
    const v = localStorage.getItem(key);
    const n = v == null ? NaN : Number(v);
    return Number.isFinite(n) && n >= min && n <= max ? n : def;
  } catch { return def; }
}
function writePref(key: string, v: string) {
  try { localStorage.setItem(key, v); } catch { /* privat modus o.l. */ }
}

/**
 * «Knappe bytter» («Tid til å bytte» = 0 min i Innstillinger, husket): et ekstra
 * søk med 0 min finner bytter Entur ellers kaster, og kortene nevner den
 * raskere reisen du rekker «med flaks». PÅ som standard (Emilie 30.11, bekreftet
 * igjen i docs/forenkling.md V-c), selv om 0 min-søket aldri endret beste valg
 * i avspillingen — det er for å VISE de knappe byttene, ikke for valget.
 * Prøvd først: 0 min i hovedsøket for alle — kort med «ryker 10 av 10 dager».
 */
const TIGHT_TRANSFER_SLACK = 0;

/**
 * Rekker du byttet sjeldnere enn dette, viser kortet reisen slik den
 * realistisk blir — med neste avgang etter byttet (plan B) — og nevner den
 * raskere som «med flaks». Under halvparten = du mister det oftere enn ikke.
 */
const LIKELY_MISS_BELOW = 0.5;

/** Linjene i et forslag, i rekkefølge («5>3»): skiller rutekombinasjoner. */
const lineSeq = (p: TripPattern) =>
  p.legs.filter((l) => l.mode !== "foot").map((l) => l.line?.id ?? l.mode).join(">");

/** Minutter til overs ved hvert bytte (rutetid, etter gange). */
function transferMarginsMin(p: TripPattern): number[] {
  const out: number[] = [];
  let lastEnd: number | null = null;
  let walk = 0;
  for (const l of p.legs) {
    const s = new Date(l.expectedStartTime).getTime();
    const e = new Date(l.expectedEndTime).getTime();
    if (l.mode === "foot") { walk += e - s; continue; }
    if (lastEnd != null) out.push((s - lastEnd - walk) / 60000);
    lastEnd = e;
    walk = 0;
  }
  return out;
}

/**
 * Slå ekstra-søkene inn i hovedlista. Et ekstra forslag tas bare med når
 *  - det ligger innenfor hovedsøkets tidsrom (fremme-søk: drar ikke før det
 *    tidligste hovedforslaget; avreise-søk: er ikke fremme etter det seneste)
 *    — ekstra-søkene gir ellers bare flere tidlige reiser ingen trenger, og
 *  - ingen andre forslag er minst like gode på alle tre: drar senere eller
 *    samtidig, er fremme tidligere eller samtidig, og har minst like stor
 *    minste byttemargin.
 */
function mergeSlackVariants(
  base: TripPattern[], extras: TripPattern[], arriveBy: boolean, tightKeys: Set<string> = new Set(),
): TripPattern[] {
  const info = (p: TripPattern) => ({
    dep: new Date(p.expectedStartTime).getTime(),
    arr: new Date(p.expectedEndTime).getTime(),
    margin: Math.min(Infinity, ...transferMarginsMin(p)),
  });
  const firstDep = Math.min(...base.map((p) => new Date(p.expectedStartTime).getTime()));
  const lastArr = Math.max(...base.map((p) => new Date(p.expectedEndTime).getTime()));
  const inWindow = (p: TripPattern) => base.length === 0 || (arriveBy
    ? new Date(p.expectedStartTime).getTime() >= firstDep
    : new Date(p.expectedEndTime).getTime() <= lastArr);
  const all = dedupePatterns([...base, ...extras.filter(inWindow)]);
  const baseKeys = new Set(base.map(patternKey));
  const infos = all.map(info);
  const keep = all.filter((p, i) => {
    if (baseKeys.has(patternKey(p))) return true;
    const a = infos[i];
    // Et knapt bytte (0 min-søket) kan være en annen rutekombinasjon som
    // noen foretrekker (buss framfor bane) — det sammenlignes bare med
    // forslag med samme linjer. Om det holder, avgjør modellen (TIGHT_MIN_P).
    const tight = tightKeys.has(patternKey(p));
    return !all.some((q, j) => j !== i
      && (!tight || lineSeq(q) === lineSeq(p))
      && infos[j].dep >= a.dep && infos[j].arr <= a.arr && infos[j].margin >= a.margin
      && (infos[j].dep > a.dep || infos[j].arr < a.arr || infos[j].margin > a.margin || j < i));
  });
  return dedupePatterns(keep).sort((x, y) =>
    new Date(x.expectedStartTime).getTime() - new Date(y.expectedStartTime).getTime()
    || new Date(x.expectedEndTime).getTime() - new Date(y.expectedEndTime).getTime());
}

/** Skyv en "HH:MM:SS"-tid (med dayOffset) deltaMin minutter, håndterer midnatt. */
function shiftTimePart(
  time: string,
  dayOffset: number | null,
  deltaMin: number,
): { time: string; dayOffset: number } {
  const [h, m, s] = time.split(":").map((x) => parseInt(x, 10));
  let total = (h || 0) * 3600 + (m || 0) * 60 + (s || 0) + Math.round(deltaMin * 60);
  let off = dayOffset ?? 0;
  while (total < 0) {
    total += 86400;
    off -= 1;
  }
  while (total >= 86400) {
    total -= 86400;
    off += 1;
  }
  const hh = String(Math.floor(total / 3600)).padStart(2, "0");
  const mm = String(Math.floor((total % 3600) / 60)).padStart(2, "0");
  const ss = String(total % 60).padStart(2, "0");
  return { time: `${hh}:${mm}:${ss}`, dayOffset: off };
}

/**
 * Lag en ny TripPattern der transit-leg `legIdx` er byttet til en annen avgang
 * av samme linje (newStartIso + newSjId). Kjøretiden antas lik, så hele legget
 * (inkl. passingTimes) skyves med samme delta. Reisens start/slutt flyttes bare
 * hvis det er første/siste transit-legg som byttes.
 */
function shiftPatternLeg(
  pattern: TripPattern,
  legIdx: number,
  newStartIso: string,
  newSjId: string | null,
  /** Den nye avgangens egen sanntid (expected) fra avgangslista, hvis den har det. */
  newExpectedIso: string | null = null,
): TripPattern {
  const leg = pattern.legs[legIdx];
  const deltaMin =
    (new Date(newStartIso).getTime() - new Date(leg.expectedStartTime).getTime()) / 60000;
  if (deltaMin === 0 && (!newSjId || newSjId === leg.serviceJourney?.id)) return pattern;

  const newStart = addMinutesToIso(leg.expectedStartTime, deltaMin);
  const newEnd = addMinutesToIso(leg.expectedEndTime, deltaMin);
  // En annen avgang: sanntiden til den gamle gjelder ikke. Har den nye egen
  // sanntid (2026-12-12), brukes den — samme forsinkelse antatt ved ankomst;
  // ellers rutetid.
  const liveMin = newExpectedIso
    ? (new Date(newExpectedIso).getTime() - new Date(newStartIso).getTime()) / 60000
    : null;
  const live = liveMin != null && Number.isFinite(liveMin);
  const newLeg: TripLeg = {
    ...leg,
    expectedStartTime: live ? addMinutesToIso(newStart, liveMin!) : newStart,
    expectedEndTime: live ? addMinutesToIso(newEnd, liveMin!) : newEnd,
    aimedStartTime: newStart,
    aimedEndTime: newEnd,
    realtime: live,
    serviceJourney: leg.serviceJourney
      ? {
          id: newSjId ?? leg.serviceJourney.id,
          passingTimes: leg.serviceJourney.passingTimes.map((pt) => ({
            quay: pt.quay,
            departure: pt.departure
              ? { ...pt.departure, ...shiftTimePart(pt.departure.time, pt.departure.dayOffset, deltaMin) }
              : null,
            arrival: pt.arrival
              ? { ...pt.arrival, ...shiftTimePart(pt.arrival.time, pt.arrival.dayOffset, deltaMin) }
              : null,
          })),
        }
      : null,
  };

  const legs = pattern.legs.map((l, i) => (i === legIdx ? newLeg : l));

  const transitIdxs = pattern.legs
    .map((l, i) => (l.mode !== "foot" ? i : -1))
    .filter((i) => i >= 0);
  const isFirstTransit = transitIdxs[0] === legIdx;
  const isLastTransit = transitIdxs[transitIdxs.length - 1] === legIdx;
  // Reisens tider flyttes like mye som leggets egne (expected med sanntid,
  // rutetid for seg). Før 2026-12-12 ble bare expected flyttet, med rutetids-
  // forskjellen — kortet viste da «fremme 13:51, rutetid 14:01» og «2 min».
  const diff = (a: string, b: string) => (new Date(a).getTime() - new Date(b).getTime()) / 60000;
  const shift = (iso: string | undefined, by: number) => (iso ? addMinutesToIso(iso, by) : iso);
  const expectedStartTime = isFirstTransit
    ? addMinutesToIso(pattern.expectedStartTime, diff(newLeg.expectedStartTime, leg.expectedStartTime))
    : pattern.expectedStartTime;
  const expectedEndTime = isLastTransit
    ? addMinutesToIso(pattern.expectedEndTime, diff(newLeg.expectedEndTime, leg.expectedEndTime))
    : pattern.expectedEndTime;
  const aimedStartTime = isFirstTransit
    ? shift(pattern.aimedStartTime, diff(newLeg.aimedStartTime!, leg.aimedStartTime ?? leg.expectedStartTime))
    : pattern.aimedStartTime;
  const aimedEndTime = isLastTransit
    ? shift(pattern.aimedEndTime, diff(newLeg.aimedEndTime!, leg.aimedEndTime ?? leg.expectedEndTime))
    : pattern.aimedEndTime;
  const duration =
    (new Date(expectedEndTime).getTime() - new Date(expectedStartTime).getTime()) / 1000;

  return { ...pattern, legs, expectedStartTime, expectedEndTime, aimedStartTime, aimedEndTime, duration };
}

/**
 * Bygg TransferSpec-liste for et reiseforslag (én per transit→transit-bytte).
 * day_type tas fra reisens planlagte avreisedato slik at f.eks. en onsdagsreise
 * bare henter hverdagsobservasjoner fra Parquet.
 */
function buildTransferSpecsForPattern(
  pattern: TripPattern,
  statsWindow?: ResolvedStatsWindow,
): TransferSpec[] {
  const tripDayType = computeDayType(pattern.expectedStartTime);

  // Aimed (scheduled) HH:MM at a quay from a leg's serviceJourney.passingTimes.
  // Returns minutes-since-midnight, or null when missing.
  const aimedMinAtQuay = (leg: TripLeg, quayId: string | null, kind: "arrival" | "departure"): number | null => {
    if (!quayId || !leg.serviceJourney) return null;
    // Riktig passering når plattformen besøkes to ganger (ringlinjer).
    const t = legEndPassing(leg, kind)?.time;
    if (!t) return null;
    const [hh, mm] = t.split(":").map(Number);
    if (!Number.isFinite(hh) || !Number.isFinite(mm)) return null;
    return hh * 60 + mm;
  };

  const transitIdxs: number[] = [];
  for (let i = 0; i < pattern.legs.length; i++) {
    if (pattern.legs[i].mode !== "foot") transitIdxs.push(i);
  }
  const out: TransferSpec[] = [];
  for (let t = 0; t < transitIdxs.length - 1; t++) {
    const legA = pattern.legs[transitIdxs[t]];
    const legB = pattern.legs[transitIdxs[t + 1]];
    const arrQuay = legA.toPlace.quay?.id ?? null;
    const depQuay = legB.fromPlace.quay?.id ?? null;
    out.push({
      key: `t${t}`,
      arrSjId: legA.serviceJourney?.id ?? null,
      arrQuayRef: arrQuay,
      arrLineRef: legA.line?.id ?? null,
      arrAimedMin: aimedMinAtQuay(legA, arrQuay, "arrival"),
      depSjId: legB.serviceJourney?.id ?? null,
      depQuayRef: depQuay,
      depLineRef: legB.line?.id ?? null,
      depAimedMin: aimedMinAtQuay(legB, depQuay, "departure"),
      dayType: tripDayType,
      statsWindow,
    });
  }
  return out;
}

/** Gangtid (minutter) mellom hvert transit→transit-bytte i et reiseforslag. */
function transferWalkTimes(pattern: TripPattern): number[] {
  const transitIdxs: number[] = [];
  for (let i = 0; i < pattern.legs.length; i++) {
    if (pattern.legs[i].mode !== "foot") transitIdxs.push(i);
  }
  const out: number[] = [];
  for (let t = 0; t < transitIdxs.length - 1; t++) {
    let sec = 0;
    for (let k = transitIdxs[t] + 1; k < transitIdxs[t + 1]; k++) {
      if (pattern.legs[k].mode === "foot") sec += pattern.legs[k].duration ?? 0;
    }
    out.push(sec / 60);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Plan B/C/D — fallback-kjede når en overgang kan ryke
//
// Hvis P(miste overgang) ≥ 5 %: søk en ny reise fra overgangsstoppet til
// destinasjonen, med avreise = realistisk ankomst hvis du mister bussen
// (planlagt ankomst + P80-forsinkelse + gangtid). Hver fallback-plan får sin
// egen empiriske overgangssannsynlighet, og kjeden fortsetter (plan C, D...)
// til sannsynligheten for å trenge neste plan er under 5 %.
//
// Forenkling (dokumentert i /metode): plan C søkes fra samme overgangsstopp
// som plan B (første avgang etter plan B), ikke fra plan Bs eventuelle egne
// overgangsstopp. Dette dekker det vanlige tilfellet der fallback = neste
// avgang(er) fra stoppet du står på.
// ---------------------------------------------------------------------------

const FALLBACK_PROB_FLOOR = 0.05; // stopp kjeden når P(trenger neste plan) < 5 %
const FALLBACK_MAX_DEPTH = 4;

type FallbackStep = {
  pattern: TripPattern;
  needProb: number;             // P(du trenger denne planen)
  makeProb: number;             // P(planens egne overganger går) — 1 hvis direkte
  daysObservedMin: number | null; // minste datagrunnlag blant planens overganger
  isWalk: boolean;              // ren gange (deterministisk — avslutter kjeden)
  // Vises kun som alternativ (f.eks. buss når gange er raskest) —
  // teller IKKE med i forventet ankomst.
  altOnly: boolean;
  /** Planen starter med å bli sittende på det du allerede er på — vises som
   *  det, ikke som en ny avgang (Emilie 4.12: «litt vanskelig å tolke»). */
  stayOn?: boolean;
};

/** Planens egen overgangsrisiko — samme empiriske metode som hovedplanen.
 *  Brukes av plan-treet og av reserven i ankomstmodellen. */
async function planMakeProb(
  pattern: TripPattern,
  statsWindow: ResolvedStatsWindow,
  dq: DuckQueryFn,
  /** gangfart / løpefart; 1 = «Løp hvis du må» av. */
  runRatio = 1,
): Promise<{ makeProb: number; daysMin: number | null }> {
  let makeProb = 1;
  let daysMin: number | null = null;
  const specs = buildTransferSpecsForPattern(pattern, statsWindow);
  const walks = transferWalkTimes(pattern);
  const margins = transferMargins(pattern);
  for (let t = 0; t < specs.length; t++) {
    let gaps: number[] = [];
    let ownGaps: number[] = [];
    let poolGaps: number[] = [];
    try {
      // Overgangsfilene først; uten dem og uten DuckDB → «mangler data»
      const r = await computeTransferGap(specs[t], dq);
      gaps = r.gaps;
      ownGaps = r.actual.gaps;
      poolGaps = r.pool.gaps;
    } catch { /* ignorér — behandles som manglende data */ }
    if (gaps.length > 0) {
      // Samme samlede estimat som hovedplanen (se shrunkProb)
      // Samme margin som hovedplanens «Rekker du byttet» (probs.default)
      const p = shrunkProb(ownGaps, poolGaps, transferNeedMin(walks[t] ?? 0, margins[t] ?? TRANSFER_MARGIN_MIN, runRatio));
      makeProb *= Math.max(0, p);
      daysMin = daysMin == null ? gaps.length : Math.min(daysMin, gaps.length);
    }
    // Uten data antar vi at overgangen går (makeProb uendret) — vises i UI
  }
  return { makeProb, daysMin };
}

/** Er reiseforslaget ren gange (ingen transit-legg)? */
function isWalkOnlyPattern(p: TripPattern): boolean {
  return p.legs.length > 0 && p.legs.every((l) => l.mode === "foot");
}

function useFallbackChain(opts: {
  enabled: boolean;
  transferQuayId: string | null;
  destination: Record<string, unknown> | null;
  missProb: number;
  missArrivalIso: string | null;
  /** Avgangen du kan miste: plan B må gå ETTER denne (ellers er den plan A). */
  missedDepartureIso: string | null;
  missedSjId: string | null;
  /** Plan A og legget du mister — plan B søkes derfra (planBQueryFor). */
  planA: TripPattern | null;
  legBIdx: number;
  selectedModes: string[];
  walkSpeedKmh: number;
  /** Løpefart når «Løp hvis du må» er på, ellers lik gangfarten. */
  sprintSpeedKmh?: number;
  transferMarginMin: number;
  duckReady: boolean;
  duckQuery: DuckQueryFn;
  statsWindow: ResolvedStatsWindow;
}) {
  const {
    enabled, transferQuayId, destination, missProb, missArrivalIso,
    missedDepartureIso, missedSjId, planA, legBIdx,
    selectedModes, walkSpeedKmh, sprintSpeedKmh = walkSpeedKmh, transferMarginMin, duckReady, duckQuery,
    statsWindow,
  } = opts;

  return useQuery<FallbackStep[]>({
    queryKey: [
      "fallback-chain",
      transferQuayId,
      JSON.stringify(destination),
      missArrivalIso,
      missedDepartureIso,
      missedSjId,
      legBIdx,
      missProb.toFixed(3),
      transferMarginMin,
      walkSpeedKmh,
      sprintSpeedKmh,
      selectedModes.join(","),
      statsWindowKey(statsWindow),
    ],
    enabled:
      enabled &&
      !!transferQuayId &&
      !!destination &&
      !!missArrivalIso &&
      missProb >= FALLBACK_PROB_FLOOR,
    staleTime: Infinity,
    queryFn: async () => {
      const steps: FallbackStep[] = [];
      let needProb = missProb;
      // Samme søk som reserven på kortet (searchPlanB) — allerede hentet når
      // kortet er åpnet, så Plan B-knappen svarer med en gang.
      let q = planA && legBIdx >= 0 ? planBQueryFor(planA, legBIdx) : null;
      const ctx: PlanBCtx = { destination: destination!, modes: selectedModes, walkSpeedKmh };

      const analyzePattern = (pattern: TripPattern) =>
        planMakeProb(pattern, statsWindow, duckReady ? duckQuery : NO_DUCK, walkSpeedKmh / sprintSpeedKmh);

      for (let depth = 0; q && depth < FALLBACK_MAX_DEPTH && needProb >= FALLBACK_PROB_FLOOR; depth++) {
        const cands = planBCandidates(await searchPlanB([q], ctx)[0], q);
        const best = pickPlanB(cands, q.missedLineId);
        if (!best) break;
        // Er ren gange raskest? Da er den planen (deterministisk — ingen
        // videre kjede), men bussen vises fortsatt som alternativ for de som
        // heller vil vente enn å gå.
        if (isWalkOnlyPattern(best)) {
          steps.push({ pattern: best, needProb, makeProb: 1, daysObservedMin: null, isWalk: true, altOnly: false });
          const bus = pickPlanB(cands.filter((p) => !isWalkOnlyPattern(p)), q.missedLineId);
          if (bus) {
            const { makeProb, daysMin } = await analyzePattern(bus);
            steps.push({ pattern: bus, needProb, makeProb, daysObservedMin: daysMin, isWalk: false, altOnly: true });
          }
          break;
        }
        const { makeProb, daysMin } = await analyzePattern(best);
        const firstT = best.legs[0]?.mode !== "foot" ? best.legs[0] : null;
        const stayOn = !!firstT && firstT.serviceJourney?.id != null && firstT.serviceJourney.id === q.ownSjId;
        steps.push({ pattern: best, needProb, makeProb, daysObservedMin: daysMin, isWalk: false, altOnly: false, stayOn });
        needProb = needProb * (1 - makeProb);
        // Neste plan: ryker planens eget bytte, samme søk derfra (Emilie 2.12:
        // «går du fra Nesttun»). Uten bytte kan den ikke ryke.
        const tIdx = firstTransferLegIdx(best);
        q = tIdx >= 0 && makeProb < 1 ? planBQueryFor(best, tIdx, q.banned) : null;
      }
      return steps;
    },
  });
}

/** Hook: fetch delay distributions from DuckDB for trip (stop, line) pairs */
function useTripDelayDistribution(
  allPairs: Array<{ stopRef: string; lineRef: string }>,
  duckReady: boolean,
  duckQuery: (sql: string, params?: unknown[], options?: QueryOptions) => Promise<any[]>,
  statsWindow: ResolvedStatsWindow,
) {
  // Kildebelagte linjer (Bybanen) har ingen ekte målinger — radene i feeden er
  // rutetider med forsinkelse 0,0. Å vise dem ga «P95 = rutetid» ved hvert
  // stopp, som om Bybanen aldri er forsinket (brukertest 2026-11-25).
  const pairs = useMemo(() => allPairs.filter((p) => !referenceFor(p.lineRef)), [allPairs]);
  const source = useStatsSource(statsWindow, pairs.map((p) => p.lineRef), duckReady);
  return useQuery<Map<string, DuckDelayRow>>({
    queryKey: [
      "duck-trip-delays",
      source,
      duckReady, // se duck-leg-timing
      statsWindowKey(statsWindow),
      ...pairs.map(p => `${p.stopRef}|${p.lineRef}`),
    ],
    queryFn: async () => {
      if (pairs.length === 0) return new Map();
      if (source === "local") {
        const local = await localDelayDistribution(pairs, statsWindow).catch(() => null);
        if (local) return local;
        if (!duckReady) {
          warmupDuckDB(); // regnes på nytt når den er klar (duckReady i nøkkelen)
          throw new Error("overgangsfilene feilet og DuckDB er ikke klar");
        }
      }

      const conditions = pairs
        .map(p => `(stop_ref = '${esc(p.stopRef)}' AND line_ref = '${esc(p.lineRef)}')`)
        .join(" OR ");

      const sql = `
        SELECT
          stop_ref,
          line_ref,
          PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY delay_departure_min) AS p50_dep,
          PERCENTILE_CONT(0.80) WITHIN GROUP (ORDER BY delay_departure_min) AS p80_dep,
          PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY delay_departure_min) AS p95_dep,
          PERCENTILE_CONT(0.50) WITHIN GROUP (ORDER BY delay_arrival_min) AS p50_arr,
          PERCENTILE_CONT(0.80) WITHIN GROUP (ORDER BY delay_arrival_min) AS p80_arr,
          PERCENTILE_CONT(0.95) WITHIN GROUP (ORDER BY delay_arrival_min) AS p95_arr,
          COUNT(*) AS n,
          PERCENTILE_CONT(0.02) WITHIN GROUP (ORDER BY delay_departure_min) AS p02_dep,
          PERCENTILE_CONT(0.05) WITHIN GROUP (ORDER BY delay_departure_min) AS p05_dep,
          AVG(CASE WHEN delay_departure_min < -1 THEN 1.0 WHEN delay_departure_min IS NOT NULL THEN 0.0 END) AS early1_dep
        FROM delays_by_stop
        WHERE (${conditions})
          ${statsWindowSql(statsWindow)}
          AND (delay_departure_min IS NOT NULL OR delay_arrival_min IS NOT NULL)
        GROUP BY stop_ref, line_ref
      `;

      // fromDate/toDate begrenser hvilke ukefiler som i det hele tatt åpnes —
      // et smalt vindu gjør derfor spørringen billigere, ikke bare smalere.
      const rows = await duckQuery(sql, undefined, {
        family: "by-stop",
        fromDate: statsWindow.dateFrom ?? undefined,
        toDate: statsWindow.dateTo ?? undefined,
      }) as DuckDelayRow[];
      const map = new Map<string, DuckDelayRow>();
      for (const row of rows) {
        map.set(`${row.stop_ref}|${row.line_ref}`, row);
      }
      return map;
    },
    // Ingen par igjen (bare Bybanen, kildebelagt) → tom Map med en gang. Før
    // 2026-11-27 var spørringen da AV, data forble undefined, og Nesttun →
    // Bergen lufthavn sto på «Sjekker hvor ofte …» for alltid (brukertest runde 8).
    enabled: pairs.length === 0 || source !== "off",
    staleTime: Infinity,
    // Paret-settet vokser når et kort utvides (mellomstopp kommer til), og
    // ny nøkkel = ny spørring. Uten dette ville alle allerede hentede
    // persentiler forsvunnet fra skjermen mens den nye kjørte.
    placeholderData: keepPreviousData,
  });
}

const TRANSPORT_MODE_OPTIONS = [
  { value: "bus", label: "Buss" },
  { value: "tram", label: "Trikk" },
  { value: "rail", label: "Tog" },
  { value: "metro", label: "T-bane" },
  { value: "water", label: "Båt/ferje" },
  { value: "coach", label: "Ekspressbuss" },
  { value: "air", label: "Fly" },
];

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Flyrutene har ingen linjenummer hos Entur (`publicCode: null`), så kortene
 * viste «air». Flightnummeret står først i avgangs-IDen
 * (`AVI:ServiceJourney:DY750-01-523271305` → «DY750») — bruk det som kode.
 */
function withFlightCodes(pats: TripPattern[]): TripPattern[] {
  return pats.map((p) => p.legs.some((l) => l.mode === "air" && !l.line?.publicCode && l.line)
    ? {
        ...p,
        legs: p.legs.map((l) => {
          if (l.mode !== "air" || l.line?.publicCode || !l.line) return l;
          const m = /^AVI:ServiceJourney:([A-Z0-9]{2,3}\d+)/.exec(l.serviceJourney?.id ?? "");
          return m ? { ...l, line: { ...l.line, publicCode: m[1] } } : l;
        }),
      }
    : p);
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  return d.toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return `${h}t ${m % 60}min`;
}

function modeLabel(mode: string): string {
  return MODE_LABELS[mode] ?? mode;
}

function ModeIcon({ mode, className }: { mode: string; className?: string }) {
  const Icon = MODE_ICONS[mode] ?? Bus;
  return <Icon className={className} />;
}

function delayBadge(delay: number | null, hasData: boolean) {
  if (!hasData) return <Badge variant="outline" className="text-muted-foreground/50 border-dashed text-[9px]">ingen data</Badge>;
  if (delay == null) return null;
  if (Math.abs(delay) < 1) return <Badge variant="outline" className="text-green-600 border-green-300 text-[10px]">i rute</Badge>;
  if (delay < 3) return <Badge variant="outline" className="text-amber-600 border-amber-300 text-[10px]">+{delay.toFixed(1)}m</Badge>;
  return <Badge variant="destructive" className="text-[10px]">+{delay.toFixed(1)}m</Badge>;
}

/** Sjansen for å rekke et bytte, stil «Lesbar» (10.12): tallet i vanlig tekst,
 *  ingen farget pille. Under KNAPT_BYTTE_BELOW får det samme varseltrekant som
 *  «Knapt bytte» i enkel visning — det er den eneste fargen. */
function probabilityBadge(prob: number) {
  const pct = Math.round(prob * 100);
  return (
    <span className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-semibold tabular-nums text-foreground">
      {prob < KNAPT_BYTTE_BELOW && <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden />}
      {pct} %
    </span>
  );
}

/** «+11.5m» → «+11,5 min» for full visning. */
function p80Text(s: string): string {
  return s.replace(/m$/, " min").replace(".", ",");
}

function addMinutesToIso(iso: string, minutes: number): string {
  const d = new Date(iso);
  d.setMinutes(d.getMinutes() + Math.round(minutes));
  return d.toISOString();
}

function legTimingTooltip(r: LegTimingResult): string {
  if (r.method === "sj") return `Median av ${r.n} avganger med samme rute-ID`;
  if (r.method === "aimed") return `Median av ${r.n} avganger med samme rutetid (avgangs-ID-en er ny)`;
  if (r.method === "hour1") return `Median av ${r.n} avganger ±1 time (for få treff på eksakt avgang)`;
  if (r.method === "hour2") return `Median av ${r.n} avganger ±2 timer (utvidet søk)`;
  return "Ingen historisk data";
}

/**
 * P80-etikett. `realP80` er per-avgang (samme rute-ID) og vises eksakt;
 * `aggP80` er linjens aggregerte P80 ved stoppet — også et faktisk målt
 * persentil, men på tvers av alle avganger, så det merkes «~».
 */
function estimateP80(aggP80: number | null, realP80?: number | null): string | null {
  if (realP80 != null) {
    if (Math.abs(realP80) < 1) return "i rute";
    return `+${realP80.toFixed(1)}m`;
  }
  if (aggP80 == null) return null;
  if (aggP80 < 1) return "i rute";
  return `~+${aggP80.toFixed(1)}m`;
}

/**
 * Nivået P80-ankomsten faktisk må leses av på, gitt at reisen har overganger
 * som kan ryke.
 *
 * Ankomsttiden er en BLANDINGSFORDELING: med sannsynlighet `pMakeAll` rekker du
 * alt og lander i «plan A»-grenen; ellers mister du en overgang og ankommer
 * vesentlig senere. For tider innenfor plan A er
 *     P(framme innen t) ≈ pMakeAll × F_A(t)
 * Setter vi den lik 0,80 får vi F_A(t) = 0,80 / pMakeAll — altså et HØYERE
 * persentil av plan A enn 80 når overgangen er usikker.
 *
 * Eksempel: rekker du alle overganger 90 % av dagene, er den reelle P80-
 * ankomsten plan A sin 89. persentil, ikke 80. Er pMakeAll under 0,80 finnes
 * ikke P80 i plan A i det hele tatt — da returneres null, og UI-et sier det
 * i stedet for å vise et falskt trygt tall.
 */
const P80_LEVEL = 0.8;
function arrivalQuantileLevel(pMakeAll: number): number | null {
  if (!(pMakeAll > 0)) return null;      // brutt overgang → P80 er i miss-grenen
  if (pMakeAll >= 0.999) return P80_LEVEL; // ingen (kjente) overganger å ryke
  const level = P80_LEVEL / pMakeAll;
  return level <= 0.95 ? level : null;   // over P95 har vi ikke datagrunnlag
}

/** Lineær interpolasjon mellom de persentilene vi faktisk har (P50/P80/P95). */
function interpolatePercentile(
  p50: number | null | undefined,
  p80: number | null | undefined,
  p95: number | null | undefined,
  level: number,
): number | null {
  const lerp = (aL: number, aV: number, bL: number, bV: number) =>
    aV + ((level - aL) / (bL - aL)) * (bV - aV);
  if (level <= 0.5) return p50 ?? p80 ?? p95 ?? null;
  if (level <= 0.8) {
    if (p50 != null && p80 != null) return lerp(0.5, p50, 0.8, p80);
    return p80 ?? p50 ?? null;
  }
  if (p80 != null && p95 != null) return lerp(0.8, p80, 0.95, p95);
  return p95 ?? p80 ?? null;
}

/** Round to nearest 5 minutes for time input */
function roundedNow(): string {
  const d = new Date();
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/**
 * Dagens dato LOKALT.
 *
 * Brukte tidligere `toISOString().slice(0, 10)`, som er UTC: mellom midnatt og
 * kl. 02 norsk sommertid ga det GÅRSDAGENS dato som standardverdi i
 * datofeltet.
 */
function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/**
 * Ligger valgt avreisetidspunkt bak oss?
 *
 * Brukes som «er dette gammelt heller enn bevisst valgt?»-test. Man planlegger
 * ikke en reise bakover i tid, så et passert tidspunkt er praktisk talt alltid
 * en verdi som har blitt stående — fra en gammel URL eller en fane som har
 * ligget åpen. Et tidspunkt FRAM i tid røres aldri, så den som planlegger
 * morgendagens reise beholder valget sitt.
 */
function isPastDeparture(date: string, time: string): boolean {
  const t = new Date(`${date}T${time}:00`).getTime();
  return Number.isFinite(t) && t < Date.now();
}

// ---------------------------------------------------------------------------
// Geocoder result type
// ---------------------------------------------------------------------------

type GeocoderResult = {
  id: string;
  name: string;
  label: string;
  layer: string;
  lat: number;
  lng: number;
};

// ---------------------------------------------------------------------------
// Stop / address search with debounce — uses Entur Geocoder API
// ---------------------------------------------------------------------------

function StopSearch({
  label,
  value,
  onSelect,
  externalQuery,
  focusHint,
}: {
  label: string;
  value: StopSearchResult | null;
  onSelect: (stop: StopSearchResult) => void;
  externalQuery?: string;
  /**
   * Geografisk fokuspunkt for søket — typisk stedet som allerede er valgt i
   * det ANDRE feltet. Se kommentaren på søkespørringen under for hvorfor.
   */
  focusHint?: { lat: number | null; lng: number | null } | null;
}) {
  const [query, setQuery] = useState(value?.stopName ?? "");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [open, setOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const inputId = useId();
  // Favoritter/nylige leses ved åpning (ikke ved hver tast) — de endres bare
  // som følge av brukerens egne klikk, som vi selv oppdaterer state for.
  const [favorites, setFavorites] = useState<StopSearchResult[]>([]);
  const [recents, setRecents] = useState<StopSearchResult[]>([]);
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFavorites(getFavoriteStops());
      setRecents(getRecentStops());
    }
  }, [open]);

  /** Felles utvelgelse: lukk, fyll inn navn, husk i historikk, meld oppover. */
  function choose(stop: StopSearchResult) {
    setQuery(stop.stopName);
    setOpen(false);
    setLocError(null);
    addRecentStop(stop);
    onSelect(stop);
  }

  async function useMyPosition() {
    setLocating(true);
    setLocError(null);
    try {
      choose(await getCurrentPositionAsStop());
    } catch (e) {
      setLocError(e instanceof Error ? e.message : "Kunne ikke hente posisjonen din.");
    } finally {
      setLocating(false);
    }
  }

  // Sync query when value changes externally (e.g. swap direction)
  useEffect(() => {
    if (externalQuery !== undefined) {
      setQuery(externalQuery);
    }
  }, [externalQuery]);

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Fokuspunkt: det andre feltet først, ellers posisjonen brukeren eventuelt
  // allerede har hentet via «Min posisjon». Uten et slikt punkt rangerer Entur
  // nasjonalt, og lokale stopp drukner i navnelike treff fra hele landet —
  // «Kongleveien» ga Halden øverst og Oslo-stoppet først på 12. plass. Det er
  // også slik entur.no gjør det. Avrundet til 2 desimaler (~1 km) fordi proxyen
  // uansett runder av i cachenøkkelen — ellers ville queryKey bommet på cachen.
  const focus =
    focusHint && focusHint.lat !== null && focusHint.lng !== null
      ? { lat: focusHint.lat, lng: focusHint.lng }
      : getLastKnownPosition();
  const focusParam = focus
    ? `&lat=${Math.round(focus.lat * 100) / 100}&lng=${Math.round(focus.lng * 100) / 100}`
    : "";

  const { data: results = [] } = useQuery<GeocoderResult[]>({
    queryKey: [
      `/api/geocoder/autocomplete?text=${encodeURIComponent(debouncedQuery)}&size=20${focusParam}`,
    ],
    enabled: debouncedQuery.length >= 2 && open,
  });

  function toStopSearchResult(r: GeocoderResult): StopSearchResult {
    // "venue" layer = NSR stop (StopPlace or Quay)
    const isStop = r.layer === "venue" && r.id.startsWith("NSR:");
    return {
      stopRef: isStop ? r.id : `coords:${r.lat},${r.lng}`,
      stopPlaceRef: isStop ? r.id : null,
      stopName: r.name,
      label: r.label,
      layer: r.layer,
      lat: r.lat,
      lng: r.lng,
    };
  }

  const layerIcon = (layer: string) => {
    if (layer === "venue") return "\u{1F68F}"; // bus stop emoji
    return "\u{1F4CD}"; // pin emoji
  };

  return (
    <div className="relative">
      {/* Etiketten står inne i feltet, som hos Entur og Ruter (Emilie 8.12:
          små etiketter over feltene så KI-genererte ut). */}
      <div className="relative">
        <label htmlFor={inputId} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground">{label}</label>
        <Input
          id={inputId}
          ref={inputRef}
          value={query}
          placeholder="Stoppested eller adresse"
          className="h-12 pl-12 pr-12 md:pr-3 text-base md:text-base"
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 200)}
        />
      </div>
      {open && (
        <div className="absolute z-50 mt-1 w-full bg-card border border-border rounded-lg shadow-lg max-h-72 overflow-y-auto">
          {/* Min posisjon — alltid øverst */}
          <button
            className="w-full text-left px-3 py-2 text-sm hover:bg-muted/50 transition-colors flex items-center gap-2 disabled:opacity-60"
            disabled={locating}
            onMouseDown={(e) => { e.preventDefault(); void useMyPosition(); }}
          >
            {locating
              ? <Loader2 className="h-3.5 w-3.5 animate-spin text-primary flex-shrink-0" />
              : <LocateFixed className="h-3.5 w-3.5 text-primary flex-shrink-0" />}
            <span className="text-primary font-medium">
              {locating ? "Finner posisjonen din…" : "Min posisjon"}
            </span>
          </button>
          {locError && (
            <p className="px-3 pb-2 text-[11px] text-destructive leading-snug">{locError}</p>
          )}

          {/* Søketreff når man har skrevet noe; ellers favoritter + nylige */}
          {debouncedQuery.length >= 2 ? (
            results.length > 0 ? (
              <>
                <SectionLabel>Søketreff</SectionLabel>
                {results.map((r) => {
                  const stop = toStopSearchResult(r);
                  return (
                    <StopRow
                      key={r.id}
                      icon={<span className="text-xs">{layerIcon(r.layer)}</span>}
                      title={r.name}
                      subtitle={r.label !== r.name ? r.label : undefined}
                      isFav={favorites.some((f) => f.stopRef === stop.stopRef)}
                      onPick={() => choose(stop)}
                      onToggleFav={() => setFavorites(toggleFavorite(stop))}
                    />
                  );
                })}
              </>
            ) : (
              <p className="px-3 py-2 text-xs text-muted-foreground">Ingen treff.</p>
            )
          ) : (
            <>
              {favorites.length > 0 && (
                <>
                  <SectionLabel>Favoritter</SectionLabel>
                  {favorites.map((s) => (
                    <StopRow
                      key={`fav-${s.stopRef}`}
                      icon={<Star className="h-3.5 w-3.5 fill-amber-400 text-amber-400" />}
                      title={s.stopName}
                      subtitle={s.label !== s.stopName ? s.label : undefined}
                      isFav
                      onPick={() => choose(s)}
                      onToggleFav={() => setFavorites(toggleFavorite(s))}
                    />
                  ))}
                </>
              )}
              {recents.length > 0 && (
                <>
                  <SectionLabel>Nylig søkt</SectionLabel>
                  {recents.map((s) => (
                    <StopRow
                      key={`rec-${s.stopRef}`}
                      icon={<Clock className="h-3.5 w-3.5 text-muted-foreground" />}
                      title={s.stopName}
                      subtitle={s.label !== s.stopName ? s.label : undefined}
                      isFav={favorites.some((f) => f.stopRef === s.stopRef)}
                      onPick={() => choose(s)}
                      onToggleFav={() => setFavorites(toggleFavorite(s))}
                    />
                  ))}
                </>
              )}
              {favorites.length === 0 && recents.length === 0 && (
                <p className="px-3 py-2 text-xs text-muted-foreground leading-snug">
                  Skriv for å søke etter stoppested eller adresse. Steder du velger
                  havner her, og du kan stjernemerke favoritter.
                </p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// SectionLabel og StopRow bor nå i components/stop-picker.tsx, delt med
// «Avganger og stopp» slik at stjernen ser og oppfører seg likt begge steder.

// ---------------------------------------------------------------------------
// Per-leg alternative departures ("Bytt avgang" — som på entur.no)
// ---------------------------------------------------------------------------

/**
 * Plan B-søket (2026-12-02): ÉN generell Entur-spørring i stedet for egne
 * spesialtilfeller (neste avgang av samme linje, gange for seg, bli sittende).
 *
 * Spørsmålet er «du er HER nå og har mistet avgangen — hva er du fremme med
 * først?». Vi søker fra holdeplassen der bussen du sitter på stopper, på
 * tidspunktet den er der. Da kan Entur «gå på» bussen du allerede sitter i
 * (= bli sittende til Nesttun og gå), ta neste bane, bytte et annet sted
 * eller gå. Entur prøver selv alle stopp langs alle linjer.
 *  - timetableView: false — Enturs «jeg står på stasjonen og vil fram så
 *    fort som mulig». Standarden leter også etter senest mulig avgang.
 *  - banned: avgangen(e) du har mistet — ellers ingenting.
 *  - walkReluctance 1: gange regnes som tid, ikke straff. transferSlack =
 *    vår egen byttemargin (1 min) — Enturs 2 min skjuler bytter vi regner
 *    som mulige, og 0 ga bytter uten margin der vi mangler data og derfor
 *    antar at byttet går. Byttene vurderes så av planMakeProb.
 *  - itineraryDebug: Entur kastet «bli sittende på 20 og gå 28 min, fremme
 *    13:59» (transit-vs-walk-filteret) og «1 → 610 → gå, fremme 17:53» selv
 *    om de var fremme først. Med debug kommer de med; vi velger tidligst
 *    fremme selv. Entur kaller parameteren «for testing» — endrer de den,
 *    får vi færre forslag, ikke feil.
 * Målt mot Entur: 0,3–0,6 s per søk (av og til 2 s), flere i én forespørsel.
 */
type PlanBQuery = {
  /** Holdeplassen der bussen du sitter på stopper (før byttet). */
  fromQuay: string;
  /** Når den er der (plan A sin tid). */
  whenIso: string;
  /** Bussen du sitter på — å bli sittende er lov. */
  ownSjId: string | null;
  /** Avgangen du mistet: andre forslag må gå etter den. */
  missedMs: number;
  missedLineId: string | null;
  /** Avganger du har mistet (denne og tidligere i kjeden). */
  banned: string[];
};

type PlanBCtx = { destination: Record<string, unknown>; modes: string[]; walkSpeedKmh: number };

/** Plan B når du mister legget `legBIdx` i `p`. Null uten transitlegg før det. */
function planBQueryFor(p: TripPattern, legBIdx: number, banned: string[] = []): PlanBQuery | null {
  const legB = p.legs[legBIdx];
  let prev: TripLeg | null = null;
  for (let i = legBIdx - 1; i >= 0; i--) if (p.legs[i].mode !== "foot") { prev = p.legs[i]; break; }
  const fromQuay = prev?.toPlace.quay?.id;
  if (!legB || !prev || !fromQuay) return null;
  const sj = legB.serviceJourney?.id;
  return {
    fromQuay,
    whenIso: prev.expectedEndTime,
    ownSjId: prev.serviceJourney?.id ?? null,
    missedMs: new Date(legB.expectedStartTime).getTime(),
    missedLineId: legB.line?.id ?? null,
    banned: Array.from(new Set([...banned, ...(sj ? [sj] : [])])),
  };
}

function planBBody(q: PlanBQuery, ctx: PlanBCtx) {
  return {
    from: { place: q.fromQuay },
    to: ctx.destination,
    when: q.whenIso,
    transportModes: ctx.modes.length > 0 ? ctx.modes : undefined,
    walkSpeed: ctx.walkSpeedKmh / 3.6,
    directMode: "foot",
    timetableView: false,
    bannedServiceJourneys: q.banned,
    walkReluctance: 1,
    transferSlack: TRANSFER_MARGIN_MIN * 60,
    itineraryDebug: "limitToNumOfItineraries",
    numTripPatterns: 8,
  };
}

/** Samme søk hentes én gang — reserven (poengsummen) og Plan B-knappen deler svaret. */
const planBSearchCache = new Map<string, Promise<TripPattern[]>>();

/** Plan B-søkene, hvert som egen forespørsel og alle samtidig — parallelle
 *  søk er like raske som ett, en samleforespørsel (`{ batch }`) var dobbelt
 *  så treg (målt 2.12). Allerede hentede søk gjenbrukes. */
function searchPlanB(qs: PlanBQuery[], ctx: PlanBCtx): Promise<TripPattern[]>[] {
  if (planBSearchCache.size > 400) planBSearchCache.clear();
  const one = (body: ReturnType<typeof planBBody>): Promise<TripPattern[]> => {
    const key = JSON.stringify(body);
    const hit = planBSearchCache.get(key);
    if (hit) return hit;
    const pr = apiRequest("POST", "/api/trip", body)
      .then((r) => r.json())
      .then((d) => withFlightCodes((d?.data?.trip?.tripPatterns ?? []) as TripPattern[]));
    // Feilet kallet: glem det, så neste visning prøver igjen.
    pr.catch(() => planBSearchCache.delete(key));
    planBSearchCache.set(key, pr);
    return pr;
  };
  return qs.map((q) => {
    // To søk fra samme sted, samtidig: (1) når bussen din er der — da kan
    // Entur la deg bli sittende; (2) når avgangen du mistet har gått — det er
    // da du står der. Entur gir bare den første avgangen av hver linje, så
    // med bare (1) fikk vi banen 10:41 (rekker du ikke) og ikke 10:48: plan C
    // ble «vent 30 min på 610» i stedet for «ta banen og gå fra Nesttun»
    // (Emilie 4.12, Bergen busstasjon).
    const base = planBBody(q, ctx);
    const laterMs = q.missedMs + 60_000;
    if (laterMs <= new Date(q.whenIso).getTime() + 60_000) return one(base);
    const later = one({ ...base, when: new Date(laterMs).toISOString() });
    return Promise.all([one(base), later.catch(() => [] as TripPattern[])]).then(([a, b]) => {
      const seen = new Set(a.map(patternKey));
      return [...a, ...b.filter((p) => !seen.has(patternKey(p)))];
    });
  });
}

/**
 * Forslag du faktisk kan ta: bli sittende på bussen din, eller noe som går
 * etter avgangen du mistet (gange dit medregnet). Ren gange starter når du
 * merker at du mistet byttet (avgangen + 1 min).
 */
function planBCandidates(pats: TripPattern[], q: PlanBQuery): TripPattern[] {
  const out: TripPattern[] = [];
  for (const p of pats) {
    const fi = p.legs.findIndex((l) => l.mode !== "foot");
    if (fi < 0) {
      const dist = p.legs.reduce((s, l) => s + (l.distance ?? 0), 0);
      if (dist > PLAN_B_WALK_MAX_ROUTE_M) continue;
      const delta = (q.missedMs + 60_000 - new Date(p.expectedStartTime).getTime()) / 60000;
      out.push(delta > 0 ? shiftPatternTimes(p, delta) : p);
      continue;
    }
    const first = p.legs[fi];
    const sj = first.serviceJourney?.id ?? null;
    if (sj && q.banned.includes(sj)) continue;
    if (fi === 0 && sj != null && sj === q.ownSjId) {
      // Bli sittende: mister du byttet, er bussen din minst så sen at den er
      // på byttestedet når avgangen går, og like sen videre. Bytter du lenger
      // fram, må det neste rekkes med den forsinkelsen; ellers er du fremme
      // så mye senere (fasiten 4.12: «bli sittende til Solbakken og ta 1
      // kl. 22:46» gikk bare om bussen var i rute).
      const lateMin = Math.max(0, (q.missedMs - new Date(q.whenIso).getTime()) / 60000);
      const k = p.legs.findIndex((l, i) => i > 0 && l.mode !== "foot");
      if (k < 0) { out.push(lateMin > 0 ? shiftPatternTimes(p, lateMin) : p); continue; }
      const walkMs = p.legs.slice(1, k).reduce((s, l) => s + (new Date(l.expectedEndTime).getTime() - new Date(l.expectedStartTime).getTime()), 0);
      const readyMs = new Date(first.expectedEndTime).getTime() + lateMin * 60_000 + walkMs + 60_000;
      if (new Date(p.legs[k].expectedStartTime).getTime() >= readyMs) out.push(p);
      continue;
    }
    // Minst 1 min etter: mister du 70 kl. 07:00, rekker du heller ikke 16E
    // kl. 07:00 fra samme holdeplass (fasiten fant det 4.12 - appen lovet 07:21).
    if (new Date(p.expectedStartTime).getTime() >= q.missedMs + 60_000) out.push(p);
  }
  return out;
}

/** Tidligst fremme (hele minutter); ved likt: kollektivt foran gange, samme
 *  linje som du mistet («ta neste bane»), så den som går først. */
function pickPlanB(cands: TripPattern[], missedLineId: string | null): TripPattern | null {
  const min = (iso: string) => Math.floor(new Date(iso).getTime() / 60000);
  const firstT = (p: TripPattern) => p.legs.find((l) => l.mode !== "foot");
  return [...cands].sort((x, y) => {
    const arr = min(x.expectedEndTime) - min(y.expectedEndTime);
    if (arr !== 0) return arr;
    const fx = firstT(x), fy = firstT(y);
    const walk = (fx ? 0 : 1) - (fy ? 0 : 1);
    if (walk !== 0) return walk;
    const same = (fy?.line?.id === missedLineId ? 1 : 0) - (fx?.line?.id === missedLineId ? 1 : 0);
    if (same !== 0) return same;
    return new Date((fx ?? x).expectedStartTime).getTime() - new Date((fy ?? y).expectedStartTime).getTime();
  })[0] ?? null;
}

/**
 * Reservens søk og svar per bytte i `window.__planBDebug` — fasiten
 * (pipeline/usertest/planb_oracle.mjs) regner ut det beste mulige med rå kraft
 * og sammenlikner. Én rad per (forslag, bytte); den siste vinner.
 */
function recordPlanBDebug(p: TripPattern, j: number, q: PlanBQuery, ctx: PlanBCtx, best: TripPattern | null, info: PlanBInfo | null) {
  const w = window as unknown as { __planBDebug?: Record<string, unknown>[] };
  if (!w.__planBDebug) w.__planBDebug = [];
  const key = `${patternKey(p)}#${j}`;
  const legs = (x: TripPattern) => x.legs.map((l) => ({
    mode: l.mode, code: l.line?.publicCode ?? null, sj: l.serviceJourney?.id ?? null,
    from: l.fromPlace.quay?.id ?? null, fromName: l.fromPlace.name ?? null,
    to: l.toPlace.quay?.id ?? null, toName: l.toPlace.name ?? null,
    start: l.expectedStartTime, end: l.expectedEndTime, dur: l.duration ?? null,
  }));
  const row = {
    key,
    plan: p.legs.filter((l) => l.mode !== "foot").map((l) => l.line?.publicCode ?? l.mode).join(" → "),
    planDep: p.expectedStartTime,
    transferAt: p.legs[j].fromPlace.name ?? null,
    q: { ...q, missedIso: new Date(q.missedMs).toISOString() },
    ctx,
    best: best ? { arr: best.expectedEndTime, legs: legs(best) } : null,
    nextArr: info?.nextArrMs != null ? new Date(info.nextArrMs).toISOString() : null,
    pMake: info?.pMake ?? null,
  };
  w.__planBDebug = [...w.__planBDebug.filter((r) => r.key !== key), row];
}

/** Hele reiseforslaget forskjøvet `deltaMin` minutter (ren gange). */
function shiftPatternTimes(p: TripPattern, deltaMin: number): TripPattern {
  const s = (iso: string) => addMinutesToIso(iso, deltaMin);
  return {
    ...p,
    expectedStartTime: s(p.expectedStartTime), expectedEndTime: s(p.expectedEndTime),
    aimedStartTime: s(p.aimedStartTime ?? p.expectedStartTime), aimedEndTime: s(p.aimedEndTime ?? p.expectedEndTime),
    legs: p.legs.map((l) => ({
      ...l,
      expectedStartTime: s(l.expectedStartTime), expectedEndTime: s(l.expectedEndTime),
      aimedStartTime: s(l.aimedStartTime ?? l.expectedStartTime), aimedEndTime: s(l.aimedEndTime ?? l.expectedEndTime),
    })),
  };
}

/** Første bytte i et reiseforslag: indeksen til legget du bytter TIL, eller -1. */
function firstTransferLegIdx(p: TripPattern): number {
  return transferTargetLegs(p)[0] ?? -1;
}

/**
 * Sjansen for å rekke et bytte A → B med `need` minutter (gange + margin):
 * målte dager for paret veid mot hver linjes egen fordeling, og med sanntid
 * prognosen + prognosefeilen. Trukket ut av kortets overgangsanalyse
 * 2026-12-12, så «Bytt avgang» regner likt (før ga lista 4 % og kortet 3 %).
 */
function transferEstimator(
  legA: TripLeg, legB: TripLeg,
  duckStats: Map<string, DuckDelayRow> | undefined,
  gapResult: TransferGapResult | undefined,
) {
  const totalGap = (new Date(legB.expectedStartTime).getTime() - new Date(legA.expectedEndTime).getTime()) / 60000;
  // Hver linjes egen fordeling ved byttestoppet (lib/trip-model): A sin
  // ankomst, B sin avgang. Brukes når de to avgangene har få eller ingen
  // felles målte dager. Kildebelagte linjer (Bybanen) bruker operatørens
  // tall — våre «målinger» for dem er rutetider, ikke sanntid.
  const refA = referenceFor(legA.line?.id);
  const refB = referenceFor(legB.line?.id);
  const statA = legA.toPlace.quay?.id && legA.line?.id
    ? duckStats?.get(`${legA.toPlace.quay.id}|${legA.line.id}`) : undefined;
  const statB = legB.fromPlace.quay?.id && legB.line?.id
    ? duckStats?.get(`${legB.fromPlace.quay.id}|${legB.line.id}`) : undefined;
  // Fordelingene måles fra EXPECTED-tiden (totalGap er expected B − expected A):
  // uten sanntid er det rutetiden, med sanntid prognosen + prognosefeilen
  // (lib/live-model). Før 2026-11-25 ble historikken lagt oppå en prognose
  // som allerede inneholdt dagens forsinkelse.
  const liveA = isLive(legA);
  const liveB = isLive(legB);
  // Historisk forsinkelse mot rutetid ved byttestoppet (null = ingen data).
  const histArr = statA ? quantileGrid(statA.p50_arr ?? statA.p50_dep, statA.p80_arr ?? statA.p80_dep, statA.p95_arr ?? statA.p95_dep) : null;
  const histDep = statB ? quantileGrid(statB.p50_dep ?? statB.p50_arr, statB.p80_dep ?? statB.p80_arr, statB.p95_dep ?? statB.p95_arr) : null;
  const arrGrid = refA ? referenceGrid(refA) : anchoredGrid(legA, "end", histArr);
  const depGrid = refB ? ZERO_GRID : anchoredGrid(legB, "start", histDep);
  // Innstilt B (kildens regularitet) = du står igjen og tar neste.
  const margProb = (need: number) => {
    const p = transferProbFromMarginals(totalGap, need, arrGrid, depGrid);
    return p == null ? null : p * (refB?.regularity ?? 1);
  };
  const reference = refB ?? refA;

  // Finnes det målte overgangsdager, HAR vi data — uansett hva
  // transportmiddel-lista sier. Fram til 2026-10-26 sa overgangsanalysen
  // «Mangler forsinkelsesdata» for T-bane mens tabellen under viste 22
  // dager med målte tider: lista manglet `metro` (se MODES_WITH_DELAY_DATA),
  // men overgangsfilene slår opp på linje/stopp og fant dataene.
  const hasMeasuredGaps =
    (gapResult?.actual.gaps.length ?? 0) + (gapResult?.pool.gaps.length ?? 0) > 0;
  // Sanntid på ett av leggene gir et estimat selv uten historikk.
  const hasDelayData =
    (MODES_WITH_DELAY_DATA.has(legA.mode) && !!legA.line?.id) || hasMeasuredGaps || liveA || liveB;
  // Samlet estimat (egne dager veid mot sammenlignbare, se shrunkProb) —
  // brukes i merket, totalen og P80. De to sporene vises hver for seg i
  // overgangsanalysen.
  const ownTrack = gapResult?.actual.gaps ?? [];
  const poolTrack = gapResult?.pool.gaps ?? [];
  const fShrunk = (buf: number) =>
    !hasDelayData || (ownTrack.length === 0 && poolTrack.length === 0) ? -1 : shrunkProb(ownTrack, poolTrack, buf);
  // Målte dager veid mot marginal-estimatet (MARGINAL_PRIOR_DAYS, backtestet).
  // Ved en kildebelagt linje teller ikke de «målte» dagene: de er rutetider.
  const nJoint = ownTrack.length + poolTrack.length;
  // Et målt gap = planlagt gap + B sin forsinkelse − A sin forsinkelse den
  // dagen. Med sanntid erstattes den typiske forsinkelsen (medianen for
  // linjen ved stoppet) med det prognosen venter i dag (prognosen +
  // medianen av prognosefeilen, som er positiv: prognosene undervurderer
  // forsinkelsen litt), for siden(e) med sanntid. Spredningen rundt — og at
  // avgangene følger hverandre — beholdes.
  // Fra 2026-12-12 vet prognosefeilen hvor sen avgangen vanligvis er
  // (PROGNOSIS_ERROR_GIVEN_USUAL): en buss som pleier å være 6 min sen og vises
  // «i rute», ventes fortsatt ~6 min sen — før ble de målte dagene da flyttet
  // 5 min fram, som om den var mindre sen enn vanlig i dag.
  const usualA = statA?.p50_arr ?? statA?.p50_dep ?? null;
  const usualB = statB?.p50_dep ?? statB?.p50_arr ?? null;
  const histMedA = usualA ?? 0;
  const histMedB = usualB ?? 0;
  const todayDelay = (leg: TripLeg, side: "start" | "end", usual: number | null) =>
    liveDelayMin(leg, side) + (anchoredMinutes(leg, side, null, 0.5, undefined, usual) ?? 0);
  const gapShift =
    (liveB ? todayDelay(legB, "start", usualB) - histMedB : 0) -
    (liveA ? todayDelay(legA, "end", usualA) - histMedA : 0);
  const liveShift = (gaps: number[]) => gaps.map((g) => g + gapShift);
  const estimate = (buf: number) => {
    if (reference) {
      const p = margProb(buf);
      return p == null
        ? { p: -1, nEff: 0, basis: "none" as TransferBasis }
        : { p, nEff: REFERENCE_DAYS, basis: "reference" as TransferBasis };
    }
    // Sanntid: prognosen + prognosefeilen (margProb), veid mot de målte
    // dagene flyttet til dagens prognose (liveShiftedGaps), på samme måte
    // som uten sanntid (MARGINAL_PRIOR_DAYS). Før 2026-12-07 ble de målte
    // dagene kastet. Men de er det eneste som vet at to avganger følger
    // hverandre (T-bane på samme spor, samme kø): 5 → 3 på samme
    // plattform med 3 min fikk 76 %, mens de målte dagene sa 100 %.
    if (liveA || liveB) {
      const pLive = margProb(buf);
      const pJoint = nJoint > 0 ? shrunkProb(liveShift(ownTrack), liveShift(poolTrack), buf) : -1;
      const b = blendTransfer(pJoint, nJoint, pLive);
      return b.p < 0
        ? { p: -1, nEff: 0, basis: "none" as TransferBasis }
        : { p: b.p, nEff: Math.max(LIVE_NEFF, nJoint + MARGINAL_PRIOR_DAYS), basis: "live" as TransferBasis };
    }
    return blendTransfer(fShrunk(buf), nJoint, margProb(buf));
  };
  return {
    refA, refB, statA, statB, liveA, liveB, histArr, histDep, arrGrid, depGrid, margProb, reference,
    hasMeasuredGaps, hasDelayData, ownTrack, poolTrack, nJoint, gapShift, estimate,
  };
}

type AltDepartureRaw = {
  aimedTime: string | null;
  expectedTime: string | null;
  realtime?: boolean;
  cancelled: boolean;
  destination: string | null;
  lineRef: string | null;
  serviceJourneyId: string | null;
};

/** Hvor mange avganger FØR den første rutetiden rekker vi regner sjanse for.
 *  Lenger tilbake er sjansen i praksis null (målt 11.12: forrige buss har
 *  ikke gått ennå 4 min etter rutetiden 31 % av dagene, 8 min etter 11 %). */
const ALT_EARLIER_CHANCES = 3;

function LegAlternatives({
  pattern,
  legIdx,
  onSelect,
  statsWindow,
  duckReady,
  duckQuery,
  walkSpeedKmh,
  sprintSpeedKmh,
  duckStats,
}: {
  pattern: TripPattern;
  legIdx: number;
  onSelect: (newStartIso: string, sjId: string | null, expectedIso: string | null) => void;
  statsWindow: ResolvedStatsWindow;
  duckReady: boolean;
  duckQuery: DuckQueryFn;
  walkSpeedKmh: number;
  sprintSpeedKmh: number;
  duckStats?: Map<string, DuckDelayRow>;
}) {
  const leg = pattern.legs[legIdx];
  const quayId = leg.fromPlace.quay?.id ?? null;
  const lineRef = leg.line?.id ?? null;

  // Hent avganger i et vindu rundt nåværende avgang: 90 min før → 210 min etter.
  const windowStartIso = useMemo(
    () => new Date(new Date(leg.expectedStartTime).getTime() - 90 * 60000).toISOString(),
    [leg.expectedStartTime],
  );
  const url = quayId
    ? `/api/departures/${encodeURIComponent(quayId)}?startTime=${encodeURIComponent(windowStartIso)}&minutes=300&limit=100`
    : null;
  const { data, isLoading, isError } = useQuery<{ departures: AltDepartureRaw[] }>({
    queryKey: [url ?? "alt-dep-disabled"],
    enabled: !!url,
  });

  // Gjennomførbarhet mot nabo-leggene (gangtid mellom transit-legg er foot-legg).
  const constraints = useMemo(() => {
    const transitIdxs: number[] = [];
    for (let i = 0; i < pattern.legs.length; i++) {
      if (pattern.legs[i].mode !== "foot") transitIdxs.push(i);
    }
    const pos = transitIdxs.indexOf(legIdx);
    const walkSecBetween = (a: number, b: number) => {
      let s = 0;
      for (let k = a + 1; k < b; k++) {
        if (pattern.legs[k].mode === "foot") s += pattern.legs[k].duration ?? 0;
      }
      return s;
    };
    const prevIdx = pos > 0 ? transitIdxs[pos - 1] : null;
    const nextIdx = pos >= 0 && pos < transitIdxs.length - 1 ? transitIdxs[pos + 1] : null;
    return {
      /** Byttet inn til dette legget (indeks i buildTransferSpecsForPattern), eller -1. */
      transferIdx: pos - 1,
      prevIdx,
      walkMinBefore: prevIdx != null ? walkSecBetween(prevIdx, legIdx) / 60 : 0,
      // Tidligste mulige avgang: forrige buss' ankomst + gangtid
      earliestStartMs:
        prevIdx != null
          ? new Date(pattern.legs[prevIdx].expectedEndTime).getTime() +
            walkSecBetween(prevIdx, legIdx) * 1000
          : null,
      // Seneste mulige ankomst: neste buss' avgang − gangtid
      latestEndMs:
        nextIdx != null
          ? new Date(pattern.legs[nextIdx].expectedStartTime).getTime() -
            walkSecBetween(legIdx, nextIdx) * 1000
          : null,
    };
  }, [pattern, legIdx]);

  const candidates = useMemo(() => {
    const curStartMs = new Date(leg.expectedStartTime).getTime();
    const seen = new Set<string>();
    const out: Array<
      AltDepartureRaw & {
        timeMs: number;
        deltaMin: number;
        isCurrent: boolean;
        tooEarly: boolean;
        missesNext: boolean;
      }
    > = [];
    for (const d of data?.departures ?? []) {
      if (d.lineRef !== lineRef || d.cancelled || !d.aimedTime) continue;
      const key = d.serviceJourneyId ?? d.aimedTime;
      if (seen.has(key)) continue;
      seen.add(key);
      const timeMs = new Date(d.aimedTime).getTime();
      const endMs = timeMs + (leg.duration ?? 0) * 1000;
      out.push({
        ...d,
        timeMs,
        deltaMin: Math.round((timeMs - curStartMs) / 60000),
        isCurrent:
          Math.abs(timeMs - curStartMs) < 30_000 ||
          d.serviceJourneyId === leg.serviceJourney?.id,
        tooEarly: constraints.earliestStartMs != null && timeMs < constraints.earliestStartMs,
        missesNext: constraints.latestEndMs != null && endMs > constraints.latestEndMs,
      });
    }
    out.sort((a, b) => a.timeMs - b.timeMs);
    // Vis maks 5 før + 5 etter valgt avgang
    const curPos = out.findIndex((c) => c.isCurrent);
    const anchor = curPos < 0 ? 0 : curPos;
    return out.slice(Math.max(0, anchor - 5), Math.min(out.length, anchor + 6));
  }, [data, lineRef, leg, constraints]);

  // Sjansen for å rekke en avgang som går FØR du er der etter rutetiden
  // (Emilie 11.12): er den sen nok, rekker du den likevel. Samme dag-for-dag-
  // gap som overgangsprosenten (forrige legg sin faktiske ankomst mot denne
  // avgangens faktiske avgang), med gangtiden — eller løping med «Løp hvis du
  // må» — pluss 10 sek. Målt 11.12: forsinkelsen til to busser etter hverandre
  // henger sammen (korrelasjon ~0,5), så når din buss er sen, er ofte den før
  // det også.
  // Fra 2026-12-12 regnet som kortets bytte (transferEstimator): har avgangen
  // sanntid i avgangslista, brukes den — står den 11 min sen på skjermen, er
  // sjansen høy selv om den pleier å gå presist. Og bussen du kommer med sin
  // sanntid teller på samme måte som i kortet.
  const chanceSpecs = useMemo(() => {
    if (constraints.transferIdx < 0) return [] as Array<{ key: string; cand: (typeof candidates)[number]; spec: TransferSpec }>;
    const base = buildTransferSpecsForPattern(pattern, statsWindow)[constraints.transferIdx];
    if (!base) return [];
    const early = candidates.filter((c) => c.tooEarly && !c.isCurrent).slice(-ALT_EARLIER_CHANCES);
    return early.map((c) => {
      const [hh, mm] = formatTime(c.aimedTime!).split(":").map(Number);
      const key = c.serviceJourneyId ?? c.aimedTime!;
      return {
        key,
        cand: c,
        spec: {
          ...base,
          key: `alt-${key}`,
          depSjId: c.serviceJourneyId,
          depAimedMin: Number.isFinite(hh) && Number.isFinite(mm) ? hh * 60 + mm : null,
        } as TransferSpec,
      };
    });
  }, [candidates, pattern, statsWindow, constraints.transferIdx]);
  const runRatio = sprintSpeedKmh > 0 ? walkSpeedKmh / sprintSpeedKmh : 1;
  const chanceNeed = transferNeedMin(constraints.walkMinBefore, SPRINT_MARGIN_MIN, runRatio);
  const legA = constraints.prevIdx != null ? pattern.legs[constraints.prevIdx] : null;
  /** Avgangen som legg, med sin egen sanntid fra avgangslista. */
  const candLeg = (c: AltDepartureRaw): TripLeg => {
    const live = !!c.realtime && !!c.expectedTime;
    return {
      ...leg,
      aimedStartTime: c.aimedTime!,
      expectedStartTime: live ? c.expectedTime! : c.aimedTime!,
      realtime: live,
    };
  };
  const { data: chances, isFetching: chancesLoading } = useQuery({
    queryKey: [
      "alt-chance", duckReady, chanceNeed, !!duckStats, legA?.expectedEndTime, legA?.realtime,
      ...chanceSpecs.map((c) => `${c.spec.arrSjId}>${c.spec.depSjId}@${c.spec.depAimedMin}~${c.cand.realtime ? c.cand.expectedTime : ""}`),
      statsWindowKey(statsWindow),
    ],
    enabled: chanceSpecs.length > 0 && !!legA,
    queryFn: async () => {
      const out = new Map<string, number>();
      for (const { key, cand, spec } of chanceSpecs) {
        try {
          const r = await computeTransferGap(spec, duckReady ? duckQuery : NO_DUCK);
          out.set(key, transferEstimator(legA!, candLeg(cand), duckStats, r).estimate(chanceNeed).p);
        } catch {
          out.set(key, -1);
        }
      }
      return out;
    },
  });
  const chanceOf = (key: string): number | null | undefined =>
    !chanceSpecs.some((c) => c.key === key) ? undefined
      : chances?.has(key) ? chances.get(key)! : chancesLoading ? null : undefined;

  if (!quayId || !lineRef) return null;

  return (
    <div className="mt-2 ml-2 border-l-2 border-primary/20 pl-3 space-y-1">
      <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wide">
        Andre avganger — linje {leg.line?.publicCode} fra {leg.fromPlace.quay?.name ?? leg.fromPlace.name}
      </p>
      {isLoading && <p className="text-xs text-muted-foreground">Henter avganger...</p>}
      {isError && <p className="text-xs text-destructive">Kunne ikke hente avganger.</p>}
      {!isLoading && !isError && candidates.length === 0 && (
        <p className="text-xs text-muted-foreground">Fant ingen andre avganger i tidsvinduet (±1,5–3,5 t).</p>
      )}
      {candidates.map((c) => {
        const key = c.serviceJourneyId ?? c.aimedTime!;
        // undefined = ikke regnet (for langt tilbake), null = regner, -1 = ingen data
        const chance = c.tooEarly && !c.isCurrent ? chanceOf(key) : undefined;
        const reachable = !c.tooEarly || (chance != null && chance > 0);
        // Hvor sen avgangen står på skjermen nå (sanntid), hele minutter.
        const lateNow = c.realtime && c.expectedTime && c.aimedTime
          ? Math.round((new Date(c.expectedTime).getTime() - new Date(c.aimedTime).getTime()) / 60000)
          : null;
        return (
        <button
          key={key}
          disabled={c.isCurrent || !reachable}
          onClick={() => onSelect(new Date(c.timeMs).toISOString(), c.serviceJourneyId, c.realtime && c.expectedTime ? c.expectedTime : null)}
          className={cn(
            "w-full flex items-center gap-2 text-xs rounded px-2 py-1 text-left transition-colors",
            c.isCurrent
              ? "bg-primary/10 font-medium cursor-default"
              : !reachable
                ? "opacity-40 cursor-not-allowed"
                : "hover:bg-muted cursor-pointer",
          )}
        >
          <span className="font-mono tabular-nums">{formatTime(c.aimedTime!)}</span>
          <span className="text-muted-foreground font-mono text-[10px] w-14">
            {c.deltaMin === 0 ? "" : c.deltaMin > 0 ? `+${c.deltaMin} min` : `${c.deltaMin} min`}
          </span>
          <span className="text-muted-foreground truncate flex-1">{c.destination}</span>
          {c.isCurrent && (
            <Badge variant="outline" className="text-[9px] border-primary/40 text-primary">valgt</Badge>
          )}
          {c.tooEarly && !c.isCurrent && (
            chance === null ? (
              <span className="text-[10px] text-muted-foreground inline-flex items-center gap-1">
                <Loader2 className="h-2.5 w-2.5 animate-spin" /> regner …
              </span>
            ) : chance != null && chance >= 0 ? (
              <span
                className="text-[10px] text-muted-foreground tabular-nums"
                title={lateNow != null && lateNow >= 1
                  ? `Går før du er der etter rutetiden, men står ${lateNow} min sen på skjermen nå. Sjansen regnes fra skjermtiden og hvor mye den pleier å bomme (gange + 10 sek).`
                  : "Går før du er der etter rutetiden. Andelen av dagene den likevel ikke hadde gått da du kom (gange + 10 sek)."}
              >
                rekker den {Math.round(chance * 100)} %{lateNow != null && lateNow >= 1 ? ` · ${lateNow} min sen nå` : ""}
              </span>
            ) : (
              <span className="text-[9px] text-muted-foreground italic">rekker ikke etter rutetiden</span>
            )
          )}
          {c.missesNext && !c.tooEarly && !c.isCurrent && (
            <span className="text-[9px] text-red-500 flex items-center gap-0.5">
              <AlertTriangle className="h-2.5 w-2.5" />
              rekker ikke neste buss
            </span>
          )}
        </button>
        );
      })}
      <p className="text-[9px] text-muted-foreground/60 italic">
        Ankomsttid antas lik kjøretid som opprinnelig avgang. Bytte av midtre legg kan
        bryte overganger — dette flagges i rødt. «Rekker den N %»: avgangen går før du er
        der etter rutetiden, men var så sen at du rakk den så mange av dagene
        ({runRatio < 1 ? "løping" : "gange"} + 10 sek). Har den sanntid, regnes det fra
        tiden på skjermen i stedet.
      </p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Plan B/C/D-visning under en risikabel overgang
// ---------------------------------------------------------------------------

const PLAN_LETTERS = ["B", "C", "D", "E"];


// Legg med flere stopp enn dette kollapses til første + siste stopp
const STOP_COLLAPSE_THRESHOLD = 8;

// ---------------------------------------------------------------------------
// Overgangsinfo per transit→transit-bytte (beregnet i TripCard, vist både i
// den kompakte inline-raden og i overgangsanalyse-dialogen)
// ---------------------------------------------------------------------------

type TransferProbs = { default: number; user: number; sprint: number };

type TransferInfo = {
  buffer: number;         // totalt planlagt gap (minutter)
  walkTime: number;       // gangtid mellom A og B (minutter)
  sprintWalkTime: number; // gangtid skalert til spurt-tempo
  /** «Løp hvis du må» er på: probs.default regner med løping (transferNeedMin). */
  running: boolean;
  /** Tiden byttet krever (min) i probs.default: gange + margin, eller løping. */
  need: number;
  probs: TransferProbs;   // 3 empiriske sannsynligheter, -1 = ukjent
  /** Margin byttet krever utover gangtiden (requiredMarginMin): 0 for
   *  T-bane → T-bane uten gange, ellers TRANSFER_MARGIN_MIN. */
  marginMin: number;
  daysObserved: number;   // antall historiske dager gapet er observert
  source: TransferGapSource;
  fromLine: string | null;
  toLine: string | null;
  assumingOnTime: boolean;
  // true når planlagt gap < gangtid — overgangen er umulig selv uten
  // forsinkelse (oppstår typisk etter manuelt bytte av avgang på et legg)
  broken: boolean;
  observations: TransferGapObservation[]; // per-dag-observasjoner, nyeste først
  /** Begge sporene vises side om side i overgangsanalysen, slik at man alltid ser
   *  hvor mange dager estimatet for DIN avgang faktisk bygger på. */
  actual: { days: number; source: "sj" | "aimed" | "none"; probs: TransferProbs };
  pool: { days: number; probs: TransferProbs };
  /** Hva `probs` bygger på (lib/trip-model): målte dager, linjenes egne
   *  fordelinger (marginal), en blanding, eller en kildebelagt linje. */
  model: {
    basis: TransferBasis;
    /** «Effektive dager» bak tallet — usikkerheten «Viktig avtale» bruker. */
    nEff: number;
    /** Marginal-estimatet alene (TRANSFER_MARGIN_MIN), null = ukjent. */
    pMarg: number | null;
    /** Kildebelagt linje på en av sidene av byttet. */
    reference: ReferenceReliability | null;
    /** Hvilke sider av byttet som har sanntid (basis "live"), om den
     *  utgående har egen historikk (uten: regnet som i rute), hvor mye de målte
     *  gapene er flyttet for dagens prognose (min), og hvor mange målte
     *  overganger (egne + sammenlignbare) som er veid inn. */
    live?: { from: boolean; to: boolean; toHasHistory: boolean; gapShift: number; measuredDays: number; view?: LiveView };
  };
};

const OBSERVATION_TABLE_LIMIT = 10;

/** Det overgangsanalysen viser om sanntiden for et bytte (se LiveTransferView). */
type LiveView = {
  aimedArr: string; aimedDep: string; expArr: string; expDep: string;
  /** Planlagt tid fra ankomst til avgang etter rutetiden (min). */
  aimedGap: number;
  /** Andel ankomster > 1 min senere enn skjermen (null = ingen sanntid inn). */
  arrLateShare: number | null;
  /** Andel avganger > 1 min tidligere enn skjermen (null = ingen sanntid ut). */
  depEarlyShare: number | null;
  modeA: string; modeB: string;
  /** Samme bytte uten sanntid (målte dager + linjenes fordeling etter rutetiden), −1 = ukjent. */
  pNoLive: number;
};

/** Minutter med norsk desimalkomma og uten «,0»: 3 → «3», 2.46 → «2,5». */
function minText(x: number): string {
  const r = Math.round(x * 10) / 10;
  return (Number.isInteger(r) ? r.toFixed(0) : r.toFixed(1)).replace(".", ",");
}

/** Hvem skjermtidene bommer for, i PROGNOSIS_ERROR-gruppene (lib/live-model):
 *  T-bane og trikk er målt for seg, alt annet bruker buss-tallene. */
function prognosisNoun(mode: string): { noun: string; note: string | null } {
  if (mode === "metro") return { noun: "T-bane", note: null };
  if (mode === "tram") return { noun: "trikk", note: null };
  if (mode === "bus" || mode === "coach") return { noun: "buss", note: null };
  return { noun: "buss", note: `${modeLabel(mode).toLowerCase()} er ikke målt for seg, så vi bruker tallene for buss` };
}

/** «2 av 100», eller «nesten aldri» når det er under 1 av 100. */
function per100(share: number): string {
  const n = Math.round(share * 100);
  return n < 1 ? "nesten aldri" : `i ${n} av 100 tilfeller`;
}

/** Sanntidsvisningen i overgangsanalysen (basis "live", lib/live-model):
 *  hva Entur sier nå mot rutetiden, hvor ofte skjermtidene bommer, og hvordan
 *  prosenten blir til — med tallet uten sanntid ved siden av, så det er
 *  tydelig hvorfor prosenten kan avvike fra tabellen over målte dager. */
function LiveTransferView({ info }: { info: TransferInfo }) {
  const live = info.model.live;
  const view = live?.view;
  if (!live || !view) return null;
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  const inName = info.fromLine ? `linje ${info.fromLine}` : "avgangen du kommer med";
  const outName = info.toLine ? `linje ${info.toLine}` : "avgangen du bytter til";
  const pct = Math.round(info.probs.default * 100);
  const need = info.need;
  const liveGap = (new Date(view.expDep).getTime() - new Date(view.expArr).getTime()) / 60000;
  const gapCell = (g: number) => (g >= 0 ? `${minText(g)} min` : `${minText(-g)} min for sent`);
  const noLiveCell = <span className="text-muted-foreground">ingen sanntid</span>;

  // 2. Hvor ofte skjermtidene bommer, med tall fra PROGNOSIS_ERROR.
  const errA = view.arrLateShare != null ? prognosisNoun(view.modeA) : null;
  const errB = view.depEarlyShare != null ? prognosisNoun(view.modeB) : null;
  const errParts: string[] = [];
  if (errA && view.arrLateShare != null) {
    errParts.push(`${inName} kommer mer enn 1 min senere enn skjermen sier ${per100(view.arrLateShare)} (${errA.noun})`);
  }
  if (errB && view.depEarlyShare != null) {
    errParts.push(`${outName} går mer enn 1 min før skjermen sier ${per100(view.depEarlyShare)} (${errB.noun})`);
  }
  const errNotes = [errA?.note, errB?.note].filter((n): n is string => !!n);
  const otherSide = !live.from
    ? `${cap(inName)} har ikke sanntid ennå, så der bruker vi hvor presis den pleier å være når den kommer hit.`
    : !live.to
      ? live.toHasHistory
        ? `${cap(outName)} har ikke sanntid ennå, så der bruker vi hvor presis den pleier å være herfra.`
        : `${cap(outName)} har ikke sanntid ennå, og vi har ikke målt den her, så vi regner den som i rute.`
      : null;

  // 3. Hvordan prosenten blir til.
  const shift = Math.abs(live.gapShift) >= 0.5
    ? ` I dag har byttet ${minText(Math.abs(live.gapShift))} min ${live.gapShift < 0 ? "mindre" : "mer"} tid enn det pleier, så hver målt dag er flyttet like mye.`
    : " Tidene i dag er omtrent som de pleier, så de målte dagene er nesten ikke flyttet.";
  const how = live.measuredDays > 0
    ? `Vi tar de ${live.measuredDays} gangene vi har målt byttet (dine avganger og sammenlignbare), flytter dem til tidene Entur viser nå, og legger til hvor mye skjermen kan bomme.${shift}`
    : "Vi har ikke målt dette byttet før, så vi regner fra tidene Entur viser nå og hvor mye skjermen kan bomme, for hver avgang for seg.";
  const noLive = view.pNoLive >= 0 ? Math.round(view.pNoLive * 100) : null;
  // Hvorfor under 100 %: det skjermtidene kan bomme med, mot det du har til overs.
  const spare = liveGap - need;
  const why = pct >= 100
    ? null
    : spare > 0
      ? `Under 100 % fordi ${inName} kan komme senere og ${outName} gå tidligere enn skjermen sier, og ${minText(spare)} min til overs kan bli spist opp.`
      : `Etter tidene Entur viser nå har du ikke tid nok, så byttet holder bare om ${inName} kommer tidligere${live.to || live.toHasHistory ? ` eller ${outName} går senere` : ""}.`;

  return (
    <div className="border-l-[6px] border-foreground bg-card pl-3 pr-3 py-2 flex flex-col gap-2 text-[12px] leading-snug">
      <p className="font-semibold">Sanntid brukes for dette byttet</p>
      <div className="grid grid-cols-[auto_1fr_1fr_auto] gap-x-3 gap-y-0.5 tabular-nums">
        <span />
        <span className="text-[11px] text-muted-foreground">{cap(inName)} inn</span>
        <span className="text-[11px] text-muted-foreground">{cap(outName)} går</span>
        <span className="text-[11px] text-muted-foreground text-right">Tid mellom</span>
        <span className="text-muted-foreground">Rutetid</span>
        <span>{formatTime(view.aimedArr)}</span>
        <span>{formatTime(view.aimedDep)}</span>
        <span className="text-right">{gapCell(view.aimedGap)}</span>
        <span className="font-semibold">Entur nå</span>
        <span className="font-semibold">{live.from ? formatTime(view.expArr) : noLiveCell}</span>
        <span className="font-semibold">{live.to ? formatTime(view.expDep) : noLiveCell}</span>
        <span className="text-right font-semibold">{gapCell(liveGap)}</span>
      </div>
      <p className="text-[11px] text-muted-foreground">
        Du trenger {need > 0 ? `${minText(need)} min` : "ingen tid"}
        {info.running && info.walkTime > 0 && need < info.walkTime + info.marginMin
          ? <> ({minText(info.sprintWalkTime)} min løping + {SPRINT_MARGIN_SEC} sek)</>
          : <>
            {info.walkTime > 0 && <> ({minText(info.walkTime)} min gange{info.marginMin > 0 && <> + {info.marginMin} min margin</>})</>}
            {info.walkTime <= 0 && info.marginMin > 0 && <> (margin)</>}
          </>}
        {info.marginMin === 0 && <> – T-bane til T-bane uten gange</>}.
      </p>
      {(errParts.length > 0 || otherSide) && (
        <p>
          {errParts.length > 0 && <>Skjermtidene bommer av og til: {errParts.join(", og ")}.{" "}</>}
          {errNotes.length > 0 && <>{cap(errNotes.join("; "))}.{" "}</>}
          {otherSide}
        </p>
      )}
      <p>
        <span className="inline-flex items-center gap-1.5 mr-1 font-semibold">
          <span aria-hidden className="size-2 rounded-full bg-foreground" />
          {pct} %
        </span>
        {how}
        {why && <> {why}</>}
      </p>
      {noLive != null && (
        <p className="text-muted-foreground">
          Uten sanntid, bare etter rutetiden og de målte dagene, ville det vært {noLive} %.
          {Math.abs(noLive - pct) >= 3 && <> Derfor kan prosenten avvike fra tabellen over målte dager.</>}
        </p>
      )}
    </div>
  );
}

/** Overgangsanalyse-dialog for én overgang: de tre sannsynlighetene, datakilde,
 *  og ("Vis data") de siste faktiske forekomstene av overgangen — samme idé
 *  som enkeltavgangs-tabellen i stoppanalysen. */
function TransferAnalysisDialog({
  info,
  transferMarginMin,
  sprintSpeedKmh,
  isPending,
  onClose,
}: {
  info: TransferInfo;
  transferMarginMin: number;
  sprintSpeedKmh: number;
  /** true = sidenivå-prefetchen har ikke nådd dette reiseforslaget ennå.
   *  Uten denne kunne dialogen feilaktig vise "mangler forsinkelsesdata" for
   *  en overgang som faktisk bare ikke er ferdig beregnet ennå. */
  isPending: boolean;
  onClose: () => void;
}) {
  const [showData, setShowData] = useState(false);
  const rows = info.observations.slice(0, OBSERVATION_TABLE_LIMIT);

  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="text-base">
            Overgangsanalyse
            {info.fromLine && info.toLine && <> linje {info.fromLine} → {info.toLine}</>}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Planlagt margin {minText(info.buffer - info.walkTime)} min
            {info.walkTime > 0 ? (
              <> i tillegg til {minText(info.walkTime)} min gange ({minText(info.buffer)} min fra ankomst til avgang).</>
            ) : (
              <> (ingen gange nødvendig).</>
            )}{" "}
            {info.model.basis === "live"
              ? null
              : info.model.basis === "marginal" || info.model.basis === "reference"
                ? "Ingen felles målinger av de to avgangene — anslått ut fra hver side for seg."
                : "Sannsynlighetene telles opp dag for dag i historikken — ingen simulering."}
          </DialogDescription>
        </DialogHeader>

        {info.probs.default >= 0 && (info.model.basis === "marginal" || info.model.basis === "reference" || info.model.basis === "live") ? (
          <div className="flex flex-col gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground">
                {info.running && info.need < info.walkTime + info.marginMin
                  ? <>Rekker byttet når du løper ({SPRINT_SPEED_LABEL}):</>
                  : info.marginMin > 0
                  ? <>Rekker byttet med minst {info.marginMin} min til overs:</>
                  : <>Rekker byttet (T-bane til T-bane uten gange, ingen margin trengs):</>}
              </span>
              {probabilityBadge(info.probs.default)}
            </div>
            {info.model.basis === "live" ? (
              <LiveTransferView info={info} />
            ) : info.model.basis === "reference" && info.model.reference ? (
              <p className="text-[11px] leading-snug">
                {referenceSentence(info.model.reference)}{" "}
                Vi regner {info.model.reference.name} som i rute og ser på hvor ofte den andre siden av byttet
                er presis nok, ut fra våre egne målinger. Er en avgang innstilt, tar du neste.{" "}
                <a href={info.model.reference.url} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">Kilde</a>
              </p>
            ) : (
              <p className="text-[11px] leading-snug">
                <strong>Anslått.</strong> Vi har ikke sett disse to avgangene på samme dag, men vi vet hvor
                presise linje {info.fromLine ?? "inn"} og {info.toLine ?? "ut"} er hver for seg ved dette
                stoppet. Tallet er sjansen for at gapet holder når begge varierer som vanlig – uten å regne
                med at de ofte står i samme kø, så det er heller forsiktig. Testet på historikken: bedre enn
                å si «vet ikke», og bedre enn bare noen få målte dager.
              </p>
            )}
            <a href="/metode#overgang" className="text-[10px] text-primary hover:underline">Metode →</a>
          </div>
        ) : info.probs.default >= 0 ? (
          <div className="flex flex-col gap-1 text-xs">
            {info.model.basis === "blend" && (
              <p className="text-[10px] text-muted-foreground leading-snug">
                Få målte dager, så tallet er supplert med hvor presise linjene er hver for seg
                (teller som {MARGINAL_PRIOR_DAYS} dager).
              </p>
            )}
            {/* Begge estimatene side om side, med datagrunnlag i overskriften */}
            <div className="grid grid-cols-[1fr_auto_auto] gap-x-3 gap-y-1 items-center">
              <span />
              <span className="text-[10px] text-center leading-tight">
                <span className="font-medium">Din avgang</span>
                <span className="block text-muted-foreground/70">
                  {info.actual.days > 0 ? `${info.actual.days} dager` : "ingen"}
                </span>
              </span>
              <span className="text-[10px] text-center leading-tight">
                <span className="font-medium">Sammenlign&shy;bare</span>
                <span className="block text-muted-foreground/70">
                  {info.pool.days > 0 ? `${info.pool.days} dager` : "ingen"}
                </span>
              </span>

              {([
                [`Med ${info.marginMin} min margin:`, "user"],
                // Spurt bare når «Løp hvis du må» er på — ellers er løpefarten
                // lik gangfarten og raden sier ingenting nytt (Emilie 9.12).
                ...(info.running ? [[`Spurt (${sprintSpeedKmh.toFixed(0)} km/t + ${SPRINT_MARGIN_SEC} sek):`, "sprint"] as const] : []),
              ] as const).map(([label, key]) => (
                <Fragment key={key}>
                  <span className="text-muted-foreground">{label}</span>
                  <span className="text-center">
                    {info.actual.probs[key] >= 0
                      ? probabilityBadge(info.actual.probs[key])
                      : <span className="text-[10px] text-muted-foreground/50 italic">—</span>}
                  </span>
                  <span className="text-center">
                    {info.pool.probs[key] >= 0
                      ? probabilityBadge(info.pool.probs[key])
                      : <span className="text-[10px] text-muted-foreground/50 italic">—</span>}
                  </span>
                </Fragment>
              ))}
            </div>

            <div className="text-[10px] text-muted-foreground/70 mt-1 leading-snug">
              <strong>Din avgang</strong> = dagene begge dine faktiske avganger gikk
              {info.actual.source === "aimed" && " (matchet på rutetid, linje, stopp og retning)"}
              {info.actual.source === "sj" && " (matchet på avgangs-ID)"}.
              {" "}<strong>Sammenlignbare</strong> = nærmeste avgang innen ±60 min samme dag; den
              treffer som regel din egen avgang, og gir mest ekstra data på dager din avgang ikke
              gikk. Merket på kortet og totalen bruker et <strong>veid snitt</strong>: dine{" "}
              {info.actual.days} dager teller fullt, de sammenlignbare som {POOL_PRIOR_DAYS} dager
              {info.probs.default >= 0 && <> ({info.running ? "når du løper hvis du må" : `med ${info.marginMin} min margin`}: {Math.round(info.probs.default * 100)} %)</>}.
              Det traff bedre enn hvert av tallene alene i en test på historikken.
            </div>

            {info.actual.days > 0 && info.actual.days < SPECIFIC_MIN_DAYS && (
              <div className="text-[10px] text-amber-600 dark:text-amber-400">
                <AlertTriangle className="h-3 w-3 inline mr-1" />
                Bare {info.actual.days} {info.actual.days === 1 ? "dag" : "dager"} for din egen
                avgang — det tallet er usikkert. Flere dager gir vesentlig bedre treffsikkerhet.
              </div>
            )}
            {info.actual.days === 0 && (
              <div className="text-[10px] rounded border border-amber-400/50 bg-amber-50 dark:bg-amber-950/20 px-2 py-1.5 text-amber-800 dark:text-amber-300">
                <AlertTriangle className="h-3 w-3 inline mr-1" />
                <strong>Ingen historikk for dine egne avganger.</strong> Tallene bygger kun på
                sammenlignbare avganger — bare forsinkelsen deres er overført (planlagt gap +
                forskjellen i forsinkelse den dagen), så klokkeslett vises ikke.
              </div>
            )}
            <a href="/metode#overgang" className="text-[10px] text-primary hover:underline">
              Metode →
            </a>
          </div>
        ) : isPending ? (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Loader2 className="h-3 w-3 animate-spin" />
            Beregner overgangsdata …
          </p>
        ) : (
          <p className="text-xs text-muted-foreground italic">
            Mangler forsinkelsesdata for å vurdere denne overgangen.
          </p>
        )}

        {rows.length > 0 && (
          <div className="space-y-2">
            <Button
              variant="outline"
              size="sm"
              className="h-7 px-2 text-[11px]"
              onClick={() => setShowData((v) => !v)}
            >
              <Database className="h-3 w-3 mr-1" />
              {showData ? "Skjul data" : "Vis data"}
            </Button>
            {showData && (
              <>
                <p className="text-[12px] font-semibold">
                  Slik gikk byttet de siste ukene
                  {info.model.basis === "live" && <span className="font-normal text-muted-foreground"> (etter rutetiden)</span>}
                </p>
                {info.model.basis === "live" && (
                  <p className="text-[10px] text-muted-foreground leading-snug">
                    Tabellen viser hvordan det gikk de dagene, ikke hva skjermen sier nå. Prosenten over
                    regner med dagens tider, så den kan avvike fra andelen ✓ her.
                  </p>
                )}
                <div className="max-h-56 overflow-y-auto rounded-md border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="text-muted-foreground text-left bg-muted/40">
                        <th className="py-1 px-2 font-medium">Dato</th>
                        <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                          Ankomst
                          <span className="block font-normal text-[10px] text-muted-foreground/70">
                            {info.fromLine ? `linje ${info.fromLine}` : "inn"}
                          </span>
                        </th>
                        <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                          Avgang
                          <span className="block font-normal text-[10px] text-muted-foreground/70">
                            {info.toLine ? `linje ${info.toLine}` : "ut"}
                          </span>
                        </th>
                        <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                          Margin
                          <span className="block font-normal text-[10px] text-muted-foreground/70">
                            utover gange
                          </span>
                        </th>
                        <th className="py-1 px-2 font-medium text-right whitespace-nowrap">
                          Rakk
                          <span className="block font-normal text-[10px] text-muted-foreground/70">
                            byttet?
                          </span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="font-mono">
                      {rows.map((o) => {
                        // Margin = gap utover ren gangtid — samme størrelse som
                        // "Overgangsmargin"-filteret lenger oppe, så tallene er
                        // direkte sammenlignbare. made = minst byttets margin
                        // (info.marginMin: 1 min, 0 for T-bane → T-bane uten gange).
                        const margin = o.gap - info.walkTime;
                        // Samme krav som tallet over: gange + margin, eller løping.
                        const made = o.gap >= info.need;
                        return (
                          <tr key={o.date} className="border-t border-border/50">
                            <td className="py-1 px-2 whitespace-nowrap font-sans">
                              {formatWeekdayDateNO(o.date)}
                            </td>
                            <td className="py-1 px-2 text-right tabular-nums">
                              {o.arrActualMin != null ? minutesToHM(o.arrActualMin) : "—"}
                            </td>
                            <td className="py-1 px-2 text-right tabular-nums">
                              {o.depActualMin != null ? minutesToHM(o.depActualMin) : "—"}
                            </td>
                            <td className="py-1 px-2 text-right tabular-nums">
                              {margin >= 0 ? "+" : ""}{margin.toFixed(1).replace(".", ",")}m
                            </td>
                            <td className={cn(
                              "py-1 px-2 text-right",
                              made ? "text-green-600" : "text-red-500",
                            )}>
                              {made ? "✓" : "✗"}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                <p className="text-[10px] text-muted-foreground">
                  De {rows.length} siste av {info.daysObserved}{" "}
                  {info.daysObserved === 1 ? "dag" : "dager"} med observasjoner.
                  <strong> Ankomst</strong> = når linje {info.fromLine ?? "inn"} kom fram,{" "}
                  <strong>avgang</strong> = når linje {info.toLine ?? "ut"} gikk.{" "}
                  <strong>Margin</strong> = hvor mye tid du hadde utover selve gangtiden
                  ({minText(info.walkTime)} min) — «Rakk byttet?» krever minst{" "}
                  {info.running && info.need < info.walkTime + info.marginMin
                    ? <>{minText(info.need - info.walkTime)} min (du løper hvis du må: {SPRINT_SPEED_LABEL})</>
                    : <>{info.marginMin} min{info.marginMin === 0 && " (T-bane til T-bane uten gange)"}</>}.
                  {isActualDepartureSource(info.source) ? (
                    <> Tidene er faktisk målte for dine to avganger.</>
                  ) : (
                    <> Klokkeslett vises ikke for denne kilden: tallene kommer fra
                    sammenlignbare naboavganger (planlagt gap ± forsinkelsesforskjell),
                    ikke fra dine egne avganger.</>
                  )}
                </p>
              </>
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Detaljer for en plan i treet: forsinkelse-langs-ruten-graf +
 *  legg-for-legg med avgangs-/ankomsttider og DuckDB-estimerte tider
 *  (~P50 i oransje, P80 i rødt) der vi har data. */
function PlanNodeDetails({
  pattern,
  duckReady,
  duckQuery,
  statsWindow,
}: {
  pattern: TripPattern;
  duckReady: boolean;
  duckQuery: DuckQueryFn;
  statsWindow: ResolvedStatsWindow;
}) {
  // Bare på- og avstigning. (Grafen over alle mellomstopp er fjernet
  // 2026-11-30 — lite informativ, og DuckDB-kostnaden er lineær i antall stopp.)
  const pairs = useMemo(() => {
    const out: Array<{ stopRef: string; lineRef: string }> = [];
    const seen = new Set<string>();
    for (const leg of pattern.legs) {
      if (leg.mode === "foot" || !leg.line?.id || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
      for (const q of [leg.fromPlace.quay?.id, leg.toPlace.quay?.id]) {
        if (!q) continue;
        const k = `${q}|${leg.line.id}`;
        if (!seen.has(k)) {
          seen.add(k);
          out.push({ stopRef: q, lineRef: leg.line.id });
        }
      }
    }
    return out;
  }, [pattern]);

  const { data: stats, isError } = useTripDelayDistribution(pairs, duckReady, duckQuery, statsWindow);
  // Uten svar ennå = «henter», ikke «ingen data» (før 2026-11-25 sa grafen og
  // hvert legg «ingen observasjoner» mens DuckDB fortsatt jobbet).
  const loading = !stats && !isError && pairs.length > 0;

  return (
    <div className="ml-2 mt-1 mb-1 border-l border-border pl-2 space-y-1">
      {pattern.legs.map((leg, i) => {
        if (leg.mode === "foot") {
          const min = Math.round((leg.duration ?? 0) / 60);
          if (min <= 0) return null;
          return (
            <div key={i} className="flex items-center gap-1.5 text-[10px] text-muted-foreground">
              <Footprints className="h-2.5 w-2.5" />
              Gå {min} min til {leg.toPlace.name}
            </div>
          );
        }
        const depStat = leg.line?.id ? stats?.get(`${leg.fromPlace.quay?.id}|${leg.line.id}`) : null;
        const arrStat = leg.line?.id ? stats?.get(`${leg.toPlace.quay?.id}|${leg.line.id}`) : null;
        // Historikken er målt mot rutetid. Med sanntid er expected allerede en
        // prognose: da vises prognosen + prognosefeilen, ikke historikken oppå.
        const live = isLive(leg);
        const depMin = anchoredMinutes(leg, "start", depStat?.p50_dep);
        const arrMin = anchoredMinutes(leg, "end", arrStat?.p50_arr);
        const arr80 = anchoredMinutes(leg, "end", arrStat?.p80_arr, 0.8, undefined, arrStat?.p50_arr ?? null);
        const estDep = depMin != null && (!live || Math.abs(depMin) >= 0.5)
          ? formatTime(addMinutesToIso(leg.expectedStartTime, depMin))
          : null;
        const estArr = arrMin != null && (!live || Math.abs(arrMin) >= 0.5)
          ? formatTime(addMinutesToIso(leg.expectedEndTime, arrMin))
          : null;
        const p80Arr = arr80 != null
          ? formatTime(addMinutesToIso(leg.expectedEndTime, arr80))
          : null;
        const hasData = MODES_WITH_DELAY_DATA.has(leg.mode) && !!leg.line?.id;
        return (
          <div key={i} className="text-[10px] space-y-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <Badge variant="secondary" className="text-[9px] gap-0.5">
                <ModeIcon mode={leg.mode} className="h-2.5 w-2.5" />
                {leg.line?.publicCode ?? modeLabel(leg.mode)}
              </Badge>
              <span className="font-mono tabular-nums">{formatTime(leg.expectedStartTime)}</span>
              {live && <span className="text-[9px] text-emerald-600 dark:text-emerald-400" title="Entur har sanntid for dette legget: tidene er prognosen, ikke rutetiden">sanntid</span>}
              {estDep && <span className="font-mono text-amber-500">~{estDep}</span>}
              <span className="text-muted-foreground truncate max-w-32">{leg.fromPlace.name}</span>
              <ArrowRight className="h-2.5 w-2.5 text-muted-foreground" />
              <span className="font-mono tabular-nums">{formatTime(leg.expectedEndTime)}</span>
              {estArr && <span className="font-mono text-amber-500">~{estArr}</span>}
              {p80Arr && <span className="font-mono text-red-500/70">P80 {p80Arr}</span>}
              <span className="text-muted-foreground truncate max-w-32">{leg.toPlace.name}</span>
            </div>
            {!hasData && (
              <div className="text-muted-foreground/60 italic ml-1">mangler forsinkelsesdata</div>
            )}
            {hasData && !live && !estDep && !estArr && (
              <div className="text-muted-foreground/60 italic ml-1">
                {loading ? "henter historikk …" : "ingen observasjoner for denne linjen ved disse stoppene ennå"}
              </div>
            )}
          </div>
        );
      })}
      <p className="text-[9px] text-muted-foreground/60 italic">
        ~tid = rutetid + median historisk forsinkelse (P50). Med sanntid: Enturs
        prognose + hvor mye prognosene vanligvis bommer. P80 = tiden 4 av 5
        avganger er innenfor.
      </p>
    </div>
  );
}

/** Det plan B trenger å vite om byttet du kan miste (samme for knappen og grenen). */
type PlanBProps = {
  pattern: TripPattern;
  legAIdx: number;
  missProb: number; // P(miste overgangen), 0–1
  duckStats?: Map<string, DuckDelayRow>;
  destination: Record<string, unknown>;
  selectedModes: string[];
  walkSpeedKmh: number;
  sprintSpeedKmh?: number;
  transferMarginMin: number;
  duckReady: boolean;
  duckQuery: DuckQueryFn;
  statsWindow: ResolvedStatsWindow;
};

/** «ca. 3 av 10 dager» — samme ord som ellers i enkel visning, ikke prosent. */
const oftenDays = (p: number) =>
  p >= 0.95 ? "nesten alltid" : p < 0.1 ? "sjelden" : `ca. ${Math.round(p * 10)} av 10 dager`;

/**
 * Plan B-kjeden for byttet etter legg `legAIdx`. Knappen (TransferFallbacks)
 * og grenen i tidslinjen (PlanBBranch) kaller denne med de samme verdiene og
 * deler derfor React Query-svaret — ingen ekstra Entur-kall.
 */
function usePlanBChain({
  pattern, legAIdx, missProb, duckStats, destination, selectedModes,
  walkSpeedKmh, sprintSpeedKmh, transferMarginMin, duckReady, duckQuery, statsWindow,
}: PlanBProps) {
  const legA = pattern.legs[legAIdx];

  // Neste transit-legg (= det du kan miste) + gangtid dit
  const { legB, walkMin } = useMemo(() => {
    let walkSec = 0;
    for (let i = legAIdx + 1; i < pattern.legs.length; i++) {
      const l = pattern.legs[i];
      if (l.mode === "foot") {
        walkSec += l.duration ?? 0;
      } else {
        return { legB: l, walkMin: walkSec / 60 };
      }
    }
    return { legB: null as TripLeg | null, walkMin: walkSec / 60 };
  }, [pattern, legAIdx]);

  const arrStatA = useMemo(() => {
    const quay = legA.toPlace.quay?.id;
    const line = legA.line?.id;
    if (!quay || !line) return null;
    return duckStats?.get(`${quay}|${line}`) ?? null;
  }, [legA, duckStats]);
  const p80ArrDelay = arrStatA?.p80_arr ?? null;

  const delayAssumptionMin = Math.max(
    anchoredMinutes(legA, "end", p80ArrDelay ?? 5, 0.8, undefined, arrStatA?.p50_arr ?? null) ?? 0, 0);
  const missArrivalIso = useMemo(
    () => addMinutesToIso(legA.expectedEndTime, delayAssumptionMin + walkMin),
    [legA.expectedEndTime, delayAssumptionMin, walkMin],
  );

  const q = useFallbackChain({
    enabled: !!legB,
    transferQuayId: legB?.fromPlace.quay?.id ?? null,
    destination,
    missProb,
    missArrivalIso,
    missedDepartureIso: legB?.expectedStartTime ?? null,
    missedSjId: legB?.serviceJourney?.id ?? null,
    planA: pattern,
    legBIdx: legB ? pattern.legs.indexOf(legB) : -1,
    selectedModes,
    walkSpeedKmh,
    sprintSpeedKmh,
    transferMarginMin,
    duckReady,
    duckQuery,
    statsWindow,
  });

  // Tre-struktur: kjeden av planer (B → C → D ...), med rene alternativer
  // (altOnly, f.eks. buss når gange er raskest) hektet på planen de følger.
  const chain: Array<{ step: FallbackStep; alts: FallbackStep[] }> = [];
  for (const s of q.data ?? []) {
    if (s.altOnly && chain.length > 0) chain[chain.length - 1].alts.push(s);
    else if (!s.altOnly) chain.push({ step: s, alts: [] });
  }
  // «Leter» også mens et feilet søk prøves på nytt (ellers sto feilen til svaret kom).
  return {
    legA, legB, chain,
    isLoading: q.isFetching && !q.data,
    isError: q.isError && !q.isFetching,
    refetch: q.refetch,
  };
}

/** Hvordan plan B er funnet — bak et info-ikon (Emilie 2.12: for mye tekst). */
function PlanBSearchedFrom({ legA, legB }: { legA: TripLeg; legB: TripLeg }) {
  return (
    <InfoTip ariaLabel="Hvordan plan B er funnet">
      Søkt fra {formatStopName(legA.toPlace.quay?.name ?? legA.toPlace.name ?? "")}, der {legA.line?.publicCode ? `linje ${legA.line.publicCode}` : "det du kommer med"} stopper,
      kl. {formatTime(legA.expectedEndTime)}: det som er fremme først av å bli sittende, en senere avgang, et annet bytte eller å gå.
      Avganger før {formatTime(legB.expectedStartTime)} er ikke med – dem har du mistet.
    </InfoTip>
  );
}

/** Minutter gange i et reiseforslag. */
function walkMinutesOf(p: TripPattern): number {
  return Math.round(p.legs.reduce((a, l) => a + (l.mode === "foot" ? l.duration ?? 0 : 0), 0) / 60);
}

/**
 * Plan C og «Eller vent på»-alternativene i enkel visning: linjebrikker med
 * tider (samme stil som reisekortene) og ÉN kort linje om hvor mye senere og
 * byttets risiko. (Plan B selv tegnes som gren i tidslinjen.)
 */
function SimplePlanSummary({ step, origArrMs, lead }: { step: FallbackStep; origArrMs: number; lead?: React.ReactNode }) {
  const deltaMin = Math.round((new Date(step.pattern.expectedEndTime).getTime() - origArrMs) / 60000);
  const walkMinutes = walkMinutesOf(step.pattern);
  // Bli sittende: si det i ord — brikken alene så ut som en ny avgang.
  const stayLeg = step.stayOn ? step.pattern.legs[0] : null;
  const stayNext = stayLeg ? step.pattern.legs.slice(1).find((l) => l.mode !== "foot") : undefined;
  const stayText = stayLeg
    ? `Bli sittende på ${simpleLegName(stayLeg)} til ${formatStopName(stayLeg.toPlace.name ?? "")}` +
      (stayNext
        ? `, bytt til ${simpleLegName(stayNext)}`
        : walkMinutes > 0 ? ` og gå derfra (${walkMinutes} min)` : "")
    : null;
  return (
    <div className="space-y-1.5">
      {lead && <div className="text-xs text-muted-foreground">{lead}</div>}
      {stayText && <div className="text-[13px] font-semibold leading-snug">{stayText}</div>}
      <TripTimeline pattern={step.pattern} />
      <div className="text-xs text-muted-foreground">
        {step.isWalk
          ? `Gå ${walkMinutes} min fra ${formatStopName(step.pattern.legs[0]?.fromPlace.name ?? "")}`
          : stayLeg
            ? `Du er på ${simpleLegName(stayLeg)} allerede`
            : `Fra ${formatStopName(step.pattern.legs.find((l) => l.mode !== "foot")?.fromPlace.name ?? "")}`}
        {deltaMin > 0 && ` · ${deltaMin} min senere`}
        {!step.isWalk && step.makeProb < 1 && ` · byttet rekker du ${oftenDays(step.makeProb)}`}
      </div>
    </div>
  );
}

/** Kortform til den smale grenen: «3 av 10 dager». */
const oftenShort = (p: number) => oftenDays(p).replace(/^ca\. /, "");

/** Plan A-tidslinjens strek (TLRow): tidskolonne 48 + mellomrom 8 + halv strek 8. */
const RAIL_A_X = 64;
/** Høyden på knekken der plan B bøyer av fra plan A. */
const BRANCH_FORK_H = 40;
/** Én tekstlinje i grenen (text-xs / 16 px linjehøyde). */
const BRANCH_LINE_H = 16;
/** Plan B slutter minst så mye lavere enn plan A når den er senere fremme … */
const BRANCH_MIN_EXTRA = 28;
/** … og høyst så mye (lange ventetider skal ikke gi en meterlang strek).
 *  Gjelder ALT etter plan A-flagget, også avgangene i plan B. */
const BRANCH_MAX_EXTRA = 120;

type BranchNode = {
  key: string;
  /** Ønsket midtpunkt (px fra toppen av grenen) ut fra klokkeslettet. */
  want: number;
  lines: number;
  dot: "start" | "stop" | "flag";
  /** Streken OVER noden: hel = du sitter på, prikket = venting eller gange. */
  above: "solid" | "dotted";

  body: React.ReactNode;
};

/**
 * Plan B som en GREN i den loddrette tidslinjen (Emilie 2026-12-07): grenen
 * bøyer av fra plan A ved byttet du kan miste, går nedover ved siden av resten
 * av plan A og slutter lavere enn plan A — like mye lavere som den er senere
 * fremme, på samme tidsskala som plan A (plan A sin høyde fra byttet til
 * flagget delt på minuttene). `children` er resten av plan A (leggene etter
 * byttet); de står i venstre kolonne, grenen i høyre.
 *
 * Tidsskalaen er plan A sin, målt: radene i plan A har naturlig høyde, så
 * px/min = (høyden fra byttet til plan A-flagget) / (minuttene mellom).
 * Nodene i grenen plasseres etter klokkeslett, men aldri tettere enn tekstene
 * tåler (da skyves resten nedover).
 */
function PlanBBranch({ children, ...props }: PlanBProps & { children: React.ReactNode }) {
  const { legA, legB, chain, isLoading } = usePlanBChain(props);
  const wrapRef = useRef<HTMLDivElement>(null);
  const leftRef = useRef<HTMLDivElement>(null);
  const colRef = useRef<HTMLDivElement>(null);
  const [geo, setGeo] = useState<{ yA: number; bx: number } | null>(null);

  const show = !!legB && props.missProb >= FALLBACK_PROB_FLOOR && (isLoading || chain.length > 0);

  useLayoutEffect(() => {
    if (!show) return;
    const measure = () => {
      const left = leftRef.current;
      const col = colRef.current;
      if (!left || !col) return;
      const lr = left.getBoundingClientRect();
      const flags = left.querySelectorAll<HTMLElement>('[data-tl-dot="flag"]');
      const flag = flags[flags.length - 1];
      // TLRow: flagget står 2 px ned og er 16 px høyt → midten 10 px ned i raden.
      const yA = flag ? flag.getBoundingClientRect().top - lr.top + 10 : lr.height;
      const bx = col.offsetLeft + 8;
      setGeo((g) => (g && Math.abs(g.yA - yA) < 0.5 && Math.abs(g.bx - bx) < 0.5 ? g : { yA, bx }));
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (leftRef.current) ro.observe(leftRef.current);
    if (wrapRef.current) ro.observe(wrapRef.current);
    return () => ro.disconnect();
  }, [show]);

  if (!show || !legB) return <>{children}</>;

  const step = chain[0]?.step ?? null;
  const t0 = Date.parse(legA.expectedEndTime);
  const tA = Date.parse(props.pattern.expectedEndTime);
  const yA = geo?.yA ?? 160;
  // Plan A sin egen skala, uten tak: med tak havnet en plan B som er fremme
  // SAMTIDIG som plan A langt over plan A-flagget (lang rest = mange px/min).
  const pxPerMin = yA / Math.max(1, (tA - t0) / 60000);
  // Etter plan A-flagget presses tiden sammen: alt mellom tA og plan B sin
  // ankomst får høyst BRANCH_MAX_EXTRA px, fordelt forholdsmessig. Uten dette
  // ble 40 min venting etter et 6-minutters plan A-legg ~800 px tom prikkestrek
  // (Emilie 7.12: «ser ikke bra ut»).
  const tEndB = chain[0]?.step ? Date.parse(chain[0].step.pattern.expectedEndTime) : tA;
  const spanAfterA = Math.max(0, (tEndB - tA) / 60000);
  const extraAfterA = spanAfterA > 0
    ? Math.min(BRANCH_MAX_EXTRA, Math.max(BRANCH_MIN_EXTRA, spanAfterA * pxPerMin))
    : 0;
  const yOfMs = (ms: number) => {
    const min = Math.max(0, (ms - t0) / 60000);
    if (ms <= tA || spanAfterA <= 0) return min * pxPerMin;
    return yA + extraAfterA * Math.min(1, (ms - tA) / 60000 / spanAfterA);
  };
  const yOf = (iso: string) => yOfMs(Date.parse(iso));
  const at = (iso: string) => formatTime(iso);

  const chip = (leg: TripLeg) => (
    <span className={cn("inline-flex h-[18px] shrink-0 items-center gap-0.5 rounded px-1 text-[12px] font-bold leading-none", legChip(leg).className)}
                style={legChip(leg).style}>
      <ModeIcon mode={leg.mode} className="h-3 w-3" />
      {leg.line?.publicCode || modeLabel(leg.mode)}
    </span>
  );
  const line = (content: React.ReactNode, cls?: string) => (
    <div className={cn("flex h-4 items-center gap-1 overflow-hidden whitespace-nowrap text-xs leading-4", cls)}>{content}</div>
  );

  const nodes: BranchNode[] = [{
    key: "start",
    want: 8,
    lines: 2,
    dot: "start",
    above: "solid",
    body: (
      <>
        {line(<span className="truncate font-semibold text-amber-800 dark:text-amber-300">Mister du byttet</span>)}
        {line(
          <>
            <span className="truncate text-muted-foreground">{oftenShort(props.missProb)}</span>
            <PlanBSearchedFrom legA={legA} legB={legB} />
          </>,
          "overflow-visible",
        )}
      </>
    ),
  }];

  if (!step) {
    nodes.push({
      key: "loading",
        want: 8 + 3 * BRANCH_LINE_H,
      lines: 1,
      dot: "stop",
      above: "dotted",
      body: line(<span className="truncate text-muted-foreground">Finner plan B …</span>),
    });
  } else {
    const legs = step.pattern.legs;
    if (step.isWalk) {
      nodes.push({
        key: "walk",
        want: yOf(legs[0]?.expectedStartTime ?? legA.expectedEndTime),
        lines: 2,
        dot: "stop",
        above: "dotted",
        body: (
          <>
            {line(<><Footprints className="h-3.5 w-3.5 shrink-0" /><span className="truncate font-semibold">Gå {walkMinutesOf(step.pattern)} min</span></>)}
            {line(<span className="truncate text-muted-foreground">fra {formatStopName(legs[0]?.fromPlace.name ?? "")}</span>)}
          </>
        ),
      });
    } else {
      legs.forEach((leg, i) => {
        if (leg.mode === "foot") return;
        const first = !legs.slice(0, i).some((l) => l.mode !== "foot");
        const stay = first && step.stayOn;
        nodes.push({
          key: `dep-${i}`,
          want: yOf(leg.expectedStartTime),
          lines: 2,
          dot: "stop",
          // Før første avgang venter (eller går) du; mellom to avganger sitter du på.
          above: stay || !first ? "solid" : "dotted",
          body: (
            <>
              {line(<>
                <span className="font-mono text-[13px] font-semibold tabular-nums">{at(leg.expectedStartTime)}</span>
                {chip(leg)}
              </>)}
              {line(<span className="truncate text-muted-foreground">
                {stay ? "bli sittende" : `fra ${formatStopName(leg.fromPlace.name ?? "")}`}
              </span>)}
            </>
          ),
        });
      });
    }
    const tB = Date.parse(step.pattern.expectedEndTime);
    const deltaMin = Math.round((tB - tA) / 60000);
    const lastLeg = legs[legs.length - 1];
    // Går du det siste stykket (Nesttun → Øvsttun: bli sittende ett stopp og
    // gå 24 min), får gangen sin egen node — ellers så det ut som du satt på.
    const lastTransit = [...legs].reverse().find((l) => l.mode !== "foot");
    const endWalkMin = Math.round((lastLeg?.mode === "foot" ? lastLeg.duration ?? 0 : 0) / 60);
    if (!step.isWalk && lastTransit && endWalkMin >= 3) {
      nodes.push({
        key: "walk-end",
        want: yOf(lastTransit.expectedEndTime),
        lines: 2,
        dot: "stop",
        above: "solid",
        body: (
          <>
            {line(<><Footprints className="h-3.5 w-3.5 shrink-0" /><span className="truncate font-semibold">Gå {endWalkMin} min</span></>)}
            {line(<span className="truncate text-muted-foreground">fra {formatStopName(lastTransit.toPlace.name ?? "")}</span>)}
          </>
        ),
      });
    }
    const risky = !step.isWalk && step.makeProb < 1;
    nodes.push({
      key: "end",
      // Samme skala som plan A, men alltid synlig lavere når den er senere —
      // og ikke uendelig lang når plan A sin rest er bare et par minutter.
      want: yOfMs(tB),
      lines: risky ? 3 : 2,
      dot: "flag",
      above: step.isWalk || endWalkMin >= 3 ? "dotted" : "solid",
      body: (
        <>
          {line(<span className="font-mono text-[15px] font-semibold tabular-nums">{at(step.pattern.expectedEndTime)}</span>)}
          {line(<span className="truncate text-muted-foreground">
            {deltaMin > 0 ? `${deltaMin} min senere` : deltaMin < 0 ? `${-deltaMin} min tidligere` : "samme tid"}
          </span>)}
          {risky && line(<span className="truncate text-muted-foreground">byttet: {oftenShort(step.makeProb)}</span>)}
        </>
      ),
    });
  }

  // Plasser nodene: etter klokkeslett, men aldri oppå hverandre.
  const tops: number[] = [];
  nodes.forEach((n, i) => {
    const want = n.want - 8;
    tops.push(i === 0 ? 0 : Math.max(want, tops[i - 1] + nodes[i - 1].lines * BRANCH_LINE_H + 12));
  });
  const last = nodes.length - 1;
  const colH = tops[last] + nodes[last].lines * BRANCH_LINE_H + 8;

  const bx = geo?.bx ?? 220;
  const H = BRANCH_FORK_H;
  const amberStroke = "stroke-amber-600 dark:stroke-amber-500";

  // Resten: «Eller vent på» og plan C, D … under begge strekene.
  const extras: React.ReactNode[] = [];
  const origArrMs = tA;
  chain.forEach(({ step: s, alts }, i) => {
    if (i > 0) {
      extras.push(
        <div key={`c-${i}`} className="space-y-1.5 border-l-2 border-amber-500/60 pl-3">
          <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
            Mister du det byttet også ({oftenDays(s.needProb)}):
          </div>
          <SimplePlanSummary step={s} origArrMs={origArrMs} />
        </div>,
      );
    }
    alts.forEach((a, j) => extras.push(
      <div key={`a-${i}-${j}`} className="border-l-2 border-amber-500/60 pl-3">
        <SimplePlanSummary step={a} origArrMs={origArrMs} lead={i === 0 ? "Plan B – eller vent på:" : "Eller vent på:"} />
      </div>,
    ));
  });

  return (
    <div ref={wrapRef} className="relative !mt-0" data-testid="plan-b-branch">
      {/* Knekken: plan A fortsetter rett ned, plan B bøyer av til høyre. */}
      <div className="relative" style={{ height: H }} aria-hidden>
        <span
          className="absolute bottom-0 w-0 -translate-x-1/2 border-l-2 border-dotted border-muted-foreground/50"
          style={{ left: RAIL_A_X, top: -12 }}
        />
        <svg className="absolute inset-0 h-full w-full overflow-visible" fill="none">
          <path
            d={`M ${RAIL_A_X} 0 C ${RAIL_A_X} ${H * 0.62}, ${bx} ${H * 0.38}, ${bx} ${H}`}
            className={amberStroke}
            strokeWidth={3}
            strokeLinecap="round"
          />
        </svg>
        <span
          className="absolute top-0 size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-600 dark:bg-amber-500"
          style={{ left: RAIL_A_X }}
        />
      </div>
      <div className="flex items-start">
        {/* max-w: på bred skjerm sto grenen helt ute i høyre kant (~1150 px),
            langt fra plan A. Nå står den rett ved siden av. */}
        <div ref={leftRef} className="min-w-0 flex-1 max-w-[24rem] space-y-3">{children}</div>
        <div
          ref={colRef}
          className="relative w-[40%] max-w-60 shrink-0"
          style={{ height: colH }}
          aria-label="Plan B"
          role="group"
        >
          {nodes.map((n, i) => {
            const from = i === 0 ? 0 : tops[i - 1] + 8;
            const to = tops[i] + 8;
            return (
              <span
                key={`seg-${n.key}`}
                aria-hidden
                className={cn(
                  "absolute left-2 -translate-x-1/2",
                  n.above === "solid"
                    ? "w-[3px] bg-amber-600 dark:bg-amber-500"
                    : "w-0 border-l-2 border-dotted border-amber-600 dark:border-amber-500",
                )}
                style={{ top: from, height: Math.max(0, to - from) }}
              />
            );
          })}
          {nodes.map((n, i) => (
            <Fragment key={n.key}>
              {n.dot === "start" && (
                <span aria-hidden className="absolute left-2 size-[9px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-600 dark:bg-amber-500" style={{ top: tops[i] + 8 }} />
              )}
              {n.dot === "stop" && (
                <span aria-hidden className="absolute left-2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-amber-600 bg-background dark:border-amber-500" style={{ top: tops[i] + 8 }} />
              )}
              {n.dot === "flag" && (
                <Flag aria-label="Fremme" className="absolute left-2 h-4 w-4 -translate-x-1/2 bg-background text-amber-700 dark:text-amber-400" style={{ top: tops[i] }} />
              )}
              <div className="absolute left-[22px] right-0" style={{ top: tops[i] }}>{n.body}</div>
            </Fragment>
          ))}
        </div>
      </div>
      {extras.length > 0 && <div className="mt-3 space-y-3">{extras}</div>}
    </div>
  );
}

function TransferFallbacks({
  pattern,
  legAIdx,
  missProb,
  duckStats,
  destination,
  selectedModes,
  walkSpeedKmh,
  sprintSpeedKmh,
  transferMarginMin,
  duckReady,
  duckQuery,
  statsWindow,
  simple = false,
  branchOpen = false,
  onToggleBranch,
}: PlanBProps & {
  /** Enkel visning: plan B bak en knapp; selve planen tegnes som en gren i
   *  tidslinjen av kortet (PlanBBranch), ikke her (2026-12-07). */
  simple?: boolean;
  branchOpen?: boolean;
  onToggleBranch?: () => void;
}) {
  const { legA, legB, chain, isLoading, isError, refetch } = usePlanBChain({
    pattern, legAIdx, missProb, duckStats, destination, selectedModes,
    walkSpeedKmh, sprintSpeedKmh, transferMarginMin, duckReady, duckQuery, statsWindow,
  });

  // Hvilken plan-node som viser graf/detaljer: "A", "0", "0-alt-1", ...
  const [openKey, setOpenKey] = useState<string | null>(null);

  if (!legB || missProb < FALLBACK_PROB_FLOOR) return null;

  const origArrMs = new Date(pattern.expectedEndTime).getTime();
  const often = oftenDays;
  const at = (iso: string) => formatTime(iso);

  const detailsToggle = (k: string) => (
    <button
      type="button"
      className="text-xs text-muted-foreground underline underline-offset-2 hover:text-foreground flex-shrink-0"
      aria-expanded={openKey === k}
      onClick={() => setOpenKey(openKey === k ? null : k)}
    >
      {openKey === k ? "Skjul tidene" : "Se tidene"}
    </button>
  );

  const renderPlanRow = (step: FallbackStep, k: string) => {
    const deltaMin = Math.round(
      (new Date(step.pattern.expectedEndTime).getTime() - origArrMs) / 60000,
    );
    const transitLegs = step.pattern.legs.filter((l) => l.mode !== "foot");
    const walkMinutes = Math.round(
      step.pattern.legs.reduce((a, l) => a + (l.mode === "foot" ? l.duration ?? 0 : 0), 0) / 60,
    );
    const first = transitLegs[0];
    const what = step.isWalk
      ? <>gå ({walkMinutes} min)</>
      : <>ta {transitLegs.map((l) => simpleLegName(l)).join(", så ")} kl. {at(first?.expectedStartTime ?? step.pattern.expectedStartTime)}</>;
    return (
      <div key={k} className="text-sm leading-snug space-y-0.5">
        <div className="flex items-baseline gap-x-2 flex-wrap">
          <span>
            {step.altOnly && "Vil du heller vente: "}
            {what} – fremme <span className="font-mono font-semibold">{at(step.pattern.expectedEndTime)}</span>
            {deltaMin !== 0 && (
              <span className="text-muted-foreground"> ({Math.abs(deltaMin)} min {deltaMin > 0 ? "senere" : "tidligere"})</span>
            )}
          </span>
          {!step.isWalk && detailsToggle(k)}
        </div>
        {!step.isWalk && step.makeProb < 1 && (
          <div className="text-xs text-muted-foreground">
            Det byttet rekker du {often(step.makeProb)}
            {step.daysObservedMin != null && ` (${step.daysObservedMin} dager med data)`}.
          </div>
        )}
        {openKey === k && (
          <PlanNodeDetails
            pattern={step.pattern}
            duckReady={duckReady}
            duckQuery={duckQuery}
            statsWindow={statsWindow}
          />
        )}
      </div>
    );
  };

  // Hvordan reserven er funnet — bak et info-ikon (Emilie 2.12: for mye tekst).
  const searchedFrom = <PlanBSearchedFrom legA={legA} legB={legB} />;

  if (simple) {
    // Selve planen tegnes som en gren i tidslinjen (PlanBBranch i kortet).
    // Her: knappen, og en melding når det ikke finnes noen gren å tegne —
    // knappen skal alltid gi synlig svar (no-dead-ui-controls).
    const first = chain[0]?.step;
    const open = branchOpen;
    const nothing = !isLoading && (isError || chain.length === 0);
    return (
      <div className="mt-1">
        <button
          type="button"
          className={cn(
            "inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-[3px] border px-2.5 py-1 text-left text-[13px] font-semibold",
            open ? "border-foreground bg-foreground text-background" : "border-foreground/70 hover:bg-muted",
          )}
          aria-expanded={open}
          onClick={() => {
            // Feilet søket (f.eks. 429 fra Entur), prøver vi igjen når knappen
            // åpnes på nytt — retry er av, og svaret ble ellers liggende.
            if (!open && isError) void refetch();
            onToggleBranch?.();
          }}
        >
          <span className="whitespace-nowrap">{open ? "Skjul plan B" : "Vis plan B"}</span>
          <span className={cn("whitespace-nowrap font-normal", open ? "text-background/80" : "text-muted-foreground")}>
            {isLoading ? "– leter …" : first ? `– fremme ${at(first.pattern.expectedEndTime)}` : isError ? "– fant ingen" : ""}
          </span>
          {open ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
        </button>
        {open && nothing && (
          <p className="mt-1.5 border-l-[6px] border-amber-500 py-1 pl-2 text-xs text-muted-foreground">
            {isError ? "Kunne ikke hente plan B. Prøv igjen senere." : "Fant ingen annen måte å komme fram på."}{" "}
            <span className="inline-block align-middle">{searchedFrom}</span>
          </p>
        )}
      </div>
    );
  }

  // Rekursiv gren: "mister du også denne → neste plan"
  const renderBranch = (i: number): React.ReactNode => {
    if (i >= chain.length) return null;
    const { step, alts } = chain[i];
    return (
      <div className="border-l-2 border-amber-500/60 pl-3 pt-1 space-y-1">
        <div className="text-xs font-semibold text-amber-800 dark:text-amber-300">
          {i === 0
            ? <>Mister du byttet:</>
            : <>Mister du det byttet også ({often(step.needProb)}):</>}
        </div>
        {renderPlanRow(step, `${i}`)}
        {alts.map((a, j) => renderPlanRow(a, `${i}-alt-${j}`))}
        {renderBranch(i + 1)}
      </div>
    );
  };

  return (
    <div className="ml-5 mt-2 space-y-2">
      {/* Rot-node: planen du faktisk har valgt */}
      <div className="text-sm leading-snug space-y-0.5">
        <div className="flex items-baseline gap-x-2 flex-wrap">
          <span>
            <span className="font-semibold">Rekker du byttet</span> ({often(1 - missProb)}): fremme{" "}
            <span className="font-mono font-semibold">{at(pattern.expectedEndTime)}</span>
          </span>
          {detailsToggle("A")}
        </div>
        {openKey === "A" && (
          <PlanNodeDetails pattern={pattern} duckReady={duckReady} duckQuery={duckQuery} statsWindow={statsWindow} />
        )}
      </div>
      {isLoading && <p className="text-xs text-muted-foreground">Finner neste mulighet hvis du mister byttet …</p>}
      {isError && <p className="text-xs text-muted-foreground italic">Kunne ikke hente alternativ reise.</p>}
      {renderBranch(0)}
      <p className="text-xs text-muted-foreground flex items-center gap-1">Slik er plan B funnet {searchedFrom}</p>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Trip result card
// ---------------------------------------------------------------------------

function TripCard({
  pattern,
  index,
  duckStats,
  transferMarginMin,
  walkSpeedKmh,
  sprintSpeedKmh,
  duckReady,
  duckQuery,
  expanded,
  onToggleExpanded,
  onPatternChange,
  destination,
  selectedModes,
  gapMap,
  showPct,
  statsWindow,
  windowOverrides,
  onP80Report,
  safest = false,
  safestMode = "earliest",
  simple = false,
  certainty = "normal",
  recommended = false,
  deadlineMs = null,
  planB: planBInfo,
  risky = false,
  twin,
  estimate = null,
}: {
  pattern: TripPattern;
  index: number;
  /** Rapporterer P80-ankomsten opp til lista (Tryggest-merke / sortering). */
  onP80Report?: (r: P80Report) => void;
  /** Dette forslaget har tidligst P80-ankomst av alle ferdigberegnede. */
  safest?: boolean;
  /** «earliest» = tidligst trygg ankomst; «latest» = senest avreise som rekker fristen (ankomst-søk). */
  safestMode?: "earliest" | "latest";
  duckStats?: Map<string, DuckDelayRow>;
  statsWindow: ResolvedStatsWindow;
  /** Har brukeren overstyrt dagtype-låsen? Styrer ordlyd i UI-et. */
  windowOverrides: boolean;
  transferMarginMin: number;
  walkSpeedKmh: number;
  sprintSpeedKmh: number;
  duckReady: boolean;
  duckQuery: DuckQueryFn;
  expanded: boolean;
  onToggleExpanded: () => void;
  onPatternChange: (newPattern: TripPattern) => void;
  destination: Record<string, unknown> | null;
  selectedModes: string[];
  /** Overgangs-gap beregnet på sidenivå (prefetches for alle forslag). */
  gapMap?: Map<string, TransferGapResult>;
  /** Hvilke persentil-kolonner som vises per stopp. */
  showPct: { p50: boolean; p80: boolean; p95: boolean };
  /** Enkel visning: vanlige ord i stedet for P80/prosent i det sammenslåtte kortet. */
  simple?: boolean;
  certainty?: Certainty;
  /** Enkel visning: dette er forslaget svarkortet anbefaler. */
  recommended?: boolean;
  /** Ankomstfrist ved «Fremme kl.»-søk — forslag som ikke holder den merkes. */
  deadlineMs?: number | null;
  /** Enkel visning: neste avgang hvis du mister byttet (undefined = ikke hentet). */
  planB?: PlanBInfo | null;
  /** «Knappe bytter»: nevn den raskere reisen du rekker med flaks. */
  risky?: boolean;
  /** Samme tog finnes med andre byttesteder (de kortene er slått sammen hit). */
  twin?: TwinInfo;
  /** Enkel visning: «Vis estimert forsinkelse» på dette nivået (null = av). */
  estimate?: EstimateLevel | null;
}) {
  // Hvilket legg som viser "andre avganger"-panelet
  const [altOpenLeg, setAltOpenLeg] = useState<number | null>(null);
  // Legg der brukeren har utvidet den kollapsede stopplisten
  const [stopsExpandedLegs, setStopsExpandedLegs] = useState<Set<number>>(new Set());
  // Overgangsanalyse-dialog: hvilken overgang (indeks) som er åpen
  const [analysisOpenIdx, setAnalysisOpenIdx] = useState<number | null>(null);
  // Legg der brukeren har åpnet "hele avgangen"-visningen (klikk på linjenr)
  const [journeyOpenLeg, setJourneyOpenLeg] = useState<number | null>(null);
  // Rutekart (lat — Leaflet/kartflisene lastes først når brukeren klikker)
  const [showMap, setShowMap] = useState(false);
  // Gå-legg der brukeren har åpnet «Vis veibeskrivelse» (mini-kart for gangen)
  const [walkMapLeg, setWalkMapLeg] = useState<number | null>(null);
  // Enkel visning: byttet (legget FØR byttet) der plan B er åpnet som gren
  // i tidslinjen. Én om gangen.
  const [planBLeg, setPlanBLeg] = useState<number | null>(null);

  // ---------- Build transfer specs (one per transit→transit handover) ----------
  // Samme spec-nøkler ("t0", "t1", ...) som sidenivå-prefetchen bruker.
  const transferSpecs = useMemo<TransferSpec[]>(
    () => buildTransferSpecsForPattern(pattern, statsWindow),
    [pattern, statsWindow],
  );

  // Estimert avgangs-/ankomsttid spørres fortsatt bare for UTVIDEDE kort —
  // overgangs-gapene kommer ferdig beregnet fra sidenivået (gapMap-prop).

  // ---------- Per-SJ estimated departure/arrival times ----------
  const legTimingSpecs = useMemo<LegTimingSpec[]>(() => {
    const dayType = computeDayType(pattern.expectedStartTime);
    // Rutetid, ikke prognose: historikken er sortert på planlagt time.
    const aimedHour = new Date(pattern.aimedStartTime ?? pattern.expectedStartTime).getHours();
    const specs: LegTimingSpec[] = [];
    let firstTransit = true;
    for (let i = 0; i < pattern.legs.length; i++) {
      const leg = pattern.legs[i];
      if (leg.mode === "foot" || !leg.line?.id || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
      if (firstTransit) {
        const fromQuay = leg.fromPlace.quay?.id;
        if (fromQuay) {
          specs.push({ key: "dep", serviceJourneyId: leg.serviceJourney?.id ?? "", quayRef: fromQuay, lineRef: leg.line.id, kind: "dep", aimedHour, aimedMin: passingMin(legEndPassing(leg, "departure")), dayType, statsWindow });
        }
        firstTransit = false;
      }
      const toQuay = leg.toPlace.quay?.id;
      if (toQuay) {
        specs.push({ key: `arr_${i}`, serviceJourneyId: leg.serviceJourney?.id ?? "", quayRef: toQuay, lineRef: leg.line.id, kind: "arr", aimedHour, aimedMin: passingMin(legEndPassing(leg, "arrival")), dayType, statsWindow });
      }
    }
    return specs;
  }, [pattern, statsWindow]);

  // Enkel visning: tidene i det sammenslåtte kortet og anbefalingen skal ikke
  // hoppe når et kort åpnes. Per-avgang-tallene brukes derfor bare når ALLE
  // kortene kan få dem billig fra overgangsfilene — da hentes de for alle. Må
  // de hentes via DuckDB (dyrt, ett kort om gangen), bruker enkel visning bare
  // linjenes samletall, som alle kortene har fra start.
  const transferIdx = useTransferIndex();
  const legTimesLocal = transferCovers(transferIdx, statsWindow, legTimingSpecs.map((s) => s.lineRef));
  // Full visning henter dem også for alle kortene når de er billige (2026-11-25):
  // ellers hoppet «Dra senest» (bufferen for første buss) når et kort ble åpnet.
  const { data: legTimesRaw } = useEstimatedLegTimes(
    legTimingSpecs, expanded || legTimesLocal, duckReady, duckQuery,
  );
  const legTimes = simple && !legTimesLocal ? undefined : legTimesRaw;

  // ---------- Compute transfer probabilities + overall probability ----------
  // Empirical per-day pairing: for each historical day where both the arriving
  // and the departing service journey ran, we know the actual gap (in minutes)
  // between them. Probability = #days where gap ≥ walk + margin / total #days.
  // This handles "both buses stuck in same queue" naturally — both observations
  // come from the same day. Falls back to hour-of-day pooling per (line, stop)
  // when the specific SJ pair has too few historical observations.
  const transferAnalysis = useMemo(() => {
    const transfers: TransferInfo[] = [];

    const transitIdxs: number[] = [];
    const transferIdxByLeg: Map<number, number> = new Map();
    for (let i = 0; i < pattern.legs.length; i++) {
      if (pattern.legs[i].mode !== "foot") transitIdxs.push(i);
    }
    for (let t = 0; t < transitIdxs.length - 1; t++) {
      transferIdxByLeg.set(transitIdxs[t], t);
    }

    for (let t = 0; t < transitIdxs.length - 1; t++) {
      const aIdx = transitIdxs[t];
      const bIdx = transitIdxs[t + 1];
      const legA = pattern.legs[aIdx];
      const legB = pattern.legs[bIdx];

      let walkSec = 0;
      for (let k = aIdx + 1; k < bIdx; k++) {
        if (pattern.legs[k].mode === "foot") walkSec += pattern.legs[k].duration ?? 0;
      }
      const walkTime = walkSec / 60;
      // 0 for T-bane → T-bane uten gange, ellers TRANSFER_MARGIN_MIN (requiredMarginMin).
      const marginNeed = requiredMarginMin(legA, legB, walkTime);
      const userMarginNeed = marginNeed === 0 ? 0 : transferMarginMin;
      const sprintRatio = sprintSpeedKmh > 0 ? walkSpeedKmh / sprintSpeedKmh : 1;
      const sprintWalkTime = walkTime * sprintRatio;
      // «Løp hvis du må»: byttet regnes med løping når det gir minst krav.
      const running = sprintRatio < 1;
      const need = transferNeedMin(walkTime, marginNeed, sprintRatio);

      const totalGap = (new Date(legB.expectedStartTime).getTime() - new Date(legA.expectedEndTime).getTime()) / 60000;

      // Umulig overgang (gap mindre enn ren gangtid) — flagges eksplisitt i
      // stedet for å skjules, slik at manuelt byttede avganger vises som brutte.
      // Unntak (11.12): har vi målte dager for akkurat dette paret, regnes det
      // som et vanlig bytte — en avgang du valgte fordi den ofte er sen nok
      // («rekker den N %» i Bytt avgang) er ikke brutt, bare usikker.
      const measuredFirst = transferSpecs[t] ? gapMap?.get(transferSpecs[t].key) : undefined;
      const hasHistoryForPair = !!measuredFirst && measuredFirst.actual.gaps.length + measuredFirst.pool.gaps.length > 0;
      const timetableImpossible = totalGap < (running ? sprintWalkTime : walkTime);
      if (timetableImpossible && !hasHistoryForPair) {
        transfers.push({
          buffer: totalGap,
          marginMin: marginNeed,
          walkTime,
          sprintWalkTime,
          running,
          need,
          probs: { default: -1, user: -1, sprint: -1 },
          daysObserved: 0,
          source: "none",
          fromLine: legA.line?.publicCode ?? null,
          toLine: legB.line?.publicCode ?? null,
          assumingOnTime: false,
          broken: true,
          observations: [],
          actual: { days: 0, source: "none", probs: { default: -1, user: -1, sprint: -1 } },
          pool: { days: 0, probs: { default: -1, user: -1, sprint: -1 } },
          model: { basis: "none", nEff: 0, pMarg: null, reference: null },
        });
        continue;
      }

      // Find the empirical gap distribution for this transfer.
      const spec = transferSpecs[t];
      const gapResult = spec ? gapMap?.get(spec.key) : undefined;

      const {
        liveA, liveB, histArr, histDep, depGrid, margProb, reference,
        hasDelayData, ownTrack, poolTrack, nJoint, gapShift, estimate,
      } = transferEstimator(legA, legB, duckStats, gapResult);
      const assumingOnTime = !hasDelayData;
      const gaps = gapResult?.gaps ?? [];
      const source = gapResult?.source ?? "none";

      // Samme tre terskler, men beregnet for et vilkårlig sett med gap —
      // brukes både for den valgte kilden og for hvert spor hver for seg.
      const probsFrom = (g: number[]): TransferProbs => {
        const f = (buf: number) =>
          !hasDelayData || g.length === 0 ? -1 : probFromGaps(g, buf);
        return {
          default: f(need),
          user: f(walkTime + userMarginNeed),
          // Spurt: gangtiden skalert til spurt-tempo + 10 sek sikkerhetsmargin
          sprint: f(sprintWalkTime + SPRINT_MARGIN_MIN),
        };
      };

      const estDefault = estimate(need);
      // Sanntidsvisningen i overgangsanalysen: rutetid mot Entur nå, hvor ofte
      // skjermtiden bommer med mer enn 1 min (fra PROGNOSIS_ERROR), og hva
      // tallet hadde vært uten sanntid (samme blanding som ellers, etter rutetiden).
      let liveView: LiveView | undefined;
      if ((liveA || liveB) && !reference) {
        const aimedArr = legA.aimedEndTime ?? legA.expectedEndTime;
        const aimedDep = legB.aimedStartTime ?? legB.expectedStartTime;
        const aimedGap = (new Date(aimedDep).getTime() - new Date(aimedArr).getTime()) / 60000;
        const share = (g: number[], f: (v: number) => boolean) => g.filter(f).length / g.length;
        const pMargHist = histArr ? transferProbFromMarginals(aimedGap, need, histArr, histDep) : null;
        liveView = {
          aimedArr, aimedDep, expArr: legA.expectedEndTime, expDep: legB.expectedStartTime,
          aimedGap,
          arrLateShare: liveA ? share(legErrorGrid(legA, "end", undefined, histArr ? gridMedian(histArr) : null), (v) => v > 1) : null,
          depEarlyShare: liveB ? share(legErrorGrid(legB, "start", undefined, histDep ? gridMedian(histDep) : null), (v) => v < -1) : null,
          modeA: legA.mode, modeB: legB.mode,
          pNoLive: blendTransfer(
            nJoint > 0 ? shrunkProb(ownTrack, poolTrack, need) : -1, nJoint, pMargHist).p,
        };
      }
      const combinedProbs: TransferProbs = {
        default: estDefault.p,
        user: estimate(walkTime + userMarginNeed).p,
        sprint: estimate(sprintWalkTime + SPRINT_MARGIN_MIN).p,
      };

      transfers.push({
        buffer: totalGap,
        marginMin: marginNeed,
        walkTime,
        sprintWalkTime,
        running,
        need,
        probs: combinedProbs,
        daysObserved: gaps.length,
        source,
        fromLine: legA.line?.publicCode ?? null,
        toLine: legB.line?.publicCode ?? null,
        assumingOnTime,
        broken: false,
        observations: gapResult?.observations ?? [],
        actual: {
          days: gapResult?.actual.days ?? 0,
          source: gapResult?.actual.source ?? "none",
          probs: probsFrom(gapResult?.actual.gaps ?? []),
        },
        pool: {
          days: gapResult?.pool.days ?? 0,
          probs: probsFrom(gapResult?.pool.gaps ?? []),
        },
        model: {
          basis: estDefault.basis, nEff: estDefault.nEff, pMarg: margProb(need), reference,
          live: { from: liveA, to: liveB, toHasHistory: depGrid != null, gapShift, measuredDays: nJoint, view: liveView },
        },
      });
    }

    // Brutte overganger teller som 0 % i totalen
    const knownProbs = transfers
      .map((t) => (t.broken ? 0 : t.probs.default))
      .filter((p) => p >= 0);
    const overallProb = knownProbs.length > 0
      ? knownProbs.reduce((a, b) => a * b, 1)
      : -1;
    // Forsiktig variant for «Viktig avtale»: hver overgangs nedre grense ut fra
    // hvor mange effektive dager den bygger på.
    const overallLo = transfers.reduce(
      (acc, t) => (t.broken ? 0 : t.probs.default >= 0 ? acc * lowerBound(t.probs.default, t.model.nEff) : acc),
      1,
    );
    // Overganger vi ikke vet NOE om. Tidligere ble de stille utelatt fra
    // produktet; nå gjør de hele sannsynligheten ukjent (verste fall: plan B).
    const unknownCount = transfers.filter((t) => !t.broken && t.probs.default < 0).length;
    const hasTransfers = transfers.length > 0;

    return { transfers, overallProb, overallLo, unknownCount, hasTransfers, transferIdxByLeg };
  }, [pattern, transferSpecs, gapMap, transferMarginMin, walkSpeedKmh, sprintSpeedKmh, duckStats]);

  // ---------- Compute estimated departure/arrival and P80 from per-SJ DuckDB data ----------
  const estimatedTimes = useMemo(() => {
    const depResult = legTimes?.get("dep");

    // Find last transit leg index to locate its arr result
    let lastArrResult: LegTimingResult | undefined;
    for (let i = pattern.legs.length - 1; i >= 0; i--) {
      const leg = pattern.legs[i];
      if (leg.mode === "foot" || !leg.line?.id || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
      lastArrResult = legTimes?.get(`arr_${i}`);
      break;
    }

    // Fallback når per-avgang-tallene (legTimes) mangler: aggregert P50 for
    // (stopp, linje) fra duckStats. Tidligere brukte denne et snitt fra en
    // egen DuckDB-spørring som blokkerte hele søket — median er dessuten
    // riktigere her, siden UI-et merker estimatet som «~P50».
    const firstBusDelayDep = depResult?.p50 ?? (() => {
      for (const leg of pattern.legs) {
        if (leg.mode === "foot" || !leg.line?.id || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
        const fromQuay = leg.fromPlace.quay?.id;
        if (!fromQuay) continue;
        const stat = duckStats?.get(`${fromQuay}|${leg.line.id}`);
        return stat?.p50_dep ?? stat?.p50_arr ?? null;
      }
      return null;
    })();

    const lastBusDelayArr = lastArrResult?.p50 ?? (() => {
      for (let i = pattern.legs.length - 1; i >= 0; i--) {
        const leg = pattern.legs[i];
        if (leg.mode === "foot" || !leg.line?.id || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
        const toQuay = leg.toPlace.quay?.id;
        if (!toQuay) continue;
        const stat = duckStats?.get(`${toQuay}|${leg.line.id}`);
        return stat?.p50_arr ?? stat?.p50_dep ?? null;
      }
      return null;
    })();

    // Historikken er målt mot rutetid; expected kan være en prognose (sanntid).
    const firstTransit = pattern.legs.find((l) => l.mode !== "foot" && l.line?.id);
    const lastTransit = [...pattern.legs].reverse().find((l) => l.mode !== "foot" && l.line?.id);
    const depShift = firstTransit ? anchoredMinutes(firstTransit, "start", firstBusDelayDep) : firstBusDelayDep;
    const arrShift = lastTransit ? anchoredMinutes(lastTransit, "end", lastBusDelayArr) : lastBusDelayArr;
    // Første buss kan gå før tiden: minutter på holdeplassen per sikkerhetsvalg.
    // depResult gjelder første legg med data — bare bruk den når det ER første
    // transittlegg (ellers er den for en senere buss).
    // Per avgang når ALLE kortene har tallene (overgangsfilene); ellers linjens
    // samletall ved stoppet (duckStats har alle kortene fra start) — per-avgang
    // via DuckDB kommer bare for åpne kort og ville fått «Dra kl.» til å hoppe.
    const boardData = !!firstTransit?.line?.id && MODES_WITH_DELAY_DATA.has(firstTransit.mode);
    const boardStat = boardData && firstTransit!.fromPlace.quay?.id
      ? duckStats?.get(`${firstTransit!.fromPlace.quay.id}|${firstTransit!.line!.id}`) : undefined;
    const depLow: { p02?: number | null; p05?: number | null; early1?: number | null; n: number } | undefined =
      boardData && legTimesLocal && depResult ? depResult
        : boardStat ? { p02: boardStat.p02_dep, p05: boardStat.p05_dep, early1: boardStat.early1_dep, n: boardStat.n }
          : undefined;
    // Fly: «Dra kl.» er flyavgangen (innsjekk nevnes eget) — ingen holdeplass-buffer.
    const boardBuffer: Record<Certainty, number> = firstTransit && firstTransit.mode !== "air"
      ? {
          normal: boardingBufferMin(firstTransit, earlyQuantile(depLow, "normal"), EARLY_LEVEL.normal),
          high: boardingBufferMin(firstTransit, earlyQuantile(depLow, "high"), EARLY_LEVEL.high),
        }
      : { normal: 0, high: 0 };
    const earlyShare = depLow && depLow.n >= 15 ? depLow.early1 ?? null : null;
    const boardLabel = firstTransit
      ? simpleLegName(firstTransit) : undefined;
    const estDeparture = depShift != null
      ? formatTime(addMinutesToIso(pattern.expectedStartTime, depShift))
      : null;
    const estArrival = arrShift != null
      ? formatTime(addMinutesToIso(pattern.expectedEndTime, arrShift))
      : null;

    // Ankomsten som BLANDINGSFORDELING (lib/trip-model, endret 2026-11-11):
    //     P(fremme innen t) = pMake·F_A(t) + (1 − pMake)·F_B(t)
    // F_A = plan A (verste legg, nivå for nivå), F_B = neste avgang hvis du
    // mister byttet (plan B fra Entur, bare i enkel visning). Uten plan B er
    // miss-grenen «for sent» — det gir nøyaktig den gamle regelen der plan A
    // leses av på nivå 0,80/pMake (arrivalQuantileLevel).
    const pMakeAll = transferAnalysis.hasTransfers
      ? (transferAnalysis.unknownCount > 0 || transferAnalysis.overallProb < 0 ? null : transferAnalysis.overallProb)
      : 1;
    const pMakeLo = transferAnalysis.hasTransfers
      ? (pMakeAll == null ? null : Math.min(pMakeAll, transferAnalysis.overallLo))
      : 1;

    // VENTER vi fortsatt på overgangsgapene? Da kan ankomsten ikke regnes ut —
    // og skal heller ikke VISES (et tall som bytter under leseren er verre enn
    // et som ennå ikke er der). `gapMap` er undefined helt til gapene for DETTE
    // forslaget er kjørt.
    const gapsComputed = !transferAnalysis.hasTransfers || !!gapMap;
    const p80Pending = !gapsComputed;

    // Plan A: forsinkelsen på SISTE transittlegg. Rekker du byttene (det er
    // pMake), er tidligere forsinkelser spist av byttemarginen — de avgjør om
    // du rekker byttet, ikke når du er fremme. Før 2026-11-18 var det «verste
    // legg nivå for nivå», som telte en sen buss 6 mot ankomsten selv når du
    // rakk Bybanen: Lyderhornsveien → Øvsttun 19:07 fikk «fire av fem dager»,
    // mens avspillingen (pipeline/replay_trips.py) ga 18 av 18.
    // Per-avgang-tallene (legTimes) har bare P50/P80 — P95 tas fra linjens
    // samletall ved stoppet.
    let qA: QGrid | null = null;
    let lastGrid: QGrid | null = null;
    let hasReal = false;
    let anyTransit = false;
    let anyGrid = false;
    let anyMeasured = false;
    const missing: string[] = [];
    // Legg uten egen historikk, anslått ut fra linjer av samme type og lengde (M1).
    const byType: string[] = [];
    const references: ReferenceReliability[] = [];
    for (let i = 0; i < pattern.legs.length; i++) {
      const leg = pattern.legs[i];
      if (leg.mode === "foot") continue;
      anyTransit = true;
      const ref = referenceFor(leg.line?.id);
      let g: QGrid | null = null;
      if (ref) {
        g = referenceGrid(ref);
        if (!references.includes(ref)) references.push(ref);
      } else if (leg.line?.id && MODES_WITH_DELAY_DATA.has(leg.mode)) {
        const arrRes = legTimes?.get(`arr_${i}`);
        const toQuay = leg.toPlace.quay?.id;
        const stat = toQuay ? duckStats?.get(`${toQuay}|${leg.line.id}`) : undefined;
        if (arrRes?.p80 != null) hasReal = true;
        g = quantileGrid(
          arrRes?.p50 ?? stat?.p50_arr ?? stat?.p50_dep,
          arrRes?.p80 ?? stat?.p80_arr ?? stat?.p80_dep,
          stat?.p95_arr ?? stat?.p95_dep,
        );
      }
      if (ref || g) anyMeasured = true;
      // Ingen historikk for linja (og statistikken er lastet): målt forsinkelse
      // for linjer av samme type og lengde i stedet for rutetiden, som alltid så
      // presis ut (docs/forenkling.md M1, 2026-12-01). Sanntid går fortsatt foran.
      if (!ref && !g && duckStats && !isLive(leg)) {
        g = typeDelayGrid(leg);
        if (g) byType.push(simpleLegName(leg));
      }
      // Fra expected-tiden: sanntid → prognosefeilen, ellers historikken fra rutetid.
      if (!ref) {
        if (isLive(leg)) { hasReal = true; anyMeasured = true; }
        g = anchoredGrid(leg, "end", g);
      }
      if (!g && duckStats) missing.push(simpleLegName(leg));
      if (g) anyGrid = true;
      qA = maxGrid(qA, g);
      lastGrid = g;
    }
    // Siste legg uten noe anslag (bare typer vi ikke har målt, f.eks. fly uten
    // data; flagget i `missing`): regnes etter rutetid.
    qA = lastGrid ?? ZERO_GRID;
    // Ingen egne målinger for noen strekning: tallene er anslått ut fra
    // lignende linjer (byType) eller rutetiden — kortet og svaret sier det.
    const noData = anyTransit && !anyMeasured && !!duckStats;
    // Bare gange: ankomsten er kjent.
    if (!anyTransit) qA = ZERO_GRID;
    for (const t of transferAnalysis.transfers) {
      if (!t.broken && t.probs.default < 0) missing.push(`byttet ${t.fromLine ?? ""} → ${t.toLine ?? ""}`.trim());
    }

    const planAEndMs = new Date(pattern.expectedEndTime).getTime();
    // Plan B arver forsinkelsen på SISTE strekning (som regel samme linje inn
    // til målet) — ikke plan A sin samlede, som domineres av første buss.
    // Også når reserven tar en ANNEN linje inn (buss 81 i stedet for 31 til
    // Fornebu): i byene er plan A sin forsinkelse et bedre anslag enn rutetid
    // (rutetid prøvd og forkastet i brukertest runde 7).
    const bBase = planBInfo ? shiftGrid(lastGrid ?? ZERO_GRID, (planBInfo.arrMs - planAEndMs) / 60000) : null;
    const bGrid = bBase && planBInfo?.pMake != null && planBInfo.pMake < 1 && planBInfo.nextArrMs != null
      ? mixtureGrid({
          pMake: planBInfo.pMake,
          a: bBase,
          b: shiftGrid(lastGrid ?? ZERO_GRID, (planBInfo.nextArrMs - planAEndMs) / 60000),
        })
      : bBase;
    // Ukjent bytte: med plan B regnes verste fall (du mister det). Uten plan B
    // (full visning henter den ikke) vises plan A ujustert, merket med *.
    const p80Unadjusted = gapsComputed && pMakeAll == null && !bGrid && transferAnalysis.hasTransfers;
    const assumedMiss = pMakeAll == null && !!bGrid;
    const mixFor = (pm: number | null) =>
      qA == null ? null
        : pm != null ? { pMake: pm, a: qA, b: bGrid }
          : bGrid ? { pMake: 0, a: qA, b: bGrid }
            : { pMake: 1, a: qA, b: null };
    const mixN = p80Pending ? null : mixFor(pMakeAll);
    const mixH = p80Pending ? null : mixFor(pMakeLo);
    const p80Min = mixN ? mixtureQuantile(mixN, P80_LEVEL) : null;
    const p95Min = mixH ? mixtureQuantile(mixH, 0.95) : null;
    const medianMin = mixN ? mixtureQuantile(mixN, 0.5) : null;
    const p80BeyondPlanA = !p80Pending && qA != null && pMakeAll != null && p80Min == null;
    // P80 havner i miss-grenen (plan B) — kortet sier det i tooltipen.
    const p80ViaPlanB = p80Min != null && qA != null && !!bGrid && p80Min > qA[qA.length - 1] + 1e-6;
    const level = pMakeAll != null ? arrivalQuantileLevel(pMakeAll) : P80_LEVEL;
    const p80 = p80Min != null ? estimateP80(p80Min, hasReal ? p80Min : null) : null;

    // P(fremme innen fristen) — beslutningsregelen i enkel visning.
    const dlMin = deadlineMs != null ? (deadlineMs - planAEndMs) / 60000 : null;
    const pOnTime = dlMin != null && mixN && mixH && !p80Unadjusted
      ? { normal: mixtureCdf(mixN, dlMin), high: mixtureCdf(mixH, dlMin) }
      : null;

    // Poengsummen på kortet: fremme høyst ON_SCHEDULE_SLACK_MIN etter tiden
    // kortet viser (Entur sin ankomst), byttene og reserven regnet med. Ukjent
    // bytte uten reserve gir ingen poengsum — da ville den lovet for mye.
    const pInRute = mixN && !p80Unadjusted ? mixtureCdf(mixN, ON_SCHEDULE_SLACK_MIN) : null;

    // Plan B trengs når byttet kan ryke så ofte at det betyr noe for svaret.
    const pmUsed = certainty === "high" ? pMakeLo : pMakeAll;
    const wantsPlanB = !p80Pending && transferAnalysis.hasTransfers && planBInfo === undefined
      && (pmUsed == null || pmUsed < PLAN_B_BELOW);

    return {
      estDeparture, estArrival, p80, p80Min, p95Min, medianMin, depResult, arrResult: lastArrResult,
      p80BeyondPlanA, p80ViaPlanB, p80Pending, p80Unadjusted, pMakeAll, p80Level: level,
      pOnTime, pInRute, wantsPlanB, assumedMiss, missing, byType, noData, references, boardBuffer, earlyShare, boardLabel,
      boardLive: !!firstTransit && isLive(firstTransit),
    };
  }, [pattern, duckStats, legTimes, transferAnalysis, gapMap, planBInfo, deadlineMs, certainty, legTimesLocal]);

  // «Vis estimert forsinkelse» (enkel visning): tidene på kortet med forsinkelse
  // på valgt nivå. Bare tall kortet alt har: duckStats (alle kort fra start),
  // legTimes (per avgang, bare når overgangsfilene dekker alle kortene — som
  // poengsummen) og ankomstfordelingen over. Sanntid: Enturs tid, ingen
  // historikk oppå (lib/live-model).
  const cardEst = useMemo<CardEstimates | null>(() => {
    if (!estimate) return null;
    const q = ESTIMATE_LEVELS[estimate].q;
    const start = new Map<number, EstTime>();
    const end = new Map<number, EstTime>();
    const noData: string[] = [];
    const byType: string[] = [];
    const live: string[] = [];
    const firstTransitIdx = pattern.legs.findIndex((l) => l.mode !== "foot");
    let lastTransitIdx = -1;
    pattern.legs.forEach((leg, i) => {
      if (leg.mode === "foot") return;
      lastTransitIdx = i;
      const name = simpleLegName(leg);
      if (isLive(leg)) {
        start.set(i, { kind: "live", iso: leg.expectedStartTime });
        end.set(i, { kind: "live", iso: leg.expectedEndTime });
        if (!live.includes(name)) live.push(name);
        return;
      }
      if (!duckStats) {
        start.set(i, { kind: "pending" });
        end.set(i, { kind: "pending" });
        return;
      }
      const ref = referenceFor(leg.line?.id);
      const side = (s: "start" | "end"): EstTime => {
        let hist: number | null = null;
        if (ref) {
          // Bybanen: operatørens tall (ankomst), avgang etter rutetid.
          const g = referenceGrid(ref);
          hist = s === "start" ? 0 : g[Math.min(g.length - 1, Math.round(q * g.length - 0.5))];
        } else if (leg.line?.id && MODES_WITH_DELAY_DATA.has(leg.mode)) {
          const quay = s === "start" ? leg.fromPlace.quay?.id : leg.toPlace.quay?.id;
          const st = quay ? duckStats.get(`${quay}|${leg.line.id}`) : undefined;
          const per = s === "start"
            ? (i === firstTransitIdx ? legTimes?.get("dep") : undefined)
            : legTimes?.get(`arr_${i}`);
          hist = s === "start"
            ? pctAt(per?.p50 ?? st?.p50_dep ?? st?.p50_arr, per?.p80 ?? st?.p80_dep ?? st?.p80_arr, st?.p95_dep ?? st?.p95_arr, estimate)
            : pctAt(per?.p50 ?? st?.p50_arr ?? st?.p50_dep, per?.p80 ?? st?.p80_arr ?? st?.p80_dep, st?.p95_arr ?? st?.p95_dep, estimate);
        }
        // Ingen egne målinger: ankomsten anslås ut fra linjer av samme type og
        // lengde, som i poengsummen (lib/type-delay, M1). Avgangen: rutetid.
        if (hist == null && !ref && s === "end") {
          const g = typeDelayGrid(leg);
          if (g) {
            hist = g[Math.min(g.length - 1, Math.round(q * g.length - 0.5))];
            if (!byType.includes(name)) byType.push(name);
          }
        }
        const shift = anchoredMinutes(leg, s, hist);
        if (shift == null) return { kind: "none" };
        return { kind: "est", iso: addMinutesToIso(s === "start" ? leg.expectedStartTime : leg.expectedEndTime, shift) };
      };
      const a = side("start");
      const b = side("end");
      start.set(i, a);
      end.set(i, b);
      if (a.kind === "none" && (b.kind === "none" || byType.includes(name)) && !noData.includes(name)) noData.push(name);
    });
    // Ankomsten: samme fordeling som poengsummen (byttene og plan B regnet
    // med), lest av på nivået. P95 bruker den forsiktige varianten, som
    // «Fremme innen … 19 av 20 dager».
    // Bare gange: ankomsten er kjent — vises uten merknad.
    let arrival: EstTime = { kind: "pending" };
    let arrivalUnknown = false;
    let arrivalLive = false;
    if (lastTransitIdx >= 0) {
      const lastLeg = pattern.legs[lastTransitIdx];
      const lastLive = isLive(lastLeg);
      arrivalLive = lastLive;
      const m = estimate === "p50" ? estimatedTimes.medianMin
        : estimate === "p80" ? estimatedTimes.p80Min : estimatedTimes.p95Min;
      if (!duckStats || estimatedTimes.p80Pending) {
        arrival = lastLive ? { kind: "live", iso: pattern.expectedEndTime } : { kind: "pending" };
      } else if (m == null || (estimatedTimes.noData && estimatedTimes.byType.length === 0)) {
        arrival = lastLive ? { kind: "live", iso: pattern.expectedEndTime } : { kind: "none" };
        arrivalUnknown = m == null && transferAnalysis.hasTransfers;
      } else {
        const iso = addMinutesToIso(pattern.expectedEndTime, m);
        // Sanntid inn til målet og ingen bytte som kan ryke: Enturs tid.
        arrival = lastLive && (!transferAnalysis.hasTransfers || formatTime(iso) === formatTime(pattern.expectedEndTime))
          ? { kind: "live", iso: pattern.expectedEndTime }
          : { kind: "est", iso };
      }
    }
    return { start, end, arrival, noData, byType, live, arrivalUnknown, arrivalLive };
  }, [estimate, pattern, duckStats, legTimes, estimatedTimes, transferAnalysis.hasTransfers]);

  // Rapporter ankomsten til lista. Forslag uten forsinkelsesdata (p80Min
  // null, ikke pending) teller som «ukjent» — de kan ikke kåres til tryggest,
  // men vises alltid.
  const reportRef = useRef(onP80Report);
  reportRef.current = onP80Report;
  const toMs = (min: number | null) =>
    // Hele minutter, avrundet som stopplista (addMinutesToIso) — ellers viste
    // kortet «fremme innen 00:04» (00:04:36 kuttet) over en stopprad med 00:05.
    min != null ? new Date(pattern.expectedEndTime).getTime() + Math.round(Math.max(0, min)) * 60000 : null;
  const reportArrivalMs = toMs(estimatedTimes.p80Min);
  let lastTransitIdx = pattern.legs.length - 1;
  while (lastTransitIdx >= 0 && pattern.legs[lastTransitIdx].mode === "foot") lastTransitIdx--;
  const reportP95Ms = toMs(estimatedTimes.p95Min);
  const reportMedianMs = toMs(estimatedTimes.medianMin);
  // Merket «Senest trygge»/«Tryggest» i full visning følger «Viktig avtale».
  const safeArrMs = certainty === "high" ? reportP95Ms : reportArrivalMs;
  const safeHow = certainty === "high" ? "19 av 20 dager" : "4 av 5 dager";
  const safePct = certainty === "high" ? "P95" : "P80";
  const pOnTimeKey = estimatedTimes.pOnTime
    ? `${estimatedTimes.pOnTime.normal.toFixed(4)}|${estimatedTimes.pOnTime.high.toFixed(4)}` : "";
  const missingKey = [...estimatedTimes.missing, "#", ...estimatedTimes.byType].join("|");
  const refsKey = estimatedTimes.references.map((r) => r.name).join("|");
  useEffect(() => {
    reportRef.current?.({
      pending: estimatedTimes.p80Pending || !duckStats,
      arrivalMs: reportArrivalMs,
      beyond: estimatedTimes.p80BeyondPlanA,
      p95ArrivalMs: reportP95Ms,
      pMakeAll: estimatedTimes.pMakeAll,
      pOnTime: estimatedTimes.pOnTime,
      pInRute: estimatedTimes.pInRute,
      medianMs: reportMedianMs,
      wantsPlanB: estimatedTimes.wantsPlanB,
      assumedMiss: estimatedTimes.assumedMiss,
      hasPlanB: planBInfo !== undefined,
      missing: estimatedTimes.missing,
      byType: estimatedTimes.byType,
      noData: estimatedTimes.noData,
      references: estimatedTimes.references,
      boardBuffer: estimatedTimes.boardBuffer,
      earlyShare: estimatedTimes.earlyShare,
      boardLabel: estimatedTimes.boardLabel,
      boardLive: estimatedTimes.boardLive,
    });
    // pOnTime/missing/references er nye objekter hver gang — nøklene over er stabile.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [estimatedTimes.p80Pending, estimatedTimes.p80BeyondPlanA, reportArrivalMs, reportP95Ms, reportMedianMs,
      estimatedTimes.pMakeAll, estimatedTimes.pInRute, estimatedTimes.wantsPlanB, estimatedTimes.assumedMiss, pOnTimeKey, missingKey, refsKey, duckStats,
      planBInfo, estimatedTimes.boardBuffer.normal, estimatedTimes.boardBuffer.high, estimatedTimes.earlyShare,
      estimatedTimes.boardLabel, estimatedTimes.boardLive, estimatedTimes.noData]);

  // Forklaringen av tidene («~ estimat», sanntid, ingen målinger) — nederst i
  // det utvidede kortet (Emilie 7.12: skjult på det lukkede kortet).
  const estLegend = cardEst && simple && !isWalkOnlyPattern(pattern) ? (() => {
    const anyPending = cardEst.arrival.kind === "pending"
      || Array.from(cardEst.start.values()).some((e) => e.kind === "pending");
    // Historikk på minst én tid (ankomsten teller bare når siste
    // legg ikke har sanntid — da er den prognosen + feilmarginen).
    const anyEst = (cardEst.arrival.kind === "est" && !cardEst.arrivalLive)
      || Array.from(cardEst.start.values()).concat(Array.from(cardEst.end.values())).some((e) => e.kind === "est");
    const parts: React.ReactNode[] = [];
    if (anyPending) {
      parts.push(<span key="p" className="inline-flex items-center gap-1"><Loader2 className="h-3 w-3 animate-spin" /> Henter forsinkelsen …</span>);
    } else if (anyEst) {
      parts.push(<span key="e">~ {ESTIMATE_LEVELS[estimate!].legend}</span>);
    }
    if (!anyPending && cardEst.arrival.kind === "est" && cardEst.arrivalLive) {
      parts.push(<span key="a">~ ankomst: sanntid med margin for {transferAnalysis.hasTransfers ? "byttet og " : ""}prognosen</span>);
    }
    if (cardEst.live.length > 0) parts.push(<span key="l">Røde tider er sanntid ({cardEst.live.join(", ")})</span>);
    if (!anyPending && cardEst.noData.length > 0) {
      const plain = cardEst.noData.filter((x) => !cardEst.byType.includes(x));
      const typed = cardEst.noData.filter((x) => cardEst.byType.includes(x));
      if (plain.length > 0) parts.push(<span key="n">Ingen målinger for {plain.join(", ")} – rutetid</span>);
      if (typed.length > 0) {
        parts.push(<span key="t">Ingen målinger for {typed.join(", ")} – ankomst anslått ut fra lignende linjer</span>);
      }
    }
    if (!anyPending && cardEst.arrivalUnknown) parts.push(<span key="u">Ankomst: mangler data om byttet</span>);
    if (!anyPending && parts.length === 0) parts.push(<span key="z">Ingen målinger – rutetid</span>);
    return (
      <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground" data-est-legend>
        {parts}
      </div>
    );
  })() : null;

  return (
    <Card className={cn("transition-colors", simple
      ? recommended && "border-2 border-foreground"
      : safest && "border-2 border-foreground")}>
      <div
        className="cursor-pointer p-4 pb-3"
        onClick={onToggleExpanded}
      >
        {simple ? (() => {
          // Enkel visning (2026-12-02, etter Entur sine resultatkort): hvor du
          // går på, linjebrikkene med tider, og ÉN poengsum. Forklaringen ligger
          // bak poengsummen (trykk), detaljene i det utvidede kortet.
          const dot = "inline-flex items-center gap-1.5 before:content-[''] before:size-2 before:rounded-full before:shrink-0";
          const toneCls = (t: "good" | "warn" | "bad") => cn(dot,
            t === "good"
              ? "text-foreground before:bg-emerald-600"
              : t === "warn"
                ? "text-amber-900 dark:text-amber-300 before:bg-amber-500"
                : "text-red-800 dark:text-red-300 before:bg-red-600");
          const missCls = cn(dot, "text-muted-foreground before:border-2 before:border-amber-500");
          const t = (ms: number) => formatTime(new Date(ms).toISOString());
          const firstTransit = pattern.legs.find((l) => l.mode !== "foot");
          const boardFrom = firstTransit ? formatStopName(firstTransit.fromPlace.name ?? "") : null;
          const pMake = estimatedTimes.pMakeAll;
          const tw = transferAnalysis.hasTransfers && transferAnalysis.overallProb >= 0
            ? transferWords(transferAnalysis.overallProb)
            : null;
          const likelyMiss = !!planBInfo && (estimatedTimes.assumedMiss || (pMake != null && pMake < LIKELY_MISS_BELOW));
          const endMs = new Date(pattern.expectedEndTime).getTime();
          // Samme tall uansett søketidspunkt (Emilie 2.12): fristen styrer
          // rekkefølgen og anbefalingen, ikke poengsummen.
          const p = estimatedTimes.pInRute;
          const n = p != null ? scoreTenths(p) : null;
          const tone = n == null ? "good" : n >= 8 ? "good" : n >= 5 ? "warn" : "bad";
          const otherMissing = estimatedTimes.missing.filter((m) => !m.startsWith("byttet"));
          // Alt som før sto som egne merker, samlet i forklaringen bak tallet.
          const tip = (
            <span className="space-y-1.5 block">
              <span className="block">
                Fremme senest {t(endMs + ON_SCHEDULE_SLACK_MIN * 60000)} – høyst {ON_SCHEDULE_SLACK_MIN} min etter tiden på kortet – ca. <strong>{n} av 10</strong> dager.
                {" "}Basert på hvordan de samme avgangene har gått de siste ukene{tw ? ", og byttene er regnet med" : ""}.
              </span>
              {tw && pMake != null && (
                <span className="block">{tw.text}. {transferBasisTitle(transferAnalysis.transfers)}</span>
              )}
              {planBInfo && (
                <span className="block">
                  Mister du byttet, {planBGoes(planBInfo)}{planBInfo.walk ? "" : " (rutetid)"}.
                  {likelyMiss && risky && pMake != null && pMake >= 0.05 && <> Rekker du det, er du fremme {t(endMs)}.</>}
                </span>
              )}
              {estimatedTimes.byType.length > 0 && (
                <span className="block">Anslått ut fra lignende linjer (vi har ingen målinger): {estimatedTimes.byType.join(", ")}.</span>
              )}
              {estimatedTimes.references.map((r) => (
                <span key={r.name} className="block">{referenceSentence(r)}</span>
              ))}
            </span>
          );
          return (
            <div className="space-y-2.5">
              <div className="flex items-baseline justify-between gap-3 text-[13px]">
                <span className="min-w-0 truncate">
                  {boardFrom && <><span className="text-muted-foreground">Fra </span><span className="font-semibold">{boardFrom}</span></>}
                </span>
                <span className="shrink-0 text-muted-foreground">{formatDuration(pattern.duration)}</span>
              </div>
              <TripTimeline pattern={pattern} est={cardEst} />
              <div className="flex items-center justify-between gap-3 border-t border-border/70 pt-2 text-[13px]">
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  {isWalkOnlyPattern(pattern) ? (
                    <span className={toneCls("good")}>Bare gange</span>
                  ) : estimatedTimes.p80Pending || !duckStats ? (
                    <span className="inline-flex items-center gap-1 text-muted-foreground">
                      <Loader2 className="h-3 w-3 animate-spin" /> Regner …
                    </span>
                  ) : estimatedTimes.noData && estimatedTimes.byType.length === 0 ? (
                    <TipBadge className="text-muted-foreground underline decoration-dotted underline-offset-2"
                      tip="Vi har ingen målinger av denne strekningen. Tidene er rutetidene fra Entur.">
                      Vi vet ikke hvor ofte den holder
                    </TipBadge>
                  ) : n != null ? (
                    <TipBadge className={cn(toneCls(tone), "whitespace-nowrap")} tip={tip}>
                      <span><strong className="font-bold">{n} av 10</strong> dager i rute</span>
                    </TipBadge>
                  ) : (
                    <TipBadge className={missCls} tip="Vi mangler data om byttet og vet ikke når neste avgang går, så vi kan ikke si hvor ofte reisen holder.">
                      Mangler data om byttet
                    </TipBadge>
                  )}
                  {n != null && !estimatedTimes.p80Pending && <ThinDataTip transfers={transferAnalysis.transfers} />}
                  {/* Høyst én kort merknad i tillegg til tallet. Knappe bytter
                      får et lite flagg som Enturs «Kort byttetid» (Emilie
                      8.12) — tallene står bak poengsummen og i det åpne kortet. */}
                  {n != null && !estimatedTimes.p80Pending && duckStats && (
                    likelyMiss || (pMake != null && pMake < KNAPT_BYTTE_BELOW) ? (
                      <span className="inline-flex items-center gap-1 whitespace-nowrap font-semibold text-foreground">
                        <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                        Knapt bytte
                      </span>
                    ) : estimatedTimes.pMakeAll == null && transferAnalysis.hasTransfers && gapMap ? (
                      <span className={missCls}>Mangler data om byttet</span>
                    ) : otherMissing.length > 0 ? (
                      <span className={missCls}>Mangler data: {otherMissing.join(", ")}</span>
                    ) : null
                  )}
                </div>
                <span className="inline-flex shrink-0 items-center gap-0.5 text-muted-foreground">
                  {expanded ? "Skjul" : "Detaljer"}
                  {expanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                </span>
              </div>
            </div>
          );
        })() : (
          <>
        {/* --- Collapsed summary row --- */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="flex flex-col items-start">
              <span className="text-lg font-semibold font-mono">
                {formatTime(pattern.expectedStartTime)}
              </span>
              {estimatedTimes.estDeparture && (
                <span className="flex items-center gap-0.5">
                  <span className="text-xs font-mono text-amber-500">~{estimatedTimes.estDeparture}</span>
                  {estimatedTimes.depResult && (
                    <span title={legTimingTooltip(estimatedTimes.depResult)} className="cursor-help">
                      <Info className="w-3 h-3 text-muted-foreground/60" />
                    </span>
                  )}
                </span>
              )}
            </div>
            <ArrowRight className="h-4 w-4 text-muted-foreground" />
            <div className="flex flex-col items-start">
              <span className="text-lg font-semibold font-mono">
                {formatTime(pattern.expectedEndTime)}
              </span>
              {estimatedTimes.estArrival && (
                <span className="flex items-center gap-0.5">
                  <span className="text-xs font-mono text-amber-500">~{estimatedTimes.estArrival}</span>
                  {estimatedTimes.arrResult && (
                    <span title={legTimingTooltip(estimatedTimes.arrResult)} className="cursor-help">
                      <Info className="w-3 h-3 text-muted-foreground/60" />
                    </span>
                  )}
                </span>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2 flex-wrap justify-end">
            {safest && safeArrMs != null && (
              <TapTip content={safestMode === "latest"
                  ? `Seneste avreise som er fremme før fristen ${safeHow}, samme valg som i enkel visning (${safePct} ${formatTime(new Date(safeArrMs).toISOString())}). Overgangsrisiko er regnet med.`
                  : `Tidligst fremme ${safeHow} av forslagene på lista: innen ${formatTime(new Date(safeArrMs).toISOString())}. Overgangsrisiko er regnet med.`}>
              <button type="button" className="cursor-help text-xs font-semibold text-primary underline decoration-dotted underline-offset-2">
                {safestMode === "latest" ? "Senest trygge" : "Tryggest"}, fremme {formatTime(new Date(safeArrMs).toISOString())}
              </button>
              </TapTip>
            )}
            {/* Stil «Lesbar» (10.12): vanlig tekst, ingen pillemerker. */}
            <span className="inline-flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              <Clock className="h-3 w-3" aria-hidden />
              {formatDuration(pattern.duration)}
            </span>
            {/* Sjansen for å rekke byttene, «Bare gange» eller «Direkte» */}
            {isWalkOnlyPattern(pattern) ? (
              <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                <Footprints className="h-3 w-3" aria-hidden />
                Bare gange
              </span>
            ) : transferAnalysis.hasTransfers ? (
              transferAnalysis.overallProb >= 0 ? (
                <span className="inline-flex items-center gap-1 text-xs text-muted-foreground">
                  {transferAnalysis.transfers.length > 1 ? "Byttene" : "Byttet"} {probabilityBadge(transferAnalysis.overallProb)}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground">bytte</span>
              )
            ) : (
              <span className="text-xs text-muted-foreground">Direkte</span>
            )}
            {/* P80 estimate — justert for sannsynligheten for å rekke alle
                overganger. Er den under 80 %, finnes ikke P80 i «alt går
                etter planen»-grenen; da sier merket det i stedet for å vise
                et falskt trygt tall (se arrivalQuantileLevel). */}
            {estimatedTimes.p80Pending ? (
              <TapTip content={"P80 avhenger av sannsynligheten for å rekke overgangene, så den vises først når overgangsanalysen er ferdig."}>
              <button type="button" className="cursor-help text-xs text-muted-foreground">
                P80 beregnes…
              </button>
              </TapTip>
            ) : estimatedTimes.p80BeyondPlanA ? (
              <TapTip content={
                  `Du rekker alle overgangene bare ${Math.round((estimatedTimes.pMakeAll ?? 0) * 100)} % av dagene. ` +
                  `Mer enn 1 av 5 dager ryker altså en overgang, og da bestemmes ankomsten av hvilken avgang du ` +
                  `får i stedet — ikke av forsinkelsen på selve leggene. Åpne overgangsanalysen for plan B/C/D.`
                }>
              <button type="button" className="cursor-help inline-flex items-center gap-1 text-xs text-foreground underline decoration-dotted underline-offset-2">
                <AlertTriangle className="h-3.5 w-3.5 text-amber-600" aria-hidden />
                P80: mister byttet
              </button>
              </TapTip>
            ) : estimatedTimes.p80 ? (
              <TapTip content={
                  estimatedTimes.p80Unadjusted
                    ? `80 % av de historiske turene var innenfor denne forsinkelsen. ` +
                      `Vi mangler historikk for overgangen(e) på denne reisen, så risikoen for å ` +
                      `MISTE en overgang er IKKE regnet inn — den reelle P80-ankomsten kan være senere.`
                    : estimatedTimes.p80ViaPlanB
                      ? `Inkluderer dagene du mister byttet: da tar du ${planBInfo?.label ?? "neste avgang"} ` +
                        `og er fremme ca. ${planBInfo ? formatTime(new Date(planBInfo.arrMs).toISOString()) : "senere"}. ` +
                        `Du rekker alle overganger ${Math.round((estimatedTimes.pMakeAll ?? 0) * 100)} % av dagene.`
                    : estimatedTimes.p80Level != null && estimatedTimes.p80Level > P80_LEVEL + 0.001
                      ? `Dagene du mister et bytte er regnet med: du rekker alle overganger ` +
                        `${Math.round((estimatedTimes.pMakeAll ?? 1) * 100)} % av dagene, og de andre dagene er du fremme senere. ` +
                        `Tallet tilsvarer derfor omtrent ${(estimatedTimes.p80Level * 100).toFixed(0)}. persentil av dagene der alt går etter planen.`
                      : `80 % av de historiske turene var innenfor denne forsinkelsen.`
                }>
              <button type="button" className="cursor-help text-xs text-muted-foreground tabular-nums underline decoration-dotted underline-offset-2">
                P80 {p80Text(estimatedTimes.p80)}
                {estimatedTimes.p80Unadjusted && <span className="ml-0.5">*</span>}
              </button>
              </TapTip>
            ) : null}
            {expanded
              ? <ChevronUp className="h-4 w-4 text-muted-foreground" />
              : <ChevronDown className="h-4 w-4 text-muted-foreground" />
            }
          </div>
        </div>
          </>
        )}
        {/* Compact line summary with mode icons (enkel visning: TripTimeline) */}
        {!simple && <div className="flex flex-wrap gap-1.5 mt-2">
          {pattern.legs.map((leg, i) => (
            <span key={i} className="inline-flex items-center gap-1">
              {/* Linjenummer som på fronten av bussen: fylt merke. Gange i
                  vanlig tekst — den har ikke noe nummer. */}
              {leg.mode === "foot" ? (
                <span className="text-xs text-muted-foreground">{modeLabel(leg.mode)}</span>
              ) : (
                <span className={cn("inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-xs font-bold leading-none", legChip(leg).className)}
                style={legChip(leg).style}>
                  <ModeIcon mode={leg.mode} className="h-3 w-3" />
                  {leg.line?.publicCode ? `${leg.line.publicCode}` : modeLabel(leg.mode)}
                </span>
              )}
              {/* Passasjertellinger (beta) — rendrer ingenting uten data */}
              {leg.mode !== "foot" && <LegCrowdBadge leg={leg} compact />}
            </span>
          ))}
        </div>}
        {/* Full visning: variantene som er slått sammen inn i dette kortet. */}
        {!simple && twin && (
          <div className="flex flex-wrap gap-x-3 gap-y-1 mt-1.5 text-xs">
            <TwinLines twin={twin} />
          </div>
        )}
      </div>

      {expanded && (
        <CardContent className="pt-0 space-y-3">
          {simple && twin && (
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs"><TwinLines twin={twin} /></div>
          )}
          {(() => {
          // Plan B som gren (enkel visning): leggene etter byttet står i venstre
          // kolonne i PlanBBranch, grenen i høyre.
          let branchProps = null as PlanBProps | null;
          const legEls = pattern.legs.map((leg, legIdx) => {
            const lineRef = leg.line?.id ?? "";
            const hasDelayData = MODES_WITH_DELAY_DATA.has(leg.mode) && !!lineRef;

            // Alle quay-stopp i legget, med rutetid fra serviceJourney.passingTimes
            // (delt hjelper — samme logikk brukes av plan-grafene)
            const allStops: StopEntry[] = legStops(leg);

            // Attach transferInfo on the inbound transit leg (= legA of a transit→transit pair).
            const transferIdx = transferAnalysis.transferIdxByLeg.get(legIdx);
            const transferInfo = transferIdx != null
              ? transferAnalysis.transfers[transferIdx] ?? null
              : null;

            // Plan B (B/C/D) når overgangen kan ryke (>5 % sjanse)
            const fbProps: PlanBProps | null = destination && transferInfo &&
              (transferInfo.broken ||
                (transferInfo.probs.default >= 0 && transferInfo.probs.default < 0.95))
              ? {
                  pattern,
                  legAIdx: legIdx,
                  missProb: transferInfo.broken ? 1 : 1 - transferInfo.probs.default,
                  duckStats,
                  destination,
                  selectedModes,
                  walkSpeedKmh,
                  sprintSpeedKmh,
                  transferMarginMin,
                  duckReady,
                  duckQuery,
                  statsWindow,
                }
              : null;
            if (simple && fbProps && planBLeg === legIdx) branchProps = fbProps;

            const transferBlock = transferInfo ? (
                <div className={simple ? "space-y-1 pt-1" : "py-2 px-3 space-y-1"}>
                  <div className="flex items-center gap-2 flex-wrap">
                    {!simple && <ArrowDown className="h-3 w-3 text-muted-foreground" />}
                    <span className="text-xs text-muted-foreground flex items-center gap-1">
                      {simple ? "Bytte" : "Overgang"}:{" "}
                      {/* Valgt en avgang som går før du er der etter rutetiden
                          («rekker den N %» i Bytt avgang, 11.12). */}
                      {!transferInfo.broken && transferInfo.buffer < transferInfo.walkTime
                        ? "går før du er der etter rutetiden – rekker den hvis den er sen"
                        : `${transferInfo.buffer.toFixed(0)} min`}
                      {transferInfo.walkTime > 0 && ` (${transferInfo.walkTime.toFixed(1)} min gange)`}
                      {!simple && transferInfo.fromLine && transferInfo.toLine && (
                        <> · linje {transferInfo.fromLine} &rarr; {transferInfo.toLine}</>
                      )}
                      {!simple && (
                        <InfoTip learnMoreHref="/metode#overgang">
                          Sannsynligheten for å rekke overgangen beregnes empirisk fra historiske
                          dager der begge avgangene faktisk gikk. Ikke en simulering eller
                          gjennomsnittsberegning.
                        </InfoTip>
                      )}
                    </span>
                    {transferInfo.broken ? (
                      <span className="text-xs font-semibold text-destructive">rekker ikke</span>
                    ) : transferInfo.probs.default >= 0 ? (
                      // Tallet ER knappen til overgangsanalysen (Emilie 2.12).
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 text-xs font-semibold underline decoration-dotted underline-offset-2 hover:decoration-solid"
                        title="Åpne overgangsanalysen"
                        aria-label={`Rekker byttet ${Math.round(transferInfo.probs.default * 100)} % av dagene – åpne overgangsanalysen`}
                        onClick={() => setAnalysisOpenIdx(transferIdx ?? null)}
                      >
                        {/* Varseltrekant som «Knapt bytte», ikke trafikklys (stil «Lesbar», 10.12). */}
                        {transferInfo.probs.default < KNAPT_BYTTE_BELOW && (
                          <AlertTriangle aria-hidden className="h-3.5 w-3.5 text-amber-600" />
                        )}
                        {Math.round(transferInfo.probs.default * 100)} %
                        <BarChart3 className="h-3 w-3 text-muted-foreground" />
                      </button>
                    ) : gapMap ? (
                      <span className="text-xs text-muted-foreground">ingen data</span>
                    ) : (
                      <span className="text-xs text-muted-foreground">beregner…</span>
                    )}
                  </div>
                  {(() => {
                    // «Bytt på»: bare når linjene har flere felles stopp.
                    const bIdx = pattern.legs.findIndex((l, j) => j > legIdx && l.mode !== "foot");
                    if (bIdx < 0) return null;
                    const opts = transferStopOptions(leg, pattern.legs[bIdx]);
                    const cur = opts.find((o) => o.current);
                    if (opts.length < 2 || !cur) return null;
                    return (
                      <label className={cn(!simple && "ml-5", "text-xs text-muted-foreground flex flex-wrap items-center gap-x-1.5")}>
                        Bytt på
                        <select
                          className="min-w-0 bg-transparent text-foreground underline decoration-dotted underline-offset-2 cursor-pointer max-w-full sm:max-w-[16rem]"
                          value={cur.stopPlaceId}
                          onChange={(e) => {
                            const o = opts.find((x) => x.stopPlaceId === e.target.value);
                            if (o) onPatternChange(rerouteTransfer(pattern, legIdx, bIdx, o));
                          }}
                        >
                          {opts.map((o) => (
                            <option key={o.stopPlaceId} value={o.stopPlaceId}>
                              {formatStopName(o.name)} – {Math.round(o.marginMin)} min
                            </option>
                          ))}
                        </select>
                      </label>
                    );
                  })()}
                  {transferInfo.broken && (
                    <div className={cn(!simple && "ml-5", "text-xs text-red-600 dark:text-red-400 flex items-center gap-1.5 font-medium")}>
                      <AlertTriangle className="h-3.5 w-3.5" />
                      Rekker ikke neste buss — gapet ({transferInfo.buffer.toFixed(0)} min) er
                      mindre enn gangtiden ({transferInfo.walkTime.toFixed(1)} min). Bytt til en
                      senere avgang på neste legg, eller en tidligere på dette.
                    </div>
                  )}
                  {/* Datagrunnlaget for DIN avgang vises alltid, ikke bare i dialogen */}
                  {!transferInfo.broken && transferInfo.probs.default >= 0 &&
                    (!simple || transferInfo.actual.days === 0) && (
                    <div className={cn(
                      !simple && "ml-5", "text-[10px]",
                      transferInfo.actual.days === 0 || transferInfo.actual.days < SPECIFIC_MIN_DAYS
                        ? "text-amber-600 dark:text-amber-400"
                        : "text-muted-foreground/70",
                    )}>
                      {(transferInfo.actual.days === 0 ||
                        transferInfo.actual.days < SPECIFIC_MIN_DAYS) && (
                        <AlertTriangle className="h-3 w-3 inline mr-1" />
                      )}
                      {transferInfo.actual.days > 0
                        ? `${transferInfo.actual.days} ${transferInfo.actual.days === 1 ? "dag" : "dager"} med dine egne avganger`
                        : "mangler historikk"}
                      {!simple && transferInfo.pool.days > 0 && (
                        <> · {transferInfo.pool.days} sammenlignbare</>
                      )}
                    </div>
                  )}
                  {/* Plan-tre (B/C/D) når overgangen kan ryke (>5 % sjanse) */}
                  {fbProps && (
                      <TransferFallbacks
                        {...fbProps}
                        simple={simple}
                        branchOpen={planBLeg === legIdx}
                        onToggleBranch={() => setPlanBLeg(planBLeg === legIdx ? null : legIdx)}
                      />
                    )}
                </div>
            ) : null;

            // Enkel visning: loddrett tidslinje som hos Entur (Emilie 2.12).
            if (simple) {
              const isLastLeg = legIdx === pattern.legs.length - 1;
              const goalMin = certainty === "high" ? estimatedTimes.p95Min : estimatedTimes.p80Min;
              const goalNote = goalMin != null ? (
                <div className="text-xs text-muted-foreground">
                  Fremme innen{" "}
                  <span className="font-mono tabular-nums text-foreground">
                    {formatTime(addMinutesToIso(pattern.expectedEndTime, Math.max(0, goalMin)))}
                  </span>{" "}
                  på {certainty === "high" ? "19 av 20" : "4 av 5"} dager
                </div>
              ) : null;
              const platform = (st?: StopEntry) =>
                // Mellomrom foran: uten det ble «busstasjonPerrong» ett ord som
                // ikke kunne brytes og rant inn i plan B-grenen på mobil.
                st?.platform ? <>{" "}<span className="ml-0.5 whitespace-nowrap text-xs font-normal text-muted-foreground">Perrong {st.platform}</span></> : null;

              if (leg.mode === "foot") {
                const distM = Math.round(leg.distance || 0);
                const hasWalkGeom = !!leg.pointsOnLink && distM > 0;
                const walkOpen = walkMapLeg === legIdx;
                return (
                  <div key={legIdx}>
                    {legIdx === 0 && (
                      <TLRow
                        time={<EstLegTime est={cardEst?.start.get(legIdx)} expected={leg.expectedStartTime} aimed={leg.aimedStartTime} strong />}
                        below="dotted"
                        dot="stop"
                      >
                        <div className="text-sm font-semibold">{formatStopName(leg.fromPlace.name ?? "")}</div>
                      </TLRow>
                    )}
                    <TLRow above="dotted" below="dotted">
                      <div className="flex flex-wrap items-center gap-x-3 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1">
                          <Footprints className="h-3.5 w-3.5" />
                          Gå {Math.max(1, Math.round((leg.duration ?? 0) / 60))} min{distM > 0 && ` (${distM} m)`}
                        </span>
                        {hasWalkGeom && (
                          <button
                            type="button"
                            className="inline-flex items-center gap-0.5 underline decoration-dotted underline-offset-2 hover:text-foreground"
                            onClick={() => setWalkMapLeg(walkOpen ? null : legIdx)}
                          >
                            <MapIcon className="h-3 w-3" />
                            {walkOpen ? "Skjul kart" : "Vis kart"}
                          </button>
                        )}
                      </div>
                      {hasWalkGeom && (
                        <TripMapPanel
                          walk
                          open={walkOpen}
                          onOpenChange={(o) => setWalkMapLeg(o ? legIdx : null)}
                          pattern={{ ...pattern, legs: [leg] }}
                          inlineClassName="mt-2"
                        />
                      )}
                    </TLRow>
                    {isLastLeg && (
                      <TLRow
                        time={<EstLegTime est={cardEst?.arrival} expected={pattern.expectedEndTime} aimed={pattern.aimedEndTime} strong />}
                        above="dotted"
                        dot="flag"
                      >
                        <div className="text-sm font-semibold">{formatStopName(leg.toPlace.name ?? "")}</div>
                        {goalNote}
                      </TLRow>
                    )}
                  </div>
                );
              }

              const journeyOpen = journeyOpenLeg === legIdx;
              const stopsOpen = stopsExpandedLegs.has(legIdx);
              const inner = allStops.slice(1, -1);
              const legMin = Math.max(1, Math.round((leg.duration ?? 0) / 60));
              const toggleStops = () =>
                setStopsExpandedLegs((prev) => {
                  const next = new Set(prev);
                  if (next.has(legIdx)) next.delete(legIdx);
                  else next.add(legIdx);
                  return next;
                });
              return (
                <div key={legIdx}>
                  <TLRow
                    time={<EstLegTime est={cardEst?.start.get(legIdx)} expected={leg.expectedStartTime} aimed={leg.aimedStartTime} strong />}
                    above={legIdx === 0 ? null : "dotted"}
                    below="solid"
                    dot="stop"
                  >
                    <div className="text-sm font-semibold">
                      {formatStopName(leg.fromPlace.name ?? "")}
                      {platform(allStops[0])}
                    </div>
                  </TLRow>
                  <TLRow above="solid" below="solid">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        className={cn("inline-flex h-[24px] shrink-0 items-center gap-1 rounded-md px-1.5 text-[13px] font-bold leading-none disabled:cursor-default", legChip(leg).className)}
                style={legChip(leg).style}
                        disabled={!leg.serviceJourney?.id}
                        aria-expanded={journeyOpen}
                        title="Vis hele avgangen (alle stopp) med forsinkelsestall"
                        onClick={() => setJourneyOpenLeg(journeyOpen ? null : legIdx)}
                      >
                        <ModeIcon mode={leg.mode} className="h-3.5 w-3.5" />
                        {leg.line?.publicCode || modeLabel(leg.mode)}
                      </button>
                      <span className="min-w-0 truncate text-[13px]">{leg.line?.name}</span>
                      <LegCrowdBadge leg={leg} />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      {inner.length > 0 ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 hover:text-foreground"
                          aria-expanded={stopsOpen}
                          onClick={toggleStops}
                        >
                          {stopsOpen ? <ChevronUp className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                          {inner.length} stopp · {legMin} min
                        </button>
                      ) : (
                        <span>{legMin} min</span>
                      )}
                      {leg.fromPlace.quay?.id && leg.line?.id && (
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 hover:text-foreground"
                          aria-expanded={altOpenLeg === legIdx}
                          onClick={() => setAltOpenLeg(altOpenLeg === legIdx ? null : legIdx)}
                        >
                          <ArrowDownUp className="h-3 w-3" />
                          Bytt avgang
                        </button>
                      )}
                      {!hasDelayData && <span>mangler data</span>}
                    </div>
                    {leg.serviceJourney?.id && leg.line?.id && (
                      <ServiceJourneyDetail
                        sjId={leg.serviceJourney.id}
                        dateIso={leg.expectedStartTime}
                        lineRef={leg.line.id}
                        highlightFromQuay={leg.fromPlace.quay?.id ?? null}
                        highlightToQuay={leg.toPlace.quay?.id ?? null}
                        open={journeyOpen}
                        active={expanded}
                        showPct={showPct}
                        duckReady={duckReady}
                        duckQuery={duckQuery}
                        statsWindow={statsWindow}
                      />
                    )}
                    {altOpenLeg === legIdx && (
                      <LegAlternatives
                        pattern={pattern}
                        legIdx={legIdx}
                        duckStats={duckStats}
                        onSelect={(newStartIso, sjId, expectedIso) => {
                          onPatternChange(shiftPatternLeg(pattern, legIdx, newStartIso, sjId, expectedIso));
                          setAltOpenLeg(null);
                        }}
                        statsWindow={statsWindow}
                        duckReady={duckReady}
                        duckQuery={duckQuery}
                        walkSpeedKmh={walkSpeedKmh}
                        sprintSpeedKmh={sprintSpeedKmh}
                      />
                    )}
                  </TLRow>
                  {stopsOpen &&
                    inner.map((st, k) => (
                      <TLRow
                        key={st.id + k}
                        time={st.aimedTime ? (
                          <span className="font-mono text-[11px] tabular-nums text-muted-foreground">{formatTime(st.aimedTime)}</span>
                        ) : null}
                        above="solid"
                        below="solid"
                        dot="small"
                        compact
                      >
                        <div className="text-xs text-muted-foreground">{formatStopName(st.name)}</div>
                      </TLRow>
                    ))}
                  <TLRow
                    time={<EstLegTime est={isLastLeg ? cardEst?.arrival : cardEst?.end.get(legIdx)} expected={leg.expectedEndTime} aimed={leg.aimedEndTime} strong={isLastLeg} />}
                    above="solid"
                    below={isLastLeg ? null : "dotted"}
                    dot={isLastLeg ? "flag" : "stop"}
                  >
                    <div className="text-sm font-semibold">
                      {formatStopName(leg.toPlace.name ?? "")}
                      {platform(allStops[allStops.length - 1])}
                    </div>
                    {isLastLeg && goalNote}
                    {transferBlock}
                  </TLRow>
                </div>
              );
            }

            // Walking leg — compact display + egen «Vis veibeskrivelse» (mini-
            // kart zoomet på gangstrekket). Knappen vises bare når vi har
            // geometri for gangen.
            if (leg.mode === "foot") {
              const distM = Math.round(leg.distance || 0);
              const hasWalkGeom = !!leg.pointsOnLink && distM > 0;
              const walkOpen = walkMapLeg === legIdx;
              return (
                <div key={legIdx}>
                  <div className="flex items-center gap-2 py-1.5 px-3 text-xs text-muted-foreground">
                    <Footprints className="h-3 w-3 flex-shrink-0" />
                    <span>
                      Gå {distM > 0 ? `${distM}m` : ""} til {leg.toPlace.name}
                      {leg.duration > 0 && ` (${Math.round(leg.duration / 60)} min)`}
                    </span>
                    {hasWalkGeom && (
                      <button
                        className="ml-auto flex items-center gap-0.5 text-[10px] text-primary hover:underline flex-shrink-0"
                        onClick={() => setWalkMapLeg(walkOpen ? null : legIdx)}
                      >
                        <MapIcon className="h-2.5 w-2.5" />
                        {walkOpen ? "Skjul veibeskrivelse" : "Vis veibeskrivelse"}
                      </button>
                    )}
                  </div>
                  {hasWalkGeom && (
                    <TripMapPanel
                      walk
                      open={walkOpen}
                      onOpenChange={(o) => setWalkMapLeg(o ? legIdx : null)}
                      pattern={{ ...pattern, legs: [leg] }}
                      inlineClassName="px-3"
                    />
                  )}
                </div>
              );
            }

            return (
              <div key={legIdx}>
                <div className="border rounded-lg p-3 bg-muted/20">
                  {/* Leg header — flex-wrap: på mobil får ikke linjenavn, belegg-merke,
                      klokkeslett og «Bytt avgang» plass på én rad */}
                  <div className="flex flex-wrap items-center justify-between gap-y-1 mb-2">
                    {(() => {
                      const canOpenJourney = !!leg.serviceJourney?.id;
                      const journeyOpen = journeyOpenLeg === legIdx;
                      const header = (
                        <>
                          <ModeIcon mode={leg.mode} className="h-4 w-4 text-primary" />
                          {leg.line?.publicCode ? (
                            <Badge className="text-xs font-mono">{leg.line.publicCode}</Badge>
                          ) : (
                            <Badge variant="secondary" className="text-xs">{modeLabel(leg.mode)}</Badge>
                          )}
                          {leg.line?.name && (
                            <span className="text-xs text-muted-foreground truncate max-w-48">{leg.line.name}</span>
                          )}
                          <LegCrowdBadge leg={leg} />
                          {canOpenJourney && (
                            journeyOpen
                              ? <ChevronUp className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                              : <ChevronDown className="h-3 w-3 text-muted-foreground flex-shrink-0" />
                          )}
                          {!hasDelayData && (
                            <span className="text-[9px] text-muted-foreground/60 italic">
                              mangler data{leg.line?.publicCode ? ` for linje ${leg.line.publicCode}` : ""}
                            </span>
                          )}
                        </>
                      );
                      return canOpenJourney ? (
                        <button
                          type="button"
                          className="flex items-center gap-2 hover:opacity-80 transition-opacity text-left"
                          title="Vis hele avgangen (alle stopp) med forsinkelsestall"
                          onClick={() => setJourneyOpenLeg(journeyOpen ? null : legIdx)}
                        >
                          {header}
                        </button>
                      ) : (
                        <div className="flex items-center gap-2">{header}</div>
                      );
                    })()}
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono text-muted-foreground">
                        {formatTime(leg.expectedStartTime)} - {formatTime(leg.expectedEndTime)}
                      </span>
                      {leg.fromPlace.quay?.id && leg.line?.id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          className="h-6 px-2 text-[10px] text-muted-foreground"
                          onClick={() => setAltOpenLeg(altOpenLeg === legIdx ? null : legIdx)}
                        >
                          <ArrowDownUp className="h-3 w-3 mr-1" />
                          Bytt avgang
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* Hele avgangen (alle stopp) — prefetches i bakgrunnen når
                      kortet er utvidet, vises når linjenr. klikkes. */}
                  {leg.serviceJourney?.id && leg.line?.id && (
                    <ServiceJourneyDetail
                      sjId={leg.serviceJourney.id}
                      dateIso={leg.expectedStartTime}
                      lineRef={leg.line.id}
                      highlightFromQuay={leg.fromPlace.quay?.id ?? null}
                      highlightToQuay={leg.toPlace.quay?.id ?? null}
                      open={journeyOpenLeg === legIdx}
                      active={expanded}
                      showPct={showPct}
                      duckReady={duckReady}
                      duckQuery={duckQuery}
                      statsWindow={statsWindow}
                    />
                  )}

                  {/* Enkel visning: én farget kolonne uten overskrift — si hva den er
                      (brukertest 2026-11-25: «hva er de røde tidene?»). */}
                  {simple && lineRef && allStops.some((st) => duckStats?.has(`${st.id}|${lineRef}`)) && (
                    <p className="text-[10px] text-muted-foreground pl-4">
                      Grå: rutetid ·{" "}
                      {certainty === "high"
                        ? <span className="text-violet-500">lilla: senest 19 av 20 dager</span>
                        : <span className="text-red-500">rød: senest 4 av 5 dager</span>}
                    </p>
                  )}
                  {/* Stops along leg — lange legg kollapses til første + siste stopp */}
                  {(() => {
                    const renderStopRow = (stop: StopEntry, stopIdx: number) => {
                      const statKey = `${stop.id}|${lineRef}`;
                      const duckStop = duckStats?.get(statKey);
                      const isFirst = stopIdx === 0;
                      const isLast = stopIdx === allStops.length - 1;

                      // Per-stop timing (only if we have aimed time).
                      // Last stop has no departure — use arrival delay there.
                      const p50Raw = isLast
                        ? (duckStop?.p50_arr ?? null)
                        : (duckStop?.p50_dep ?? null);
                      const p80Raw = isLast
                        ? (duckStop?.p80_arr ?? null)
                        : (duckStop?.p80_dep ?? null);
                      const p95Raw = isLast
                        ? (duckStop?.p95_arr ?? null)
                        : (duckStop?.p95_dep ?? null);
                      const p50Time = showPct.p50 && stop.aimedTime && p50Raw != null
                        ? formatTime(addMinutesToIso(stop.aimedTime, p50Raw))
                        : null;
                      // Siste avstigning: samme forsinkelse som kortets «Fremme innen» (hele reisen, med
                      // bytter og denne avgangens egen historikk) — ikke linjas
                      // samlede tall for stoppet, som kunne gi 09:05 under en
                      // overskrift som sier 09:06 (Bergen → Voss, brukertest runde 4).
                      const atGoal = isLast && legIdx === lastTransitIdx;
                      const goalTime = (min: number | null | undefined) =>
                        min != null ? formatTime(addMinutesToIso(leg.expectedEndTime, Math.max(0, min))) : null;
                      const p80Time = !showPct.p80 ? null
                        : atGoal && estimatedTimes.p80Min != null ? goalTime(estimatedTimes.p80Min)
                          : stop.aimedTime && p80Raw != null ? formatTime(addMinutesToIso(stop.aimedTime, p80Raw)) : null;
                      const p95Time = !showPct.p95 ? null
                        : atGoal && estimatedTimes.p95Min != null ? goalTime(estimatedTimes.p95Min)
                          : stop.aimedTime && p95Raw != null ? formatTime(addMinutesToIso(stop.aimedTime, p95Raw)) : null;

                      return (
                        <div key={stop.id + stopIdx} className="flex items-center gap-1.5 text-xs">
                          <div className={cn(
                            "w-2 h-2 rounded-full flex-shrink-0",
                            isFirst || isLast ? "bg-primary" : "bg-muted-foreground/40"
                          )} />
                          <span className={cn(
                            "flex-1",
                            (isFirst || isLast) ? "font-medium" : "text-muted-foreground"
                          )}>
                            {stop.name}
                          </span>
                          {/* Perrong/plattform — vises på på-/avstigning (og alle stopp med kjent perrong) */}
                          {stop.platform && (
                            <span
                              className="text-[10px] flex-shrink-0 text-muted-foreground whitespace-nowrap"
                              title="Perrong"
                            >
                              Perrong {stop.platform}
                            </span>
                          )}
                          {/* Timetable time */}
                          {stop.aimedTime && (
                            <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                              {formatTime(stop.aimedTime)}
                            </span>
                          )}
                          {/* P50 estimated (orange) */}
                          {p50Time && (
                            <span className="font-mono text-[10px] text-amber-500 tabular-nums">
                              ~{p50Time}
                            </span>
                          )}
                          {/* P80 (red) */}
                          {p80Time && (
                            <span className="font-mono text-[10px] text-red-500/70 tabular-nums">
                              {p80Time}
                            </span>
                          )}
                          {/* P95 (violet) — vises når P95-avkryssingen er på */}
                          {p95Time && (
                            <span className="font-mono text-[10px] text-violet-500/80 tabular-nums">
                              {p95Time}
                            </span>
                          )}
                        </div>
                      );
                    };

                    const collapsed =
                      allStops.length > STOP_COLLAPSE_THRESHOLD &&
                      !stopsExpandedLegs.has(legIdx);

                    return (
                      <div className="space-y-1 ml-2">
                        {collapsed ? (
                          <>
                            {renderStopRow(allStops[0], 0)}
                            <button
                              className="flex items-center gap-1 text-[11px] text-primary hover:underline py-0.5 ml-3.5"
                              onClick={() =>
                                setStopsExpandedLegs((prev) => new Set(prev).add(legIdx))
                              }
                            >
                              <ChevronDown className="h-3 w-3" />
                              Vis {allStops.length - 2} mellomliggende stopp
                            </button>
                            {renderStopRow(allStops[allStops.length - 1], allStops.length - 1)}
                          </>
                        ) : (
                          <>
                            {allStops.map(renderStopRow)}
                            {allStops.length > STOP_COLLAPSE_THRESHOLD && (
                              <button
                                className="flex items-center gap-1 text-[11px] text-primary hover:underline py-0.5 ml-3.5"
                                onClick={() =>
                                  setStopsExpandedLegs((prev) => {
                                    const s = new Set(prev);
                                    s.delete(legIdx);
                                    return s;
                                  })
                                }
                              >
                                <ChevronUp className="h-3 w-3" />
                                Skjul mellomliggende stopp
                              </button>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })()}

                  {/* Andre avganger for dette legget */}
                  {altOpenLeg === legIdx && (
                    <LegAlternatives
                      pattern={pattern}
                      legIdx={legIdx}
                      duckStats={duckStats}
                      onSelect={(newStartIso, sjId, expectedIso) => {
                        onPatternChange(shiftPatternLeg(pattern, legIdx, newStartIso, sjId, expectedIso));
                        setAltOpenLeg(null);
                      }}
                      statsWindow={statsWindow}
                      duckReady={duckReady}
                      duckQuery={duckQuery}
                      walkSpeedKmh={walkSpeedKmh}
                      sprintSpeedKmh={sprintSpeedKmh}
                    />
                  )}
                </div>

                {transferBlock}
              </div>
            );
          });
          if (!branchProps || planBLeg == null) return legEls;
          return (
            <>
              {legEls.slice(0, planBLeg + 1)}
              <PlanBBranch {...branchProps}>{legEls.slice(planBLeg + 1)}</PlanBBranch>
            </>
          );
          })()}

          {estLegend}

          {/* Rutekart — nederst i reiseforslaget. Lat: Leaflet/kartflisene
              lastes først når brukeren klikker «Vis kart». */}
          <div className="pt-1">
            <div className="flex flex-wrap gap-2">
              <Button
                variant={showMap ? "secondary" : "outline"}
                size="sm"
                className="h-7 px-2 text-[11px]"
                onClick={() => setShowMap((v) => !v)}
              >
                <MapIcon className="h-3 w-3 mr-1" />
                {showMap ? "Skjul kart" : "Vis kart"}
              </Button>
              <ShareTripButton
                pattern={pattern}
                p80ArrivalMs={reportArrivalMs}
                pMakeAll={transferAnalysis.hasTransfers && transferAnalysis.overallProb >= 0 ? transferAnalysis.overallProb : null}
              />
            </div>
            <TripMapPanel open={showMap} onOpenChange={setShowMap} pattern={pattern} stats={duckStats} />
          </div>

          {/* Overgangsanalyse-dialog for valgt overgang */}
          {analysisOpenIdx != null && transferAnalysis.transfers[analysisOpenIdx] && (
            <TransferAnalysisDialog
              info={transferAnalysis.transfers[analysisOpenIdx]}
              transferMarginMin={transferMarginMin}
              sprintSpeedKmh={sprintSpeedKmh}
              isPending={!gapMap}
              onClose={() => setAnalysisOpenIdx(null)}
            />
          )}
        </CardContent>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// URL-persistering av søket (ref+navn holder — trenger ikke hele geocoder-
// resultatet igjen). "coords:lat,lng" som stopRef (adressesøk) beholder
// lat/lng gjennom prefikset; ekte stopp trenger dem aldri (locationRef()
// prioriterer alltid stopPlaceRef først).
// ---------------------------------------------------------------------------

function encodeStopForUrl(s: StopSearchResult): string {
  return `${s.stopRef}|${s.stopName}`;
}

/** Eksempelsøk for nye brukere (ID-er verifisert mot Entur-geokoderen 2026-11-25). */
const exampleStop = (stopRef: string, stopName: string): StopSearchResult =>
  ({ stopRef, stopPlaceRef: stopRef, stopName, label: stopName, layer: "venue", lat: null, lng: null });
const EXAMPLE_TRIPS: [StopSearchResult, StopSearchResult][] = [
  [exampleStop("NSR:StopPlace:58381", "Majorstuen"), exampleStop("NSR:StopPlace:58211", "Oslo lufthavn")],
  [exampleStop("NSR:StopPlace:62356", "Bergen busstasjon"), exampleStop("NSR:StopPlace:59849", "Lagunen terminal")],
  [exampleStop("NSR:StopPlace:59977", "Trondheim S"), exampleStop("NSR:StopPlace:44085", "Gløshaugen")],
  [exampleStop("NSR:StopPlace:61291", "Stavanger stasjon"), exampleStop("NSR:StopPlace:702", "Sandnes sentrum stasjon")],
];

function decodeStopFromUrl(raw: string | null): StopSearchResult | null {
  if (!raw) return null;
  const sep = raw.indexOf("|");
  if (sep < 0) return null;
  const ref = raw.slice(0, sep);
  const name = raw.slice(sep + 1);
  if (!ref || !name) return null;
  if (ref.startsWith("coords:")) {
    const [lat, lng] = ref.slice(7).split(",").map(Number);
    if (Number.isNaN(lat) || Number.isNaN(lng)) return null;
    return { stopRef: ref, stopPlaceRef: null, stopName: name, label: name, layer: "address", lat, lng };
  }
  return { stopRef: ref, stopPlaceRef: ref, stopName: name, label: name, layer: "venue", lat: null, lng: null };
}

// ---------------------------------------------------------------------------
// Page
// ---------------------------------------------------------------------------

export default function TripPlanner() {
  const [location, navigate] = useLocation();
  const urlSearch = useSearch();
  const restoredFromUrl = useRef(false);

  const [fromStop, setFromStop] = useState<StopSearchResult | null>(null);
  const [toStop, setToStop] = useState<StopSearchResult | null>(null);
  const [fromQuery, setFromQuery] = useState("");
  const [toQuery, setToQuery] = useState("");
  // Siste reiser — leses én gang; oppdateres når et nytt søk lykkes
  const [recentTrips, setRecentTrips] = useState<RecentTrip[]>(() => getRecentTrips());
  const [tripPatterns, setTripPatterns] = useState<TripPattern[]>([]);
  const [showFilters, setShowFilters] = useState(false);
  const [showWhen, setShowWhen] = useState(false);
  const [editSearch, setEditSearch] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  // Entur-paginering: cursors for "tidligere avganger" / "senere avganger".
  const [pageCursors, setPageCursors] = useState<{ prev: string | null; next: string | null }>({
    prev: null,
    next: null,
  });
  // Hvilke reiseforslag som er utvidet (nøkkel = patternKey). Ligger her (ikke i
  // TripCard) slik at tilstanden overlever bytte av avgang på et legg.
  const [expandedKeys, setExpandedKeys] = useState<Set<string>>(new Set());
  // P80-ankomst per forslag (rapportert av TripCard) → «Tryggest» + sortering
  const [p80Reports, setP80Reports] = useState<Map<string, P80Report>>(new Map());
  const [sortMode, setSortMode] = useState<"departure" | "safe">("departure");
  // Enkel visning (standard): ett svar øverst, tre forslag, vanlige ord.
  // «Vis alle tall» gir den fulle visningen tilbake — huskes per nettleser.
  const [simple, setSimpleState] = useState<boolean>(() => readSimplePref());
  const setSimple = (on: boolean) => { setSimpleState(on); writeSimplePref(on); };
  const [certainty, setCertainty] = useState<Certainty>("normal");
  const [byttetid, setByttetidState] = useState(readByttetidPref);
  const setByttetid = (v: number) => { setByttetidState(v); writeByttetidPref(v); };
  // Piltastene «slipper» glideren for hvert trykk: vent litt, så fem trykk
  // gir ett nytt søk og ikke fem.
  const byttetidTimer = useRef<number | undefined>(undefined);
  /** Knappe bytter = 0 min: ekstra-søket med 0 min, vist «med flaks». */
  const risky = byttetid === 0;
  // «Vis estimert forsinkelse» på kortene (enkel visning) — huskes per nettleser.
  const [estimatePref, setEstimatePrefState] = useState(readEstimatePref);
  const setEstimatePref = (on: boolean, level: EstimateLevel) => {
    setEstimatePrefState({ on, level });
    writePref(ESTIMATE_KEY, on ? "1" : "0");
    writePref(ESTIMATE_LEVEL_KEY, level);
  };
  const [showAllSimple, setShowAllSimple] = useState(false);
  const [showMethod, setShowMethod] = useState(false);
  // «Når må jeg gå?»: ved ankomst-søk (arriveBy) er fristen søketidspunktet.
  const [arrivalDeadline, setArrivalDeadline] = useState<number | null>(null);
  // Tryggest = tidligst P80-ankomst, men først når ALLE forslagene på lista er
  // ferdig beregnet — ellers kunne merket hoppe fra kort til kort mens
  // statistikken strømmer inn. Krever minst to sammenlignbare forslag.
  //
  // Ved ankomst-søk snus spørsmålet til «når må jeg gå?»: blant forslagene
  // som er framme innen fristen 4 av 5 dager, velges det som går SENEST.
  // «Mister du byttet»-reserve per reiseforslag (begge visninger). Planlagt
  // ankomst med NESTE avgang fra byttestedet — se plan B-effekten lenger ned.
  // undefined = ikke hentet ennå, null = fant ingen.
  const [planB, setPlanB] = useState<Map<string, PlanBInfo | null>>(new Map());

  // Varianter av samme reise: ett kort per gruppe (se variantGroupKey).
  const { mergedAway, twinInfo } = useMemo(() => {
    const groups = new Map<string, number[]>();
    tripPatterns.forEach((p, i) => {
      if (transferTargetLegs(p).length === 0) return;
      const k = variantGroupKey(p);
      groups.set(k, [...(groups.get(k) ?? []), i]);
    });
    const mergedAway = new Set<string>();
    const twinInfo = new Map<string, TwinInfo>();
    const arr = (i: number) => new Date(tripPatterns[i].expectedEndTime).getTime();
    const pMakeOf = (i: number) => {
      const r = p80Reports.get(patternKey(tripPatterns[i]));
      return r && !r.pending && !r.assumedMiss ? r.pMakeAll ?? null : null;
    };
    for (const idxs of Array.from(groups.values())) {
      if (idxs.length < 2) continue;
      // Mest byttetid; men et knappere bytte som holder nesten alltid og er
      // fremme før, vinner (da er det tryggere bare reserven).
      let best = idxs.reduce((a, b) => (minMarginOf(tripPatterns[b]) > minMarginOf(tripPatterns[a]) ? b : a));
      for (const i of idxs) {
        const pm = pMakeOf(i);
        if (pm != null && pm >= TWIN_TIGHT_OK && arr(i) < arr(best) - 60_000) best = i;
      }
      const bp = tripPatterns[best];
      const others: TwinOther[] = [];
      for (const i of idxs) {
        if (i === best) continue;
        mergedAway.add(patternKey(tripPatterns[i]));
        const q = tripPatterns[i];
        const board = q.legs.filter((l) => l.mode !== "foot")[1];
        // Senere fremme og knappere bytte enn kortet: aldri et bedre valg.
        if (arr(i) > arr(best) + 60_000) continue;
        others.push({
          stop: transferStops(q), minMargin: minMarginOf(q), arrMs: arr(i),
          boardMs: board ? new Date(board.expectedStartTime).getTime() : arr(i),
          boardName: board ? simpleLegName(board) : "",
          pMake: pMakeOf(i),
        });
      }
      if (others.length > 0) twinInfo.set(patternKey(bp), { stop: transferStops(bp), minMargin: minMarginOf(bp), arrMs: arr(best), others });
    }
    return { mergedAway, twinInfo };
  }, [tripPatterns, p80Reports]);

  const displayOrder = useMemo(() => {
    const idx = tripPatterns.map((_, i) => i);
    if (sortMode !== "safe") return idx;
    const key = (i: number) => {
      const r = p80Reports.get(patternKey(tripPatterns[i]));
      const m = r && !r.pending ? (certainty === "high" ? r.p95ArrivalMs ?? null : r.arrivalMs) : null;
      return m ?? Number.POSITIVE_INFINITY;
    };
    return idx.sort((a, b) => key(a) - key(b) || a - b);
  }, [tripPatterns, p80Reports, sortMode, certainty]);



  // Filter state
  const [departDate, setDepartDate] = useState(todayISO());
  const [departTime, setDepartTime] = useState(roundedNow());
  const [arriveBy, setArriveBy] = useState(false);

  // ---------------------------------------------------------------------------
  // Frisk opp avreisetidspunktet når du kommer TILBAKE til siden
  //
  // Problemet: en fane som har ligget åpen siden i går (eller en gammel URL)
  // beholder gamle dato/tid, og «Finn reise» søker da stille etter en reise
  // som allerede har gått.
  //
  // Løsningen skal IKKE være en klokke som tikker mens du sitter og justerer
  // søket — det ville flyttet tidspunktet under hendene på deg. Derfor kun to
  // utløsere, begge «du kom nettopp tilbake»:
  //   1. Siden monteres / URL gjenopprettes (håndtert i URL-effekten under).
  //   2. Fanen/vinduet får fokus igjen etter å ha vært borte en stund.
  // I tillegg kreves det at tidspunktet FAKTISK er passert. Har du satt en
  // dato fram i tid, står den — uansett hvor lenge du var borte.
  // ---------------------------------------------------------------------------
  const departRef = useRef({ date: departDate, time: departTime });
  departRef.current = { date: departDate, time: departTime };
  useEffect(() => {
    // Kort nok til at et raskt bytte til en annen fane ikke etterlater et
    // passert tidspunkt, langt nok til at et blikk bort ikke rører noe.
    const AWAY_MS = 60_000;
    let awaySince: number | null = null;

    const leaving = () => { if (awaySince == null) awaySince = Date.now(); };
    const returning = () => {
      const away = awaySince == null ? 0 : Date.now() - awaySince;
      awaySince = null;
      if (away < AWAY_MS) return;
      const { date, time } = departRef.current;
      if (!isPastDeparture(date, time)) return; // fram i tid = bevisst valg
      setDepartDate(todayISO());
      setDepartTime(roundedNow());
    };

    const onVisibility = () =>
      document.visibilityState === "hidden" ? leaving() : returning();

    // visibilitychange dekker fanebytte/minimering; blur/focus fanger i
    // tillegg bytte til et annet program der fanen forblir «synlig».
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("blur", leaving);
    window.addEventListener("focus", returning);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("blur", leaving);
      window.removeEventListener("focus", returning);
    };
  }, []);
  const [walkSpeedKmh, setWalkSpeedState] = useState(() => readNumPref("sentur_gangfart", 5, WALK_SPEED_MIN, WALK_SPEED_MAX));
  const setWalkSpeedKmh = (v: number) => { setWalkSpeedState(v); writePref("sentur_gangfart", String(v)); };
  // Fast 1 min (2026-11-30): «Ekstra tid ved bytte» som innstilling ble
  // fjernet (forvirrende). Brukes bare i overgangsanalysen, der de faktiske
  // ankomstene vises dag for dag: «rakk du byttet?» = minst 1 min utover gangen.
  const transferMarginMin = 1;
  // «Løp hvis du må» (Innstillinger, Emilie 9.12) erstatter spurt-glideren:
  // på = byttene regnes med løping (RUN_SPEED_KMH) og spurt-raden vises i
  // overgangsanalysen; av = løpefart lik gangfart. Av som standard, så
  // løfteloggen og sveipet regner som før.
  const [runIfNeeded, setRunState] = useState(() => readNumPref("sentur_lop", 0, 0, 1) === 1);
  const setRunIfNeeded = (on: boolean) => { setRunState(on); writePref("sentur_lop", on ? "1" : "0"); };
  const sprintSpeedKmh = runIfNeeded ? Math.max(RUN_SPEED_KMH, walkSpeedKmh) : walkSpeedKmh;

  const [maxTransfers, setMaxTransfers] = useState("any");
  // Overgangstid til Entur i hele minutter, fra «Tid til å bytte». 0 søker
  // med Enturs standard + 0 min-ekstrasøket (risky), ikke 0 i hovedsøket.
  // 2 = Enturs standard: da sendes ingen verdi, og ekstra-søkene kjøres.
  const transferSlackMin = byttetid === 0 ? ENTUR_DEFAULT_SLACK_MIN : byttetid;
  const [selectedModes, setSelectedModes] = useState<string[]>(["bus", "tram", "rail", "metro", "water", "coach", "air"]);
  const [wheelchairAccessible, setWheelchairState] = useState(() => readNumPref("sentur_rullestol", 0, 0, 1) === 1);
  const setWheelchairAccessible = (on: boolean) => { setWheelchairState(on); writePref("sentur_rullestol", on ? "1" : "0"); };

  // Hvilke persentil-kolonner som vises per stopp (alle på som standard)
  const [showPct, setShowPct] = useState({ p50: true, p80: true, p95: true });

  // Statistikkperiode. Standard "all" = ingen overstyring, dvs. statistikken
  // låses til dagtypen for reisedatoen.
  const [statsTimeWindow, setStatsTimeWindow] = useState<StatsTimeWindow>({ type: "all" });

  // DuckDB-WASM for empirical percentiles
  const { ready: duckReady, query: duckQuery, loading: duckLoading, idle: duckIdle, retry: duckRetry } = useParquetQuery();

  // Datagrunnlagets omfang — vises i metodeboksen slik at tallene i
  // statistikken alltid kan sjekkes mot hva som faktisk er lastet.
  //
  // Fra manifestet (2026-12-06), ikke DuckDB. Før: MIN/MAX(date) og
  // COUNT(DISTINCT date) over ALLE ukefilene «når DuckDB var ledig» — målt
  // ~189 MB lastet ned i bakgrunnen for denne ene linjen, og den var grunnen
  // til at DuckDB i det hele tatt ble startet på søk overgangsfilene dekker.
  useEffect(() => { prefetchManifestDates(); }, []);
  const dataRange = useManifestDateRange("by-stop");

  // Faktisk siste datadag, målt under metadata-primingen. Ankerpunkt for
  // «Siste N dager» — se resolveStatsWindow(). dataRange (COUNT(DISTINCT date)
  // over 54 mill. rader) gir samme dato, men lander typisk ikke før lenge
  // etter at brukeren kan ha valgt periode, så den brukes bare som backup.
  const measuredLatest = useLatestDataDate("by-stop");

  // Dagtypen for reisedatoen brukes når brukeren IKKE har overstyrt vinduet.
  // departDate er «YYYY-MM-DD» — send den rå, ikke som tidsstempel.
  const tripDayType = useMemo(() => computeDayType(departDate), [departDate]);
  // Overgangsfilenes siste dag er siste fallback: da kan standardvinduet løses
  // opp (og statistikken regnes fra filene) før DuckDB i det hele tatt er lastet.
  const { index: transferIndex, settled: transferIndexSettled } = useTransferIndexState();
  const anchorCandidate = measuredLatest ?? dataRange?.max ?? transferIndex?.to ?? null;
  // Ankeret LÅSES når det finnes reiseforslag på skjermen (2026-11-11).
  // Kildene over lander i ulik rekkefølge: overgangsfilenes siste dag kommer
  // først, manifestets måling senere. Var de ulike (overgangsfilene ett døgn
  // eller to bak), flyttet vinduet seg midt i visningen — alle overgangs-
  // gapene ble kastet og regnet på nytt via DuckDB, og kortene sto på
  // «P80 beregnes…» i minutter. Nå gjelder ankeret som var kjent da søket
  // landet, til neste søk.
  const [lockedAnchor, setLockedAnchor] = useState<string | null>(null);
  const anchorCandidateRef = useRef(anchorCandidate);
  anchorCandidateRef.current = anchorCandidate;
  useEffect(() => {
    if (tripPatterns.length > 0 && lockedAnchor == null && anchorCandidate) setLockedAnchor(anchorCandidate);
  }, [tripPatterns.length, lockedAnchor, anchorCandidate]);
  const latestDataDay = lockedAnchor ?? anchorCandidate;
  const resolvedStatsWindow = useMemo(
    () => resolveStatsWindow(statsTimeWindow, tripDayType, latestDataDay),
    [statsTimeWindow, tripDayType, latestDataDay],
  );
  const statsWindowOverrides = windowOverridesDayType(statsTimeWindow);
  // Nøkkel for memo/effekt-avhengigheter — objektet er nytt ved hver render.
  const statsWindowId = statsWindowKey(resolvedStatsWindow);

  // Derive (stopRef, lineRef) pairs for DuckDB query from current trip results.
  //
  // Kostnaden for persentil-spørringen er tilnærmet LINEÆR i antall ulike
  // stopp: hvert stop_ref krever sine egne HTTP range-kall mot hver ukefil på
  // R2, og de går serielt på DuckDB-workeren. Målt: ett stopp ~1,3 s, 38 stopp
  // ~23 s. Derfor henter vi ikke mellomstoppene for alle reiseforslag på
  // forhånd — kun det de sammenslåtte kortene faktisk viser.
  //
  // Samme prinsipp som overgangs-/tidsspørringene under: regn på det brukeren
  // ser. Målt på Lagunen→Åsane: 38 stopp → 17 for standardvisningen.
  const boardingIsCheap = useMemo(
    () => transferCovers(
      transferIndex, resolvedStatsWindow,
      tripPatterns.flatMap((p) => p.legs.map((l) => l.line?.id ?? "").filter(Boolean)),
    ),
    [transferIndex, resolvedStatsWindow, tripPatterns],
  );
  const duckPairs = useMemo(() => {
    const pairs: Array<{ stopRef: string; lineRef: string }> = [];
    const seen = new Set<string>();
    const add = (stopRef: string | undefined, lineRef: string) => {
      if (!stopRef) return;
      const key = `${stopRef}|${lineRef}`;
      if (seen.has(key)) return;
      seen.add(key);
      pairs.push({ stopRef, lineRef });
    };
    for (const p of tripPatterns) {
      const isExpanded = expandedKeys.has(patternKey(p));
      let seenFirstTransit = false;
      for (const leg of p.legs) {
        const lineRef = leg.line?.id ?? "";
        if (!lineRef || !MODES_WITH_DELAY_DATA.has(leg.mode)) continue;
        // AVSTIGNINGSSTOPP trengs alltid: det sammenslåtte kortet leser dem
        // både for estimert ankomst (siste legg) og for P80-merket (alle legg).
        add(leg.toPlace.quay?.id, lineRef);
        // PÅSTIGNINGSSTOPP trengs derimot bare for FØRSTE transitt-legg når
        // kortet er sammenslått — det er den eneste som gir «estimert avgang».
        // Byttestoppenes påstigningskø (f.eks. Festplassen) ble tidligere hentet
        // for alle 12 reiseforslag uten at noe leste dem før kortet ble utvidet.
        // Unntak (2026-11-11): når overgangsfilene dekker søket, er oppslaget
        // gratis, og byttestedets påstigning gir B-siden i marginal-estimatet
        // for overganger med få felles dager (lib/trip-model). På DuckDB-veien
        // hentes de fortsatt ikke — da regnes B som i rute (forsiktig).
        if (!seenFirstTransit || isExpanded || boardingIsCheap) {
          add(leg.fromPlace.quay?.id, lineRef);
        }
        seenFirstTransit = true;
        // Mellomstoppene vises kun i det utvidede kortet; hent dem først da.
        if (isExpanded) {
          for (const q of leg.intermediateQuays) add(q.id, lineRef);
        }
      }
    }
    return pairs;
  }, [tripPatterns, expandedKeys, boardingIsCheap]);

  // duckPairs er snevret inn til det sammenslåtte kortet faktisk leser (se over).
  const { data: duckData, isFetching: duckStatsFetching } =
    useTripDelayDistribution(duckPairs, duckReady, duckQuery, resolvedStatsWindow);

  // Enkel visning: den seneste avgangen som er fremme i tide minst
  // ON_TIME_TARGET av dagene (lib/trip-model, docs/forenkling.md V-a). Venter til ALLE
  // forslagene er beregnet — også plan B der kortet ba om den — så
  // anbefalingen ikke hopper.
  const simpleAnswer = useMemo(() => {
    type Ans =
      | { kind: "pending"; done: number; total: number }
      | { kind: "pick"; idx: number; arrMs: number | null; depMs: number; pOnTime: number | null; viaPlanB: boolean;
          /** Tekstrådet: en avgang litt tidligere som er fremme i tide nesten
           *  alltid (vises som nr. 2 og nevnes i svaret, endrer ikke valget). */
          saferHint?: { idx: number; depMs: number; pOnTime: number } }
      | { kind: "none-in-time"; bestIdx: number | null; bestP: number | null }
      | { kind: "no-data" };
    if (tripPatterns.length === 0) return null;
    type Cand = {
      idx: number; depMs: number; arrMs: number | null; medianMs: number | null;
      pOnTime: number | null; viaPlanB: boolean; pMake: number;
    };
    const all: Cand[] = [];
    let done = 0;
    tripPatterns.forEach((p, idx) => {
      const k = patternKey(p);
      if (mergedAway.has(k)) { done++; return; }
      const r = p80Reports.get(k);
      if (!r || r.pending) return;
      // Venter på reserven, eller på at kortet har regnet den inn.
      if (needsPlanB(p, r) && !planB.has(k)) return;
      if (planB.has(k) && !r.hasPlanB) return;
      done++;
      const pb = planB.get(k);
      all.push({
        idx,
        depMs: leaveMs(p, r, certainty),
        arrMs: certainty === "high" ? r.p95ArrivalMs ?? null : r.arrivalMs,
        medianMs: r.medianMs ?? null,
        pOnTime: r.pOnTime?.[certainty] ?? null,
        viaPlanB: !!pb && (r.assumedMiss === true || (r.pMakeAll ?? 1) < PLAN_B_BELOW),
        pMake: r.assumedMiss ? 0 : r.pMakeAll ?? 1,
      });
    });
    if (done < tripPatterns.length) return { kind: "pending", done, total: tripPatterns.length } as Ans;
    if (arrivalDeadline != null) {
      const known = all.filter((c) => c.pOnTime != null);
      if (known.length === 0) return { kind: "no-data" } as Ans;
      // Valgregelen (docs/forenkling.md V-a, 2026-12-01): den SENESTE avgangen
      // som er fremme i tide minst ON_TIME_TARGET av dagene. Strekninger uten
      // egen historikk er anslått ut fra lignende linjer (M1), så alle forslag
      // går gjennom samme regel — ingen egne regler for forslag uten data.
      const ok = known.filter((c) => c.pOnTime! >= ON_TIME_TARGET[certainty]);
      if (ok.length === 0) {
        const best = known.reduce((a, b) => (b.pOnTime! > a.pOnTime! ? b : a));
        return { kind: "none-in-time", bestIdx: best.idx, bestP: best.pOnTime } as Ans;
      }
      // Lik avreise: høyest sjanse, så tidligst fremme.
      const best = ok.reduce((a, b) => {
        if (b.depMs !== a.depMs) return b.depMs > a.depMs ? b : a;
        if (b.pOnTime !== a.pOnTime) return b.pOnTime! > a.pOnTime! ? b : a;
        return (b.arrMs ?? Infinity) < (a.arrMs ?? Infinity) ? b : a;
      });
      // Tekstråd: en avgang litt tidligere som er fremme i tide nesten alltid.
      let saferHint: { idx: number; depMs: number; pOnTime: number } | undefined;
      if (best.pOnTime! < SAFER_HINT_LEVEL) {
        const safer = known
          .filter((c) => c.depMs < best.depMs && best.depMs - c.depMs <= SAFER_HINT_MAX_EARLIER_MIN * 60000
            && c.pOnTime! >= SAFER_HINT_LEVEL)
          .sort((x, y) => y.depMs - x.depMs)[0];
        if (safer) saferHint = { idx: safer.idx, depMs: safer.depMs, pOnTime: safer.pOnTime! };
      }
      return { kind: "pick", ...best, saferHint } as Ans;
    }
    const known = all.filter((c) => c.arrMs != null);
    if (known.length === 0) return { kind: "no-data" } as Ans;
    const best = known.reduce((a, b) => (b.arrMs! < a.arrMs! || (b.arrMs === a.arrMs && b.depMs > a.depMs) ? b : a));
    return { kind: "pick", ...best } as Ans;
  }, [tripPatterns, p80Reports, certainty, arrivalDeadline, planB, mergedAway]);

  // «Vis alle tall» (10.12): «Dra senest» og det merkede kortet er det SAMME
  // valget som enkel visning (simpleAnswer), med «Viktig avtale». Før regnet
  // full visning seg fram selv (P80-ankomst før fristen, alltid fire av fem
  // dager) og kunne anbefale en annen avgang enn enkel visning.
  const { safestKey, safeVerdict } = useMemo(() => {
    type Verdict =
      | { kind: "latest"; depMs: number; arrMs: number | null; pOnTime: number | null;
          saferHint?: { idx: number; depMs: number; pOnTime: number } }
      | { kind: "none"; bestIdx: number | null; bestP: number | null };
    const none = { safestKey: null as string | null, safeVerdict: null as Verdict | null };
    const ans = simpleAnswer;
    if (!ans || ans.kind === "pending" || ans.kind === "no-data") return none;
    if (ans.kind === "none-in-time") {
      return { safestKey: null, safeVerdict: { kind: "none", bestIdx: ans.bestIdx, bestP: ans.bestP } as Verdict };
    }
    // Uten frist: «Tryggest» gir bare mening når det er noe å velge mellom.
    if (arrivalDeadline == null) {
      return tripPatterns.length - mergedAway.size < 2 ? none
        : { safestKey: patternKey(tripPatterns[ans.idx]), safeVerdict: null };
    }
    return {
      safestKey: patternKey(tripPatterns[ans.idx]),
      safeVerdict: { kind: "latest", depMs: ans.depMs, arrMs: ans.arrMs, pOnTime: ans.pOnTime, saferHint: ans.saferHint } as Verdict,
    };
  }, [simpleAnswer, tripPatterns, arrivalDeadline, mergedAway]);

  // For revisjonen (pipeline/replay_trips.py --app): appens valg og
  // sannsynligheter i en form skriptet kan sammenligne med avspillingen.
  // Kopier med `copy(JSON.stringify(window.__reiseDebug))` i konsollen.
  useEffect(() => {
    if (!simpleAnswer || simpleAnswer.kind === "pending") return;
    const hhmm = (iso: string) => formatTime(iso);
    // Leggene trengs av løfteloggen (pipeline/promises/): den spiller av akkurat
    // denne reisen på dagen den gjaldt, i etterkant.
    const legsOf = (p: TripPattern) => p.legs.map((l) => ({
      mode: l.mode, line: l.line?.id ?? null, code: l.line?.publicCode ?? null,
      from: l.fromPlace.quay?.id ?? null, to: l.toPlace.quay?.id ?? null,
      aimedStart: l.aimedStartTime ?? null, aimedEnd: l.aimedEndTime ?? null,
      expectedStart: l.expectedStartTime, expectedEnd: l.expectedEndTime,
      realtime: l.realtime ?? null, sj: l.serviceJourney?.id ?? null,
    }));
    const pickR = simpleAnswer.kind === "pick" ? p80Reports.get(patternKey(tripPatterns[simpleAnswer.idx])) : null;
    (window as unknown as { __reiseDebug?: unknown }).__reiseDebug = {
      url: window.location.search,
      certainty,
      kind: simpleAnswer.kind,
      deadline: arrivalDeadline != null ? new Date(arrivalDeadline).toISOString() : null,
      // Det kortet faktisk lover: fremme i tide-sjansen og ankomsttiden som vises.
      promise: pickR ? {
        pOnTime: pickR.pOnTime ?? null,
        arrival: (certainty === "high" ? pickR.p95ArrivalMs : pickR.arrivalMs) != null
          ? new Date((certainty === "high" ? pickR.p95ArrivalMs : pickR.arrivalMs)!).toISOString() : null,
        pMake: pickR.pMakeAll ?? null, noData: !!pickR.noData,
        saferHint: simpleAnswer.kind === "pick" && simpleAnswer.saferHint ? {
          dep: hhmm(tripPatterns[simpleAnswer.saferHint.idx].expectedStartTime),
          pOnTime: simpleAnswer.saferHint.pOnTime,
        } : null,
      } : null,
      pickLegs: simpleAnswer.kind === "pick" ? legsOf(tripPatterns[simpleAnswer.idx]) : null,
      depHHMM: simpleAnswer.kind === "pick" ? hhmm(tripPatterns[simpleAnswer.idx].expectedStartTime) : null,
      // «Dra kl.» etter minuttene på holdeplassen (første buss kan gå før tiden).
      leaveHHMM: simpleAnswer.kind === "pick" ? hhmm(new Date(simpleAnswer.depMs).toISOString()) : null,
      // Samme avgangstid kan ha flere forslag (ulike bytter) — ankomst + linjer skiller dem.
      pick: simpleAnswer.kind === "pick" ? {
        arr: hhmm(tripPatterns[simpleAnswer.idx].expectedEndTime),
        lines: tripPatterns[simpleAnswer.idx].legs.filter((l) => l.mode !== "foot")
          .map((l) => l.line?.publicCode ?? l.mode).join(" → "),
      } : null,
      candidates: tripPatterns.map((p) => {
        const r = p80Reports.get(patternKey(p));
        return {
          dep: hhmm(p.expectedStartTime), arr: hhmm(p.expectedEndTime),
          lines: p.legs.filter((l) => l.mode !== "foot").map((l) => l.line?.publicCode ?? l.mode).join(" → "),
          pOnTime: r?.pOnTime ?? null, pInRute: r?.pInRute ?? null, pMake: r?.pMakeAll ?? null, missing: r?.missing ?? [],
          noData: !!r?.noData, legs: legsOf(p),
        };
      }),
    };
  }, [simpleAnswer, tripPatterns, p80Reports, certainty, arrivalDeadline]);

  // Rekkefølgen i enkel visning: anbefalt først, så etter trygg ankomst.
  const simpleOrder = useMemo(() => {
    const idx = tripPatterns.map((_, i) => i);
    const key = (i: number) => {
      const r = p80Reports.get(patternKey(tripPatterns[i]));
      const m = r && !r.pending ? (certainty === "high" ? r.p95ArrivalMs ?? null : r.arrivalMs) : null;
      return m ?? Number.POSITIVE_INFINITY;
    };
    const pick = simpleAnswer?.kind === "pick" ? simpleAnswer.idx : -1;
    // Anbefalt uten full data (unntaket i simpleAnswer): det trygge
    // alternativet med målinger står rett under, ikke der avgangstiden plasserer det.
    const safeAlt = simpleAnswer?.kind === "pick" ? simpleAnswer.saferHint?.idx ?? -1 : -1;
    // Før alt er beregnet: rutetidsrekkefølge (ingen hopping underveis).
    if (simpleAnswer?.kind === "pending") return idx;
    const dep = (i: number) => new Date(tripPatterns[i].expectedStartTime).getTime();
    // Et forslag er «dominert» når et annet drar like sent eller senere OG er
    // fremme like tidlig eller før (minst ett av dem strengt). Det er aldri et
    // bedre valg, men tok før en av de tre plassene — f.eks. «14:08 → 14:49»
    // rett under anbefalte «14:08 → 14:45» (brukertest 2026-11-25). De legges
    // bakerst; de er fortsatt med under «Vis N andre forslag».
    const dominated = new Set<number>();
    for (const i of idx) {
      const ki = key(i);
      if (!Number.isFinite(ki)) continue;
      for (const j of idx) {
        if (j === i) continue;
        const kj = key(j);
        if (dep(j) >= dep(i) && kj <= ki && (dep(j) > dep(i) || kj < ki || j < i)) { dominated.add(i); break; }
      }
    }
    const rank = (i: number) => (i === pick ? 0 : i === safeAlt ? 1 : dominated.has(i) ? 3 : 2);
    if (arrivalDeadline != null) {
      // «Fremme kl.»: etter anbefalingen kommer de SENESTE avgangene først —
      // det er dem brukeren lurer på («hvorfor ikke den som går senere?»),
      // og kortene sier selv om de er for sene eller har et ukjent bytte.
      return idx.sort((a, b) => rank(a) - rank(b) || dep(b) - dep(a));
    }
    return idx.sort((a, b) => rank(a) - rank(b) || key(a) - key(b) || a - b);
  }, [tripPatterns, p80Reports, certainty, simpleAnswer, arrivalDeadline]);

  // ---------------------------------------------------------------------------
  // Overgangs-gap for ALLE reiseforslag, beregnet sekvensielt i bakgrunnen.
  // Utvidede kort prioriteres (typisk det øverste); resten fylles inn
  // topp-til-bunn slik at %-merkene dukker opp på sammenslåtte kort etter
  // hvert som de blir klare. Én DuckDB-rundtur per overgang (primær +
  // fallback UNION-et i samme spørring — se lib/trip-shared.ts).
  //
  // REKKEFØLGE — MÅLT, IKKE ANTATT (2026-08-15).
  // Forsøkt: kjøre gapene FØR persentilene, fordi «rekker jeg bussen?» er
  // sidens hovedspørsmål. Det ble MÅLT som en klar regresjon på preview mot
  // R2, med identisk metode og samme søk (Lagunen→Åsane, kald sidelast):
  //     persentiler først (dagens kode):  synlige tider + P80 etter 101 s
  //     gap først:                        synlige tider + P80 etter 149 s
  // Årsak: DuckDB-workeren tar ÉN spørring om gangen og kan ikke avbrytes.
  // Legger gapet seg først, betaler DEN for kaldstarten (footer-lesing av 16
  // ukefiler), og persentilene — som driver alt brukeren faktisk ser på
  // kortene — står bak i køen. En timeout-basert «sikkerhetsventil» hjalp
  // ikke: den kan flippe et enabled-flagg, men ikke ta workeren fra en
  // spørring som allerede er i gang.
  // Konklusjon: persentilene beholder førsteplassen. Overgangs-%-ene fylles
  // inn etterpå, og P80 REGNES OM når de lander (se estimatedTimes) — så
  // tallet blir riktig, det blir bare riktig litt senere.
  // ---------------------------------------------------------------------------
  const [gapResults, setGapResults] = useState<Map<string, Map<string, TransferGapResult>>>(new Map());
  const gapResultsRef = useRef(gapResults);
  gapResultsRef.current = gapResults;
  const gapGen = useRef(0);

  // Bytter brukeren statistikkperiode, er de ferdigberegnede gapene regnet på
  // feil utvalg. Tøm dem, ellers ville løkken under hoppet over hvert
  // reiseforslag den allerede hadde et (nå utdatert) svar for.
  useEffect(() => {
    setGapResults(new Map());
  }, [statsWindowId]);

  useEffect(() => {
    if (tripPatterns.length === 0) return;
    // DuckDB er «ledig» først når persentilene har landet — se
    // rekkefølge-notatet over. Overgangsfilene (lib/transfer-data.ts) trenger
    // ingen av delene: reiseforslag de dekker regnes ut med én gang.
    const duckFree = duckReady && !duckStatsFetching;
    if (!duckFree && !transferIndex) return;
    const gen = ++gapGen.current;
    const ordered = [...tripPatterns].sort(
      (a, b) =>
        (expandedKeys.has(patternKey(b)) ? 1 : 0) - (expandedKeys.has(patternKey(a)) ? 1 : 0),
    );
    (async () => {
      for (const p of ordered) {
        if (gapGen.current !== gen) return; // nytt søk/ny prioritering — avbryt
        const key = patternKey(p);
        if (gapResultsRef.current.has(key)) continue;
        const specs = buildTransferSpecsForPattern(p, resolvedStatsWindow);
        try {
          let m: Map<string, TransferGapResult> | null = new Map();
          if (specs.length > 0 && duckFree) {
            m = await computeTransferGaps(specs, duckQuery); // filene først, så DuckDB
          } else {
            // Bare filene. Dekker de ikke ALLE overgangene, tar DuckDB
            // reiseforslaget senere — ingen halve svar.
            for (const s of specs) {
              const rows = await localTransferGapRows(s).catch(() => null);
              if (!rows) { m = null; break; }
              m.set(s.key, gapResultFromRows(rows));
            }
          }
          if (m == null) {
            // Filene dekker ikke dette forslaget: DuckDB må til. Effekten
            // kjører igjen når den er klar (duckReady er en avhengighet).
            if (!duckReady) warmupDuckDB();
            continue;
          }
          if (gapGen.current !== gen) return;
          setGapResults((prev) => new Map(prev).set(key, m));
        } catch (err) {
          // Forbigående DuckDB-/nettverksfeil: hopp over — kortet viser
          // "beregner…" og forsøkes igjen neste gang effekten kjører.
          if (import.meta.env.DEV) {
            console.warn("[trip] overgangs-gap feilet for", key, err);
          }
        }
      }
    })();
  }, [duckReady, tripPatterns, expandedKeys, duckQuery, duckStatsFetching, statsWindowId, resolvedStatsWindow, transferIndex]);

  // Lat DuckDB-init: WASM-en (~6 MB) lastes IKKE ved sidelast.
  //
  // Fra 2026-12-06 lastes den heller ikke ved stoppvalg når overgangsfilene
  // dekker alle operatører (allOperators — slik produksjonen bygges): da svarer
  // filene på alt reisesøket trenger, og målt mot sentur.no ble DuckDB likevel
  // lastet ned på HVERT søk (5,3 MB wasm + 0,7 MB parquet-utvidelse, ferdig
  // først etter at svaret sto) uten at noe brukte den. Nå hentes bare
  // manifestet (siste datadag, så transferCovers kan avvise utdaterte filer),
  // og DuckDB startes av det som faktisk trenger den: et søk filene ikke
  // dekker (effekten under), en fil som feiler, eller «alle stopp» for en
  // avgang (ServiceJourneyDetail).
  const filesCoverEverything = !!transferIndex?.allOperators;
  useEffect(() => {
    if (!fromStop && !toStop) return;
    prefetchManifestDates();
    if (!transferIndexSettled || filesCoverEverything) return;
    // Uten (fullstendige) overgangsfiler: varm opp som før, mens brukeren
    // fyller ut resten av søket.
    warmupDuckDB();
    // …og les parquet-footerne med det samme. Uten dette betaler den første
    // spørringen etter «Finn reise» hele metadata-kostnaden (målt 45 s kald
    // mot ~5 s varm) — se primeParquetMetadata(). Kun "by-stop": alle
    // spørringene på denne siden filtrerer på stop_ref. Samme vindulengde som
    // standardspørringene, så vi ikke åpner ukefiler ingen skal lese.
    primeParquetMetadata("by-stop", DEFAULT_STATS_WINDOW_DAYS);
  }, [fromStop, toStop, transferIndexSettled, filesCoverEverything]);

  // Et søk filene ikke dekker (en linje utenfor, eller et lengre
  // statistikkvindu enn filene har): start DuckDB nå.
  useEffect(() => {
    if (tripPatterns.length === 0 || boardingIsCheap || !transferIndexSettled) return;
    warmupDuckDB();
    primeParquetMetadata("by-stop", DEFAULT_STATS_WINDOW_DAYS);
  }, [tripPatterns, boardingIsCheap, transferIndexSettled]);

  // Count total DuckDB observations for transparency display
  const duckObservationCount = useMemo(() => {
    if (!duckData) return 0;
    let total = 0;
    for (const row of Array.from(duckData.values())) {
      total += row.n ?? 0;
    }
    return total;
  }, [duckData]);

  function toggleMode(mode: string) {
    setSelectedModes((prev) =>
      prev.includes(mode) ? prev.filter((m) => m !== mode) : [...prev, mode],
    );
  }

  // Swap direction handler
  function swapDirection() {
    const oldFrom = fromStop;
    const oldTo = toStop;
    setFromStop(oldTo);
    setToStop(oldFrom);
    setFromQuery(oldTo?.stopName ?? "");
    setToQuery(oldFrom?.stopName ?? "");
  }

  const tripMutation = useMutation({
    mutationFn: async (opts?: { cursor: string; dir: "earlier" | "later" }) => {
      if (!fromStop || !toStop) throw new Error("Velg fra og til");
      // Ingen DuckDB-backstop her lenger: et søk rett fra adresselinja starter
      // før overgangsindeksen er lest, og da startet den DuckDB hver gang.
      // Effekten etter søket (boardingIsCheap) gjør det når det trengs.

      // Build dateTime ISO string from date + time, with local timezone offset
      const localDate = new Date(`${departDate}T${departTime}:00`);
      const dateTime = localDate.toISOString();

      // 1. Build location refs — NSR:StopPlace for stops, coordinates for addresses
      function locationRef(stop: StopSearchResult) {
        if (stop.stopPlaceRef) return { place: stop.stopPlaceRef };
        if (stop.lat != null && stop.lng != null) return { coordinates: { latitude: stop.lat, longitude: stop.lng }, name: stop.stopName };
        return { place: stop.stopRef };
      }

      // Convert walk speed from km/h to m/s
      const walkSpeedMs = walkSpeedKmh / 3.6;

      // 2. Fetch trip from Entur
      const userSlack = transferSlackMin !== ENTUR_DEFAULT_SLACK_MIN ? transferSlackMin * 60 : undefined;
      const tripBody = {
        from: locationRef(fromStop),
        to: locationRef(toStop),
        when: dateTime,
        arriveBy: arriveBy || undefined,
        transportModes: selectedModes.length > 0 ? selectedModes : undefined,
        walkSpeed: walkSpeedMs,
        // directMode: foot → Entur tar med et rent gå-alternativ i hovedlista
        // når det er realistisk (kort nok tur). Uten dette fikk man aldri se at
        // det raskere/like raske alternativet var å gå, med mindre man mistet
        // en overgang (fallback-kjeden bruker allerede directMode: foot).
        // Entur returnerer ikke urimelig lange gåturer, så dette er trygt å
        // alltid sende — brukerens egen ganghastighet styrer beregningen.
        directMode: "foot",
        maximumTransfers: maxTransfers !== "any" ? parseInt(maxTransfers) : undefined,
        wheelchairAccessible: wheelchairAccessible || undefined,
      };
      // Ekstra-søk bare ved nytt søk med standard margin — har brukeren valgt
      // margin selv, eller blar i tid, brukes den alene. Alle søkene går
      // SAMTIDIG, som egne forespørsler: tre parallelle tok ~490 ms (median,
      // preview 2.12), like lenge som ett, mens de samme tre i én
      // samleforespørsel (`{ batch }`) tok ~1000 ms — Entur kjører dem etter
      // hverandre. 300-søket venter ikke lenger på hovedsvaret, men brukes
      // fortsatt bare når det har et knapt bytte (needsSafer under).
      const fresh = !opts?.cursor && userSlack === undefined;
      const mainBody = {
        ...tripBody,
        transferSlack: userSlack,
        numTripPatterns: 12, // hoytt tall -> Entur beregner dynamisk searchWindow riktig
        // Ved paginering overstyrer cursoren dateTime/searchWindow hos Entur
        pageCursor: opts?.cursor,
      };
      const extraSlacks = fresh ? [...(risky ? [TIGHT_TRANSFER_SLACK] : []), ...EXTRA_TRANSFER_SLACKS] : [];
      const extraBodies = extraSlacks.map((slack) => ({ ...tripBody, transferSlack: slack, numTripPatterns: 8 }));
      const extraP = Promise.all(extraBodies.map((b, i) =>
        apiRequest("POST", "/api/trip", b)
          .then((r) => r.json())
          .then((d) => ({ slack: extraSlacks[i], ps: withFlightCodes((d?.data?.trip?.tripPatterns ?? []) as TripPattern[]) }))
          .catch(() => ({ slack: extraSlacks[i], ps: [] as TripPattern[] }))));
      const tripRes = await apiRequest("POST", "/api/trip", mainBody);
      let tripData = await tripRes.json();
      const allExtras = await extraP;
      // Tomt svar på et nytt søk: Enturs dynamiske vindu er for kort når det
      // ikke går noe i timene rundt tiden («fremme 05:15» fra Åsane ga ingen
      // forslag, mens siste nattbuss er fremme 01:31 — brukertest 1.12).
      // Ett nytt forsøk med 12 timers vindu.
      if (!opts?.cursor && !tripData?.errors?.length && !tripData?.error
          && (tripData?.data?.trip?.tripPatterns ?? []).length === 0) {
        const wide = await apiRequest("POST", "/api/trip", {
          ...tripBody, transferSlack: userSlack, numTripPatterns: 6, searchWindow: 720,
        }).then((r) => r.json()).catch(() => null);
        if ((wide?.data?.trip?.tripPatterns ?? []).length > 0) tripData = wide;
      }

      // Surface errors from Entur (e.g. invalid parameters, no routes)
      if (tripData?.errors?.length) {
        const msg = tripData.errors.map((e: { message: string }) => e.message).join("; ");
        if (import.meta.env.DEV) {
          console.warn("[trip] Entur GraphQL errors:", tripData.errors);
        }
        throw new Error(`Entur: ${msg}`);
      }
      if (tripData?.error) {
        throw new Error(tripData.error + (tripData.detail ? ` — ${tripData.detail}` : ""));
      }

      const trip = tripData?.data?.trip;
      const basePatterns: TripPattern[] = withFlightCodes(trip?.tripPatterns ?? []);
      // Tryggere-søket (300 s) brukes bare når hovedsvaret har et knapt bytte —
      // se SAFER_SEARCH_IF_MARGIN_BELOW. Det er hentet i samme forespørsel.
      const needsSafer = fresh
        && basePatterns.some((q) => transferMarginsMin(q).some((m) => m < SAFER_SEARCH_IF_MARGIN_BELOW));
      const extraRes = allExtras.filter((x) => x.slack === TIGHT_TRANSFER_SLACK || needsSafer);
      const extras = extraRes.flatMap((x) => x.ps);
      // Forslag som BARE 0 min-søket fant: knappe bytter. Slås ikke ut av
      // tryggere forslag med en annen rutekombinasjon (mergeSlackVariants).
      const roomy = new Set([...basePatterns, ...extraRes.filter((x) => x.slack !== TIGHT_TRANSFER_SLACK).flatMap((x) => x.ps)].map(patternKey));
      const tightOnly = new Set(extraRes.filter((x) => x.slack === TIGHT_TRANSFER_SLACK)
        .flatMap((x) => x.ps).map(patternKey).filter((k) => !roomy.has(k)));
      const patterns = extras.length > 0 ? mergeSlackVariants(basePatterns, extras, !!arriveBy, tightOnly) : basePatterns;
      const cursors = {
        prev: (trip?.previousPageCursor as string | undefined) ?? null,
        next: (trip?.nextPageCursor as string | undefined) ?? null,
      };

      // Forsinkelsesstatistikken hentes IKKE her. Den beregnes reaktivt av
      // useTripDelayDistribution() så snart tripPatterns er satt — se der.
      // Å vente på den her gjorde at reiseforslagene ikke ble vist før ALL
      // statistikk var ferdig: Entur svarte på ~3 s, men en 51-par-spørring
      // mot ~13 ukefiler fra R2 holdt "Leter etter reiseforslag…" oppe i
      // nesten et minutt (målt 53 s, Lagunen→Åsane). Spørringen her var
      // dessuten en nesten-duplikat av persentil-spørringen: to fulle skann
      // av samme datasett på én DuckDB-worker, der denne kun ga snitt-tall
      // som brukes som *fallback* når persentilene mangler.
      return { patterns, cursors, deadlineMs: arriveBy ? localDate.getTime() : null };
    },
    onSuccess: (data, variables) => {
      const dir = variables?.dir;
      if (dir === "earlier") {
        // Prepend nye (tidligere) forslag; behold vår "senere"-cursor
        setTripPatterns((prev) => dedupePatterns([...data.patterns, ...prev]));
        setPageCursors((pc) => ({ prev: data.cursors.prev, next: pc.next }));
      } else if (dir === "later") {
        setTripPatterns((prev) => dedupePatterns([...prev, ...data.patterns]));
        setPageCursors((pc) => ({ prev: pc.prev, next: data.cursors.next }));
      } else {
        setTripPatterns(data.patterns);
        setPageCursors(data.cursors);
        setLockedAnchor(anchorCandidateRef.current);
        setArrivalDeadline(data.deadlineMs);
        if (fromStop && toStop && data.patterns.length > 0) setRecentTrips(addRecentTrip(fromStop, toStop));
        // Enkel visning: alle kort sammenslått — detaljene er ett trykk unna.
        setExpandedKeys(
          new Set(!simple && data.patterns.length > 0 ? [patternKey(data.patterns[0])] : []),
        );
        setShowAllSimple(false);
      }
    },
  });

  // Gjenopprett søk fra URL (?from=ref|navn&to=ref|navn&date=...&time=...&arriveBy=1)
  // — kjøres kun én gang ved mount. Trigger samme søk automatisk hvis begge
  // stopp ble gjenopprettet, slik at man ser resultatene igjen etter å ha
  // navigert bort og tilbake, ikke bare et forhåndsutfylt skjema.
  useEffect(() => {
    if (restoredFromUrl.current) return;
    restoredFromUrl.current = true;
    const params = new URLSearchParams(urlSearch);
    const from = decodeStopFromUrl(params.get("from"));
    const to = decodeStopFromUrl(params.get("to"));
    const date = params.get("date");
    const time = params.get("time");
    if (from) { setFromStop(from); setFromQuery(from.stopName); }
    if (to) { setToStop(to); setToQuery(to.stopName); }
    // Dato/tid fra URL-en gjenopprettes KUN hvis tidspunktet ikke er passert.
    // Sidemenyen husker den fulle URL-en per side (lib/nav-memory.ts), så
    // «Reiseplanlegger»-lenken tar deg tilbake med gårsdagens dato i
    // parameterne. Da er «nå» riktigere enn det som står der.
    const restoredIsPast = date != null && isPastDeparture(date, time ?? departTime);
    if (date && !restoredIsPast) setDepartDate(date);
    if (time && !restoredIsPast) setDepartTime(time);
    if (params.get("arriveBy") === "1") setArriveBy(true);
    if (from && to) {
      // setState er async — vent til neste tick slik at fromStop/toStop
      // faktisk er satt før mutationFn leser dem.
      setTimeout(() => tripMutation.mutate(undefined), 0);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Destinasjon som Entur Location-objekt — brukes av plan B/C/D-søk fra
  // overgangsstopp. Samme logikk som locationRef() i tripMutation.
  const destinationLocation = useMemo<Record<string, unknown> | null>(() => {
    if (!toStop) return null;
    if (toStop.stopPlaceRef) return { place: toStop.stopPlaceRef };
    if (toStop.lat != null && toStop.lng != null) {
      return { coordinates: { latitude: toStop.lat, longitude: toStop.lng }, name: toStop.stopName };
    }
    return { place: toStop.stopRef };
  }, [toStop]);

  // ---------------------------------------------------------------------------
  // Plan B for enkel visning: «mister du byttet, når er du da fremme?»
  //
  // Hentes bare for forslag der byttet er ukjent (typisk Bybanen, som nesten
  // ikke finnes i sanntidsdataene) eller ryker for ofte — ett Entur-søk per
  // bytte, fra byttestedet, etter avgangen du mistet. Den SENESTE reserven
  // over alle byttene i forslaget er verste fall. Nullstilles ved nytt søk.
  // ---------------------------------------------------------------------------
  // Samme bytte (samme avgang du mister) går igjen i mange forslag — med
  // ekstra-søkene typisk 70-bussen fra Nesttun i halvparten av dem. Ett kall
  // per avgang, ikke per forslag (2026-11-18: ~25 → ~8 kall per reisesøk).
  const planBLegCache = useRef(new Map<string, Promise<PlanBInfo | null>>());
  useEffect(() => {
    setPlanB(new Map()); planBLegCache.current = new Map();
    (window as unknown as { __planBDebug?: unknown[] }).__planBDebug = [];
  }, [tripPatterns]);
  const planBRef = useRef(planB);
  planBRef.current = planB;
  const planBInFlight = useRef(new Set<string>());
  useEffect(() => {
    // Begge visningene (2026-11-11): «Tryggest» i full visning bruker samme
    // blandingsmodell som enkel visning, og trenger da den samme reserven.
    if (!destinationLocation) return;
    const todo = tripPatterns.filter((p) => {
      const k = patternKey(p);
      // Sammenslåtte varianter (skjult, ikke med i anbefalingen) trenger ingen
      // reserve — sparte 2–4 Entur-kall per søk på T-bane-strekninger.
      if (mergedAway.has(k)) return false;
      return needsPlanB(p, p80Reports.get(k)) && !planBRef.current.has(k) && !planBInFlight.current.has(k);
    });
    if (todo.length === 0) return;
    // Alle forslag og alle bytter PARALLELT (før 2026-11-11: ett om gangen —
    // ~0,4–2,8 s per Entur-kall, og svaret ventet på det tregeste i køen).
    // Serveren cacher trip-svar i 5 min, så gjentatte søk koster ikke nye kall.
    for (const p of todo) planBInFlight.current.add(patternKey(p));
    const planBCtx: PlanBCtx = { destination: destinationLocation, modes: selectedModes, walkSpeedKmh };
    todo.forEach(async (p) => {
      const k = patternKey(p);
      const fetchOne = async (j: number): Promise<PlanBInfo | null> => {
        // Ett generelt søk (searchPlanB): bli sittende, neste avgang, et
        // annet bytte eller gange — det som er fremme først.
        const q = planBQueryFor(p, j);
        if (!q) return null;
        try {
          const cands = planBCandidates(await searchPlanB([q], planBCtx)[0], q);
          const best = pickPlanB(cands, q.missedLineId);
          recordPlanBDebug(p, j, q, planBCtx, best, null);
          if (!best) return null;
          const arrMs = new Date(best.expectedEndTime).getTime();
          const first = best.legs.find((l) => l.mode !== "foot");
          if (!first) {
            return {
              arrMs, depMs: new Date(best.expectedStartTime).getTime(),
              label: "gange", walk: true,
              from: formatStopName(best.legs[0]?.fromPlace.name ?? p.legs[j].fromPlace.name ?? ""),
            };
          }
          const last = best.legs[best.legs.length - 1];
          const transit = best.legs.filter((l) => l.mode !== "foot");
          const stay = q.ownSjId != null && first.serviceJourney?.id === q.ownSjId;
          const info: PlanBInfo = {
            arrMs,
            depMs: new Date(first.expectedStartTime).getTime(),
            label: simpleLegName(first),
            from: formatStopName(first.fromPlace.name ?? ""),
            stay,
            stayThen: !stay ? undefined
              : transit.length > 1
                ? ` og bytter til ${simpleLegName(transit[1])} på ${formatStopName(transit[1].fromPlace.name ?? "")}`
                // Gange til slutt («… til Nesttun og går derfra») når den er lang.
                : last.mode === "foot" && (last.duration ?? 0) >= 5 * 60
                  ? ` til ${formatStopName(last.fromPlace.name ?? "")} og går derfra` : undefined,
          };
          // Har reserven selv bytter, regnes de med: rekker du dem ikke, er
          // du fremme med plan C — samme søk fra reservens bytte, akkurat som
          // Plan B-knappen (deler svaret via planBSearchCache). Før 4.12 ble
          // plan C plukket fra plan B-søkets andre forslag, og fasiten fant
          // den både 7 min for sen og umulig tidlig.
          const tIdx = firstTransferLegIdx(best);
          if (tIdx >= 0) {
            const qc = planBQueryFor(best, tIdx, q.banned);
            const afterP = qc
              ? searchPlanB([qc], planBCtx)[0]
                .then((r) => pickPlanB(planBCandidates(r, qc), qc.missedLineId))
                .then((c) => (c ? new Date(c.expectedEndTime).getTime() : null))
                .catch(() => null)
              : Promise.resolve(null);
            // Bare overgangsfilene, og høyst 5 s: svaret venter på reserven,
            // og DuckDB-veien tar 40–110 s (målt: Gausel → Sola sto fast på
            // «Sjekker …» da den ble brukt her). Uten data: som før.
            const [{ makeProb }, after] = await Promise.all([
              Promise.race([
                planMakeProb(best, resolvedStatsWindow, NO_DUCK, walkSpeedKmh / sprintSpeedKmh),
                new Promise<{ makeProb: number }>((res) => setTimeout(() => res({ makeProb: 1 }), 5000)),
              ]).catch(() => ({ makeProb: 1 })),
              afterP,
            ]);
            if (makeProb < 1 && after != null) { info.pMake = makeProb; info.nextArrMs = after; }
          }
          recordPlanBDebug(p, j, q, planBCtx, best, info);
          return info;
        } catch {
          return null;
        }
      };
      const one = (j: number): Promise<PlanBInfo | null> => {
        const leg = p.legs[j];
        const ck = `${leg.fromPlace.quay?.id}|${leg.serviceJourney?.id ?? leg.line?.id}|${leg.expectedStartTime}`;
        const hit = planBLegCache.current.get(ck);
        if (hit) return hit;
        // Høyst 15 s: et Entur-kall som henger holdt før svaret på «Sjekker …»
        // for alltid (sveipet 1.12: Sola, Værnes, buss for tog). Uten reserve
        // regnes byttet som før (worst = null → verste fall).
        const pr = Promise.race([
          fetchOne(j),
          new Promise<PlanBInfo | null>((res) => setTimeout(() => res(null), 15_000)),
        ]);
        planBLegCache.current.set(ck, pr);
        return pr;
      };
      const infos = await Promise.all(transferTargetLegs(p).map(one));
      // Verste reserve: den med senest «vanlig» ankomst — med usikkert eget
      // bytte telles det alternativet du da ender på.
      const effArr = (i: PlanBInfo) => (i.pMake != null && i.pMake < 0.8 && i.nextArrMs != null ? i.nextArrMs : i.arrMs);
      // Verste fall over byttene: den seneste reserven. Feilet én, vet vi ikke.
      const worst = infos.some((i) => i == null)
        ? null
        : infos.reduce<PlanBInfo | null>((w, i) => (!w || effArr(i!) > effArr(w) ? i : w), null);
      planBInFlight.current.delete(k);
      // Lagres selv om effekten har kjørt på nytt i mellomtiden: svaret er
      // det samme, og ellers ville forslaget stått og ventet for alltid.
      setPlanB((prev) => new Map(prev).set(k, worst));
    });
  }, [destinationLocation, tripPatterns, p80Reports, selectedModes, walkSpeedKmh, sprintSpeedKmh, mergedAway, resolvedStatsWindow]);

  // Ett-trykks-søk fra «Siste reiser»: sett stopp, tid = nå, avgang — og søk
  // på neste tick (samme triks som URL-gjenopprettingen over: setState er
  // async, og mutationFn må lese de nye verdiene).
  function runRecentTrip(from: StopSearchResult, to: StopSearchResult) {
    setFromStop(from); setFromQuery(from.stopName);
    setToStop(to); setToQuery(to.stopName);
    const date = todayISO();
    const time = roundedNow();
    setDepartDate(date);
    setDepartTime(time);
    setArriveBy(false);
    // Samme URL-oppdatering som «Finn reise» (refresh, deling, «Del reisen»)
    const params = new URLSearchParams();
    params.set("from", encodeStopForUrl(from));
    params.set("to", encodeStopForUrl(to));
    params.set("date", date);
    params.set("time", time);
    navigate(`${location}?${params.toString()}`, { replace: true });
    setTimeout(() => tripMutation.mutate(undefined), 0);
  }

  // Bytt ut ett reiseforslag (etter "bytt avgang" på et legg), behold utvidet-status
  function handlePatternChange(idx: number, newPattern: TripPattern) {
    const oldKey = patternKey(tripPatterns[idx]);
    const newKey = patternKey(newPattern);
    setTripPatterns((prev) => prev.map((p, i) => (i === idx ? newPattern : p)));
    setExpandedKeys((prev) => {
      if (!prev.has(oldKey)) return prev;
      const s = new Set(prev);
      s.delete(oldKey);
      s.add(newKey);
      return s;
    });
  }

  const canSearch = fromStop != null && toStop != null && selectedModes.length > 0;

  // Søkeskjemaet (stil «Lesbar»): tidsknappens tekst, valg av «Fremme kl.»
  // og selve søket. Skjemaet krymper til én linje når det står svar.
  // «Viktig avtale»: ÉN knapp med teksten inni (role="checkbox"), synlig både i
  // skjemaet og i oppsummeringen etter søk — byttet krever ikke nytt søk, så
  // det skal ikke ligge bak «Endre». Løfteloggen og sveipet
  // (pipeline/promises/log_promises.mjs, pipeline/usertest/sweep.mjs) klikker
  // knappen som inneholder «Viktig avtale» — 9.12 ga en Radix-avkrysning med
  // teksten UTENFOR knappen 0 av 40 svar i loggen.
  // Begge visningene (10.12): «Vis alle tall» manglet knappen og regnet alltid
  // med fire av fem dager, så den kunne anbefale en annen avgang enn enkel visning.
  const importantToggle = (
    <button
      type="button"
      role="checkbox"
      aria-checked={certainty === "high"}
      onClick={() => setCertainty(certainty === "high" ? "normal" : "high")}
      className="inline-flex h-10 items-center gap-2 px-1 text-[15px]"
    >
      <span
        aria-hidden
        className={cn(
          "grid size-5 shrink-0 place-content-center rounded-sm border border-primary",
          certainty === "high" && "bg-primary text-primary-foreground",
        )}
      >
        {certainty === "high" && <Check className="h-4 w-4" />}
      </span>
      Viktig avtale
    </button>
  );

  const whenLabel = (() => {
    const today = todayISO();
    if (!arriveBy && departDate === today && departTime === roundedNow()) return "Dra nå";
    const t = new Date();
    t.setDate(t.getDate() + 1);
    const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
    const day = departDate === today ? ""
      : departDate === tomorrow ? " i morgen"
      : " " + new Date(`${departDate}T12:00`).toLocaleDateString("nb-NO", { weekday: "short", day: "numeric", month: "short" });
    return `${arriveBy ? "Fremme kl." : "Dra kl."} ${departTime}${day}`;
  })();

  function chooseArriveBy(toArrive: boolean) {
    // «Fremme kl. nå» gir ingen mening — skyv fristen en time fram når tiden
    // står på (omtrent) nå.
    if (toArrive && !arriveBy && departDate === todayISO()) {
      const [h, m] = departTime.split(":").map(Number);
      const now = new Date();
      if (h * 60 + m <= now.getHours() * 60 + now.getMinutes() + 15) {
        const t = new Date(now.getTime() + 60 * 60000);
        t.setMinutes(Math.ceil(t.getMinutes() / 5) * 5, 0, 0);
        if (t.getDate() === now.getDate()) {
          setDepartTime(`${String(t.getHours()).padStart(2, "0")}:${String(t.getMinutes()).padStart(2, "0")}`);
        }
      }
    }
    setArriveBy(toArrive);
  }

  function runSearch() {
    // Lagre søket i URL-en (for refresh/deling og for at det består om man
    // navigerer bort og tilbake) før søket kjøres.
    if (fromStop && toStop) {
      const params = new URLSearchParams();
      params.set("from", encodeStopForUrl(fromStop));
      params.set("to", encodeStopForUrl(toStop));
      params.set("date", departDate);
      params.set("time", departTime);
      if (arriveBy) params.set("arriveBy", "1");
      navigate(`${location}?${params.toString()}`, { replace: true });
    }
    setEditSearch(false);
    setShowWhen(false);
    tripMutation.mutate(undefined);
  }

  const searchCollapsed = tripPatterns.length > 0 && !editSearch && !showFilters
    && !tripMutation.isError && fromStop != null && toStop != null;

  return (
    <Layout>
      <div className="space-y-4 animate-in fade-in duration-500">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {/* Overskrift uten forklarende ingress (Emilie 8.12). Hvordan vi
              regner står som én linje under reiseforslagene. */}
          <h2 className="mr-auto text-[28px] md:text-[34px] leading-tight font-extrabold tracking-[-0.01em] text-fjord">
            {simple ? "Forsinket i dag også?" : "Reiseplanlegger"}
          </h2>
          <button
            type="button"
            className="text-sm font-medium underline underline-offset-4 decoration-foreground/30 hover:decoration-foreground"
            aria-pressed={!simple}
            onClick={() => setSimple(!simple)}
            title={simple ? "Vis persentiler, prosenter og alle reiseforslag" : "Tilbake til den enkle visningen"}
          >
            {simple ? "Vis alle tall" : "Enkel visning"}
          </button>
          <button
            type="button"
            className="text-sm font-medium underline underline-offset-4 decoration-foreground/30 hover:decoration-foreground"
            aria-expanded={showSettings}
            onClick={() => setShowSettings(!showSettings)}
          >
            Innstillinger
          </button>
        </div>

        {showSettings && (
          <TripSettings
            byttetid={byttetid}
            setByttetid={setByttetid}
            onByttetidCommit={() => {
              // Byttetiden endrer hvilke reiser Entur gir: søk på nytt med en
              // gang (etter en kort pause, så mutationFn leser den nye verdien).
              window.clearTimeout(byttetidTimer.current);
              if (tripPatterns.length > 0) {
                byttetidTimer.current = window.setTimeout(() => tripMutation.mutate(undefined), 600);
              }
            }}
            runIfNeeded={runIfNeeded} setRunIfNeeded={setRunIfNeeded}
            wheelchair={wheelchairAccessible} setWheelchair={setWheelchairAccessible}
            hasResults={tripPatterns.length > 0}
            onClose={() => setShowSettings(false)}
          />
        )}

        {/* Søkeskjemaet (Emilie 8.12, stil «Lesbar»): bygget som hos Entur,
            Ruter og Citymapper — bare Fra og Til synes, med etiketten inne i
            feltet; tiden er ÉN knapp som åpner valgene; «Viktig avtale» er én
            avkrysning i samme størrelse som resten. Etter søket krymper
            skjemaet til én linje med «Endre». */}
        {searchCollapsed ? (
          <div className="space-y-1">
          <div className="flex items-center gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="min-w-0 flex-1">
              <div className="truncate text-[16px] font-bold">
                {fromStop?.stopName} <span className="font-normal text-muted-foreground">→</span> {toStop?.stopName}
              </div>
              <div className="text-sm text-muted-foreground">
                {whenLabel}
              </div>
            </div>
            <button
              type="button"
              className="shrink-0 font-medium underline underline-offset-4 decoration-foreground/40 hover:decoration-foreground"
              onClick={() => setEditSearch(true)}
            >
              Endre
            </button>
          </div>
          {importantToggle}
          </div>
        ) : (
        <Card>
          <CardContent className="p-4 space-y-3">
            <div className="relative grid gap-2 md:grid-cols-2 md:gap-12">
              <StopSearch label="Fra" value={fromStop} onSelect={(s) => { setFromStop(s); setFromQuery(s.stopName); }} externalQuery={fromQuery} focusHint={toStop} />
              <StopSearch label="Til" value={toStop} onSelect={(s) => { setToStop(s); setToQuery(s.stopName); }} externalQuery={toQuery} focusHint={fromStop} />
              <button
                type="button"
                onClick={swapDirection}
                title="Bytt retning"
                aria-label="Bytt retning"
                className="absolute right-2 top-1/2 z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border-2 bg-card hover:bg-muted md:right-auto md:left-1/2 md:-translate-x-1/2"
              >
                <ArrowUpDown className="h-4 w-4 md:rotate-90" />
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-expanded={showWhen}
                onClick={() => setShowWhen(!showWhen)}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-md border-2 bg-card px-3 text-[15px]",
                  showWhen ? "border-foreground" : "border-border hover:bg-muted",
                )}
              >
                <Clock className="h-4 w-4 text-muted-foreground" />
                {whenLabel}
              </button>
              <button
                type="button"
                aria-expanded={showFilters}
                onClick={() => setShowFilters(!showFilters)}
                className={cn(
                  "inline-flex h-10 items-center gap-2 rounded-md border-2 bg-card px-3 text-[15px]",
                  showFilters ? "border-foreground" : "border-border hover:bg-muted",
                )}
              >
                <SlidersHorizontal className="h-4 w-4 text-muted-foreground" />
                {showFilters ? "Skjul filtre" : "Filtre"}
              </button>
              {/* Hvor sikker vil du være? Styrer bare anbefalingen (P80 eller
                  P95), i begge visningene — krever ikke nytt søk. */}
              {importantToggle}
            </div>

            {showWhen && (
              <div className="space-y-3 border-t pt-3">
                <div className="flex gap-5 border-b" role="group" aria-label="Tiden gjelder">
                  {([["arrive", "Fremme kl."], ["depart", "Dra kl."]] as const).map(([v, label]) => {
                    const on = (v === "arrive") === arriveBy;
                    return (
                      <button
                        key={v}
                        type="button"
                        aria-pressed={on}
                        onClick={() => chooseArriveBy(v === "arrive")}
                        className={cn(
                          "-mb-px border-b-2 py-2 text-[15px]",
                          on ? "border-foreground font-bold" : "border-transparent text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <div className="flex max-w-md items-center gap-2">
                  <Input
                    type="date"
                    aria-label="Dato"
                    value={departDate}
                    onChange={(e) => setDepartDate(e.target.value)}
                    className="h-11 min-w-0 flex-1 text-base md:text-base"
                  />
                  <Input
                    type="time"
                    aria-label="Klokkeslett"
                    value={departTime}
                    onChange={(e) => setDepartTime(e.target.value)}
                    className="h-11 w-[7.5rem] text-base md:text-base"
                    step="300"
                  />
                  {/* «Nå» hopper tilbake til dagens dato og klokka nå — nyttig
                      når du har bladd fram i tid og vil tilbake til start. */}
                  <Button
                    variant="secondary"
                    className="h-11 shrink-0 px-3"
                    title="Sett dato og tid til nå"
                    onClick={() => {
                      setArriveBy(false);
                      setDepartDate(todayISO());
                      setDepartTime(roundedNow());
                    }}
                  >
                    Nå
                  </Button>
                </div>
              </div>
            )}

            {/* Advanced filters — collapsible */}
            {showFilters && (
              <div className="border-t pt-4 space-y-4 animate-in slide-in-from-top-2 duration-200">
                {/* Transport modes */}
                <div>
                  <Label className="text-xs text-muted-foreground mb-2 block">Transportmidler</Label>
                  <div className="flex flex-wrap gap-2">
                    {TRANSPORT_MODE_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        onClick={() => toggleMode(opt.value)}
                        className={cn(
                          "px-3 py-1.5 rounded-[3px] text-xs font-medium border transition-colors",
                          selectedModes.includes(opt.value)
                            ? "bg-primary text-primary-foreground border-primary"
                            : "bg-muted/50 text-muted-foreground border-border hover:bg-muted",
                        )}
                      >
                        {opt.label}
                      </button>
                    ))}
                  </div>
                </div>

                <p className="text-xs text-muted-foreground">
                  Tid til å bytte, «Løp hvis du må» og universell utforming står under{" "}
                  <button type="button" className="underline underline-offset-2" onClick={() => setShowSettings(true)}>Innstillinger</button>.
                </p>
                <div className="grid gap-4 grid-cols-2 md:grid-cols-4">
                  {/* Max transfers */}
                  <div>
                    <Label className="text-xs text-muted-foreground">Maks overganger</Label>
                    <Select value={maxTransfers} onValueChange={setMaxTransfers}>
                      <SelectTrigger className="h-9 text-sm">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="any">Ubegrenset</SelectItem>
                        <SelectItem value="0">Direkte</SelectItem>
                        <SelectItem value="1">1 overgang</SelectItem>
                        <SelectItem value="2">2 overganger</SelectItem>
                        <SelectItem value="3">3 overganger</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  {/* Gangfart tilbake i Filtre (Emilie 9.12) — den endrer hvilke
                      reiser Entur gir, som de andre filtrene. Huskes fortsatt. */}
                  <div>
                    <Label className="text-xs text-muted-foreground flex items-center gap-1">
                      Gangfart
                      {/* Fri fart bak infoikonet: sykkel, løping, superkrefter. */}
                      <TapTip
                        align="start"
                        className="w-72 max-w-[calc(100vw-2rem)]"
                        content={
                          <div className="space-y-2">
                            <p className="text-[13px] font-semibold">
                              Egen fart: {String(walkSpeedKmh).replace(".", ",")} km/t
                            </p>
                            <Slider
                              value={[walkSpeedKmh]}
                              onValueChange={(v) => setWalkSpeedKmh(v[0])}
                              min={WALK_SPEED_MIN}
                              max={WALK_SPEED_MAX}
                              step={0.5}
                              aria-label="Egen fart i km/t"
                            />
                            <div className="flex justify-between text-[11px] text-muted-foreground tabular-nums">
                              <span>{WALK_SPEED_MIN} km/t</span><span>{WALK_SPEED_MAX} km/t</span>
                            </div>
                            <p className="text-[12px] text-muted-foreground">
                              For deg med sykkel eller superkrefter. Gjelder gangen til, fra og
                              mellom holdeplassene, fra neste søk.
                            </p>
                          </div>
                        }
                      >
                        <button type="button" aria-label="Egen fart" className="text-muted-foreground hover:text-foreground">
                          <Info className="h-3.5 w-3.5" />
                        </button>
                      </TapTip>
                    </Label>
                    <Select value={String(walkSpeedKmh)} onValueChange={(v) => setWalkSpeedKmh(Number(v))}>
                      <SelectTrigger className="h-9 text-sm" aria-label="Gangfart">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {Array.from(new Set([3, 4, 5, 6, 7, walkSpeedKmh])).sort((a, b) => a - b).map((v) => (
                          <SelectItem key={v} value={String(v)}>
                            {WALK_SPEED_NAMES[v] ? `${WALK_SPEED_NAMES[v]} (${v} km/t)` : `${String(v).replace(".", ",")} km/t`}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                {/* Statistikkperiode — hvilke historiske dager tallene bygger på.
                    Alt annet enn «Samme dagtype» OVERSTYRER dagtype-låsen. */}
                <div className="border-t pt-4">
                  <Label className="text-xs text-muted-foreground mb-2 block flex items-center gap-1">
                    <Calendar className="h-3 w-3" />
                    Statistikkperiode (påvirker kun forsinkelsestallene, ikke hvilke reiser Entur foreslår)
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {([
                      { type: "all" as const, label: "Samme dagtype" },
                      { type: "days" as const, value: 7, label: "Siste 7 dager" },
                      { type: "days" as const, value: 30, label: "Siste 30 dager" },
                      { type: "days" as const, value: 90, label: "Siste 90 dager" },
                      { type: "weekday" as const, label: "Ukedager" },
                      { type: "weekend" as const, label: "Helg" },
                      { type: "custom" as const, label: "Egne datoer" },
                    ] as const).map((opt) => {
                      const isActive = statsTimeWindow.type === opt.type &&
                        (opt.type !== "days" || statsTimeWindow.value === opt.value);
                      return (
                        <button
                          key={`${opt.type}-${opt.type === "days" ? opt.value : ""}`}
                          onClick={() => {
                            if (opt.type === "days") {
                              setStatsTimeWindow({ type: "days", value: opt.value });
                            } else {
                              setStatsTimeWindow({ type: opt.type });
                            }
                          }}
                          className={cn(
                            "px-3 py-1.5 rounded-[3px] text-xs font-medium border transition-colors",
                            isActive
                              ? "bg-primary text-primary-foreground border-primary"
                              : "bg-muted/50 text-muted-foreground border-border hover:bg-muted",
                          )}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-2 leading-snug">
                    {statsWindowOverrides
                      ? <>Du har valgt periode selv — tallene regnes fra {describeWindow(resolvedStatsWindow)} i stedet for å låses til dagtypen for reisedatoen.</>
                      : `Standard: tallene bygger kun på dager med samme dagtype som reisedatoen (${DAY_TYPE_LABELS[tripDayType] ?? tripDayType}).`}
                  </p>
                  {statsTimeWindow.type === "custom" && (
                    <div className="flex gap-3 mt-3">
                      <div>
                        <Label className="text-xs text-muted-foreground">Fra dato</Label>
                        <Input
                          type="date"
                          value={statsTimeWindow.dateFrom ?? ""}
                          onChange={(e) => setStatsTimeWindow((prev) => ({ ...prev, dateFrom: e.target.value }))}
                          className="h-9 text-sm"
                        />
                      </div>
                      <div>
                        <Label className="text-xs text-muted-foreground">Til dato</Label>
                        <Input
                          type="date"
                          value={statsTimeWindow.dateTo ?? ""}
                          onChange={(e) => setStatsTimeWindow((prev) => ({ ...prev, dateTo: e.target.value }))}
                          className="h-9 text-sm"
                        />
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* «Finn reise» sist, etter tids- og filtervalgene. */}
            <div className="flex md:justify-end">
              <Button
                onClick={runSearch}
                disabled={!canSearch || tripMutation.isPending}
                className="h-11 w-full text-base font-bold md:w-auto md:px-10"
              >
                {tripMutation.isPending ? "Leter..." : "Finn reise"}
              </Button>
            </div>

            {tripMutation.isError && (
              <p className="text-destructive text-sm flex items-center gap-1">
                <AlertTriangle className="h-4 w-4" />
                {tripErrorText(tripMutation.error)}
              </p>
            )}
          </CardContent>
        </Card>
        )}

        {tripMutation.isPending && tripPatterns.length === 0 && (
          <div className="flex justify-center py-8">
            <BusLoading label="Leter etter reiseforslag" scale={0.7} />
          </div>
        )}

        {/* Ny bruker: skjemaet alene viser ikke hva siden kan. Ett trykk på et
            eksempel gir et ekte svar («Dra kl. …») med en gang. Vises bare før
            første søk og når det ikke finnes siste reiser. */}
        {tripPatterns.length === 0 && !tripMutation.isPending && !tripMutation.isSuccess
          && recentTrips.length === 0 && !fromStop && !toStop && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground">Prøv et eksempel – fra nå</div>
            <div className="flex flex-wrap gap-2">
              {EXAMPLE_TRIPS.map(([from, to]) => (
                <button
                  key={`${from.stopRef}>${to.stopRef}`}
                  type="button"
                  className="rounded-[3px] border bg-card px-3 py-1.5 text-sm hover:bg-muted text-left"
                  onClick={() => runRecentTrip(from, to)}
                >
                  {from.stopName} <ArrowRight className="inline h-3 w-3 mx-0.5 -mt-0.5" /> {to.stopName}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Siste reiser — ett trykk søker samme strekning fra nå. Vises bare
            når det ikke står reiseforslag på skjermen. */}
        {tripPatterns.length === 0 && !tripMutation.isPending && recentTrips.length > 0 && (
          <div className="space-y-2">
            <div className="text-xs font-medium text-muted-foreground flex items-center gap-1.5">
              <History className="h-3.5 w-3.5" /> Siste reiser
            </div>
            <div className="flex flex-wrap gap-2">
              {recentTrips.map((t) => (
                <div key={`${t.from.stopRef}>${t.to.stopRef}`} className="inline-flex items-stretch rounded-[3px] border bg-card text-sm overflow-hidden">
                  <button
                    className="px-3 py-1.5 hover:bg-muted text-left"
                    title={`Søk ${t.from.stopName} → ${t.to.stopName} fra nå`}
                    onClick={() => runRecentTrip(t.from, t.to)}
                  >
                    {t.from.stopName} <ArrowRight className="inline h-3 w-3 mx-0.5 -mt-0.5" /> {t.to.stopName}
                  </button>
                  <button
                    className="px-2 border-l hover:bg-muted text-muted-foreground"
                    title={`Motsatt vei: ${t.to.stopName} → ${t.from.stopName}`}
                    aria-label="Søk motsatt vei"
                    onClick={() => runRecentTrip(t.to, t.from)}
                  >
                    <ArrowUpDown className="h-3.5 w-3.5 rotate-90" />
                  </button>
                  <button
                    className="px-2 border-l hover:bg-muted text-muted-foreground"
                    aria-label="Fjern fra siste reiser"
                    title="Fjern"
                    onClick={() => setRecentTrips(removeRecentTrip(t.from.stopRef, t.to.stopRef))}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Results */}
        {tripPatterns.length > 0 && (
          <div className="space-y-4">
            {simple && (
              <EstimateToggle on={estimatePref.on} level={estimatePref.level} onChange={setEstimatePref} />
            )}
            {simple ? (() => {
              const ans = simpleAnswer;
              const how = certainty === "high" ? "nesten alltid" : "fire av fem dager";
              const t = (ms: number) => formatTime(new Date(ms).toISOString());
              if (!ans || ans.kind === "pending") {
                return (
                  <div className="rounded-lg border bg-card p-4 flex items-center gap-3 text-sm text-muted-foreground">
                    <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                    <span>
                      Sjekker hvor ofte avgangene har holdt de siste ukene …
                      {ans && ans.total > 1 && <span className="ml-1 font-mono text-xs">({ans.done} av {ans.total})</span>}
                    </span>
                  </div>
                );
              }
              // Bare kortene: det anbefalte ligger øverst og er merket. Svaret i
              // tekst («Dra kl. … Ta … Stramt bytte …») er fjernet 2026-12-07
              // (Emilie: «kan vi droppe det?»); plan B vises i kortet.
              if (ans.kind === "pick") return null;
              const best = ans.kind === "none-in-time" && ans.bestIdx != null ? tripPatterns[ans.bestIdx] : null;
              return (
                <div className="border-l-[6px] border-amber-500 bg-card pl-4 pr-3 py-3 text-[15px] space-y-2">
                  <p className="font-semibold">
                    {ans.kind === "none-in-time"
                      ? `Ingen av forslagene er sikre nok på å nå frem før ${t(arrivalDeadline!)}.`
                      : "Vi har ikke data om disse avgangene, så vi kan ikke si hvor ofte de holder."}
                  </p>
                  <p>
                    {ans.kind === "none-in-time"
                      ? best && ans.bestP != null
                        ? <>Best er kl. {formatTime(best.expectedStartTime)}: fremme i tide {frequencyWords(ans.bestP)}. Prøv en tidligere avgang{certainty === "high" ? ", eller ta bort «Viktig avtale» hvis litt risiko er greit" : ""}.</>
                        : "Prøv en tidligere avgang."
                      : "Alle forslagene står under, med Entur sine rutetider."}
                  </p>
                </div>
              );
            })() : (
          <>
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h3 className="text-lg font-semibold">
                {tripPatterns.length - mergedAway.size} reiseforslag
                {(duckData?.size ?? 0) > 0 && (
                  <span className="text-sm font-normal text-muted-foreground ml-2">
                    med historiske forsinkelsesdata
                  </span>
                )}
              </h3>
              <div className="inline-flex rounded-md border p-0.5 text-xs" role="group" aria-label="Sortering">
                <button
                  aria-pressed={sortMode === "departure"}
                  onClick={() => setSortMode("departure")}
                  className={cn("px-2.5 py-1 rounded", sortMode === "departure" ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                >
                  Avgang
                </button>
                <button
                  aria-pressed={sortMode === "safe"}
                  onClick={() => setSortMode("safe")}
                  title={certainty === "high" ? "Sorter etter når du er fremme 19 av 20 dager (P95), med overgangsrisiko regnet inn. Forslag som ikke er ferdig beregnet havner nederst." : "Sorter etter når du er fremme 4 av 5 dager (P80), med overgangsrisiko regnet inn. Forslag som ikke er ferdig beregnet havner nederst."}
                  className={cn("px-2.5 py-1 rounded inline-flex items-center gap-1", sortMode === "safe" ? "bg-primary text-primary-foreground" : "hover:bg-muted")}
                >
                  Trygg ankomst
                </button>
              </div>
              {/* Persentil-velger: styrer hvilke estimatkolonner som vises per stopp */}
              <div className="flex items-center gap-3 text-xs">
                <span className="text-muted-foreground">Vis estimater:</span>
                {([
                  ["p50", "~P50", "text-amber-500", "Median — halvparten av avgangene er innenfor"],
                  ["p80", "P80", "text-red-500/80", "4 av 5 avganger er innenfor"],
                  ["p95", "P95", "text-violet-500/80", "19 av 20 avganger er innenfor"],
                ] as const).map(([key, label, color, title]) => (
                  <label key={key} className="flex items-center gap-1.5 cursor-pointer" title={title}>
                    <Checkbox
                      checked={showPct[key]}
                      onCheckedChange={(c) =>
                        setShowPct((prev) => ({ ...prev, [key]: c === true }))
                      }
                    />
                    <span className={cn("font-mono", color)}>{label}</span>
                  </label>
                ))}
              </div>
            </div>
            {arrivalDeadline != null && safeVerdict && (() => {
              const t = (ms: number) => formatTime(new Date(ms).toISOString());
              // Samme ord og grenser som frequencyWords()/ON_TIME_TARGET (80 % og 95 %).
              const how = certainty === "high" ? "nesten alltid" : "fire av fem dager";
              const pct = (p: number) => `${Math.round(p * 100)} %`;
              if (safeVerdict.kind === "latest") {
                const board = safestKey ? boardingSentence(p80Reports.get(safestKey), certainty) : null;
                const hint = safeVerdict.saferHint;
                return (
                  <div className="border-l-[6px] border-foreground bg-card pl-3 pr-3 py-2 text-[15px] leading-snug">
                    <strong>Dra senest {t(safeVerdict.depMs)}</strong> for å være fremme innen {t(arrivalDeadline)} {how}
                    {safeVerdict.pOnTime != null || safeVerdict.arrMs != null ? <> (</> : null}
                    {safeVerdict.pOnTime != null && <>i tide {pct(safeVerdict.pOnTime)} av dagene</>}
                    {safeVerdict.pOnTime != null && safeVerdict.arrMs != null && ", "}
                    {safeVerdict.arrMs != null && <>{certainty === "high" ? "P95" : "P80"}-ankomst {t(safeVerdict.arrMs)}</>}
                    {safeVerdict.pOnTime != null || safeVerdict.arrMs != null ? ")" : null}.
                    {hint && <> Kl. {t(hint.depMs)} er tryggere: i tide {pct(hint.pOnTime)} av dagene.</>}
                    {board && <> {board}</>}
                  </div>
                );
              }
              const best = safeVerdict.bestIdx != null ? tripPatterns[safeVerdict.bestIdx] : null;
              return (
                <div className="border-l-[6px] border-amber-500 bg-card pl-3 pr-3 py-2 text-[15px] leading-snug">
                  Ingen av forslagene på lista er fremme innen {t(arrivalDeadline)} {how}.
                  {best && safeVerdict.bestP != null && <> Best er kl. {formatTime(best.expectedStartTime)}: i tide {pct(safeVerdict.bestP)} av dagene.</>}
                  {" "}Prøv «Tidligere avganger»{certainty === "high" ? ", eller ta bort «Viktig avtale»" : ""}.
                </div>
              );
            })()}
          </>
            )}
            {pageCursors.prev && (!simple || showAllSimple || simpleAnswer?.kind === "none-in-time") && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={tripMutation.isPending}
                onClick={() => tripMutation.mutate({ cursor: pageCursors.prev!, dir: "earlier" })}
              >
                <ChevronUp className="h-4 w-4 mr-1.5" />
                {tripMutation.isPending ? "Leter..." : "Tidligere avganger"}
              </Button>
            )}
            {(() => {
              const order = simple ? simpleOrder : displayOrder;
              return [...order.filter((i) => !mergedAway.has(patternKey(tripPatterns[i]))),
                ...order.filter((i) => mergedAway.has(patternKey(tripPatterns[i])))];
            })().map((i, pos) => {
              const pattern = tripPatterns[i];
              const pk = patternKey(pattern);
              // Enkel visning viser tre kort, men ALLE må monteres: det er
              // kortene som regner ut og rapporterer ankomsttidene anbefalingen
              // velger mellom. De øvrige skjules bare — også forslag med samme
              // tog som et annet kort (mergedAway), som alltid ligger bakerst.
              const hiddenInSimple = mergedAway.has(pk) || (simple && !showAllSimple && pos >= 3);
              return (
              <div key={pk} className={hiddenInSimple ? "hidden" : undefined}>
              <TripCard
                key={pk}
                pattern={pattern}
                index={i}
                safest={safestKey === pk}
                safestMode={arrivalDeadline != null ? "latest" : "earliest"}
                onP80Report={(r) =>
                  setP80Reports((prev) => {
                    // ALLE feltene anbefalingen leser må med i likhetstesten. Før
                    // 2026-11-24 manglet hasPlanB og pOnTime: kom plan B (eller
                    // feilet med 429) uten å flytte ankomsttidene, ble oppdateringen
                    // kastet — anbefalingen sto på «11 av 19» for alltid, og en ny
                    // pOnTime fra plan B kunne bli borte uten at noe syntes.
                    const old = prev.get(pk);
                    if (old && reportKey(old) === reportKey(r)) return prev;
                    const next = new Map(prev);
                    next.set(pk, r);
                    return next;
                  })
                }
                duckStats={duckData}
                statsWindow={resolvedStatsWindow}
                windowOverrides={statsWindowOverrides}
                transferMarginMin={transferMarginMin}
                walkSpeedKmh={walkSpeedKmh}
                sprintSpeedKmh={sprintSpeedKmh}
                duckReady={duckReady}
                duckQuery={duckQuery}
                expanded={expandedKeys.has(patternKey(pattern))}
                onToggleExpanded={() => {
                  const k = patternKey(pattern);
                  setExpandedKeys((prev) => {
                    const s = new Set(prev);
                    if (s.has(k)) s.delete(k);
                    else s.add(k);
                    return s;
                  });
                }}
                onPatternChange={(newPattern) => handlePatternChange(i, newPattern)}
                destination={destinationLocation}
                selectedModes={selectedModes}
                gapMap={gapResults.get(patternKey(pattern))}
                showPct={simple
                  ? { p50: false, p80: certainty === "normal", p95: certainty === "high" }
                  : showPct}
                simple={simple}
                certainty={certainty}
                recommended={simple && simpleAnswer?.kind === "pick" && simpleAnswer.idx === i}
                deadlineMs={arrivalDeadline}
                planB={planB.get(pk)}
                risky={risky}
                twin={twinInfo.get(pk)}
                estimate={simple && estimatePref.on ? estimatePref.level : null}
              />
              </div>
              );
            })}
            {simple && !showAllSimple && tripPatterns.length - mergedAway.size > 3 && (
              <Button variant="outline" size="sm" className="w-full" onClick={() => setShowAllSimple(true)}>
                <ChevronDown className="h-4 w-4 mr-1.5" />
                Vis {tripPatterns.length - mergedAway.size - 3} andre forslag
              </Button>
            )}
            {pageCursors.next && (!simple || showAllSimple || tripPatterns.length - mergedAway.size <= 3) && (
              <Button
                variant="outline"
                size="sm"
                className="w-full"
                disabled={tripMutation.isPending}
                onClick={() => tripMutation.mutate({ cursor: pageCursors.next!, dir: "later" })}
              >
                <ChevronDown className="h-4 w-4 mr-1.5" />
                {tripMutation.isPending ? "Leter..." : "Senere avganger"}
              </Button>
            )}
          </div>
        )}

        {tripPatterns.length === 0 && !tripMutation.isPending && tripMutation.isSuccess && (
          <Card>
            <CardContent className="py-12 text-center text-muted-foreground">
              <p>
                {fromStop && toStop && fromStop.stopRef === toStop.stopRef
                  ? "Fra og til er samme sted – velg et annet mål."
                  : /^0[0-4]:/.test(departTime)
                    // Natt (Lillehammer → Gjøvik fremme 02:00): «juster filtrene» hjelper ikke.
                    ? `Fant ingen reiser rundt kl. ${departTime}. Mange steder går det ikke noe om natten – prøv et tidspunkt tidligere på kvelden eller fra kl. 06.`
                    : "Ingen reiseforslag funnet. Prøv andre stoppesteder eller juster filtrene."}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Methodology info box — i enkel visning bak en lenke */}
        {simple && (
          <button
            type="button"
            className="text-sm text-primary hover:underline inline-flex items-center gap-1.5"
            aria-expanded={showMethod}
            onClick={() => setShowMethod(!showMethod)}
          >
            <Info className="h-4 w-4" />
            {showMethod ? "Skjul hvordan vi regner" : "Hvordan vet dere det?"}
          </button>
        )}
        {simple && showMethod && (
          <Card>
            <CardContent className="pt-5 pb-4 text-sm space-y-2">
              <p>
                Entur publiserer når hver buss, bane og båt faktisk gikk fra hvert stopp. Vi samler det
                opp hver natt. Når du søker, ser vi på de samme avgangene de siste ukene (bare hverdager
                hvis du reiser på en hverdag, osv.) og teller hvor ofte de var i rute, og hvor ofte du
                ville rukket byttet.
              </p>
              <p>
                <strong>Fire av fem dager</strong> betyr at du hadde vært fremme i tide på minst fire av
                fem slike dager. <strong>Nesten alltid</strong> betyr 19 av 20. Er et bytte usikkert, er
                det regnet med – også hva som skjer om du mister det og tar neste avgang.
              </p>
              <p>
                <strong>Når vi har lite data om et bytte</strong>, anslår vi det ut fra hvor presise de to
                linjene er hver for seg. <strong>Bybanen</strong> finnes nesten ikke i sanntidsdataene, så
                der bruker vi Bybanen AS sine egne tall (99,3 % i rute på linje 1 i 2023). Mangler vi
                målinger for en linje, anslår vi den ut fra lignende linjer (samme type og lengde), og
                kortet sier det. Finnes ingen slike, vises rutetiden.
              </p>
              <p>
                <strong>Anbefalingen</strong> er den seneste avgangen som er fremme i tide fire av fem
                dager – med «Viktig avtale» nesten alltid (19 av 20). Er en avgang litt tidligere
                mye sikrere, står den rett under.
              </p>
              <p className="text-muted-foreground">
                Det er historikk, ikke en garanti: ulykker, vær og streik kan alltid gi dårligere dager.
                Vil du se alle tallene, trykk «Vis alle tall» øverst, eller les{" "}
                <a href="/metode" className="text-primary hover:underline">metodesiden</a>.
              </p>
            </CardContent>
          </Card>
        )}
        {!simple && (
        <Card className="bg-muted/20 border-muted">
          <CardContent className="pt-5 pb-4 text-xs text-muted-foreground space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <Info className="h-4 w-4 text-primary" />
                Slik beregner vi tallene
              </h3>
              <div className="flex items-center gap-2">
                {/* Vanlig tekst (stil «Lesbar», 10.12) — rødt bare når noe er galt. */}
                <span className={cn(
                  "flex items-center gap-1 text-xs",
                  !duckReady && !duckLoading && !duckIdle ? "text-destructive" : "text-muted-foreground",
                )}>
                  <Database className="h-3 w-3" />
                  {duckReady
                    ? "Statistikk klar"
                    : duckLoading
                    ? "Laster statistikk…"
                    : duckIdle && filesCoverEverything
                    ? "Statistikk fra ferdigberegnede filer"
                    : duckIdle
                    ? "Statistikk lastes ved søk"
                    : "Statistikk utilgjengelig akkurat nå"}
                </span>
                {!duckReady && !duckLoading && !duckIdle && (
                  <button
                    type="button"
                    onClick={duckRetry}
                    className="text-[10px] text-primary hover:underline"
                    title="Prøv å laste de historiske dataene på nytt"
                  >
                    Prøv igjen
                  </button>
                )}
                {duckObservationCount > 0 && (
                  <span className="text-[10px] text-muted-foreground/70">
                    {duckObservationCount.toLocaleString("nb-NO")} obs.
                  </span>
                )}
                {dataRange && (
                  <span
                    className="text-[10px] text-muted-foreground/70"
                    title="Perioden vi har rådata for — alle 'N dager'-tall i statistikken er begrenset av dette."
                  >
                    Datagrunnlag:{" "}
                    {new Date(dataRange.min).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                    –
                    {new Date(dataRange.max).toLocaleDateString("nb-NO", { day: "numeric", month: "short" })}
                  </span>
                )}
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-2">
              {/* Reiseforslag */}
              <div className="space-y-1">
                <p className="font-medium text-foreground/80">Reiseforslag</p>
                <p>Hentet fra Entur Journey Planner API v3 (NLOD 2.0). Tidene er Enturs: sanntidsprognosen når avgangen har sanntid, ellers rutetiden.</p>
              </div>

              {/* Estimert tid */}
              <div className="space-y-1">
                <p className="font-medium text-foreground/80 flex items-center gap-1">
                  <span className="text-amber-500 font-mono">~HH:MM</span> Estimert tid
                </p>
                <p>Uten sanntid: rutetid + median historisk forsinkelse (P50) for avgangen ved det aktuelle stoppet. Med sanntid: Enturs prognose, justert for hvor mye prognosene vanligvis bommer — historikken legges ikke oppå, for prognosen vet allerede om bussen er sen i dag. Regnet ut direkte i nettleseren din — ingen tall sendes til en server.</p>
              </div>

              {/* Sannsynlighet for overgang */}
              <div className="space-y-1">
                <p className="font-medium text-foreground/80 flex items-center gap-1">
                  <span className="text-green-600 font-mono">X%</span> Sannsynlighet for å rekke bytte
                </p>
                <p>Telt opp dag for dag i historikken: for hver historisk dag ({statsWindowOverrides ? "innenfor valgte datoer" : "med samme dagtype"}) der begge dine avganger faktisk gikk, måler vi det faktiske gapet mellom ankomst og neste avgang, og teller hvor mange dager marginen var stor nok (inkl. din gangtid). Avgangen din gjenkjennes på tvers av dager via en stabil avgangs-ID — eller eksakt rutetid når ID-en er fersk. Har vi få dager på din egen avgang, viser vi i tillegg <em>sammenlignbare</em> naboavganger; begge tallene står side om side i overgangsanalysen med antall dager, så du ser hvor sikkert grunnlaget er. Se <a href="/metode#overgang" className="text-primary hover:underline">metodesiden</a> for detaljer.</p>
              </div>

              {/* P80 punktlighet */}
              <div className="space-y-1">
                <p className="font-medium text-foreground/80 flex items-center gap-1">
                  <span className="text-muted-foreground font-mono">P80</span> Punktlighet
                </p>
                <p>
                  Tiden du er fremme innen 4 av 5 dager (P95: 19 av 20). Har reisen
                  overganger, er dagene du <em>mister</em> et bytte regnet med: da tar du
                  plan B, og de dagene teller med plan Bs ankomst. Uten plan B, og når du
                  mister byttet mer enn 1 av 5 dager, finnes ikke tallet; da sier merket
                  «P80: mister byttet» (se overgangsanalysen). «Dra senest» og «Senest
                  trygge» er det samme valget som i enkel visning: den seneste avgangen som er
                  fremme i tide fire av fem dager, med «Viktig avtale» 19 av 20.
                  Regnet ut fra de rå historiske observasjonene, direkte i nettleseren din.
                </p>
              </div>
            </div>

            <div className="border-t pt-3 space-y-2">
              <div className="flex items-start gap-2">
                <CheckCircle className="h-3 w-3 text-green-500 mt-0.5 flex-shrink-0" />
                <p><strong>Datakilde:</strong> Sanntidsdata fra SIRI ET (Entur). Forsinkelse = faktisk tid − planlagt tid. Buss, ekspressbuss, T-bane, trikk og bybane, tog, båt og fly har forsinkelsesdata. Mangler vi målinger for en linje, anslår vi den ut fra lignende linjer (samme type og lengde) og merker tiden med «~». Finnes ingen slike, står det «mangler data», og tiden er rutetiden.</p>
              </div>
              <div className="flex items-start gap-2">
                <Calendar className="h-3 w-3 text-primary mt-0.5 flex-shrink-0" />
                <p><strong>Periode:</strong>{" "}
                  {statsWindowOverrides
                    ? "Du har valgt statistikkperiode selv under «Filtre». Alle forsinkelsestall på siden regnes fra de valgte datoene — de er ikke lenger låst til dagtypen for reisedatoen."
                    : `Tallene bygger kun på historiske dager med samme dagtype som reisedatoen (${DAY_TYPE_LABELS[tripDayType] ?? tripDayType}), slik at f.eks. en onsdagsreise ikke blandes med lørdagsdata. Du kan overstyre dette under «Filtre».`}
                </p>
              </div>
              <div className="flex items-start gap-2">
                <Database className="h-3 w-3 text-primary mt-0.5 flex-shrink-0" />
                <p><strong>Teknisk:</strong> Forsinkelsesdata eksporteres nattlig som ukentlige Parquet-filer (ZSTD) til Cloudflare R2, og analyseres med DuckDB-WASM direkte i nettleseren. De siste 14 ukene beholdes. Ingen data sendes tilbake til serveren.</p>
              </div>
            </div>
          </CardContent>
        </Card>
        )}
      </div>
    </Layout>
  );
}
