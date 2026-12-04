// Brukertest-sveip: mange ekte reisesøk mot den ekte siten, med automatiske
// feilsjekker. Laget 2026-12-01 før lansering, etter Emilies ønske om at hennes
// første søk ikke skal finne en feil vi ikke har funnet.
//
// For hvert søk: stedene slås opp i Enturs stoppsøk slik en bruker skriver dem,
// siden åpnes i hodeløs Chrome i mobilbredde (375 px), vi venter til svaret står
// stille, klikker «Viktig avtale», og sjekker:
//   - svar i det hele tatt, og hvor lang tid det tok
//   - JavaScript-feil, konsollfeil, HTTP-feil
//   - tekst som aldri skal vises (NaN, undefined, Infinity, Invalid Date, [object …)
//   - vannrett rulling på mobil
//   - tallene: «dra» etter avgang, valgt reise etter fristen, sjanse utenfor 0–1,
//     «Viktig avtale» som drar SENERE enn «Vanlig dag», tidligere-råd som er senere
//
//   SWEEP_BASE=https://sentur.no node pipeline/usertest/sweep.mjs [--only id,id] [--limit n]
// Skriver data/usertest/sweep-<tid>.jsonl og en oppsummering på skjermen.

import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, appendFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BASE = process.env.SWEEP_BASE ?? "https://sentur.no";
const OUT_DIR = join(ROOT, "data", "usertest");
const PAUSE_MS = 20_000;
const ANSWER_TIMEOUT_MS = 150_000;
const SLOW_MS = 45_000;
const CLIENT = "emiliemoldestad-sentur";

const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const ONLY = argVal("--only")?.split(",");
const LIMIT = argVal("--limit") ? Number(argVal("--limit")) : Infinity;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (n) => { const d = new Date(); d.setDate(d.getDate() + n); return ymd(d); };
const nextDow = (dow) => { const d = new Date(); do d.setDate(d.getDate() + 1); while (d.getDay() !== dow); return ymd(d); };
const inMin = (m) => { const d = new Date(Date.now() + m * 60_000); return { date: ymd(d), time: `${pad(d.getHours())}:${pad(d.getMinutes())}` }; };

