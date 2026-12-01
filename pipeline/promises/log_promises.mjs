// Løfteloggen: hva lover reiseplanleggeren i dag?
//
// Hvorfor (2026-11-30): alt vi har testet, spiller av HISTORIKK. Ingen har sjekket
// om «fremme før 09:00, 8 av 10 dager» holder på dagene ETTER at vi sa det. Dette
// skriptet åpner den ekte appen (samme kode som brukerne får) i en hodeløs Chrome,
// søker et fast utvalg reiser med frist, og lagrer svaret: valgt avgang, «N av 10»,
// ankomsttiden som vises, og leggene for alle forslag. check_promises.py spiller av
// akkurat den dagen etter at nattjobben har hentet den.
//
// Ingen avhengigheter: Chrome/Edge styres over DevTools-protokollen med Nodes
// innebygde WebSocket.
//
//   node pipeline/promises/log_promises.mjs                 # dagens utvalg (40 reiser)
//   node pipeline/promises/log_promises.mjs --limit 2       # prøvekjøring
//   PROMISES_BASE=http://localhost:5006 node ...            # mot lokal dev-server
//
// Utvalget: pipeline/promises/panel.json (200 reiser fra reiselaboratoriet, 5 byer).
// Hver dag tas hver 5. reise (rullerer), så hver reise kommer igjen hver 5. dag og
// på ulike ukedager. Fristen er reisens klokkeslett i dag, eller i morgen hvis den
// er mindre enn MIN_LEAD_MIN unna.

import { spawn, execSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, appendFileSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BASE = process.env.PROMISES_BASE ?? "https://feat-reise-modell-reiseplanlegger.emiliemoldestad.workers.dev";
const OUT_DIR = process.env.PROMISES_DIR ?? join(ROOT, "data", "promises");
const ROTATION = 5;              // 200 reiser / 5 = 40 per dag
const MIN_LEAD_MIN = 45;         // kortere til fristen → bruk i morgen
const PAUSE_MS = 15_000;         // mellom reiser (snill mot Entur)
const ANSWER_TIMEOUT_MS = 180_000;
const STABLE_POLLS = 3;          // svaret må være uendret så mange ganger på rad
const POLL_MS = 2_000;

const args = process.argv.slice(2);
const argVal = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : undefined; };
const LIMIT = argVal("--limit") ? Number(argVal("--limit")) : Infinity;
const ONLY = argVal("--only");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pad = (n) => String(n).padStart(2, "0");
const ymd = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function findBrowser() {
  const c = [
    process.env.PROMISES_BROWSER,
    join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
  ].filter(Boolean);
  const hit = c.find((p) => existsSync(p));
  if (!hit) throw new Error("Fant verken Chrome eller Edge (sett PROMISES_BROWSER).");
  return hit;
}

// ---------------------------------------------------------------------------
// Minimal DevTools-klient
// ---------------------------------------------------------------------------

async function launch() {
  const profile = join(tmpdir(), `promises-chrome-${process.pid}`);
  const proc = spawn(findBrowser(), [
    "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
    "--no-first-run", "--no-default-browser-check", "--disable-extensions",
    "--window-size=420,900", "about:blank",
  ], { stdio: "ignore" });
  const portFile = join(profile, "DevToolsActivePort");
  for (let i = 0; i < 100 && !existsSync(portFile); i++) await sleep(200);
  if (!existsSync(portFile)) throw new Error("Nettleseren startet ikke (ingen DevToolsActivePort).");
  await sleep(200);
  const port = readFileSync(portFile, "utf8").split("\n")[0].trim();
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === "page");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { res, rej } = pending.get(m.id);
      pending.delete(m.id);
      m.error ? rej(new Error(m.error.message)) : res(m.result);
    }
  };
  const send = (method, params = {}) => new Promise((res, rej) => {
    const i = ++id;
    pending.set(i, { res, rej });
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const evaluate = async (expr) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };
  const close = async () => {
    try { await send("Browser.close"); } catch { /* allerede lukket */ }
    ws.close();
    await sleep(500);
    try { proc.kill(); } catch { /* */ }
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* Windows holder filer litt */ }
  };
  await send("Page.enable");
  await send("Runtime.enable");
  return { send, evaluate, close };
}

/** Venter til appen har et ferdig svar for `certainty` som har stått stille en stund. */
async function waitForAnswer(cdp, certainty, startedAt) {
  let last = null, same = 0;
  while (Date.now() - startedAt < ANSWER_TIMEOUT_MS) {
    await sleep(POLL_MS);
    const s = await cdp.evaluate("JSON.stringify(window.__reiseDebug ?? null)");
    const d = s ? JSON.parse(s) : null;
    if (!d || d.certainty !== certainty) { same = 0; last = null; continue; }
    // Kandidater som fortsatt beregnes, har pOnTime null uten noData og uten
    // «mangler»; vent til svaret står stille.
    if (s === last) { if (++same >= STABLE_POLLS) return d; } else { same = 0; last = s; }
  }
  return last ? { ...JSON.parse(last), timedOut: true } : null;
}

