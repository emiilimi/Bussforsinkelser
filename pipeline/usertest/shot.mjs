// Skjermbilde av reiseforslagene slik en mobil ser dem (375 px, hodeløs
// Chrome) — for å sjekke utseendet uten nettleserpanelet, som klipper høyre
// kant. Bruk:
//   node pipeline/usertest/shot.mjs "<url>" [ut.png] [--expand N] [--click "Plan B"] [--wide]
// Venter til kortene er ferdig regnet («Regner …» borte), og tar bilde av
// hele resultatlista. --expand N åpner kort nr. N (1 = øverste) først.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";

const args = process.argv.slice(2);
const url = args[0];
if (!url) { console.error("Bruk: node shot.mjs <url> [ut.png] [--expand N] [--wide]"); process.exit(2); }
const out = args[1] && !args[1].startsWith("--") ? args[1] : join("data", "usertest", "shot.png");
const expandIdx = args.includes("--expand") ? Number(args[args.indexOf("--expand") + 1]) : 0;
const wide = args.includes("--wide");
const W = wide ? 1280 : 375, H = wide ? 900 : 812;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findBrowser() {
  const c = [process.env.SWEEP_BROWSER,
    join(process.env.LOCALAPPDATA ?? "", "Google", "Chrome", "Application", "chrome.exe"),
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe"].filter(Boolean);
  const hit = c.find((p) => existsSync(p));
  if (!hit) throw new Error("Fant verken Chrome eller Edge.");
  return hit;
}

const profile = join(tmpdir(), `shot-chrome-${process.pid}`);
const proc = spawn(findBrowser(), ["--headless=new", "--remote-debugging-port=0", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--window-size=${W},${H}`, "about:blank"],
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
ws.onmessage = (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) {
    const { res, rej } = pending.get(m.id); pending.delete(m.id);
    m.error ? rej(new Error(m.error.message)) : res(m.result);
  }
};
const send = (method, params = {}) => new Promise((res, rej) => {
  const i = ++id; pending.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params }));
  setTimeout(() => { if (pending.has(i)) { pending.delete(i); rej(new Error(`CDP ${method} svarte ikke på 60 s`)); } }, 60_000);
});
const evaluate = async (expr) => {
  const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return r.result.value;
};

try {
  await send("Page.enable"); await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: W, height: H, deviceScaleFactor: 2, mobile: !wide });
  await send("Page.navigate", { url });
  // Ferdig = minst ett kort, og ingen «Regner …»/«Sjekker hvor ofte» på 3 s.
  const t0 = Date.now();
  let calm = 0;
  while (Date.now() - t0 < 120_000) {
    const busy = await evaluate(`(() => { const t = document.body?.innerText ?? "";
      return !/Detaljer|Ingen reiseforslag|Kunne ikke/.test(t) || /Regner …|Sjekker hvor ofte/.test(t); })()`).catch(() => true);
    calm = busy ? 0 : calm + 1;
    if (calm >= 3) break;
    await sleep(1000);
  }
  if (expandIdx > 0) {
    await evaluate(`(() => { const b = [...document.querySelectorAll("main span")].filter((e) => /^(Detaljer|Skjul)$/.test(e.textContent.trim()))[${expandIdx - 1}];
      b?.click(); })()`);
    await sleep(4000);
  }
  // --click "Plan B": trykk på første knapp hvis tekst (eller aria-label) begynner slik (etter --expand).
  const clickText = args.includes("--click") ? args[args.indexOf("--click") + 1] : null;
  if (clickText) {
    const hit = await evaluate(`(() => { const b = [...document.querySelectorAll("main button")]
      .find((e) => e.offsetParent && (e.textContent.trim().startsWith(${JSON.stringify(clickText)})
        || (e.getAttribute("aria-label") ?? "").startsWith(${JSON.stringify(clickText)})));
      b?.click(); return !!b; })()`);
    if (!hit) console.error(`Fant ingen knapp som begynner med «${clickText}»`);
    await sleep(6000);
  }
  // --focus "tekst": bare et utsnitt rundt første synlige element med teksten.
  const focus = args.includes("--focus") ? args[args.indexOf("--focus") + 1] : null;
  // Fra svarboksen (eller første kort) til bunnen av lista.
  const clip = focus ? await evaluate(`(() => {
    const el = [...document.querySelectorAll("main *")].find((e) => e.offsetParent && e.children.length <= 3
      && e.textContent.includes(${JSON.stringify(focus)}));
    const top = el ? el.getBoundingClientRect().top + scrollY - 260 : 0;
    return { x: 0, y: Math.max(0, top), width: ${W}, height: 760, scale: 1 };
  })()`) : await evaluate(`(() => {
    const main = document.querySelector("main");
    const first = [...main.querySelectorAll("*")].find((e) => /^(Dra kl\\.|DRA KL\\.)/i.test(e.textContent.trim()) && e.children.length <= 2)
      ?? [...main.querySelectorAll("span")].find((e) => e.textContent === "Fra ");
    const top = (first?.getBoundingClientRect().top ?? 0) + scrollY - 16;
    const bottom = main.getBoundingClientRect().bottom + scrollY;
    return { x: 0, y: Math.max(0, top), width: ${W}, height: Math.min(6000, bottom - Math.max(0, top)), scale: 1 };
  })()`);
  const shot = await send("Page.captureScreenshot", { format: "png", clip, captureBeyondViewport: true });
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, Buffer.from(shot.data, "base64"));
  console.log(`Lagret ${out} (${Math.round((Date.now() - t0) / 1000)} s)`);
} finally {
  try { await send("Browser.close"); } catch { /* */ }
  ws.close(); await sleep(500);
  try { proc.kill(); } catch { /* */ }
  try { rmSync(profile, { recursive: true, force: true }); } catch { /* */ }
}