// Tekst slik en bruker skriver den. «@adr» = adresse (Enturs adresselag).
// when: { day: 0|1|"sat"|"sun"|"+7", time, arriveBy } eller { inMin, arriveBy }.
const CASES = [
  // Oslo
  { id: "osl-tbane-ring", from: "Kringsjå", to: "Skullerud", when: { day: 1, time: "08:30", arriveBy: true } },
  { id: "osl-trikk", from: "Jernbanetorget", to: "Frogner plass", when: { day: 0, time: "17:30", arriveBy: true } },
  { id: "osl-adr", from: "@Thereses gate 20, Oslo", to: "Blindern", when: { day: 1, time: "09:00", arriveBy: true } },
  { id: "osl-gardermoen", from: "Oslo S", to: "Oslo lufthavn", when: { day: 1, time: "06:00", arriveBy: true } },
  { id: "osl-natt", from: "Nationaltheatret", to: "Lillestrøm", when: { day: 0, time: "23:55", arriveBy: false } },
  { id: "osl-snart", from: "Majorstuen", to: "Storo", when: { inMin: 25, arriveBy: true } },
  { id: "osl-buss-for-tog", from: "Drammen", to: "Kongsberg", when: { day: 0, time: "18:00", arriveBy: true } },
  { id: "osl-ekspress", from: "Oslo bussterminal", to: "Gjøvik skysstasjon", when: { day: "sat", time: "14:00", arriveBy: true } },
  { id: "osl-baat", from: "Aker brygge", to: "Nesoddtangen", when: { day: 1, time: "08:00", arriveBy: true } },
  // Bergen
  { id: "bgo-bybane", from: "Nesttun terminal", to: "Bergen lufthavn", when: { day: 1, time: "07:30", arriveBy: true } },
  { id: "bgo-bytte", from: "Lyderhornsveien", to: "Øvsttun", when: { day: 1, time: "08:15", arriveBy: true } },
  { id: "bgo-adr", from: "@Kalfarveien 31, Bergen", to: "Haukeland universitetssjukehus", when: { day: 0, time: "15:00", arriveBy: true } },
  { id: "bgo-sotra", from: "Bergen busstasjon", to: "Straume terminal", when: { day: 0, time: "16:30", arriveBy: false } },
  { id: "bgo-baat", from: "Strandkaiterminalen", to: "Kleppestø", when: { day: "sun", time: "12:00", arriveBy: true } },
  { id: "bgo-tog", from: "Bergen stasjon", to: "Voss stasjon", when: { day: 1, time: "10:00", arriveBy: true } },
  { id: "bgo-lang", from: "Bergen", to: "Oslo S", when: { day: "+7", time: "20:00", arriveBy: true } },
  // Trondheim, Stavanger, Kristiansand
  { id: "trd-vaernes", from: "Trondheim S", to: "Trondheim lufthavn", when: { day: 0, time: "18:30", arriveBy: true } },
  { id: "trd-adr", from: "@Klæbuveien 120, Trondheim", to: "Sluppen, Trondheim", when: { day: 1, time: "08:05", arriveBy: true } },
  { id: "trd-trikk", from: "St. Olavs gate", to: "Lian", when: { day: "sat", time: "11:00", arriveBy: false } },
  { id: "svg-tog", from: "Sandnes sentrum", to: "Stavanger stasjon", when: { day: 1, time: "07:45", arriveBy: true } },
  { id: "svg-flybuss", from: "Stavanger sentrum", to: "Stavanger lufthavn", when: { day: 0, time: "19:00", arriveBy: true } },
  { id: "krs-arendal", from: "Kristiansand rutebilstasjon", to: "Arendal bussterminal", when: { day: 1, time: "09:00", arriveBy: true } },
  // Nord og vest
  { id: "tos-uit", from: "@Storgata 50, Tromsø", to: "UiT", when: { day: "sat", time: "10:00", arriveBy: true } },
  { id: "boo-fly", from: "Bodø sentrum", to: "Bodø lufthavn", when: { day: 1, time: "07:00", arriveBy: true } },
  { id: "aes-moa", from: "Moa trafikkterminal", to: "Ålesund", when: { day: 0, time: "20:00", arriveBy: false } },
  { id: "fly", from: "Bergen lufthavn", to: "Trondheim lufthavn", when: { day: 1, time: "19:00", arriveBy: true } },
  // Østlandet ellers
  { id: "fre-buss", from: "Fredrikstad bussterminal", to: "Sarpsborg", when: { day: 1, time: "08:00", arriveBy: true } },
  { id: "lil-buss", from: "Lillehammer skysstasjon", to: "Hamar stasjon", when: { day: "sun", time: "16:00", arriveBy: true } },
  { id: "tbg-buss", from: "Tønsberg", to: "Sandefjord lufthavn Torp", when: { day: 1, time: "06:30", arriveBy: true } },
  // Kanttilfeller
  { id: "kant-gange", from: "Bergen busstasjon", to: "Bergen stasjon", when: { day: 0, time: "17:00", arriveBy: true } },
  { id: "kant-samme", from: "Lagunen terminal", to: "Lagunen terminal", when: { day: 1, time: "09:00", arriveBy: true } },
  { id: "kant-ingen", from: "Longyearbyen", to: "Oslo S", when: { day: 1, time: "12:00", arriveBy: true } },
  { id: "kant-tidlig", from: "Åsane terminal", to: "Lagunen terminal", when: { day: 1, time: "05:15", arriveBy: true } },
  { id: "kant-midnatt", from: "Oslo S", to: "Lillestrøm", when: { day: 0, time: "00:30", arriveBy: true, nextDay: true } },
  { id: "kant-hverdag-avgang", from: "Lagunen terminal", to: "Åsane terminal", when: { day: 1, time: "16:00", arriveBy: false } },
  { id: "kant-langt-fram", from: "Storo", to: "Sinsen", when: { day: "+7", time: "08:00", arriveBy: true } },
];

