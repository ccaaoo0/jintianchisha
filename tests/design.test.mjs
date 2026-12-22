// 设计规范实测：颜色、字号、主按钮三态、分割线、间距、图标与提示框。
// 运行前请先启动本地服务（npm start 或 node server.js）。
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EDGE = process.env.EDGE_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
const PORT = 9339;
const PROFILE = path.join(ROOT, "tests", "_design_profile");
let checks = 0;
const ok = (cond, label) => { checks++; console.log((cond ? "  ✓ " : "  ✗ ") + label); if (!cond) throw new Error("assertion failed: " + label); };
const sleepFor = (ms) => sleep(ms);

class CDP {
  constructor(url) { this.url = url; this.id = 0; this.pending = new Map(); }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((res, rej) => { this.ws.addEventListener("open", res, { once: true }); this.ws.addEventListener("error", () => rej(new Error("ws error")), { once: true }); });
    this.ws.addEventListener("message", (event) => {
      const m = JSON.parse(event.data);
      if (!m.id) return;
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
      m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result);
    });
  }
  send(method, params = {}) { const id = ++this.id; return new Promise((resolve, reject) => { this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  close() { try { this.ws.close(); } catch {} }
}

let cdp;
async function ev(expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
  return r.result.value;
}
async function waitUntil(fn, label, timeout = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeout) {
    try { if (await fn()) return true; } catch {}
    await sleepFor(120);
  }
  throw new Error("timeout: " + label);
}
async function go(route) { await ev(`location.hash=${JSON.stringify("#/" + route)}`); await sleepFor(550); }
async function css(selector, prop) { return ev(`getComputedStyle(document.querySelector(${JSON.stringify(selector)}))[${JSON.stringify(prop)}]`); }
async function box(selector) { return ev(`(()=>{const r=document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();return {w:r.width,h:r.height,left:r.left,right:r.right,top:r.top}})()`); }

const scanMinText = `(()=>{
  let min=999, bad=[];
  const walker=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  let node;
  while((node=walker.nextNode())){
    const text=node.nodeValue.trim(); if(!text) continue;
    const el=node.parentElement; if(!el || el.closest('.sr-only,.boot-screen')) continue;
    const cs=getComputedStyle(el); if(cs.display==='none'||cs.visibility==='hidden'||cs.opacity==='0') continue;
    const r=el.getBoundingClientRect(); if(r.width===0||r.height===0) continue;
    const fs=parseFloat(cs.fontSize); if(fs<min) min=fs;
    if(fs<12) bad.push(fs+' '+el.tagName+'.'+el.className+': '+text.slice(0,22));
  }
  return {min,bad:bad.slice(0,8)};
})()`;

async function main() {
  console.log("→ 设计规范实测：" + BASE);
  const cssText = fs.readFileSync(path.join(ROOT, "public", "styles.css"), "utf8");
  const token = (name) => cssText.match(new RegExp(`--${name}:\\s*([^;]+);`))?.[1].trim();
  ok(token("color-primary") === "#e45c29" && token("color-auxiliary") === "#26876d" && token("color-accent") === "#ffe39d", "5 个核心色 token：主色 O1、辅助色 G1、点睛色 A1 已写入样式");
  ok(token("color-text") === "#3d2f27" && token("color-text-muted") === "#7d6b61", "正文 T1 与辅助文字 T2 使用规范中的可可棕 / 暖灰褐");
  const tiny = [...cssText.matchAll(/font-size\s*:\s*([0-9.]+)px/g)].filter((m) => Number(m[1]) < 12);
  ok(tiny.length === 0, "样式表中不存在小于 12px 的字号（最小字号 12px）");

  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(EDGE, ["--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions", `--remote-debugging-port=${PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1440,1100", "about:blank"], { stdio: "ignore" });
  try {
    await waitUntil(async () => (await fetch(`http://127.0.0.1:${PORT}/json/version`)).ok, "edge start", 15000);
    const pages = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
    cdp = new CDP(pages.find((p) => p.type === "page").webSocketDebuggerUrl); await cdp.connect();
    await cdp.send("Page.enable"); await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Page.navigate", { url: BASE + "/#/home" });
    await waitUntil(() => ev("!!document.querySelector('.hero') && !!document.querySelector('.bottom-nav')"), "home loaded");
    await sleepFor(500);

    const colors = await ev(`(()=>{const c=getComputedStyle(document.documentElement);return {a:c.getPropertyValue('--color-primary').trim(),b:c.getPropertyValue('--color-auxiliary').trim(),c:c.getPropertyValue('--color-accent').trim(),d:c.getPropertyValue('--color-text').trim(),e:c.getPropertyValue('--color-text-muted').trim()}})()`);
    ok(colors.a === "#e45c29" && colors.b === "#26876d" && colors.c === "#ffe39d" && colors.d === "#3d2f27" && colors.e === "#7d6b61", "浏览器计算值：5 个核心色与规范一致");
    ok((await css("body", "fontSize")) === "15px" && (await css("body", "lineHeight")) === "24px", "正文 15px / 行间距 24px，桌面与手机同源");
    ok((await css(".app-shell", "paddingTop")) === "24px" && (await css(".app-shell", "paddingLeft")) === "24px" && (await css(".app-shell", "paddingRight")) === "24px", "宽屏页面安全边距 24px（可随留白缩放的基准为 16–24px）");
    ok((await css(".nav-item", "fontSize")) === "14px" && (await box(".nav-item .ico")).w === 24, "底部导航文字 14px，图标 24×24px");
    ok((await css(".hero h1 .hl", "color")) === "rgb(255, 227, 157)", "点睛色 #FFE39D 用于首屏高亮词");
    const minHome = await ev(scanMinText);
    ok(minHome.min >= 12 && minHome.bad.length === 0, "首页可见文字没有小于 12px 的字号");

    await go("pick");
    await waitUntil(() => ev("!!document.querySelector('.btn-eat')"), "pick loaded");
    ok((await css(".btn-eat", "fontSize")) === "14px" && (await css(".btn-eat", "height")) === "44px", "主按钮「就吃它！」高 44px、字号 14px");
    ok((await css(".btn-eat", "borderRadius")) === "15px" && (await css(".btn-eat", "borderTopWidth")) === "0px", "主按钮圆角 15px、无描边");
    ok((await css(".btn-eat", "backgroundImage")).includes("rgb(228, 92, 41)"), "主按钮常态使用主色 #E45C29 的暖橙渐变");
    ok((await box(".fav-btn")).w === 44 && (await box(".fav-btn")).h === 44, "可点击图标按钮最小点击范围 44×44px（收藏按钮实测）");
    ok((await css(".meta-pill .ico", "width")) === "16px" && (await css(".meta-pill .ico", "height")) === "16px", "描述性小图标标准尺寸 16×16px（信息胶囊实测）");
    const minPick = await ev(scanMinText);
    ok(minPick.min >= 12 && minPick.bad.length === 0, "三选一页面可见文字没有小于 12px 的字号");

    const point = await ev(`(()=>{const r=document.querySelector('.btn-eat').getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2}})()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: point.x, y: point.y });
    await cdp.send("Input.dispatchMouseEvent", { type: "mousePressed", x: point.x, y: point.y, button: "left", clickCount: 1 });
    await sleepFor(90);
    const pressed = await ev(`(()=>{const b=document.querySelector('.btn-eat');return {active:b.matches(':active'),opacity:getComputedStyle(b).opacity}})()`);
    await cdp.send("Input.dispatchMouseEvent", { type: "mouseReleased", x: point.x, y: point.y, button: "left", clickCount: 1 });
    ok(pressed.active === true && pressed.opacity === "0.8", "主按钮按下态透明度为 80%");
    const disabled = await ev(`(()=>{const b=document.createElement('button');b.className='btn btn-primary';b.disabled=true;b.textContent='测试';document.body.append(b);const c=getComputedStyle(b);const o={bg:c.backgroundColor,ink:c.color,opacity:c.opacity};b.remove();return o})()`);
    ok(disabled.bg === "rgb(234, 217, 204)" && disabled.ink === "rgb(140, 123, 112)" && disabled.opacity === "1", "主按钮不可用态为浅杏灰底 #EAD9CC、文字 #8C7B70，不使用半透明降级");
    const dividers = await ev(`(()=>{const make=(cls)=>{const e=document.createElement('div');e.className=cls;e.style.position='absolute';e.style.left='-9999px';e.textContent='x';document.body.append(e);const s=getComputedStyle(e);const o=[s.borderTopColor,s.borderTopWidth,s.borderTopStyle];e.remove();return o};return {light:make('tally'),muted:make('history-card')}})()`);
    ok(dividers.light[0] === "rgb(240, 218, 203)" && dividers.light[1] === "1px" && dividers.light[2] === "dashed", "白底分割线：#F0DACB，1px 虚线");
    ok(dividers.muted[0] === "rgb(230, 205, 187)" && dividers.muted[1] === "1px", "暖灰底分割线：#E6CDBB，1px（比白底加深一级）");
    const sizes = await ev(`(()=>{const mk=(cls,html)=>{const b=document.createElement('button');b.className=cls;b.innerHTML=html;b.style.position='absolute';b.style.left='-9999px';document.body.append(b);const r=b.getBoundingClientRect();const i=b.querySelector('.ico')?.getBoundingClientRect();const o={w:r.width,h:r.height,iw:i?.width,ih:i?.height};b.remove();return o};return {favRemove:mk('fav-remove','<svg class="ico"></svg>'),close:mk('modal-close','<svg class="ico"></svg>'),small:mk('btn btn-sm','<svg class="ico"></svg>')}})()`);
    ok(sizes.favRemove.w === 44 && sizes.favRemove.h === 44 && sizes.close.w === 44 && sizes.close.h === 44, "移除爱心、弹窗关闭等图标按钮也满足 44×44px 点击范围");
    ok(sizes.favRemove.iw === 20 && sizes.close.iw === 20 && sizes.small.iw === 16 && sizes.small.ih === 16, "图标三种标准尺寸 16 / 20 / 24px（按钮内小图标 16px、图标按钮 20px、导航 24px）");
    ok((await css(".btn-sm", "fontSize")) === "12px" && (await css(".btn", "fontSize")) === "14px", "紧凑辅助按钮 12px、常规按钮 14px");

    await go("me");
    await waitUntil(() => ev("!!document.querySelector('.profile-name')"), "me loaded");
    ok((await css(".profile-name", "fontSize")) === "28px", "昵称字号 28px");
    const minMe = await ev(scanMinText);
    ok(minMe.min >= 12 && minMe.bad.length === 0, "我的页面可见文字没有小于 12px 的字号");
    await ev(`document.querySelector('[data-action="reset-all"]')?.click()`);
    await waitUntil(() => ev("!!document.querySelector('.small-modal')"), "confirm modal");
    const modal = await ev(`(()=>{const m=document.querySelector('.small-modal');return {pl:getComputedStyle(m).paddingLeft,pr:getComputedStyle(m).paddingRight,title:getComputedStyle(m.querySelector('h2')).fontSize,sub:getComputedStyle(m.querySelector('.confirm-message')).fontSize}})()`);
    ok(modal.title === "28px" && modal.sub === "14px" && modal.pl === "28px" && modal.pr === "28px", "选做 B 提示框：主标题 28px、副标题 14px、左右内边距均为 28px");
    await ev(`document.querySelector('.modal-close')?.click()`); await sleepFor(200);

    await go("taste"); await waitUntil(() => ev("!!document.querySelector('.taste-page, .page-head')"), "taste loaded");
    const minTaste = await ev(scanMinText);
    ok(minTaste.min >= 12 && minTaste.bad.length === 0, "口味饭单页面可见文字没有小于 12px 的字号");
    await go("vote"); await sleepFor(600);
    const minVote = await ev(scanMinText);
    ok(minVote.min >= 12 && minVote.bad.length === 0, "饭局页面可见文字没有小于 12px 的字号");

    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true });
    await go("home"); await waitUntil(() => ev("!!document.querySelector('.hero') && !!document.querySelector('.bottom-nav')"), "mobile home loaded"); await sleepFor(500);
    ok((await css(".app-shell", "paddingTop")) === "16px" && (await css(".app-shell", "paddingLeft")) === "16px" && (await css(".app-shell", "paddingRight")) === "16px", "手机端页面安全边距 16px，随屏幕加宽可增至 24px，不超过 24px");
    ok((await css("body", "fontSize")) === "15px" && (await css("body", "lineHeight")) === "24px", "手机端正文仍为 15px / 行间距 24px");
    const mobileNav = await box(".bottom-nav");
    ok(Math.round(mobileNav.left) === 14 && Math.round(390 - mobileNav.right) === 14, "手机端底部导航左右间距均为 14px，所有页面共用同一组件");
    ok((await css(".nav-item", "fontSize")) === "14px" && (await box(".nav-item .ico")).w === 24 && (await box(".nav-item .ico")).h === 24, "手机端导航文字 14px、图标 24×24px 保持一致");
    const minMobile = await ev(scanMinText);
    ok(minMobile.min >= 12 && minMobile.bad.length === 0, "手机端首页可见文字没有小于 12px 的字号");
    await go("me"); await sleepFor(500);
    ok((await css(".profile-name", "fontSize")) === "28px", "手机端昵称同样为 28px");
    await ev(`document.querySelector('[data-action="reset-all"]')?.click()`); await waitUntil(() => ev("!!document.querySelector('.small-modal')"), "mobile confirm modal");
    const mm = await ev(`(()=>{const m=document.querySelector('.small-modal');return {pl:getComputedStyle(m).paddingLeft,pr:getComputedStyle(m).paddingRight,title:getComputedStyle(m.querySelector('h2')).fontSize,sub:getComputedStyle(m.querySelector('.confirm-message')).fontSize}})()`);
    ok(mm.title === "28px" && mm.sub === "14px" && mm.pl === "28px" && mm.pr === "28px", "手机端提示框仍为 28 / 14 / 28px，不随断点缩水");
    await ev(`document.querySelector('.modal-close')?.click()`);
    console.log(`\nDESIGN SPEC TESTS PASSED · ${checks} assertions`);
  } finally {
    if (cdp) cdp.close();
    try { execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    await sleepFor(350);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  }
}
main().catch((err) => { console.error("DESIGN TEST FAILED:", err.stack || err); process.exit(1); });
