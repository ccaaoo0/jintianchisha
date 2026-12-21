#!/usr/bin/env node
/* GitHub Pages 静态模式回归：无后端时用 localStorage 的本地饭局仍可完整创建、换人投票、结束 */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9337;
const PROFILE = path.join(ROOT, "tests", "_static_profile");
let checks = 0;
const ok = (cond, msg) => { if (!cond) throw new Error("ASSERT: " + msg); checks++; console.log("  ✓ " + msg); };
class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); this.errors = []; }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res, { once: true }); this.ws.addEventListener("error", () => rej(new Error("ws error")), { once: true }); });
    this.ws.addEventListener("message", (e) => { const m = JSON.parse(e.data); if (m.id) { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); } else if (m.method === "Runtime.exceptionThrown") this.errors.push(m.params.exceptionDetails.text); });
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  close() { try { this.ws.close(); } catch {} }
}
let cdp;
async function ev(expr) { const r = await cdp.send("Runtime.evaluate", { expression: expr, awaitPromise: true, returnByValue: true, userGesture: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; }
async function waitUntil(fn, label, timeout = 8000) { const t = Date.now(); while (Date.now() - t < timeout) { try { if (await fn()) return; } catch {} await sleep(120); } throw new Error("timeout " + label); }
async function click(sel) { const okc = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return false;e.click();return true;})()`); if (!okc) throw new Error("click failed " + sel); await sleep(160); }
async function setInput(sel, val) { await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(e,${JSON.stringify(val)});e.dispatchEvent(new Event('input',{bubbles:true}));})()`); await sleep(100); }
const state = () => ev("JSON.parse(localStorage.getItem('jintianchisha_web_v1')||'null')");
const localPolls = () => ev("JSON.parse(localStorage.getItem('jintianchisha_local_polls_v1')||'{}')");

let proc;
try {
  console.log("今天吃啥 · GitHub Pages 静态模式回退测试");
  fs.rmSync(PROFILE, { recursive: true, force: true });
  proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1440,1000", "about:blank"], { stdio: "ignore" });
  await waitUntil(async () => { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); return r.ok; } catch { return false; } }, "edge start", 15000);
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  cdp = new CDP(pages.find((p) => p.type === "page").webSocketDebuggerUrl); await cdp.connect();
  await cdp.send("Page.enable"); await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url: BASE.replace(/\/$/, "") + "/?static=1#/home" });
  await waitUntil(() => ev("!!document.querySelector('.hero')"), "home load", 8000);
  const apiResources = await ev("performance.getEntriesByType('resource').filter(e=>e.name.includes('/api/')).length");
  ok(apiResources === 0, "静态模式不发起任何 /api 网络请求");
  await click("#hero-pick"); await waitUntil(() => ev("document.querySelectorAll('.rec-grid .dish-card').length===3"), "pick loaded");
  ok((await ev("document.querySelectorAll('.dish-card').length")) === 3, "静态模式三选一仍正常推荐 3 个候选");
  await click('[data-action="create-poll"][data-source="pick"]');
  await waitUntil(() => ev("location.hash.startsWith('#/vote?id=') && !!document.querySelector('.vote-room-head')"), "local poll created", 8000);
  await waitUntil(() => ev("document.querySelectorAll('.vote-card').length===3"), "vote cards");
  const st = await state(); const pollId = st.activePollId;
  ok(!!pollId, "静态模式也能创建饭局并进入投票页");
  ok((await ev("!!document.querySelector('.static-mode-banner')")) && (await ev("document.querySelector('.static-mode-banner').innerText")).includes("GitHub Pages 演示模式"), "投票页明确标注 GitHub Pages 演示模式");
  ok((await ev("!document.querySelector('.invite-card')")) && (await ev("document.querySelector('.static-badge')?.innerText.includes('本机演示')")), "静态模式不显示会误导的跨设备邀请链接，改为本机演示提示");
  const lp1 = await localPolls();
  ok(lp1[pollId] && lp1[pollId].voters && Object.keys(lp1[pollId].voters).length === 0, "饭局写入 localStorage 的本地存储键，未发起网络写入");

  const ids = await ev("Array.from(document.querySelectorAll('.vote-card')).map(x=>x.dataset.candidate)");
  for (const [i, ch] of ["want", "ok", "want"].entries()) await click(`.vote-card[data-candidate="${ids[i]}"] [data-choice="${ch}"]`);
  await setInput("#voter-name", "小满");
  await click('[data-action="submit-vote"]');
  await waitUntil(() => ev("document.querySelector('.vote-state')?.innerText.includes('已投票')"), "local vote1", 5000);
  let lp = await localPolls();
  ok(Object.keys(lp[pollId].voters).length === 1 && lp[pollId].voters[Object.keys(lp[pollId].voters)[0]].name === "小满", "第一票仅保存在本浏览器的本地饭局里");

  await click('[data-action="change-voter"]');
  const beforeVoter = st.voterId; const afterVoter = (await state()).voterId;
  ok(afterVoter !== beforeVoter, "「换位饭搭子」生成新的本地投票人身份");
  for (const [i, ch] of ["want", "no", "ok"].entries()) await click(`.vote-card[data-candidate="${ids[i]}"] [data-choice="${ch}"]`);
  await setInput("#voter-name", "小夏");
  await click('[data-action="submit-vote"]');
  await waitUntil(() => ev("document.querySelector('.page-head .sub')?.innerText.includes('已有 2 位')"), "local second vote", 5000);
  ok((await ev(`document.querySelector('.vote-card[data-candidate="${ids[0]}"] .tally-row.want b').innerText`)) === "2", "两位饭搭子同屏投票仍正确汇总票数");

  await click('[data-action="close-poll"]'); await waitUntil(() => ev("!!document.querySelector('.small-modal')"), "confirm shown");
  await click('[data-action="confirm-yes"]'); await waitUntil(() => ev("!!document.querySelector('.winner-banner')"), "local winner", 5000);
  lp = await localPolls();
  ok(lp[pollId].closed === true && lp[pollId].winnerId === ids[0], "静态模式同样可以结束投票并选出胜出菜");
  ok((await ev("document.querySelectorAll('.stance-btn').length")) === 9 && (await ev("Array.from(document.querySelectorAll('.stance-btn')).every(x=>x.disabled)")), "结束后票选按钮被锁定");
  await click('.page-head [data-action="new-poll"]'); await waitUntil(() => ev("!!document.querySelector('.lobby-card')"), "back to lobby");
  ok((await ev("document.querySelector('.lobby-desc').innerText")).includes("GitHub Pages 静态演示版"), "重新进入大厅仍显示静态演示版本说明");

  // A link copied to another isolated browser/profile has no access to this browser's localStorage → should explain, not crash.
  await ev("localStorage.removeItem('jintianchisha_local_polls_v1')");
  await ev("location.hash='#/vote?id=NEVER01'"); await sleep(250);
  await waitUntil(() => ev("!!document.querySelector('.error-card') || !!document.querySelector('.vote-room-head')"), "unknown local poll handling", 5000);
  ok((await ev("document.querySelector('.error-card')?.innerText||''")).includes("当前浏览器里找不到这个饭局"), "其他设备打开仅本地保存的邀请码时给出清晰说明");
  ok(cdp.errors.length === 0, "静态模式期间没有未捕获的 JS 异常");
  console.log(`\nSTATIC MODE TESTS PASSED · ${checks} assertions`);
} catch (err) {
  console.error("STATIC MODE TEST FAILED:", err.stack || err);
  process.exitCode = 1;
} finally {
  if (cdp) cdp.close();
  if (proc) { try { execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
