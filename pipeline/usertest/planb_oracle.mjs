// Fasit for plan B (Emilie 4.12: «hvorfor er vi tilbake til å lage manuelle
// patches?»). I stedet for at Emilie finner hullene i plan B, regner dette
// skriptet ut den BESTE reserven med rå kraft og sammenlikner med appens.
//
// For hvert bytte appen laget en reserve for (window.__planBDebug, lagret av
// sweep.mjs i rec.planB):
//   - Bli sittende: for hvert av de neste stoppene bussen din går til (inntil
//     45 min), søk derfra på tidspunktet bussen er der.
//   - Bli på byttestedet: søk fra byttestedet 1, 3, 6, 11 og 16 min etter at
//     avgangen du mistet gikk.
// Alle søk med avgangen(e) du mistet bannet, «fram så fort som mulig»
// (timetableView false), gange som tid (walkReluctance 1), 1 min byttemargin og
// Enturs debug-filter (ingen forslag kastes). Fasiten er det som er fremme
// først. Ren gange fra byttestedet har samme grense som appen (3,25 km).
// Samme regler som appen — forskjellen er at fasiten prøver alle stedene og
// tidene, appen bare to søk.
//
// Plan C: har appens plan B selv et bytte, gjøres det samme for det byttet og
// sammenliknes med reservens «ellers er du fremme …» (nextArr).
//
//   node pipeline/usertest/planb_oracle.mjs [sweep-fil.jsonl] [--limit n] [--gap 3]
// Uten fil: nyeste data/usertest/sweep-*.jsonl som har plan B-rader.
// Skriver data/usertest/oracle-<tid>.jsonl og en oppsummering.
//
// Bruker et eget klientnavn hos Entur, så fasiten ikke spiser kvoten til
// sentur.no. ~15–30 Entur-kall per bytte.

