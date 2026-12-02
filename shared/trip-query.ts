// ---------------------------------------------------------------------------
// Bygger Entur Journey Planner v3-spørringen for POST /api/trip — delt av
// Express (server/routes.ts) og workeren (functions/api/trip.ts), så de to
// ikke glir fra hverandre.
//
// Flere søk i ÉN forespørsel (2026-12-02): `{ batch: [søk, søk, …] }` blir ett
// GraphQL-dokument med ett trip-felt per søk (alias t0, t1, …). Entur kjører
// dem samlet: plan A sine tre margin-søk tok 765 ms samlet mot 1210 ms hver
// for seg, med identiske svar. Plan B kan ikke være med i samme forespørsel —
// den avhenger av hvilken avgang i plan A du mister.
//
// Alt som interpoleres i dokumentet (enums, tall) er hvitelistet eller klemt.
// ---------------------------------------------------------------------------

export const TRIP_BATCH_MAX = 12;

const TRANSPORT_MODES = new Set([
  "bus", "tram", "rail", "metro", "water", "coach",
  "air", "cableway", "funicular", "lift", "trolleybus", "monorail",
]);
const STREET_MODES = new Set([
  "foot", "bicycle", "bike_park", "bike_rental", "scooter_rental",
  "car", "car_park", "car_pickup", "car_rental", "carpool", "flexible",
]);
// Enturs ItineraryFilterDebugProfile. Med debug kommer også forslag Enturs
// etterfiltre ville kastet (merket i systemNotices). Plan B trenger det:
// «bli sittende på 20 til Nesttun og gå» ble kastet av transit-vs-walk-filteret
// selv om den var fremme først. Entur kaller parameteren «for testing».
const ITINERARY_DEBUG = new Set(["listAll", "limitToNumOfItineraries", "limitToSearchWindow"]);
const SJ_ID = /^[A-Za-z0-9:_.-]{1,160}$/;

function clamp(v: unknown, min: number, max: number): number | null {
  return typeof v === "number" && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : null;
}

const SELECTION = `
    nextPageCursor
    previousPageCursor
    tripPatterns {
      expectedStartTime
      expectedEndTime
      aimedStartTime
      aimedEndTime
      duration
      systemNotices { tag }
      legs {
        mode
        transportSubmode
        fromPlace { name quay { id name publicCode latitude longitude } }
        toPlace { name quay { id name publicCode latitude longitude } }
        line { id publicCode name }
        expectedStartTime
        expectedEndTime
        aimedStartTime
        aimedEndTime
        realtime
        duration
        distance
        pointsOnLink { points }
        intermediateQuays { id name publicCode latitude longitude }
        serviceJourney {
          id
          passingTimes {
            quay { id name stopPlace { id } }
            departure { time dayOffset }
            arrival { time dayOffset }
          }
        }
      }
    }`;

type Built = { field: string; decls: string[]; variables: Record<string, unknown>; fingerprint: unknown };

