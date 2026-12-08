// Tid til svar på /reise: kald nettleser per søk (eller --warm: én nettleser),
// valgfri 4G-struping (8 Mbit/s, 150 ms). Logger når kortene, poengsummen og
// window.__reiseDebug kommer, og ALLE nettverkskall — også DuckDB-workerens
// (Target.setAutoAttach; en vanlig nettverkslogg ser dem ikke). Venter 20 s
// etter at svaret står, så bakgrunnsnedlastinger kommer med.
// Laget 6.12.2026, se STATUS.md.
//
//   node pipeline/usertest/ttfa.mjs https://sentur.no ut.json [--throttle] [--warm]
//   ONLY=osl-tbane-ring,bgo-bytte node pipeline/usertest/ttfa.mjs ...
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const [BASE, OUT] = process.argv.slice(2);
const THROTTLE = process.argv.includes("--throttle");
const WARM = process.argv.includes("--warm");
const CLIENT = "emiliemoldestad-sentur";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d); };

const ALL = [
  ["osl-tbane-ring", "Kringsjå", "Skullerud", "08:30"],
  ["osl-adr", "@Thereses gate 20, Oslo", "Blindern", "09:00"],
  ["osl-gardermoen", "Oslo S", "Oslo lufthavn", "06:00"],
  ["bgo-bytte", "Lyderhornsveien", "Øvsttun", "08:15"],
  ["bgo-adr", "@Kalfarveien 31, Bergen", "Haukeland universitetssjukehus", "15:00"],
  ["trd-adr", "@Klæbuveien 120, Trondheim", "Sluppen, Trondheim", "08:05"],
  ["svg-tog", "Sandnes sentrum", "Stavanger stasjon", "07:45"],
  ["krs-arendal", "Kristiansand rutebilstasjon", "Arendal bussterminal", "09:00"],
  ["fre-buss", "Fredrikstad bussterminal", "Sarpsborg", "08:00"],
  ["tos-uit", "@Storgata 50, Tromsø", "UiT", "10:00"],
];
const CASES = ALL.filter((c) => !process.env.ONLY || process.env.ONLY.split(',').includes(c[0]));

async function geocode(text) {
  const addr = text.startsWith("@");
  const q = addr ? text.slice(1) : text;
  const r = await fetch(`https://api.entur.io/geocoder/v1/autocomplete?text=${encodeURIComponent(q)}&size=5&lang=no`,
    { headers: { "ET-Client-Name": CLIENT } });
  const feats = (await r.json()).features ?? [];
  const f = addr ? feats.find((x) => x.properties.layer === "address") ?? feats[0]
                 : feats.find((x) => x.properties.layer === "venue") ?? feats[0];
  const [lon, lat] = f.geometry.coordinates;
  const name = f.properties.label ?? f.properties.name;
  return f.properties.layer === "venue" && f.properties.id?.startsWith("NSR:StopPlace")
    ? `${f.properties.id}|${name}` : `coords:${lat},${lon}|${name}`;
}

const browser = [join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
  "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((p) => existsSync(p));

async function launch() {
  const profile = join(tmpdir(), `ttfa-${process.pid}-${Date.now()}`);
  const proc = spawn(browser, ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--disable-extensions", "--window-size=375,812", "about:blank"], { stdio: "ignore" });
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(200);
  await sleep(300);
  const port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pending = new Map(); const events = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const { res, rej } = pending.get(m.id); pending.delete(m.id); m.error ? rej(new Error(m.error.message)) : res(m.result); }
    else if (m.method) {
      events.push({ ...m, at: Date.now() });
      if (m.method === "Target.attachedToTarget") {
        const sid = m.params.sessionId;
        send("Network.enable", {}, sid).catch(() => {});
        send("Runtime.runIfWaitingForDebugger", {}, sid).catch(() => {});
      }
    }
  };
  const send = (method, params = {}, sessionId) => new Promise((res, rej) => { const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify(sessionId ? { id: i, method, params, sessionId } : { id: i, method, params })); });
  const evaluate = async (expr) => { const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true }); return r.result.value; };
  await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  await send("Page.enable"); await send("Runtime.enable"); await send("Network.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 375, height: 812, deviceScaleFactor: 2, mobile: true });
  if (THROTTLE) await send("Network.emulateNetworkConditions",
    { offline: false, latency: 150, downloadThroughput: 1.6e6 / 8 * 5, uploadThroughput: 750e3 / 8 * 2 }); // ~8 Mbit ned, 150 ms
  const close = async () => { try { await send("Browser.close"); } catch {} ws.close(); await sleep(500); try { proc.kill(); } catch {} try { rmSync(profile, { recursive: true, force: true }); } catch {} };
  return { send, evaluate, close, events };
}