// ---------------------------------------------------------------------------

function todaysTrips(panel, now) {
  const day = Math.floor((Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()) - Date.UTC(2026, 11, 1)) / 86_400_000);
  const slot = ((day % ROTATION) + ROTATION) % ROTATION;
  return panel.filter((_, i) => i % ROTATION === slot);
}

function tripUrl(t, date) {
  const from = `coords:${t.from.lat},${t.from.lon}|${t.from.name}`;
  const to = `${t.to.stopPlace}|${t.to.name}`;
  const q = new URLSearchParams({ from, to, date, time: t.time, arriveBy: "1" });
  return `${BASE}/reise?${q}`;
}

async function main() {
  const panel = JSON.parse(readFileSync(join(HERE, "panel.json"), "utf8"));
  const now = new Date();
  let trips = ONLY ? panel.filter((t) => ONLY.split(",").includes(t.id)) : todaysTrips(panel, now);
  trips = trips.slice(0, LIMIT);
  mkdirSync(OUT_DIR, { recursive: true });
  const outFile = join(OUT_DIR, `promises-${ymd(now)}.jsonl`);
  console.log(`${trips.length} reiser mot ${BASE} → ${outFile}`);

  // Hvilken versjon av appen lovet dette? Siste commit på grenen preview-siten
  // deployer fra (Cloudflare bygger ~20 min etter push — nær nok til å skille
  // regelendringer fra hverandre i etterkontrollen).
  let version = null;
  try {
    execSync("git fetch -q origin feat/reise-modell", { cwd: ROOT, stdio: "ignore", timeout: 30_000 });
    version = execSync("git log -1 --format=%h%x20%cI origin/feat/reise-modell", { cwd: ROOT }).toString().trim();
  } catch { /* uten nett eller git: logg uten versjon */ }

  const cdp = await launch();
  let ok = 0, failed = 0;
  try {
    for (const [i, t] of trips.entries()) {
      const [h, m] = t.time.split(":").map(Number);
      const d = new Date(now); d.setHours(h, m, 0, 0);
      if (d.getTime() - Date.now() < MIN_LEAD_MIN * 60_000) d.setDate(d.getDate() + 1);
      const date = ymd(d);
      const url = tripUrl(t, date);
      const rec = { loggedAt: new Date().toISOString(), base: BASE, id: t.id, region: t.region,
        date, time: t.time, url, version, answers: {} };
      try {
        const started = Date.now();
        await cdp.send("Page.navigate", { url });
        const normal = await waitForAnswer(cdp, "normal", started);
        rec.answers.normal = normal;
        if (normal) {
          // «Viktig avtale» regnes av de samme dataene — ingen nye Entur-kall.
          const clicked = await cdp.evaluate(`(() => {
            const b = [...document.querySelectorAll('button')].find(x => x.textContent.includes('Viktig avtale'));
            if (!b) return false; b.click(); return true; })()`);
          rec.answers.high = clicked ? await waitForAnswer(cdp, "high", Date.now()) : null;
        }
        // pOnTime er { normal, high }: sjansen regnet med hvert nivås forsiktighet.
        const p = normal?.promise?.pOnTime?.normal;
        console.log(`[${i + 1}/${trips.length}] ${t.id} ${date} ${t.time}: ${normal?.kind ?? "INGEN SVAR"}`
          + (normal?.depHHMM ? ` dra ${normal.leaveHHMM ?? normal.depHHMM} (${normal.pick?.lines})` : "")
          + (typeof p === "number" ? ` p=${p.toFixed(2)}` : "")
          + (normal?.timedOut ? " [tidsavbrudd]" : ""));
        normal ? ok++ : failed++;
      } catch (e) {
        rec.error = String(e?.message ?? e);
        failed++;
        console.log(`[${i + 1}/${trips.length}] ${t.id}: FEIL ${rec.error}`);
      }
      appendFileSync(outFile, JSON.stringify(rec) + "\n");
      if (i < trips.length - 1) await sleep(PAUSE_MS);
    }
  } finally {
    await cdp.close();
  }
  console.log(`Ferdig: ${ok} svar, ${failed} uten svar.`);
  process.exitCode = ok === 0 && trips.length > 0 ? 1 : 0;
}

main().catch((e) => { console.error(e); process.exit(1); });