async function geocode(text) {
  const addr = text.startsWith("@");
  const q = addr ? text.slice(1) : text;
  const u = `https://api.entur.io/geocoder/v1/autocomplete?text=${encodeURIComponent(q)}&size=5&lang=no`;
  const r = await fetch(u, { headers: { "ET-Client-Name": CLIENT }, signal: AbortSignal.timeout(20_000) });
  const feats = (await r.json()).features ?? [];
  const f = addr ? feats.find((x) => x.properties.layer === "address") ?? feats[0]
                 : feats.find((x) => x.properties.layer === "venue") ?? feats[0];
  if (!f) return null;
  const [lon, lat] = f.geometry.coordinates;
  const name = f.properties.label ?? f.properties.name;
  return f.properties.layer === "venue" && f.properties.id?.startsWith("NSR:StopPlace")
    ? `${f.properties.id}|${name}` : `coords:${lat},${lon}|${name}`;
}

function resolveWhen(w) {
  if (w.inMin != null) return { ...inMin(w.inMin), arriveBy: w.arriveBy };
  let date = w.day === "sat" ? nextDow(6) : w.day === "sun" ? nextDow(0) : w.day === "+7" ? addDays(7) : addDays(w.day);
  if (w.nextDay) date = addDays(1);
  // I dag, men klokkeslettet er passert → i morgen (som en bruker ville gjort)
  if (w.day === 0 && !w.nextDay) {
    const [h, m] = w.time.split(":").map(Number);
    const t = new Date(); t.setHours(h, m, 0, 0);
    if (t.getTime() < Date.now() + 20 * 60_000) date = addDays(1);
  }
  return { date, time: w.time, arriveBy: w.arriveBy };
}

function findBrowser() {
  const c = [process.env.SWEEP_BROWSER,
    join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean);
  const hit = c.find((p) => existsSync(p));
  if (!hit) throw new Error("Fant verken Chrome eller Edge.");
  return hit;
}

async function launch() {
  const profile = join(tmpdir(), `sweep-chrome-${process.pid}`);
  const proc = spawn(findBrowser(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=375,812", "about:blank"],
    { stdio: "ignore" });
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(200);
  await sleep(200);
  const port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id); pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    } else if (m.method) events.push(m);
  };
  // Tidsgrense: et CDP-kall som aldri svarer stoppet hele sveipet (1.12).
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
    setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error(`CDP ${method} svarte ikke på 60 s`)); } }, 60_000);
  });
  const evaluate = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable"); await send("Log.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  const close = async () => {
    try { await send("Browser.close"); } catch { /* */ }
    ws.close(); await sleep(500);
    try { proc.kill(); } catch { /* */ }
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* */ }
  };
  return { send, evaluate, close, events };
}

async function waitStable(cdp, certainty, started) {
  let last = null, same = 0, firstAt = null;
  while (Date.now() - started < ANSWER_TIMEOUT_MS) {
    await sleep(2000);
    const s = await cdp.evaluate(`JSON.stringify({ d: window.__reiseDebug ?? null,
      t: document.querySelector('main')?.innerText ?? document.body.innerText })`);
    const { d, t } = JSON.parse(s);
    if (d && d.certainty === certainty && firstAt == null) firstAt = Date.now() - started;
    // Uten debug-svar: ferdig når teksten har stått stille lenge (f.eks. «ingen reiser»)
    const key = d && d.certainty === certainty ? JSON.stringify(d) + t.length : (d ? null : t);
    // Uten svar: bare en sluttmelding avslutter raskt. Ellers 30 s uten
    // endring — 12 s ga falske «ingen svar» mens reserven ble hentet (1.12).
    const final = !d && /Ingen reiseforslag|samme sted|Kunne ikke|For mye pågang/.test(t);
    if (key && key === last) { if (++same >= (d ? 3 : final ? 3 : 15)) return { d, t, firstAt, total: Date.now() - started }; }
    else { same = 0; last = key; }
  }
  const s = await cdp.evaluate(`JSON.stringify({ d: window.__reiseDebug ?? null, t: document.querySelector('main')?.innerText ?? '' })`);
  return { ...JSON.parse(s), firstAt, total: Date.now() - started, timedOut: true };
}