const results = [];
let shared = WARM ? await launch() : null;
for (const [id, from, to, time] of CASES) {
  const q = new URLSearchParams({ from: await geocode(from), to: await geocode(to), date: tomorrow(), time, arriveBy: "1" });
  const url = `${BASE}/reise?${q}`;
  const cdp = shared ?? await launch();
  cdp.events.length = 0;
  const t0 = Date.now();
  await cdp.send("Page.navigate", { url });
  const marks = {}; const snaps = []; let lastText = ""; let lastDbg = ""; let stableSince = null;
  while (Date.now() - t0 < 120_000) {
    await sleep(200);
    const s = await cdp.evaluate(`JSON.stringify({ t: (document.querySelector('main')?.innerText ?? '').slice(0, 2000),
      d: window.__reiseDebug ? JSON.stringify({ c: window.__reiseDebug.certainty, k: window.__reiseDebug.kind, l: window.__reiseDebug.leaveHHMM, p: window.__reiseDebug.promise?.pOnTime }) : '' })`).catch(() => null);
    if (!s) continue;
    const { t, d } = JSON.parse(s); const el = Date.now() - t0;
    if (t !== lastText) { snaps.push([el, t.replace(/\s+/g, " ").slice(0, 220)]); lastText = t; stableSince = el; }
    if (!marks.score && /\d+ av 10/.test(t)) marks.score = el;
    if (!marks.cards && /\b\d{1,2}:\d{2}\b.*\b\d{1,2}:\d{2}\b/s.test(t) && /min\b/.test(t)) marks.cards = el;
    if (!marks.answer && /Dra |Gå hjemmefra|Gå fra/.test(t)) marks.answer = el;
    if (d && d !== lastDbg) { lastDbg = d; if (!marks.debug) marks.debug = el; marks.debugLast = el; }
    if (marks.debug && el - stableSince > 6000 && el - marks.debugLast > 6000) break;
  }
  await sleep(20000);
  // FULLDBG=1: hele window.__reiseDebug til slutt (for å sammenlikne svar).
  const full = process.env.FULLDBG ? await cdp.evaluate(`JSON.stringify(window.__reiseDebug ?? null)`).catch(() => null) : null;
  const reqs = new Map();
  for (const e of cdp.events) {
    if (e.method === "Network.requestWillBeSent") reqs.set(e.params.requestId, { url: e.params.request.url, start: e.at - t0, worker: !!e.sessionId });
    if (e.method === "Network.responseReceived") { const r = reqs.get(e.params.requestId); if (r) { r.status = e.params.response.status; r.fromCache = e.params.response.fromDiskCache; } }
    if (e.method === "Network.loadingFinished") { const r = reqs.get(e.params.requestId); if (r) { r.end = e.at - t0; r.bytes = e.params.encodedDataLength; } }
    if (e.method === "Network.loadingFailed") { const r = reqs.get(e.params.requestId); if (r) { r.end = e.at - t0; r.failed = e.params.errorText; } }
  }
  const rec = { id, url, marks, snaps, dbg: lastDbg, full: full ? JSON.parse(full) : undefined, reqs: [...reqs.values()] };
  results.push(rec);
  const kb = Math.round(rec.reqs.reduce((a, r) => a + (r.bytes ?? 0), 0) / 1024);
  const wkb = Math.round(rec.reqs.filter((r) => r.worker).reduce((a, r) => a + (r.bytes ?? 0), 0) / 1024);
  console.log(id.padEnd(16), JSON.stringify(marks), `${rec.reqs.length} req, ${kb} KB (worker ${wkb} KB)`, lastDbg);
  if (!shared) await cdp.close();
  await sleep(5000);
}
if (shared) await shared.close();
writeFileSync(OUT, JSON.stringify(results, null, 1));
