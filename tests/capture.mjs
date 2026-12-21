#!/usr/bin/env node
/* 生成 README / 交付用的干净页面截图（真实浏览器 + 真实交互，不带调试弹窗） */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9335;
const PROFILE = path.join(ROOT, "tests", "_capture_profile");
const OUT = path.join(ROOT, "screenshots");
const DEBUG = path.join(ROOT, "tests", "_e2e_out");
fs.mkdirSync(OUT, { recursive: true });
fs.mkdirSync(DEBUG, { recursive: true });

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.listeners = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res, { once: true }); this.ws.addEventListener("error", () => rej(new Error("ws error")), { once: true }); });
    this.ws.addEventListener("message", (ev) => {
      const m = JSON.parse(ev.data);
      if (!m.id) {
        const handler = this.listeners.get(m.method);
        if (handler) handler(m.params);
        return;
      }
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    });
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  on(method, handler) { this.listeners.set(method, handler); }
  close() { try { this.ws.close(); } catch {} }
}
let cdp;
async function ev(expr) { const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
async function waitUntil(fn, label, timeout = 8000) { const t = Date.now(); while (Date.now() - t < timeout) { try { const v = await fn(); if (v) return v; } catch {} await sleep(120); } throw new Error("timeout: " + label); }
async function waitSel(sel, timeout) { return waitUntil(() => ev(`!!document.querySelector(${JSON.stringify(sel)})`), sel, timeout); }
async function click(sel) { const ok = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return false;e.click();return true;})()`); if (!ok) throw new Error("click failed " + sel); await sleep(160); }
async function setInput(sel, value, eventName = "input") { await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});const p=e.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e,${JSON.stringify(value)});e.dispatchEvent(new Event(${JSON.stringify(eventName)},{bubbles:true}));})()`); await sleep(100); }
async function hash(h) { await ev(`location.hash=${JSON.stringify(h)}`); await sleep(260); }
async function storage() { return ev(`JSON.parse(localStorage.getItem('jintianchisha_web_v1')||'null')`); }
async function capture(filename) { const r = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true }); const f = path.join(OUT, filename); fs.writeFileSync(f, Buffer.from(r.data, "base64")); console.log("  📸", filename, "(" + Math.round(fs.statSync(f).size / 1024) + " KB)"); }
async function waitToastsGone() { try { await waitUntil(() => ev("document.querySelectorAll('.toast').length===0"), "toasts gone", 6000); } catch {} await sleep(150); }
async function fitDesktop() {
  await ev("window.scrollTo(0,0)");
  // Start from a short viewport so scrollHeight reflects the real content height,
  // not the previous (possibly taller) screenshot viewport.
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await sleep(200);
  let h = await ev("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)");
  const target = Math.max(900, Math.min(1700, Math.ceil(h)));
  for (let i = 0; i < 2; i++) {
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: target, deviceScaleFactor: 1, mobile: false });
    await sleep(200);
    h = await ev("Math.max(document.documentElement.scrollHeight, document.body.scrollHeight)");
    if (h <= target + 2) break;
  }
  await ev("window.scrollTo(0,0)");
  await sleep(200);
}
async function setMobile() { await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200); await ev("window.scrollTo(0,0)"); }
async function mobileFull(name) {
  await setMobile();
  const h = await ev("document.documentElement.scrollHeight");
  await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: Math.ceil(h), deviceScaleFactor: 2, mobile: true });
  await ev("window.scrollTo(0,0)"); await sleep(250);
  const r = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  fs.writeFileSync(path.join(DEBUG, name), Buffer.from(r.data, "base64"));
  await setMobile();
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1440,1100", "about:blank"], { stdio: "ignore" });
  try {
    await waitUntil(async () => { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); return r.ok; } catch { return false; } }, "edge", 15000);
    const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    cdp = new CDP(pages.find((p) => p.type === "page").webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable"); await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    // Public screenshots must never expose the author's real LAN address.
    // 192.0.2.0/24 is reserved for documentation (RFC 5737), so show a neutral placeholder in the invite card.
    const demoNetwork = JSON.stringify({ port: 4317, lanUrls: ["http://192.0.2.20:4317"] });
    cdp.on("Fetch.requestPaused", async ({ requestId }) => {
      try {
        await cdp.send("Fetch.fulfillRequest", {
          requestId, responseCode: 200,
          responseHeaders: [{ name: "Content-Type", value: "application/json; charset=utf-8" }, { name: "Cache-Control", value: "no-store" }],
          body: Buffer.from(demoNetwork, "utf8").toString("base64")
        });
      } catch (err) { console.error("network mock failed:", err.message); }
    });
    await cdp.send("Fetch.enable", { patterns: [{ urlPattern: "*://*/api/network*", requestStage: "Request" }] });
    await cdp.send("Page.navigate", { url: BASE + "/#/home" });
    await waitSel(".hero"); await sleep(350);

    console.log("Capturing desktop screens…");
    await fitDesktop();
    await capture("01-home-desktop.png");

    await click("#hero-pick"); await waitSel(".rec-grid .dish-card"); await fitDesktop();
    await capture("02-pick-desktop.png");

    // Populate taste profile through the real UI (dish library search → favorite).
    await click('a.nav-item[href="#/taste"]'); await waitSel(".restrictions-card");
    await click('[data-action="open-dish-picker"]'); await waitSel(".picker-card");
    await setInput("#dish-search", "螺蛳"); await waitUntil(() => ev("document.querySelectorAll('.picker-row').length===1"), "search luosifen");
    await click(".picker-fav");
    await setInput("#dish-search", "麻婆"); await waitUntil(() => ev("document.querySelector('.picker-row .picker-name')?.innerText.includes('素麻婆豆腐盖饭')"), "search mapo");
    await click(".picker-fav");
    await click('[data-action="close-modal"]'); await waitUntil(() => ev("!document.querySelector('.picker-card')"), "close picker");
    await sleep(300);
    // Choose one dish via UI to create meal history.
    await hash("#/pick"); await waitSel(".rec-grid .dish-card");
    await click(".dish-card .btn-eat"); await waitSel(".choice-modal");
    await click('.choice-modal [data-action="finish-choice"]'); await waitSel(".last-choice");
    await waitToastsGone(); await fitDesktop();
    await capture("06-home-after-choice-desktop.png");

    await click('a.nav-item[href="#/taste"]'); await waitSel(".restrictions-card"); await waitToastsGone(); await fitDesktop();
    await capture("04-taste-desktop.png");

    // Create a real poll, cast the first vote in this browser, and a second vote via the same public API.
    await hash("#/pick"); await waitSel(".rec-grid .dish-card");
    await click('[data-action="create-poll"][data-source="pick"]');
    await waitUntil(async () => (await ev("location.hash")).startsWith("#/vote?id=") && await ev("!!document.querySelector('.vote-room-head')"), "vote room", 8000);
    await waitSel(".vote-card");
    const cands = await ev("Array.from(document.querySelectorAll('.vote-card')).map(x=>x.dataset.candidate)");
    for (let i = 0; i < 3; i++) await click(`.vote-card[data-candidate="${cands[i]}"] [data-choice="${["want", "ok", "want"][i]}"]`);
    await setInput("#voter-name", "小满");
    await click('[data-action="submit-vote"]');
    await waitUntil(() => ev("document.querySelector('.vote-state')?.innerText.includes('已投票')"), "first vote");
    const st = await storage(); const pollId = st.activePollId;
    const roomRes = await fetch(`${BASE}/api/polls/${pollId}/votes`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ voterId: "capture_voter_roommate", name: "小夏", choices: { [cands[0]]: "want", [cands[1]]: "no", [cands[2]]: "ok" } }) });
    if (!roomRes.ok) throw new Error("second vote via API failed");
    await waitUntil(() => ev("document.querySelector('.page-head .sub')?.innerText.includes('已有 2 位')"), "second vote reflected", 6000);
    await waitToastsGone(); await fitDesktop();
    await capture("03-vote-desktop.png");

    await click('[data-action="close-poll"]'); await waitSel(".small-modal");
    await click('[data-action="confirm-yes"]'); await waitSel(".winner-banner", 5000);
    await waitToastsGone(); await fitDesktop();
    await capture("07-vote-result-desktop.png");

    await hash("#/me"); await waitSel(".reminder-card");
    if ((await ev("document.querySelector('.switch').getAttribute('aria-checked')")) === "false") await click('[data-action="toggle-reminders"]');
    await waitToastsGone(); await fitDesktop();
    await capture("05-me-desktop.png");

    console.log("Capturing mobile screens…");
    await setMobile(); await hash("#/home"); await waitSel(".hero"); await waitToastsGone(); await setMobile();
    await capture("08-home-mobile.png");
    await mobileFull("mobile-home-full.png");
    await hash("#/pick"); await waitSel(".rec-grid .dish-card"); await waitToastsGone(); await setMobile();
    await capture("09-pick-mobile.png");
    await mobileFull("mobile-pick-full.png");
    await hash("#/taste"); await waitSel(".restrictions-card"); await waitToastsGone(); await setMobile();
    await capture("10-taste-mobile.png");
    await mobileFull("mobile-taste-full.png");
    await hash("#/me"); await waitSel(".profile-card"); await waitToastsGone(); await setMobile();
    await capture("11-me-mobile.png");
    await mobileFull("mobile-me-full.png");
    console.log("Screenshots done.");
  } finally {
    if (cdp) cdp.close();
    try { execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    await sleep(700);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  }
}
await main();
