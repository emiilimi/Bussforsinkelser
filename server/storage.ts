import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { desc, eq, gte, lte, and, like, sql, notInArray, inArray } from "drizzle-orm";
import { resolve } from "path";
import * as schema from "@shared/schema";

// ---------------------------------------------------------------------------
// Database connection
// ---------------------------------------------------------------------------

const DB_PATH = resolve(
  process.env.DATABASE_PATH ?? "./data/bussforsinkelser.db",
);

const sqlite = new Database(DB_PATH);

// Enable WAL mode for better concurrent read performance
sqlite.pragma("journal_mode = WAL");

export const db = drizzle(sqlite, { schema });

// All vehicle modes included in aggregations. 'coach' (flybuss) is kept
// distinct from 'bus' so the trip planner can filter the two separately.
// 'ferry' is the actual vehicleMode value Skyss SIRI ET uses for boat routes
// (not 'water', which is the NeTEx/Entur transport mode name).
// "air" = fly (AVI/Avinor). Samme verdi som SIRI-standarden og Enturs Journey
// Planner bruker, så den slipper alias-håndteringen ferry/water trenger.
export const INCLUDED_MODES = ["bus", "coach", "tram", "metro", "rail", "water", "ferry", "air", "railReplacementBus"] as const;
export type VehicleMode = (typeof INCLUDED_MODES)[number];

// Day-type filter values used by the backend. 'all' (or undefined) = no filter.
export const DAY_TYPES = ["weekday", "saturday", "sunday", "holiday", "may17"] as const;
export type DayType = (typeof DAY_TYPES)[number];

/** Parse a comma-separated `?modes=` query into a validated whitelist subset. */
export function parseModes(input: string | string[] | undefined): VehicleMode[] {
  if (!input) return [...INCLUDED_MODES];
  const raw = Array.isArray(input) ? input.join(",") : input;
  if (raw === "all") return [...INCLUDED_MODES];
  const requested = raw.split(",").map((s) => s.trim().toLowerCase());
  const filtered = requested.filter((m): m is VehicleMode =>
    (INCLUDED_MODES as readonly string[]).includes(m),
  );
  return filtered.length ? filtered : [...INCLUDED_MODES];
}

/** SQL fragment listing all included vehicle modes, e.g. `'bus','coach',...`. Use as `vehicle_mode IN (${INCLUDED_MODES_SQL})`. */
export const INCLUDED_MODES_SQL = INCLUDED_MODES.map((m) => `'${m}'`).join(",");

/** Parse a comma-separated `?dayType=` query. Returns null when no filter applies. */
export function parseDayTypes(input: string | string[] | undefined): DayType[] | null {
  if (!input) return null;
  const raw = Array.isArray(input) ? input.join(",") : input;
  if (raw === "all") return null;
  const requested = raw.split(",").map((s) => s.trim().toLowerCase());
  const filtered = requested.filter((d): d is DayType =>
    (DAY_TYPES as readonly string[]).includes(d),
  );
  return filtered.length ? filtered : null;
}

/**
 * Build a Drizzle SQL condition that filters a date column by day_type categories
 * computed via SQLite strftime. Used by tables that don't store day_type explicitly
 * (e.g. dailySummary). Note: 'holiday' is NOT supported here — rows can't be
 * distinguished from regular weekdays/weekends without a stored day_type column.
 */
function dayTypeDateFilter(dayTypes: DayType[] | null | undefined, dateColSql: any) {
  if (!dayTypes || !dayTypes.length) return undefined;
  const conds: any[] = [];
  for (const dt of dayTypes) {
    if (dt === "weekday") conds.push(sql`CAST(strftime('%w', ${dateColSql}) AS INT) BETWEEN 1 AND 5`);
    else if (dt === "saturday") conds.push(sql`CAST(strftime('%w', ${dateColSql}) AS INT) = 6`);
    else if (dt === "sunday") conds.push(sql`CAST(strftime('%w', ${dateColSql}) AS INT) = 0`);
    else if (dt === "may17") conds.push(sql`${dateColSql} LIKE '%-05-17'`);
    // 'holiday' silently dropped — can't filter without a day_type column.
  }
  if (!conds.length) return undefined;
  return conds.length === 1 ? conds[0] : sql.join(conds, sql` OR `);
}

// ---------------------------------------------------------------------------
// Summary
// ---------------------------------------------------------------------------

/** Aggregate multiple rows from daily_summary into a single combined row. */
function aggregateSummaryRows(
  rows: Array<{
    date: string;
    operator: string;
    vehicleMode: string;
    avgDelayMin: number | null;
    pctOnTime: number | null;
    pctDelayed10plus: number | null;
    totalJourneys: number | null;
    totalCancellations: number | null;
  }>,
): {
  date: string;
  operator: string;
  vehicleMode: string;
  avgDelayMin: number | null;
  pctOnTime: number | null;
  pctDelayed10plus: number | null;
  totalJourneys: number | null;
  totalCancellations: number | null;
} | null {
  if (rows.length === 0) return null;
  if (rows.length === 1) return rows[0];
  let totalJourneys = 0;
  let totalCancellations = 0;
  let sumDelay = 0;
  let sumPctOnTime = 0;
  let sumPct10late = 0;
  let weightedCount = 0;
  for (const r of rows) {
    const w = r.totalJourneys ?? 0;
    totalJourneys += w;
    totalCancellations += r.totalCancellations ?? 0;
    if (w > 0) {
      sumDelay += (r.avgDelayMin ?? 0) * w;
      sumPctOnTime += (r.pctOnTime ?? 0) * w;
      sumPct10late += (r.pctDelayed10plus ?? 0) * w;
      weightedCount += w;
    }
  }
  return {
    date: rows[0].date,
    operator: "alle",
    vehicleMode: "all",
    avgDelayMin: weightedCount > 0 ? Math.round((sumDelay / weightedCount) * 100) / 100 : null,
    pctOnTime: weightedCount > 0 ? Math.round((sumPctOnTime / weightedCount) * 10) / 10 : null,
    pctDelayed10plus: weightedCount > 0 ? Math.round((sumPct10late / weightedCount) * 10) / 10 : null,
    totalJourneys,
    totalCancellations,
  };
}

