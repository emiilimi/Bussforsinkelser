// GET /api/departures/:stopPlaceRef?minutes=90&limit=50
// Kommende avganger fra et stoppested via Entur stopPlace/quay estimatedCalls.
// Port av app.get("/api/departures/:stopPlaceRef", …) fra server/routes.ts.
//
// Caching: 60 sek (sanntid) via Cloudflare Cache API.

import {
  PagesContext, etClientName, JP_V3_URL,
  json, preflight, parseIntParam, defaultCache,
} from "../_entur";

const CACHE_SECONDS = 60;

export const onRequestOptions = () => preflight();

export const onRequestGet = async (context: PagesContext): Promise<Response> => {
  const raw = context.params.stopPlaceRef;
  const stopPlaceRef = Array.isArray(raw) ? raw.join(",") : String(raw);
  if (!/^NSR:(StopPlace|Quay):\d+$/.test(stopPlaceRef)) {
    return json({ error: "Invalid stopPlaceRef" }, { status: 400 });
  }

  const url = new URL(context.request.url);
  const minutes = Math.min(Math.max(parseIntParam(url.searchParams.get("minutes"), 90), 15), 360);
  const limit = Math.min(Math.max(parseIntParam(url.searchParams.get("limit"), 50), 5), 100);
  // startTime: ISO-datetime for å liste avganger rundt et annet tidspunkt enn nå
  // (brukes av reiseplanleggerens "andre avganger" for planlagte reiser).
  const startTimeRaw = url.searchParams.get("startTime");
  const startTime =
    startTimeRaw && !Number.isNaN(Date.parse(startTimeRaw))
      ? new Date(startTimeRaw).toISOString()
      : null;
  // view: avganger (default) eller ankomster. Uten arrivalDeparture: arrivals
  // utelater Entur avganger som KUN ankommer stoppet (endeholdeplass) — da
  // ville «Ankomster» bare vært avgangslisten med andre tidsstempler.
  // Whitelist — verdien interpoleres i GraphQL-dokumentet.
  const viewRaw = url.searchParams.get("view");
  const view = viewRaw === "arrivals" || viewRaw === "both" ? viewRaw : "departures";

  const cache = defaultCache();
  const cacheKey = new Request(
    `https://cache.internal/departures/${encodeURIComponent(stopPlaceRef)}?minutes=${minutes}&limit=${limit}&start=${startTime ?? ""}&view=${view}`,
    { method: "GET" },
  );
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  const isQuay = stopPlaceRef.startsWith("NSR:Quay:");
  const rootSelector = isQuay ? "quay" : "stopPlace";
  const startDecl = startTime ? ", $start: DateTime!" : "";
  const startArg = startTime ? "startTime: $start, " : "";
  const query = `
    query StopDepartures($id: String!, $range: Int!, $n: Int!${startDecl}) {
      ${rootSelector}(id: $id) {
        id
        name
        estimatedCalls(${startArg}arrivalDeparture: ${view}, timeRange: $range, numberOfDepartures: $n) {
          aimedDepartureTime
          expectedDepartureTime
          aimedArrivalTime
          expectedArrivalTime
          realtime
          cancellation
          destinationDisplay { frontText }
          quay { id name publicCode }
          serviceJourney {
            id
            directionType
            line { id publicCode name transportMode presentation { colour textColour } }
          }
        }
      }
    }`;

  try {
    const response = await fetch(JP_V3_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "ET-Client-Name": etClientName(context.env),
      },
      body: JSON.stringify({
        query,
        variables: {
          id: stopPlaceRef,
          range: minutes * 60,
          n: limit,
          ...(startTime ? { start: startTime } : {}),
        },
      }),
    });
    if (!response.ok) {
      const text = await response.text();
      console.error("[departures] Entur HTTP error:", response.status, text.slice(0, 300));
      return json({ error: "Avgangstjenesten er ikke tilgjengelig akkurat nå." }, { status: 502 });
    }
    const data: any = await response.json();
    if (data.errors) {
      console.error("[departures] GraphQL errors:", JSON.stringify(data.errors).slice(0, 500));
    }
    const place = data?.data?.[rootSelector];
    if (!place) {
      return json({ stopName: null, departures: [] });
    }

    const calls = (place.estimatedCalls ?? []) as Array<any>;
    const departures = calls.map((c) => ({
      aimedTime: c.aimedDepartureTime,
      expectedTime: c.expectedDepartureTime,
      aimedArrivalTime: c.aimedArrivalTime ?? null,
      expectedArrivalTime: c.expectedArrivalTime ?? null,
      realtime: !!c.realtime,
      cancelled: !!c.cancellation,
      destination: c.destinationDisplay?.frontText ?? null,
      quayRef: c.quay?.id ?? null,
      quayName: c.quay?.name ?? null,
      platform: c.quay?.publicCode ?? null,
      lineRef: c.serviceJourney?.line?.id ?? null,
      lineNumber: c.serviceJourney?.line?.publicCode ?? null,
      lineName: c.serviceJourney?.line?.name ?? null,
      transportMode: c.serviceJourney?.line?.transportMode ?? null,
      lineColour: c.serviceJourney?.line?.presentation?.colour ?? null,
      lineTextColour: c.serviceJourney?.line?.presentation?.textColour ?? null,
      serviceJourneyId: c.serviceJourney?.id ?? null,
      directionRef: c.serviceJourney?.directionType ?? null,
    }));

    const out = json({ stopName: place.name, stopRef: place.id, departures }, { cacheSeconds: CACHE_SECONDS });
    context.waitUntil(cache.put(cacheKey, out.clone()));
    return out;
  } catch (err: any) {
    console.error("[departures] Entur unreachable:", err?.message);
    return json({ error: "Avgangstjenesten er ikke tilgjengelig akkurat nå." }, { status: 502 });
  }
};
