// POST /api/trip — Entur Journey Planner v3 proxy (Cloudflare Pages Function).
//
// Port av app.post("/api/trip", …) fra server/routes.ts. Spørringen bygges i
// shared/trip-query.ts (felles med Express). Nytt i denne versjonen:
//   • pageCursor-støtte (tidligere/senere avganger — Fase 4)
//   • nextPageCursor / previousPageCursor i svaret
//   • pointsOnLink { points } per leg (kartgeometri for gangstrekk — Fase 4)
//   • `{ batch: [søk, …] }`: flere søk i én forespørsel → `{ results: [...] }`
//
// Caching: 5 min via Cloudflare Cache API, nøklet på hele filter-fingeravtrykket.

import {
  PagesContext, json, preflight, enturGraphql, defaultCache, cacheKeyFor,
} from "./_entur";
import { buildTripQuery, splitTripResponse } from "../../shared/trip-query";

const CACHE_SECONDS = 5 * 60;

export const onRequestOptions = () => preflight();

export const onRequestPost = async (context: PagesContext): Promise<Response> => {
  let body: any;
  try {
    body = await context.request.json();
  } catch {
    return json({ error: "Ugyldig JSON-body" }, { status: 400 });
  }

  const built = buildTripQuery(body);
  if ("error" in built) return json({ error: built.error }, { status: 400 });

  const cache = defaultCache();
  const cacheKey = await cacheKeyFor("trip", built.fingerprint);
  const hit = await cache.match(cacheKey);
  if (hit) return hit;

  try {
    const response = await enturGraphql(context.env, built.query, built.variables);
    if (!response.ok) {
      const text = await response.text();
      console.error("[trip] Entur HTTP error:", response.status, text.slice(0, 500));
      // Enturs kvote for klientnavnet er brukt opp (alle brukere deler den).
      if (response.status === 429) {
        return json({ error: "For mye pågang akkurat nå. Prøv igjen om et minutt.", busy: true }, { status: 429 });
      }
      return json({ error: "Reisetjenesten er ikke tilgjengelig akkurat nå." }, { status: 502 });
    }

    const data = await response.json();
    if ((data as any).errors) {
      console.error("[trip] GraphQL errors:", JSON.stringify((data as any).errors).slice(0, 500));
    }

    const out = json(built.batch ? splitTripResponse(data, built.n) : data, { cacheSeconds: CACHE_SECONDS });
    // Lagre i cache i bakgrunnen (klon — body kan bare leses én gang).
    context.waitUntil(cache.put(cacheKey, out.clone()));
    return out;
  } catch (err: any) {
    console.error("[trip] Entur unreachable:", err?.message);
    return json({ error: "Reisetjenesten er ikke tilgjengelig akkurat nå." }, { status: 502 });
  }
};