import { readdirSync, readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(HERE, "..", "..", "data", "usertest");
const JP = "https://api.entur.io/journey-planner/v3/graphql";
const CLIENT = "emiliemoldestad-sentur-fasit";
const WALK_MAX_ROUTE_M = 3250;         // = PLAN_B_WALK_MAX_ROUTE_M i trip-planner.tsx
const TRANSFER_SLACK_S = 60;           // = TRANSFER_MARGIN_MIN * 60
const STAY_MAX_MIN = 45;
const STAY_MAX_STOPS = 12;
const WAIT_OFFSETS_MIN = [1, 3, 6, 11, 16];
const PAUSE_MS = 400;

const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const LIMIT = argVal("--limit") ? Number(argVal("--limit")) : Infinity;
const GAP_MIN = argVal("--gap") ? Number(argVal("--gap")) : 3;
const fileArg = args.find((a) => a.endsWith(".jsonl"));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString("nb-NO", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Oslo" }) : "–");
const minOf = (iso) => Math.floor(new Date(iso).getTime() / 60000);

// --- Entur ------------------------------------------------------------------
const cache = new Map();
let calls = 0;
async function gql(query, variables) {
  const key = JSON.stringify([query, variables]);
  if (cache.has(key)) return cache.get(key);
  for (let attempt = 0; attempt < 4; attempt++) {
    await sleep(PAUSE_MS);
    calls++;
    const r = await fetch(JP, { method: "POST", headers: { "content-type": "application/json", "ET-Client-Name": CLIENT }, body: JSON.stringify({ query, variables }) });
    if (r.status === 429) { await sleep(30_000); continue; }
    const j = await r.json();
    if (j.errors) throw new Error(JSON.stringify(j.errors).slice(0, 300));
    cache.set(key, j.data);
    return j.data;
  }
  throw new Error("Entur 429 fire ganger");
}

const TRIP = (withModes) => `query($from: Location!, $to: Location!, $dt: DateTime!, $ban: InputBanned, $ws: Float${withModes ? ", $modes: [TransportModes]" : ""}) {
  trip(from: $from, to: $to, dateTime: $dt, timetableView: false, banned: $ban, walkReluctance: 1,
       transferSlack: ${TRANSFER_SLACK_S}, walkSpeed: $ws, numTripPatterns: 10,
       itineraryFilters: { debug: listAll },
       modes: { accessMode: foot, egressMode: foot, directMode: foot${withModes ? ", transportModes: $modes" : ""} }) {
    tripPatterns { expectedStartTime expectedEndTime systemNotices { tag }
      legs { mode line { publicCode } fromPlace { name } toPlace { name } expectedStartTime expectedEndTime distance serviceJourney { id } } }
  }
}`;
const SJ = `query($id: String!) { serviceJourney(id: $id) {
  passingTimes { quay { id name } arrival { time dayOffset } departure { time dayOffset } } } }`;

async function searchFrom(quay, dtIso, q, ctx) {
  const modes = ctx.modes?.length ? ctx.modes.map((m) => ({ transportMode: m })) : undefined;
  const vars = { from: { place: quay }, to: ctx.destination, dt: dtIso, ban: { serviceJourneys: q.banned }, ws: ctx.walkSpeedKmh / 3.6 };
  const d = await gql(TRIP(!!modes), modes ? { ...vars, modes } : vars);
  return d.trip.tripPatterns.filter((p) => !p.systemNotices.some((s) => s.tag === "outside-search-window"));
}

const desc = (p) => p.legs.map((l) => (l.mode === "foot"
  ? `gå ${Math.round((new Date(l.expectedEndTime) - new Date(l.expectedStartTime)) / 60000)}`
  : `${l.line?.publicCode ?? l.mode} ${hhmm(l.expectedStartTime)} ${l.fromPlace.name}→${l.toPlace.name}`)).join(" > ");

/** Passeringstider for bussen du sitter på, som ISO med samme dato/tidssone som whenIso. */
async function ownStops(sjId, whenIso) {
  const d = await gql(SJ, { id: sjId });
  const pts = d.serviceJourney?.passingTimes ?? [];
  const date = whenIso.slice(0, 10), off = whenIso.slice(19) || "+01:00";
  const iso = (t) => {
    if (!t?.time) return null;
    const base = new Date(`${date}T${t.time}${off}`);
    return new Date(base.getTime() + (t.dayOffset ?? 0) * 86_400_000).toISOString();
  };
  return pts.map((p) => ({ quay: p.quay.id, name: p.quay.name, arr: iso(p.arrival) ?? iso(p.departure) }));
}

/** Beste reserve med rå kraft. Returnerer { arr, how, tried }. */
async function oracle(q, ctx) {
  const found = [];
  const missedMs = new Date(q.missedIso ?? q.missedMs).getTime();
  // Bli sittende og gå av et sted lenger fram. Mister du byttet, er bussen
  // din minst så forsinket at den er på byttestedet når avgangen går — og
  // like sen videre (4.12: uten dette «fant» fasiten bytter lenger fram som
  // bare går når bussen er i rute).
  const lateMs = Math.max(0, missedMs - new Date(q.whenIso).getTime());
  if (q.ownSjId) {
    const stops = await ownStops(q.ownSjId, q.whenIso);
    const i = stops.findIndex((s) => s.quay === q.fromQuay);
    const limitMs = new Date(q.whenIso).getTime() + STAY_MAX_MIN * 60_000;
    for (const s of stops.slice(i + 1, i + 1 + STAY_MAX_STOPS)) {
      if (!s.arr || new Date(s.arr).getTime() > limitMs) break;
      const at = new Date(new Date(s.arr).getTime() + lateMs).toISOString();
      for (const p of await searchFrom(s.quay, at, q, ctx)) {
        if (new Date(p.expectedStartTime).getTime() < new Date(at).getTime() - 30_000) continue;
        found.push({ arr: p.expectedEndTime, how: `bli sittende til ${s.name} (${hhmm(at)}) > ${desc(p)}` });
      }
    }
  }
  // Vent/gå videre fra byttestedet etter at avgangen er borte.
  for (const k of WAIT_OFFSETS_MIN) {
    const dt = new Date(missedMs + k * 60_000).toISOString();
    for (const p of await searchFrom(q.fromQuay, dt, q, ctx)) {
      const walkOnly = p.legs.every((l) => l.mode === "foot");
      if (walkOnly && p.legs.reduce((a, l) => a + (l.distance ?? 0), 0) > WALK_MAX_ROUTE_M) continue;
      if (new Date(p.expectedStartTime).getTime() < new Date(dt).getTime() - 30_000) continue;
      found.push({ arr: p.expectedEndTime, how: `fra byttestedet ${hhmm(dt)} > ${desc(p)}` });
    }
  }
  found.sort((a, b) => new Date(a.arr) - new Date(b.arr));
  return found[0] ?? null;
}

/** Plan C: appens plan B mister sitt eget første bytte. */
function planCQuery(row) {
  const legs = row.best?.legs ?? [];
  const tr = legs.map((l, i) => (l.mode !== "foot" ? i : -1)).filter((i) => i >= 0);
  if (tr.length < 2) return null;
  const prev = legs[tr[0]], next = legs[tr[1]];
  if (!prev.to || !next.sj) return null;
  return {
    fromQuay: prev.to, whenIso: prev.end, ownSjId: prev.sj,
    missedIso: next.start, missedLineId: null,
    banned: [...new Set([...row.q.banned, next.sj])],
  };
}

// --- Kjør ---------------------------------------------------------------------
function latestSweep() {
  const files = readdirSync(OUT_DIR).filter((f) => /^sweep-.*\.jsonl$/.test(f)).sort().reverse();
  for (const f of files) {
    const txt = readFileSync(join(OUT_DIR, f), "utf8");
    if (txt.includes('"planB":[{')) return join(OUT_DIR, f);
  }
  throw new Error("Fant ingen sweep-fil med plan B-rader — kjør sweep.mjs mot en versjon med __planBDebug.");
}

async function main() {
  const file = fileArg ?? latestSweep();
  const recs = readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  // Samme bytte (samme søk) går igjen i mange forslag — sjekk det én gang.
  const rows = [];
  const seen = new Set();
  for (const r of recs) for (const pb of r.planB ?? []) {
    const sig = JSON.stringify([pb.q.fromQuay, pb.q.whenIso, pb.q.banned]);
    if (seen.has(sig)) continue;
    seen.add(sig);
    rows.push({ id: r.id, ...pb });
  }
  mkdirSync(OUT_DIR, { recursive: true });
  const outFile = join(OUT_DIR, `oracle-${new Date().toISOString().slice(0, 16).replace(/[-:T]/g, "")}.jsonl`);
  console.log(`${rows.length} bytter fra ${file}\n→ ${outFile}\n`);
  const bad = [];
  for (const [n, row] of rows.slice(0, LIMIT).entries()) {
    const out = { id: row.id, plan: row.plan, transferAt: row.transferAt, missed: row.q.missedIso };
    try {
      const appB = row.best?.arr ?? null;
      const o = await oracle(row.q, row.ctx);
      out.b = { app: appB, appHow: row.best ? desc({ legs: row.best.legs.map((l) => ({ mode: l.mode, line: { publicCode: l.code }, fromPlace: { name: l.fromName }, toPlace: { name: l.toName }, expectedStartTime: l.start, expectedEndTime: l.end })) }) : null, oracle: o?.arr ?? null, oracleHow: o?.how ?? null };
      out.b.gapMin = appB && o ? minOf(appB) - minOf(o.arr) : (o && !appB ? Infinity : 0);
      const qc = planCQuery(row);
      if (qc && row.nextArr) {
        const oc = await oracle(qc, row.ctx);
        out.c = { app: row.nextArr, oracle: oc?.arr ?? null, oracleHow: oc?.how ?? null };
        out.c.gapMin = oc ? minOf(row.nextArr) - minOf(oc.arr) : 0;
      }
    } catch (e) { out.error = e.message; }
    appendFileSync(outFile, JSON.stringify(out) + "\n");
    // Begge veier: appen dårligere enn fasiten (hull), eller BEDRE (appen
    // lover en reserve som ikke går — 4.12: «16E kl. 07:00» da 70 kl. 07:00 var mistet).
    const flagB = out.b && Math.abs(out.b.gapMin) >= GAP_MIN;
    const flagC = out.c && Math.abs(out.c.gapMin) >= GAP_MIN;
    const word = (g) => (g > 0 ? `${g} min dårligere` : `${-g} min BEDRE — umulig?`);
    console.log(`[${n + 1}/${Math.min(rows.length, LIMIT)}] ${row.id} · ${row.plan} · mister ${hhmm(row.q.missedIso)} på ${row.transferAt}`
      + (out.error ? `\n    FEIL: ${out.error}` : "")
      + (out.b ? `\n    B: app ${hhmm(out.b.app)}, fasit ${hhmm(out.b.oracle)}${flagB ? `  ⚠ ${word(out.b.gapMin)}\n       app:   ${out.b.appHow}\n       fasit: ${out.b.oracleHow}` : " ✓"}` : "")
      + (out.c ? `\n    C: app ${hhmm(out.c.app)}, fasit ${hhmm(out.c.oracle)}${flagC ? `  ⚠ ${word(out.c.gapMin)}\n       fasit: ${out.c.oracleHow}` : " ✓"}` : ""));
    if (flagB || flagC) bad.push(out);
  }
  console.log(`\nFerdig: ${Math.min(rows.length, LIMIT)} bytter, ${calls} Entur-kall, ${bad.length} der appen avviker ≥ ${GAP_MIN} min fra fasiten.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