/** Ett trip-felt. `i` gir unike variabelnavn når flere søk deler dokumentet. */
function buildField(body: any, alias: string, i: number): Built | { error: string } {
  const {
    from, to, when, arriveBy, transportModes, accessMode, egressMode, directMode,
    walkSpeed, transferSlack, maximumTransfers, numTripPatterns, wheelchairAccessible,
    searchWindow, pageCursor, walkOnly,
    timetableView, bannedServiceJourneys, walkReluctance, itineraryDebug,
  } = body ?? {};
  if (!from || !to) return { error: "from and to required (Location object or NSR:StopPlace string)" };
  if (
    transportModes !== undefined &&
    (!Array.isArray(transportModes) || transportModes.some((m: unknown) => typeof m !== "string" || !TRANSPORT_MODES.has(m)))
  ) return { error: "Ugyldig transportModes" };
  if (
    bannedServiceJourneys !== undefined &&
    (!Array.isArray(bannedServiceJourneys) || bannedServiceJourneys.length > 20 ||
      bannedServiceJourneys.some((s: unknown) => typeof s !== "string" || !SJ_ID.test(s)))
  ) return { error: "Ugyldig bannedServiceJourneys" };

  const street = (v: unknown, fb: string | null) => (typeof v === "string" && STREET_MODES.has(v) ? v : fb);
  const safeCursor = typeof pageCursor === "string" && /^[A-Za-z0-9+/=_-]{1,512}$/.test(pageCursor) ? pageCursor : null;
  const fromLocation = typeof from === "string" ? { place: from } : from;
  const toLocation = typeof to === "string" ? { place: to } : to;
  const dateTime = typeof when === "string" && when ? when : new Date().toISOString();

  const modes = Array.isArray(transportModes) && transportModes.length > 0
    ? transportModes as string[]
    : ["bus", "tram", "rail", "metro", "water", "coach"];
  // walkOnly: bare gange (transportModes: []).
  const transportModesGql = walkOnly === true ? "" : modes.map((m) => `{ transportMode: ${m} }`).join(", ");
  const direct = street(directMode, null);
  const modesBlock = [
    `transportModes: [${transportModesGql}]`,
    `accessMode: ${street(accessMode, "foot")}`,
    `egressMode: ${street(egressMode, "foot")}`,
    direct ? `directMode: ${direct}` : "",
  ].filter(Boolean).join(", ");

  const v = (name: string) => `$${name}${i}`;
  const decls = [`${v("from")}: Location!`, `${v("to")}: Location!`, `${v("dateTime")}: DateTime!`];
  const variables: Record<string, unknown> = { [`from${i}`]: fromLocation, [`to${i}`]: toLocation, [`dateTime${i}`]: dateTime };
  const args = [`from: ${v("from")}`, `to: ${v("to")}`, `dateTime: ${v("dateTime")}`, `modes: { ${modesBlock} }`];

  if (arriveBy === true) args.push("arriveBy: true");
  const ws = clamp(walkSpeed, 0.5, 5);
  if (ws !== null) args.push(`walkSpeed: ${ws}`);
  const ts = clamp(transferSlack, 0, 3600);
  if (ts !== null) args.push(`transferSlack: ${Math.round(ts)}`);
  const mt = clamp(maximumTransfers, 0, 10);
  if (mt !== null) args.push(`maximumTransfers: ${Math.round(mt)}`);
  if (wheelchairAccessible === true) args.push("wheelchairAccessible: true");
  const sw = clamp(searchWindow, 1, 2880);
  if (sw !== null) args.push(`searchWindow: ${Math.round(sw)}`);
  const np = Math.min(Math.max(1, Math.round(Number(numTripPatterns) || 5)), 12);
  args.push(`numTripPatterns: ${np}`);
  // false = «jeg står på holdeplassen nå og vil fram så fort som mulig» —
  // plan B sitt spørsmål. Standard (true) leter også etter senest mulig avgang.
  if (typeof timetableView === "boolean") args.push(`timetableView: ${timetableView}`);
  const wr = clamp(walkReluctance, 0.1, 20);
  if (wr !== null) args.push(`walkReluctance: ${wr}`);
  if (typeof itineraryDebug === "string" && ITINERARY_DEBUG.has(itineraryDebug)) {
    args.push(`itineraryFilters: { debug: ${itineraryDebug} }`);
  }
  if (Array.isArray(bannedServiceJourneys) && bannedServiceJourneys.length > 0) {
    decls.push(`${v("banned")}: InputBanned`);
    variables[`banned${i}`] = { serviceJourneys: bannedServiceJourneys };
    args.push(`banned: ${v("banned")}`);
  }
  if (safeCursor) {
    decls.push(`${v("pageCursor")}: String`);
    variables[`pageCursor${i}`] = safeCursor;
    args.push(`pageCursor: ${v("pageCursor")}`);
  }

  const fingerprint = {
    f: fromLocation, t: toLocation, dt: dateTime, m: transportModes ?? null, ab: arriveBy ?? null,
    ws: walkSpeed ?? null, ts: transferSlack ?? null, mt: maximumTransfers ?? null,
    wc: wheelchairAccessible ?? null, sw: searchWindow ?? null, np: numTripPatterns ?? null,
    am: accessMode ?? null, em: egressMode ?? null, dm: directMode ?? null, wo: walkOnly === true,
    pc: safeCursor, tv: timetableView ?? null, ban: bannedServiceJourneys ?? null,
    wr: walkReluctance ?? null, dbg: itineraryDebug ?? null,
  };
  return { field: `${alias}: trip(${args.join(", ")}) {${SELECTION}\n  }`, decls, variables, fingerprint };
}

export type BuiltTripQuery = { query: string; variables: Record<string, unknown>; fingerprint: string; batch: boolean; n: number };

/**
 * Body er enten ett søk (som før) eller `{ batch: [søk, …] }`. Ett søk får
 * aliaset `trip`, så svaret har samme form som før (`data.trip`).
 */
export function buildTripQuery(body: any): BuiltTripQuery | { error: string } {
  const isBatch = Array.isArray(body?.batch);
  const items: any[] = isBatch ? body.batch : [body];
  if (items.length === 0 || items.length > TRIP_BATCH_MAX) return { error: `batch må ha 1–${TRIP_BATCH_MAX} søk` };
  const built: Built[] = [];
  for (let i = 0; i < items.length; i++) {
    const b = buildField(items[i], isBatch ? `t${i}` : "trip", i);
    if ("error" in b) return { error: isBatch ? `søk ${i}: ${b.error}` : b.error };
    built.push(b);
  }
  return {
    query: `query trip(${built.flatMap((b) => b.decls).join(", ")}) {\n${built.map((b) => b.field).join("\n")}\n}`,
    variables: Object.assign({}, ...built.map((b) => b.variables)),
    fingerprint: JSON.stringify(built.map((b) => b.fingerprint)),
    batch: isBatch,
    n: items.length,
  };
}

/**
 * Batch-svaret som én liste i samme rekkefølge som søkene, hvert element på
 * samme form som et enkeltsøk (`{ data: { trip }, errors? }`). GraphQL-feil
 * knyttes til søket via `path[0]` (aliaset).
 */
export function splitTripResponse(raw: any, n: number): { results: any[] } {
  const errs: any[] = Array.isArray(raw?.errors) ? raw.errors : [];
  const results = Array.from({ length: n }, (_, i) => {
    // Feil uten path (f.eks. ugyldig dokument) gjelder alle søkene.
    const mine = errs.filter((e) => !Array.isArray(e?.path) || e.path[0] === `t${i}`);
    const trip = raw?.data?.[`t${i}`] ?? null;
    return mine.length ? { data: { trip }, errors: mine } : { data: { trip } };
  });
  return { results };
}