const BAD_TEXT = [/\bNaN\b/, /\bundefined\b/, /\bInfinity\b/, /Invalid Date/, /\[object /, /\bnull\b/];
const toMin = (hhmm) => { if (!hhmm) return null; const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };

function checks(c, when, normal, high, net, dom) {
  const f = [];
  if (!normal?.d) f.push("INGEN SVAR (debug mangler)");
  if (normal?.timedOut) f.push(`tidsavbrudd etter ${Math.round(normal.total / 1000)} s`);
  else if (normal?.firstAt && normal.firstAt > SLOW_MS) f.push(`tregt: første svar etter ${Math.round(normal.firstAt / 1000)} s`);
  for (const [lbl, r] of [["vanlig", normal], ["viktig", high]]) {
    if (!r?.t) continue;
    for (const re of BAD_TEXT) { const m = r.t.match(re); if (m) f.push(`tekst (${lbl}) inneholder «${m[0]}»: …${r.t.slice(Math.max(0, m.index - 50), m.index + 30).replace(/\s+/g, " ")}…`); }
  }
  if (dom?.overflow) f.push(`vannrett rulling: ${dom.overflow}`);
  for (const e of net.exceptions) f.push(`JS-unntak: ${e}`);
  for (const e of net.consoleErrors) f.push(`konsollfeil: ${e}`);
  for (const e of net.httpErrors) f.push(`HTTP: ${e}`);
  const d = normal?.d;
  if (d?.kind === "pick") {
    const p = d.promise?.pOnTime;
    for (const v of [p?.normal, p?.high, d.promise?.pMake]) if (typeof v === "number" && (v < 0 || v > 1)) f.push(`sjanse utenfor 0–1: ${v}`);
    const dep = toMin(d.depHHMM), leave = toMin(d.leaveHHMM);
    if (dep != null && leave != null && ((leave - dep + 1440) % 1440) > 0 && ((leave - dep + 1440) % 1440) < 720) f.push(`«dra» ${d.leaveHHMM} er ETTER avgang ${d.depHHMM}`);
    // 80 %-ankomsten kan ligge litt etter fristen når sjansen er 0,78–0,80; over 0,85 skal den ikke det
    if (d.deadline && d.promise?.arrival && new Date(d.promise.arrival) > new Date(d.deadline)
        && (p?.normal ?? 0) >= 0.85) f.push(`lovet ankomst ${d.promise.arrival} etter fristen ${d.deadline} med p=${p?.normal}`);
    if (d.promise?.saferHint && toMin(d.promise.saferHint.dep) > dep && toMin(d.promise.saferHint.dep) - dep < 720) f.push(`«sikrere»-rådet ${d.promise.saferHint.dep} er senere enn valgt ${d.depHHMM}`);
    const hd = high?.d;
    if (hd?.kind === "pick" && toMin(hd.depHHMM) > dep && toMin(hd.depHHMM) - dep < 720) f.push(`«Viktig avtale» drar SENERE (${hd.depHHMM}) enn «Vanlig dag» (${d.depHHMM})`);
    const seen = new Set();
    for (const cd of d.candidates ?? []) {
      const k = `${cd.dep}|${cd.arr}|${cd.lines}`;
      if (seen.has(k)) f.push(`dobbelt forslag: ${k}`);
      seen.add(k);
    }
  }
  return f;
}

async function main() {
  let cases = ONLY ? CASES.filter((c) => ONLY.includes(c.id)) : CASES;
  cases = cases.slice(0, LIMIT);
  mkdirSync(OUT_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, "");
  const outFile = join(OUT_DIR, `sweep-${stamp}.jsonl`);
  console.log(`${cases.length} søk mot ${BASE} → ${outFile}`);
  const cdp = await launch();
  const summary = [];
  try {
    for (const [i, c] of cases.entries()) {
      const rec = { id: c.id, from: c.from, to: c.to };
      try {
        const [from, to] = [await geocode(c.from), await geocode(c.to)];
        rec.fromRes = from; rec.toRes = to;
        if (!from || !to) throw new Error(`fant ikke sted: ${!from ? c.from : c.to}`);
        const w = resolveWhen(c.when);
        rec.when = w;
        const q = new URLSearchParams({ from, to, date: w.date, time: w.time, ...(w.arriveBy ? { arriveBy: "1" } : {}) });
        const url = `${BASE}/reise?${q}`;
        rec.url = url;
        cdp.events.length = 0;
        const started = Date.now();
        await cdp.send("Page.navigate", { url });
        const normal = await waitStable(cdp, "normal", started);
        // Reservens søk og svar per bytte — for planb_oracle.mjs (fasiten).
        rec.planB = await cdp.evaluate("JSON.parse(JSON.stringify(window.__planBDebug ?? null))").catch(() => null);
        let high = null;
        if (normal?.d) {
          const ok = await cdp.evaluate(`(() => { const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Viktig avtale')); if (!b) return false; b.click(); return true; })()`);
          high = ok ? await waitStable(cdp, "high", Date.now()) : null;
          if (!ok) rec.noHighButton = true;
        }
        const dom = await cdp.evaluate(`(() => { const w = document.documentElement.scrollWidth, v = window.innerWidth;
          if (w <= v + 1) return { overflow: null };
          const wide = [...document.querySelectorAll('main *')].filter(e => e.getBoundingClientRect().right > v + 1)
            .slice(0, 3).map(e => e.tagName + '.' + String(e.className).slice(0, 40) + ' «' + (e.innerText || '').slice(0, 30) + '»');
          return { overflow: w + ' px > ' + v + ' px: ' + wide.join(' | ') }; })()`);
        const ev = cdp.events;
        const net = {
          exceptions: ev.filter((e) => e.method === "Runtime.exceptionThrown").map((e) => e.params.exceptionDetails.exception?.description?.split("\n")[0] ?? e.params.exceptionDetails.text),
          consoleErrors: ev.filter((e) => e.method === "Runtime.consoleAPICalled" && e.params.type === "error")
            .map((e) => e.params.args.map((a) => a.value ?? a.description ?? "").join(" ").slice(0, 200)),
          httpErrors: ev.filter((e) => e.method === "Network.responseReceived" && e.params.response.status >= 400)
            .map((e) => `${e.params.response.status} ${e.params.response.url.slice(0, 120)}`)
            .concat(ev.filter((e) => e.method === "Network.loadingFailed" && !e.params.canceled)
              .map((e) => `feilet: ${e.params.errorText}`)),
        };
        rec.normal = normal; rec.high = high; rec.net = net; rec.dom = dom;
        rec.flags = checks(c, w, normal, high, net, dom);
      } catch (e) {
        rec.flags = [`FEIL i testen: ${e.message}`];
      }
      appendFileSync(outFile, JSON.stringify(rec) + "\n");
      const d = rec.normal?.d;
      const line = `[${i + 1}/${cases.length}] ${c.id}: ${d?.kind ?? "-"}`
        + (d?.depHHMM ? ` dra ${d.leaveHHMM} (${d.pick?.lines}) → ${d.pick?.arr}, p=${d.promise?.pOnTime?.normal?.toFixed?.(2)}` : "")
        + (rec.high?.d?.depHHMM ? ` | viktig ${rec.high.d.leaveHHMM}` : "")
        + ` | ${rec.normal?.firstAt ? Math.round(rec.normal.firstAt / 1000) + " s" : "-"}`
        + (rec.flags.length ? `\n    ⚠ ${rec.flags.join("\n    ⚠ ")}` : "");
      console.log(line);
      summary.push({ id: c.id, flags: rec.flags.length });
      if (i < cases.length - 1) await sleep(PAUSE_MS);
    }
  } finally { await cdp.close(); }
  const bad = summary.filter((s) => s.flags);
  console.log(`\nFerdig: ${summary.length} søk, ${bad.length} med flagg: ${bad.map((b) => b.id).join(", ")}`);
}

main().catch((e) => { console.error(e); process.exit(1); });
