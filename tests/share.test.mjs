#!/usr/bin/env node
/* 额外集成测试：模拟另一位饭搭子用手机/另一台电脑的浏览器打开邀请链接并投票 */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const PORT = 9336;
const PROFILE = path.join(ROOT, "tests", "_share_profile");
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
async function waitUntil(fn, label, timeout = 7000) { const t = Date.now(); while (Date.now() - t < timeout) { try { if (await fn()) return; } catch {} await sleep(120); } throw new Error("timeout " + label); }
async function click(sel) { const okc = await ev(`(()=>{const e=document.querySelector(${JSON.stringify(sel)});if(!e||e.disabled)return false;e.click();return true;})()`); if (!okc) throw new Error("click failed " + sel); await sleep(160); }

let proc;
try {
  console.log("今天吃啥 · 跨浏览器/局域网邀请链接测试");
  const net = await (await fetch(BASE + "/api/network")).json();
  const shareBase = net.lanUrls.find((u) => /\/\/192\.168\./.test(u)) || net.lanUrls[0] || BASE;
  const cands = [
    { id: "fanqie-danmian", name: "番茄鸡蛋面", emoji: "🍜", desc: "酸甜开胃，热汤面很暖胃", price: 16, wait: 10, hue: 28 },
    { id: "huangmenji", name: "黄焖鸡米饭", emoji: "🍗", desc: "酱香浓郁，土豆和鸡肉超下饭", price: 22, wait: 18, hue: 36 },
    { id: "su-mapo-tofu", name: "素麻婆豆腐盖饭", emoji: "🍚", desc: "麻辣鲜香，豆腐嫩到入口即化", price: 16, wait: 12, hue: 8 }
  ];
  const created = await (await fetch(BASE + "/api/polls", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ title: "跨设备邀请测试", candidates: cands }) })).json();
  const pollId = created.poll.id;
  const shareUrl = `${shareBase}/#/vote?id=${pollId}`;
  console.log("  Invite URL:", shareUrl);
  ok(shareBase.includes(":4317"), "使用局域网地址构造邀请链接（不是 127.0.0.1）");

  fs.rmSync(PROFILE, { recursive: true, force: true });
  proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1200,1000", "about:blank"], { stdio: "ignore" });
  await waitUntil(async () => { try { const r = await fetch(`http://127.0.0.1:${PORT}/json/version`); return r.ok; } catch { return false; } }, "edge start", 15000);
  const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
  cdp = new CDP(pages.find((p) => p.type === "page").webSocketDebuggerUrl); await cdp.connect();
  await cdp.send("Page.enable"); await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url: shareUrl });
  await waitUntil(() => ev("!!document.querySelector('.vote-room-head') && document.querySelectorAll('.vote-card').length===3"), "fresh visitor sees poll room", 8000);
  ok((await ev("document.querySelector('.vote-room-head h1').innerText")) === "跨设备邀请测试", "全新浏览器打开邀请链接即可进入这场饭局");
  ok((await ev("document.querySelectorAll('.vote-card .dish-name').length")) === 3 && (await ev("document.querySelectorAll('.vote-card .stance-btn.selected').length")) === 0, "新访客看到 3 个候选且没有上一人的预选");
  ok((await ev("document.querySelector('.voter-count, .page-head .sub')?.innerText || ''")).includes("还没有人投票"), "初始显示还没有人投票");
  const freshState = await ev("JSON.parse(localStorage.getItem('jintianchisha_web_v1')||'null')");
  ok(freshState && freshState.activePollId === pollId && freshState.favorites.length === 0 && freshState.nickname === "干饭同学" && !!freshState.voterId && Object.keys(freshState.pollAdminTokens || {}).length === 0, "新访客以独立身份进入饭局，不依赖发起人本机数据，也没有发起人管理凭证");
  ok((await ev("document.querySelector('[data-action=\"close-poll\"]') === null && !!document.querySelector('.poll-owner-note')")), "普通参与者界面不显示“结束投票”按钮，只提示由发起人决定");

  const ids = await ev("Array.from(document.querySelectorAll('.vote-card')).map(x=>x.dataset.candidate)");
  for (const [i, choice] of ["ok", "want", "no"].entries()) await click(`.vote-card[data-candidate="${ids[i]}"] [data-choice="${choice}"]`);
  await ev(`(()=>{const e=document.querySelector('#voter-name');const s=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set;s.call(e,'手机上的饭搭子');e.dispatchEvent(new Event('input',{bubbles:true}));})()`);
  await sleep(120);
  ok((await ev("document.querySelector('[data-action=\"submit-vote\"]').disabled")) === false, "新访客填完三票和称呼后提交按钮可用");
  await click('[data-action="submit-vote"]');
  await waitUntil(() => ev("document.querySelector('.vote-state')?.innerText.includes('已投票')"), "fresh visitor vote submitted");
  ok((await ev("document.querySelector('.page-head .sub').innerText")).includes("已有 1 位饭搭子投了票"), "投票成功并显示已投人数");
  ok((await ev(`document.querySelector('.vote-card[data-candidate="${ids[1]}"] .tally-row.want b').innerText`)) === "1", "票数实时落到对应候选（黄焖鸡 想吃 1 票）");
  const fromApi = await (await fetch(`${BASE}/api/polls/${pollId}`)).json();
  ok(fromApi.poll.voterCount === 1 && fromApi.poll.voters === undefined && fromApi.poll.adminToken === undefined, "服务端收到了另一个浏览器的真实投票；公开查询不泄露投票人名单或管理凭证");
  const mineApi = await (await fetch(`${BASE}/api/polls/${pollId}?voterId=${encodeURIComponent(freshState.voterId)}`)).json();
  ok(mineApi.poll.myVote && mineApi.poll.myVote.name === "手机上的饭搭子", "投票人凭自己的 voterId 才能取回自己的称呼与选择");
  console.log(`\nSHARE TEST PASSED · ${checks} assertions · poll ${pollId}`);
} catch (err) {
  console.error("SHARE TEST FAILED:", err.stack || err);
  process.exitCode = 1;
} finally {
  if (cdp) cdp.close();
  if (proc) { try { execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {} }
  await sleep(600);
  try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
}