/**
 * getDailySummary — operators[] = [] means no filter (all operators, aggregated).
 * Single operator in array returns that operator's row.
 * Multiple operators: returns aggregated row.
 */
export async function getDailySummary(date: string, operators: string[] = []) {
  const rows = await db
    .select()
    .from(schema.dailySummary)
    .where(
      and(
        eq(schema.dailySummary.date, date),
        operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
        inArray(schema.dailySummary.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
      ),
    )
    .all();
  return aggregateSummaryRows(rows);
}

export async function getLatestSummary(operators: string[] = []) {
  // Get the latest date available
  const latestDate = await db
    .select({ date: schema.dailySummary.date })
    .from(schema.dailySummary)
    .where(
      operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
    )
    .orderBy(desc(schema.dailySummary.date))
    .limit(1)
    .get();
  if (!latestDate) return null;
  const rows = await db
    .select()
    .from(schema.dailySummary)
    .where(
      and(
        eq(schema.dailySummary.date, latestDate.date),
        operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
        inArray(schema.dailySummary.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
      ),
    )
    .all();
  return aggregateSummaryRows(rows);
}

export async function getDailySummaryRange(fromDate: string, toDate: string, operators: string[] = []) {
  const rows = await db
    .select()
    .from(schema.dailySummary)
    .where(
      and(
        gte(schema.dailySummary.date, fromDate),
        lte(schema.dailySummary.date, toDate),
        operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
        inArray(schema.dailySummary.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
      ),
    )
    .orderBy(schema.dailySummary.date)
    .all();

  // Group by date, aggregate across operators
  const byDate = new Map<string, typeof rows>();
  for (const r of rows) {
    const bucket = byDate.get(r.date) ?? [];
    bucket.push(r);
    byDate.set(r.date, bucket);
  }
  return Array.from(byDate.values())
    .map(aggregateSummaryRows)
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Daglig snitt-forsinkelse + antall avganger, filtrert på time på dagen.
 * MVP: leser `line_hourly_raw`, som KUN har avg_delay_min + num_samples per
 * (dato, linje, retning, time) — ingen punktlighet/kanselleringer/sanntids-
 * dekning på timesnivå (det finnes bare i det ferdigaggregerte dagstallet).
 * Andel i rute / Gikk for tidlig / kanselleringer kommer derfor tilbake som
 * null her — det er en reell datahull i pipelinen, ikke noe som glemtes.
 * Se samtale 2026-08-29 for hvorfor MVP-varianten er avgrenset sånn.
 */
export async function getDailySummaryRangeByHour(
  fromDate: string,
  toDate: string,
  operators: string[],
  hourMin: number,
  hourMax: number,
) {
  const hourFilter =
    hourMin <= hourMax
      ? and(gte(schema.lineHourlyRaw.hour, hourMin), sql`${schema.lineHourlyRaw.hour} < ${hourMax}`)
      : sql`(${schema.lineHourlyRaw.hour} >= ${hourMin} OR ${schema.lineHourlyRaw.hour} < ${hourMax})`; // wraps midnight

  const rows = await db
    .select({
      date: schema.lineHourlyRaw.date,
      avgDelayMin: sql<number | null>`ROUND(SUM(${schema.lineHourlyRaw.avgDelayMin} * ${schema.lineHourlyRaw.numSamples}) * 1.0 / NULLIF(SUM(${schema.lineHourlyRaw.numSamples}), 0), 2)`,
      totalJourneys: sql<number>`SUM(${schema.lineHourlyRaw.numSamples})`,
    })
    .from(schema.lineHourlyRaw)
    .where(
      and(
        gte(schema.lineHourlyRaw.date, fromDate),
        lte(schema.lineHourlyRaw.date, toDate),
        hourFilter,
        operatorsLineFilter(operators, schema.lineHourlyRaw.lineRef),
        inArray(schema.lineHourlyRaw.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
      ),
    )
    .groupBy(schema.lineHourlyRaw.date)
    .orderBy(schema.lineHourlyRaw.date)
    .all();

  return rows.map((r) => ({
    date: r.date,
    avgDelayMin: r.avgDelayMin,
    pctOnTime: null as number | null,
    pctDelayed10plus: null as number | null,
    pctEarly: null as number | null,
    totalJourneys: r.totalJourneys,
    totalCancellations: null as number | null,
    pctRealtimeCoverage: null as number | null,
    journeysMissingRealtime: null as number | null,
  }));
}

// ---------------------------------------------------------------------------
// Lines
// ---------------------------------------------------------------------------

export async function getLinesForDate(date: string, limit = 20) {
  // Aggregate across both directions to get one row per line (bus only)
  const avgExpr = sql<number>`ROUND(SUM(${schema.lineDaily.avgDelayMin} * ${schema.lineDaily.numDepartures}) * 1.0 / SUM(${schema.lineDaily.numDepartures}), 2)`;
  return db
    .select({
      date: schema.lineDaily.date,
      lineRef: schema.lineDaily.lineRef,
      lineName: schema.lineDaily.lineName,
      avgDelayMin: avgExpr,
      numDepartures: sql<number>`SUM(${schema.lineDaily.numDepartures})`,
    })
    .from(schema.lineDaily)
    .where(and(eq(schema.lineDaily.date, date), inArray(schema.lineDaily.vehicleMode, INCLUDED_MODES as readonly string[] as string[])))
    .groupBy(schema.lineDaily.lineRef, schema.lineDaily.lineName)
    .orderBy(desc(avgExpr))
    .limit(limit)
    .all();
}

export async function getLineStats(lineRef: string, fromDate: string, direction?: string, toDate?: string) {
  // One aggregated row per date. When direction is a specific value (not 'all' or undefined),
  // filter to that direction only. When 'all' or undefined, aggregate all directions.
  const baseConditions = and(
    eq(schema.lineDaily.lineRef, lineRef),
    gte(schema.lineDaily.date, fromDate),
    toDate ? lte(schema.lineDaily.date, toDate) : undefined,
    inArray(schema.lineDaily.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
    direction && direction !== "all"
      ? eq(schema.lineDaily.directionRef, direction)
      : undefined,
  );
  return db
    .select({
      date: schema.lineDaily.date,
      lineRef: schema.lineDaily.lineRef,
      lineName: schema.lineDaily.lineName,
      avgDelayMin: sql<number>`ROUND(SUM(${schema.lineDaily.avgDelayMin} * ${schema.lineDaily.numDepartures}) * 1.0 / SUM(${schema.lineDaily.numDepartures}), 2)`,
      maxDelayMin: sql<number>`ROUND(MAX(${schema.lineDaily.maxDelayMin}), 2)`,
      minDelayMin: sql<number>`ROUND(MIN(${schema.lineDaily.minDelayMin}), 2)`,
      pctOnTime: sql<number>`ROUND(SUM(${schema.lineDaily.pctOnTime} * ${schema.lineDaily.numDepartures}) * 1.0 / SUM(${schema.lineDaily.numDepartures}), 1)`,
      pctDelayed10plus: sql<number>`ROUND(SUM(${schema.lineDaily.pctDelayed10plus} * ${schema.lineDaily.numDepartures}) * 1.0 / SUM(${schema.lineDaily.numDepartures}), 1)`,
      numDepartures: sql<number>`SUM(${schema.lineDaily.numDepartures})`,
      pctRealtimeCoverage: sql<number | null>`ROUND(SUM(CASE WHEN ${schema.lineDaily.pctRealtimeCoverage} IS NOT NULL THEN ${schema.lineDaily.pctRealtimeCoverage} * ${schema.lineDaily.numDepartures} ELSE 0 END) * 1.0 / NULLIF(SUM(CASE WHEN ${schema.lineDaily.pctRealtimeCoverage} IS NOT NULL THEN ${schema.lineDaily.numDepartures} ELSE 0 END), 0), 1)`,
      stddevDelayMin: sql<number | null>`ROUND(SUM(CASE WHEN ${schema.lineDaily.stddevDelayMin} IS NOT NULL THEN ${schema.lineDaily.stddevDelayMin} * ${schema.lineDaily.numDepartures} ELSE 0 END) * 1.0 / NULLIF(SUM(CASE WHEN ${schema.lineDaily.stddevDelayMin} IS NOT NULL THEN ${schema.lineDaily.numDepartures} ELSE 0 END), 0), 2)`,
    })
    .from(schema.lineDaily)
    .where(baseConditions)
    .groupBy(schema.lineDaily.date)
    .orderBy(schema.lineDaily.date)
    .all();
}

export async function getLineHourlyProfile(lineRef: string, direction?: string, dayTypes?: DayType[] | null) {
  // When direction is a specific value (not 'all' or undefined): return that direction's profile.
  // When 'all' or undefined: aggregate all directions (weighted avg + max/min over all).
  // dayTypes filters across the day_type column (added April 2026). null/undefined = all day types.
  const dtFilter = dayTypes && dayTypes.length
    ? `AND day_type IN (${dayTypes.map((d) => `'${d}'`).join(",")})`
    : "";
  if (direction && direction !== "all") {
    return sqlite.prepare(`
      SELECT
        line_ref       AS lineRef,
        line_name      AS lineName,
        direction_ref  AS directionRef,
        hour,
        ROUND(SUM(avg_delay_min * num_samples) * 1.0 / NULLIF(SUM(num_samples), 0), 2) AS avgDelayMin,
        ROUND(MAX(max_avg_delay_min), 2) AS maxAvgDelayMin,
        ROUND(MIN(min_avg_delay_min), 2) AS minAvgDelayMin,
        SUM(num_samples) AS numSamples
      FROM line_hourly_profile
      WHERE line_ref = ? AND direction_ref = ?
      ${dtFilter}
      GROUP BY hour
      ORDER BY hour
    `).all(lineRef, direction);
  }
  // Aggregate across both directions
  return sqlite.prepare(`
    SELECT
      line_ref       AS lineRef,
      line_name      AS lineName,
      hour,
      ROUND(SUM(avg_delay_min * num_samples) * 1.0 / NULLIF(SUM(num_samples), 0), 2) AS avgDelayMin,
      ROUND(MAX(max_avg_delay_min), 2) AS maxAvgDelayMin,
      ROUND(MIN(min_avg_delay_min), 2) AS minAvgDelayMin,
      SUM(num_samples) AS numSamples
    FROM line_hourly_profile
    WHERE line_ref = ?
    ${dtFilter}
    GROUP BY hour
    ORDER BY hour
  `).all(lineRef);
}

// Bybanen (tram/light rail) — no SIRI ET realtime data available
const EXCLUDED_LINE_REFS = ["SKY:Line:1", "SKY:Line:2"];

export async function getAllLines(operators: string[] = []) {
  // operators[] = [] means no filter (alle regioner).
  // Otherwise, filter by lineRef prefix (e.g. "SKY:%" OR "RUT:%").
  return db
    .selectDistinct({
      lineRef: schema.lineDaily.lineRef,
      lineName: schema.lineDaily.lineName,
    })
    .from(schema.lineDaily)
    .where(
      and(
        inArray(schema.lineDaily.vehicleMode, INCLUDED_MODES as readonly string[] as string[]),
        notInArray(schema.lineDaily.lineRef, EXCLUDED_LINE_REFS),
        operatorsLineFilter(operators, schema.lineDaily.lineRef),
      ),
    )
    .orderBy(schema.lineDaily.lineName)
    .all();
}

// ---------------------------------------------------------------------------
// Stops
// ---------------------------------------------------------------------------

export async function getStopDirections(stopRef: string, operators: string[] = []): Promise<string[]> {
  // operators[] = [] means no operator filter (aggregate across all operators).
  const isStopPlace = stopRef.startsWith("NSR:StopPlace:");
  const stopFilter = isStopPlace
    ? `stop_ref IN (SELECT stop_ref FROM stop_coords WHERE stop_place_ref = ?)`
    : `stop_ref = ?`;
  const opFilter = operators.length
    ? `AND operator IN (${operators.map(() => "?").join(",")})`
    : "";

  const rows = sqlite.prepare(`
    SELECT DISTINCT direction_ref AS dir
    FROM stop_daily
    WHERE ${stopFilter} ${opFilter} AND direction_ref IS NOT NULL
    ORDER BY direction_ref
  `).all(stopRef, ...operators) as Array<{ dir: string }>;
  return rows.map(r => r.dir);
}

export async function getStopStats(stopRef: string, fromDate: string, operators: string[] = [], direction?: string, toDate?: string) {
  // stopRef can be either NSR:Quay:XXXXX (single quay) or NSR:StopPlace:XXXXX
  // (parent stop place, which groups multiple quays together in search results).
  // operators[] = [] means no operator filter (aggregate across all operators serving the stop).
  const isStopPlace = stopRef.startsWith("NSR:StopPlace:");
  const stopFilter = isStopPlace
    ? `sd.stop_ref IN (SELECT stop_ref FROM stop_coords WHERE stop_place_ref = ?)`
    : `sd.stop_ref = ?`;
  const toClause = toDate ? `AND sd.date <= ?` : "";
  const opFilter = operators.length
    ? `AND sd.operator IN (${operators.map(() => "?").join(",")})`
    : "";

  // 'all': aggregate across directions (and across quays if stop place)
  if (!direction || direction === "all") {
    const params = [stopRef, stopRef, fromDate, ...(toDate ? [toDate] : []), ...operators];
    return sqlite.prepare(`
      SELECT
        sd.date,
        ? AS stopRef,
        COALESCE(MAX(sc.stop_place_name), MAX(sc.stop_name), MAX(sd.stop_name)) AS stopName,
        ROUND(SUM(sd.avg_delay_min * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 2) AS avgDelayMin,
        ROUND(MAX(sd.max_delay_min), 2) AS maxDelayMin,
        ROUND(MIN(sd.min_delay_min), 2) AS minDelayMin,
        ROUND(SUM(sd.pct_delayed_2plus * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 1) AS pctDelayed2plus,
        ROUND(SUM(sd.stddev_delay_min * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 2) AS stddevDelayMin,
        SUM(sd.num_departures) AS numDepartures
      FROM stop_daily sd
      LEFT JOIN stop_coords sc ON sc.stop_ref = sd.stop_ref
      WHERE ${stopFilter} AND sd.date >= ? ${toClause} AND sd.vehicle_mode IN (${INCLUDED_MODES_SQL}) ${opFilter}
      GROUP BY sd.date
      ORDER BY sd.date
    `).all(...params) as any[];
  }

  // Direction-specific: aggregate quays if stop place, keep direction filter
  const params = [stopRef, stopRef, fromDate, ...(toDate ? [toDate] : []), ...operators, direction];
  return sqlite.prepare(`
    SELECT
      sd.date,
      ? AS stopRef,
      COALESCE(MAX(sc.stop_place_name), MAX(sc.stop_name), MAX(sd.stop_name)) AS stopName,
      ROUND(SUM(sd.avg_delay_min * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 2) AS avgDelayMin,
      ROUND(MAX(sd.max_delay_min), 2) AS maxDelayMin,
      ROUND(MIN(sd.min_delay_min), 2) AS minDelayMin,
      ROUND(SUM(sd.pct_delayed_2plus * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 1) AS pctDelayed2plus,
      ROUND(SUM(sd.stddev_delay_min * sd.num_departures) * 1.0 / NULLIF(SUM(sd.num_departures), 0), 2) AS stddevDelayMin,
      SUM(sd.num_departures) AS numDepartures
    FROM stop_daily sd
    LEFT JOIN stop_coords sc ON sc.stop_ref = sd.stop_ref
    WHERE ${stopFilter} AND sd.date >= ? ${toClause} AND sd.vehicle_mode IN (${INCLUDED_MODES_SQL}) ${opFilter} AND sd.direction_ref = ?
    GROUP BY sd.date
    ORDER BY sd.date
  `).all(...params) as any[];
}

export async function getStopHourlyProfile(stopRef: string, operators: string[] = [], direction?: string, dayTypes?: DayType[] | null) {
  // operators[] = [] means no operator filter (aggregate across all operators serving the stop).
  const isStopPlace = stopRef.startsWith("NSR:StopPlace:");
  const stopFilter = isStopPlace
    ? `stop_ref IN (SELECT stop_ref FROM stop_coords WHERE stop_place_ref = ?)`
    : `stop_ref = ?`;
  const dtFilter = dayTypes && dayTypes.length
    ? `AND day_type IN (${dayTypes.map((d) => `'${d}'`).join(",")})`
    : "";
  const opFilter = operators.length
    ? `AND operator IN (${operators.map(() => "?").join(",")})`
    : "";

  if (!direction || direction === "all") {
    return sqlite.prepare(`
      SELECT
        hour,
        ROUND(SUM(avg_delay_min * num_samples) * 1.0 / NULLIF(SUM(num_samples), 0), 2) AS avgDelayMin,
        ROUND(MAX(max_avg_delay_min), 2) AS maxAvgDelayMin,
        ROUND(MIN(min_avg_delay_min), 2) AS minAvgDelayMin,
        SUM(num_samples) AS numSamples
      FROM stop_hourly_profile
      WHERE ${stopFilter} ${opFilter}
      ${dtFilter}
      GROUP BY hour
      ORDER BY hour
    `).all(stopRef, ...operators);
  }

  return sqlite.prepare(`
    SELECT
      hour,
      ROUND(SUM(avg_delay_min * num_samples) * 1.0 / NULLIF(SUM(num_samples), 0), 2) AS avgDelayMin,
      ROUND(MAX(max_avg_delay_min), 2) AS maxAvgDelayMin,
      ROUND(MIN(min_avg_delay_min), 2) AS minAvgDelayMin,
      SUM(num_samples) AS numSamples
    FROM stop_hourly_profile
    WHERE ${stopFilter} ${opFilter} AND direction_ref = ?
    ${dtFilter}
    GROUP BY hour
    ORDER BY hour
  `).all(stopRef, ...operators, direction);
}

/** Batch lookup: gitt en liste stop_refs, returner navn + StopPlace-info.
 *  Brukes av klient-side DuckDB-WASM-hooks for å berike resultater med stoppnavn
 *  uten å måtte shippe stop_coords til klienten via Parquet.
 */
export async function getStopsByRefs(refs: string[]): Promise<Array<{
  stopRef: string;
  stopName: string | null;
  stopPlaceRef: string | null;
  stopPlaceName: string | null;
  lat: number | null;
  lng: number | null;
}>> {
  if (refs.length === 0) return [];
  const ph = refs.map(() => "?").join(",");
  return sqlite
    .prepare(
      `SELECT stop_ref AS stopRef,
              stop_name AS stopName,
              stop_place_ref AS stopPlaceRef,
              stop_place_name AS stopPlaceName,
              lat, lng
         FROM stop_coords
        WHERE stop_ref IN (${ph})`,
    )
    .all(...refs) as any;
}

/** Som getStopsByRefs, men eksapanderer NSR:StopPlace:X-refs til alle barne-quays.
 *  Quay-refs slippes uendret gjennom. Brukes f.eks. av useLinesAtStop for å
 *  finne alle quays under et stoppested og spørre Parquet på stop_ref.
 */
export async function getStopsByRefsExpanded(refs: string[]): Promise<Array<{
  stopRef: string;
  stopName: string | null;
  stopPlaceRef: string | null;
  stopPlaceName: string | null;
  lat: number | null;
  lng: number | null;
}>> {
  if (refs.length === 0) return [];
  const stopPlaceRefs = refs.filter((r) => r.startsWith("NSR:StopPlace:"));
  const quayRefs = refs.filter((r) => !r.startsWith("NSR:StopPlace:"));

  const results: any[] = [];
  if (quayRefs.length) {
    const ph = quayRefs.map(() => "?").join(",");
    const rows = sqlite
      .prepare(
        `SELECT stop_ref AS stopRef,
                stop_name AS stopName,
                stop_place_ref AS stopPlaceRef,
                stop_place_name AS stopPlaceName,
                lat, lng
           FROM stop_coords
          WHERE stop_ref IN (${ph})`,
      )
      .all(...quayRefs);
    results.push(...(rows as any[]));
  }
  if (stopPlaceRefs.length) {
    const ph = stopPlaceRefs.map(() => "?").join(",");
    const rows = sqlite
      .prepare(
        `SELECT stop_ref AS stopRef,
                stop_name AS stopName,
                stop_place_ref AS stopPlaceRef,
                stop_place_name AS stopPlaceName,
                lat, lng
           FROM stop_coords
          WHERE stop_place_ref IN (${ph})`,
      )
      .all(...stopPlaceRefs);
    results.push(...(rows as any[]));
  }
  return results;
}

export async function searchStops(query: string, limit = 20) {
  // Group quays by their parent stop place so "Olav Kyrres gate" appears once
  // with platform letters aggregated (e.g. "E, F, G, H, J") instead of 5× separately.
  // For quays without a stop_place_ref mapping we fall back to the quay itself.
  // quayData: "NSR:Quay:53114|J,NSR:Quay:53115|F,..." for individual platform picker.
  // Uses DISTINCT subquery on stop_daily to avoid duplicating quays across dates.
  //
  // GROUP BY stop name (not stop_place_ref) so that major hubs like "Jernbanetorget"
  // which have several distinct NSR:StopPlace IDs all named identically collapse into
  // one search result. MIN(stopRef) picks one representative stop-place ref.
  return sqlite
    .prepare(
      `
      SELECT
        MIN(COALESCE(sc.stop_place_ref, sc.stop_ref))        AS stopRef,
        COALESCE(sc.stop_place_name, MAX(sc.stop_name))      AS stopName,
        GROUP_CONCAT(
          DISTINCT sc.platform_code
          ORDER BY sc.platform_code
        )                                                      AS platformCodes,
        GROUP_CONCAT(
          DISTINCT sc.stop_ref || '|' || sc.platform_code
          ORDER BY sc.platform_code
        )                                                      AS quayData
      FROM stop_coords sc
      INNER JOIN (SELECT DISTINCT stop_ref FROM stop_daily) sd
        ON sd.stop_ref = sc.stop_ref
      WHERE sc.stop_name LIKE ?
         OR sc.stop_place_name LIKE ?
      GROUP BY COALESCE(sc.stop_place_name, sc.stop_name)
      ORDER BY stopName
      LIMIT ?
      `,
    )
    .all(`%${query}%`, `%${query}%`, limit) as Array<{
      stopRef: string;
      stopName: string | null;
      platformCodes: string | null;
      quayData: string | null;
    }>;
}

export async function getStopsForMap(date: string, operators: string[] = []) {
  // Aggregate over a rolling 7-day window ending on `date`
  const opFilter =
    operators.length
      ? `AND sd.operator IN (${operators.map(() => "?").join(",")})`
      : "";
  const params: unknown[] = [date, date, ...operators];
  return sqlite.prepare(`
    SELECT
      sd.stop_ref                                                     AS stopRef,
      COALESCE(MAX(sc.stop_name), MAX(sd.stop_name))                 AS stopName,
      ROUND(
        SUM(sd.avg_delay_min * sd.num_departures) * 1.0
        / NULLIF(SUM(sd.num_departures), 0), 2)                      AS avgDelayMin,
      ROUND(
        SUM(sd.pct_delayed_2plus * sd.num_departures) * 1.0
        / NULLIF(SUM(sd.num_departures), 0), 1)                      AS pctDelayed2plus,
      SUM(sd.num_departures)                                         AS numDepartures,
      MAX(sc.lat)                                                    AS lat,
      MAX(sc.lng)                                                    AS lng
    FROM stop_daily sd
    LEFT JOIN stop_coords sc ON sc.stop_ref = sd.stop_ref
    WHERE sd.date > date(?, '-7 days')
      AND sd.date <= ?
      AND sd.vehicle_mode IN (${INCLUDED_MODES_SQL})
      ${opFilter}
    GROUP BY sd.stop_ref
    HAVING SUM(sd.num_departures) > 0
  `).all(...params);
}

/**
 * Map data with optional time-of-day and weekday/weekend filters.
 * Uses stop_hourly_raw when hour filters are specified, otherwise stop_daily.
 * dayType: "all" | "weekday" | "weekend"
 * hourMin/hourMax: hour range (inclusive start, exclusive end), e.g. 7,9 for 07:00-08:59
 */
export async function getStopsForMapFiltered(
  date: string,
  operators: string[] = [],
  dayType: "all" | "weekday" | "weekend" = "all",
  hourMin?: number,
  hourMax?: number,
  windowDays = 7,
) {
  const dayFilter =
    dayType === "weekday"
      ? `AND CAST(strftime('%w', t.date) AS INT) BETWEEN 1 AND 5`
      : dayType === "weekend"
      ? `AND CAST(strftime('%w', t.date) AS INT) IN (0, 6)`
      : "";

  const opFilter =
    operators.length
      ? `AND t.operator IN (${operators.map(() => "?").join(",")})`
      : "";

  if (hourMin != null && hourMax != null) {
    // Use stop_hourly_raw for hour filtering
    const hourFilter =
      hourMin <= hourMax
        ? `AND t.hour >= ${Math.floor(hourMin)} AND t.hour < ${Math.floor(hourMax)}`
        : `AND (t.hour >= ${Math.floor(hourMin)} OR t.hour < ${Math.floor(hourMax)})`; // wraps midnight
    return sqlite.prepare(`
      SELECT
        t.stop_ref                                                    AS stopRef,
        COALESCE(MAX(sc.stop_name), MAX(t.stop_ref))                 AS stopName,
        ROUND(
          SUM(t.avg_delay_min * t.num_samples) * 1.0
          / NULLIF(SUM(t.num_samples), 0), 2)                        AS avgDelayMin,
        SUM(t.num_samples)                                            AS numDepartures,
        MAX(sc.lat)                                                   AS lat,
        MAX(sc.lng)                                                   AS lng
      FROM stop_hourly_raw t
      LEFT JOIN stop_coords sc ON sc.stop_ref = t.stop_ref
      WHERE t.date > date(?, '-${windowDays} days')
        AND t.date <= ?
        ${opFilter}
        ${dayFilter}
        ${hourFilter}
      GROUP BY t.stop_ref
      HAVING SUM(t.num_samples) > 0
    `).all(date, date, ...operators);
  }

  // No hour filter — use stop_daily (has pct_delayed_2plus)
  const dayFilterDaily = dayFilter.replace(/t\./g, "sd.");
  const opFilterDaily = opFilter.replace(/t\./g, "sd.");
  return sqlite.prepare(`
    SELECT
      sd.stop_ref                                                     AS stopRef,
      COALESCE(MAX(sc.stop_name), MAX(sd.stop_name))                 AS stopName,
      ROUND(
        SUM(sd.avg_delay_min * sd.num_departures) * 1.0
        / NULLIF(SUM(sd.num_departures), 0), 2)                      AS avgDelayMin,
      ROUND(
        SUM(sd.pct_delayed_2plus * sd.num_departures) * 1.0
        / NULLIF(SUM(sd.num_departures), 0), 1)                      AS pctDelayed2plus,
      SUM(sd.num_departures)                                          AS numDepartures,
      MAX(sc.lat)                                                     AS lat,
      MAX(sc.lng)                                                     AS lng
    FROM stop_daily sd
    LEFT JOIN stop_coords sc ON sc.stop_ref = sd.stop_ref
    WHERE sd.date > date(?, '-${windowDays} days')
      AND sd.date <= ?
      AND sd.vehicle_mode IN (${INCLUDED_MODES_SQL})
      ${opFilterDaily}
      ${dayFilterDaily}
    GROUP BY sd.stop_ref
    HAVING SUM(sd.num_departures) > 0
  `).all(date, date, ...operators);
}

export async function getLatestStopDate(): Promise<string | null> {
  const row = db
    .select({ date: schema.stopDaily.date })
    .from(schema.stopDaily)
    .orderBy(desc(schema.stopDaily.date))
    .limit(1)
    .get();
  return row?.date ?? null;
}

// ---------------------------------------------------------------------------
// Journey Stop Weekly — unlocks journey profile, worst stop on line, lines per stop
// ---------------------------------------------------------------------------

/** Unique journeys on a line for the journey picker dropdown.
 *
 *  serviceJourneyId in Entur SIRI ET is a *dated* journey ID (one per day),
 *  not a stable per-schedule ID. The same "05:48 outbound" run gets a new ID
 *  each day. We therefore group by (directionRef, firstStopTime) to collapse
 *  all dated variants into one logical journey entry per departure time.
 *
 *  Returns one row per unique (directionRef, firstStopTime) combination.
 *  numVariants tells you how many dated service journey IDs share that slot.
 */
// ---------------------------------------------------------------------------
// NOTE: The following 9 functions have been removed — queries now run
// client-side via DuckDB-WASM against Parquet on Cloudflare R2:
//   getJourneysForLine, getJourneyProfile, getWorstStopsForLine,
//   getRouteVariants, getLineStopProfile, getWorstJourneysForLine,
//   getBestJourneysForLine, getLineHourlyAtStop, getLinesAtStop
// See client/src/hooks/use-journey-queries.ts
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Leaderboards
// ---------------------------------------------------------------------------

/** Build a WHERE condition that matches any of the given operator prefixes on lineRef. */
function operatorsLineFilter(operators: string[], lineRefCol: Parameters<typeof like>[0]) {
  if (!operators.length) return undefined;
  if (operators.length === 1) return like(lineRefCol, `${operators[0]}:%`);
  // OR-join for multiple operators — use sql for safety
  const clauses = operators.map((op) => sql`${lineRefCol} LIKE ${op + ":%"}`);
  return sql.join(clauses, sql` OR `);
}

export async function getLeaderboardLines(
  type: "worst" | "best",
  operators: string[] = [],
  limit = 10,
  mode = "all",
) {
  const order =
    type === "worst"
      ? desc(schema.leaderboardLines.avgDelayMin)
      : schema.leaderboardLines.avgDelayMin;
  const modeFilter =
    mode === "all"
      ? inArray(schema.leaderboardLines.vehicleMode, INCLUDED_MODES as readonly string[] as string[])
      : eq(schema.leaderboardLines.vehicleMode, mode);
  return db
    .select()
    .from(schema.leaderboardLines)
    .where(and(operatorsLineFilter(operators, schema.leaderboardLines.lineRef), modeFilter))
    .orderBy(order)
    .limit(limit)
    .all();
}

/** Reliability leaderboard: lines sorted by stddev (low = reliable, high = unpredictable). */
export async function getLeaderboardLinesByReliability(
  type: "reliable" | "unreliable",
  operators: string[] = [],
  limit = 10,
  mode = "all",
) {
  const order =
    type === "unreliable"
      ? desc(schema.leaderboardLines.stddevDelayMin)
      : schema.leaderboardLines.stddevDelayMin;
  const modeFilter =
    mode === "all"
      ? inArray(schema.leaderboardLines.vehicleMode, INCLUDED_MODES as readonly string[] as string[])
      : eq(schema.leaderboardLines.vehicleMode, mode);
  return db
    .select()
    .from(schema.leaderboardLines)
    .where(
      and(
        operatorsLineFilter(operators, schema.leaderboardLines.lineRef),
        modeFilter,
        sql`${schema.leaderboardLines.stddevDelayMin} IS NOT NULL`,
        sql`${schema.leaderboardLines.totalDepartures} >= 500`,
      ),
    )
    .orderBy(order)
    .limit(limit)
    .all();
}

export async function getLeaderboardLinesPeriod(
  type: "worst" | "best",
  fromDate: string,
  operators: string[] = [],
  limit = 10,
  mode = "all",
) {
  const avgExpr = sql<number>`ROUND(SUM(${schema.lineDaily.avgDelayMin} * ${schema.lineDaily.numDepartures}) * 1.0 / SUM(${schema.lineDaily.numDepartures}), 2)`;
  const order = type === "worst" ? desc(avgExpr) : avgExpr;
  const modeFilter =
    mode === "all"
      ? inArray(schema.lineDaily.vehicleMode, INCLUDED_MODES as readonly string[] as string[])
      : eq(schema.lineDaily.vehicleMode, mode);

  return db
    .select({
      lineRef: schema.lineDaily.lineRef,
      lineName: schema.lineDaily.lineName,
      avgDelayMin: avgExpr,
      totalDepartures: sql<number>`SUM(${schema.lineDaily.numDepartures})`,
    })
    .from(schema.lineDaily)
    .where(
      and(
        gte(schema.lineDaily.date, fromDate),
        modeFilter,
        operatorsLineFilter(operators, schema.lineDaily.lineRef),
      ),
    )
    .groupBy(schema.lineDaily.lineRef, schema.lineDaily.lineName)
    .orderBy(order)
    .limit(limit)
    .all();
}

export async function getLeaderboardStops(
  type: "worst" | "best" = "worst",
  fromDate: string,
  operators: string[] = [],
  limit = 10,
  toDate?: string,
  mode = "all",
) {
  const avgExpr = sql<number>`ROUND(SUM(${schema.stopDaily.avgDelayMin} * ${schema.stopDaily.numDepartures}) * 1.0 / SUM(${schema.stopDaily.numDepartures}), 2)`;
  const pctExpr = sql<number>`ROUND(SUM(${schema.stopDaily.pctDelayed2plus} * ${schema.stopDaily.numDepartures}) * 1.0 / SUM(${schema.stopDaily.numDepartures}), 1)`;
  const order = type === "worst" ? desc(avgExpr) : avgExpr;

  const stddevExpr = sql<number | null>`ROUND(SUM(${schema.stopDaily.stddevDelayMin} * ${schema.stopDaily.numDepartures}) * 1.0 / SUM(${schema.stopDaily.numDepartures}), 2)`;

  const modeFilter =
    mode === "all"
      ? inArray(schema.stopDaily.vehicleMode, INCLUDED_MODES as readonly string[] as string[])
      : eq(schema.stopDaily.vehicleMode, mode);

  return db
    .select({
      stopRef: schema.stopDaily.stopRef,
      stopName: sql<string>`COALESCE(MAX(${schema.stopCoords.stopName}), MAX(${schema.stopDaily.stopName}))`,
      avgDelayMin: avgExpr,
      stddevDelayMin: stddevExpr,
      pctDelayed2plus: pctExpr,
      totalDepartures: sql<number>`SUM(${schema.stopDaily.numDepartures})`,
    })
    .from(schema.stopDaily)
    .leftJoin(schema.stopCoords, eq(schema.stopCoords.stopRef, schema.stopDaily.stopRef))
    .where(
      and(
        gte(schema.stopDaily.date, fromDate),
        toDate ? lte(schema.stopDaily.date, toDate) : undefined,
        modeFilter,
        operators.length ? inArray(schema.stopDaily.operator, operators) : undefined,
        like(schema.stopDaily.stopRef, "NSR:%"),
      ),
    )
    .groupBy(schema.stopDaily.stopRef)
    .having(sql`SUM(${schema.stopDaily.numDepartures}) >= 100`)
    .orderBy(order)
    .limit(limit)
    .all();
}

/**
 * Worst/best days: when from/to are set, aggregate live from daily_summary.
 * Otherwise, use the materialized worst_days table (for default all-time view).
 * dayTypes filters by day type (weekday/saturday/sunday/holiday/may17) on the materialized table.
 */
export async function getWorstDays(limit = 10, operators: string[] = [], fromDate?: string, toDate?: string, dayTypes?: DayType[] | null) {
  if (fromDate || toDate) {
    return db
      .select()
      .from(schema.dailySummary)
      .where(
        and(
          operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
          fromDate ? gte(schema.dailySummary.date, fromDate) : undefined,
          toDate ? lte(schema.dailySummary.date, toDate) : undefined,
          dayTypeDateFilter(dayTypes, schema.dailySummary.date),
        ),
      )
      .orderBy(desc(schema.dailySummary.avgDelayMin))
      .limit(limit)
      .all();
  }
  return db
    .select()
    .from(schema.worstDays)
    .where(
      and(
        operators.length ? inArray(schema.worstDays.operator, operators) : undefined,
        dayTypes && dayTypes.length
          ? inArray(schema.worstDays.dayType, dayTypes as readonly string[] as string[])
          : undefined,
      ),
    )
    .orderBy(desc(schema.worstDays.avgDelayMin))
    .limit(limit)
    .all();
}

export async function getBestDays(limit = 10, operators: string[] = [], fromDate?: string, toDate?: string, dayTypes?: DayType[] | null) {
  return db
    .select()
    .from(schema.dailySummary)
    .where(
      and(
        operators.length ? inArray(schema.dailySummary.operator, operators) : undefined,
        fromDate ? gte(schema.dailySummary.date, fromDate) : undefined,
        toDate ? lte(schema.dailySummary.date, toDate) : undefined,
        dayTypeDateFilter(dayTypes, schema.dailySummary.date),
      ),
    )
    .orderBy(schema.dailySummary.avgDelayMin)
    .limit(limit)
    .all();
}

// ---------------------------------------------------------------------------
// Data quality
// ---------------------------------------------------------------------------

/** Returns data quality warnings for a given date and operator.
 *  Optionally filtered by lineRef or stopRef to show page-relevant warnings.
 *  type: 'outlier_delay' | 'missing_time'
 */
export async function getDataQuality(
  date: string,
  operator = "SKY",
  lineRef?: string,
  stopRef?: string,
): Promise<Array<{
  id: number;
  type: string;
  lineRef: string | null;
  serviceJourneyId: string | null;
  stopRef: string | null;
  aimedTime: string | null;
  delayMin: number | null;
  count: number;
  total: number | null;
  message: string;
}>> {
  const conditions: string[] = ["date = ? AND operator = ?"];
  const params: (string | null)[] = [date, operator];

  if (lineRef) {
    conditions.push("(line_ref = ? OR type = 'missing_time')");
    params.push(lineRef);
  }
  if (stopRef) {
    conditions.push("(stop_ref = ? OR type = 'missing_time')");
    params.push(stopRef);
  }

  const query = `
    SELECT id, type,
           line_ref AS lineRef,
           service_journey_id AS serviceJourneyId,
           stop_ref AS stopRef,
           aimed_time AS aimedTime,
           delay_min AS delayMin,
           count, total, message
    FROM data_quality_log
    WHERE ${conditions.join(" AND ")}
    ORDER BY type, ABS(delay_min) DESC
  `;
  return sqlite.prepare(query).all(...params) as any;
}


// ---------------------------------------------------------------------------
// Corridor comparison — multi-line delay at shared stops
// ---------------------------------------------------------------------------

// NOTE: getCorridorComparison removed — now client-side DuckDB. See use-journey-queries.ts

/** Search for stops by name — used by the trip planner stop picker.
 *  Only returns stops with a known NSR:StopPlace ref (required by Entur JP API).
 *  Groups by stop_place_ref so each StopPlace appears once.
 *  Includes quay count to help differentiate same-name StopPlaces (e.g. bybane vs buss).
 */
export async function searchStopsForCorridor(
  query: string,
  limit = 10,
): Promise<Array<{ stopRef: string; stopPlaceRef: string; stopName: string; lat: number | null; lng: number | null; quayCount: number }>> {
  return sqlite.prepare(`
    SELECT
      sc.stop_place_ref AS stopRef,
      sc.stop_place_ref AS stopPlaceRef,
      COALESCE(sc.stop_place_name, sc.stop_name) AS stopName,
      AVG(sc.lat) AS lat,
      AVG(sc.lng) AS lng,
      COUNT(sc.stop_ref) AS quayCount
    FROM stop_coords sc
    WHERE (sc.stop_name LIKE ? OR sc.stop_place_name LIKE ?)
      AND sc.stop_ref LIKE 'NSR:%'
      AND sc.stop_place_ref IS NOT NULL
    GROUP BY sc.stop_place_ref
    ORDER BY stopName, quayCount DESC
    LIMIT ?
  `).all(`%${query}%`, `%${query}%`, limit) as any;
}

// NOTE: getTripStopStats removed — now client-side DuckDB. See trip-planner.tsx
