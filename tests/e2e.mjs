#!/usr/bin/env node
/* 今天吃啥 · 浏览器端到端回归测试（原生 CDP，无第三方依赖） */
import fs from "node:fs";
import path from "node:path";
import { spawn, execFileSync } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const ROOT = path.resolve(import.meta.dirname, "..");
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
const EDGE = "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";
const CDP_PORT = 9333;
const PROFILE = path.join(ROOT, "tests", "_e2e_profile");
const OUT = path.join(ROOT, "tests", "_e2e_out");
fs.mkdirSync(OUT, { recursive: true });

class CDP {
  constructor(url) {
    this.url = url;
    this.id = 0;
    this.pending = new Map();
    this.events = [];
    this.exceptions = [];
    this.consoleErrors = [];
  }
  async connect() {
    this.ws = new WebSocket(this.url);
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", (e) => reject(new Error("CDP websocket error")), { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        if (!p) return;
        this.pending.delete(msg.id);
        if (msg.error) p.reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else p.resolve(msg.result);
      } else if (msg.method) {
        this.events.push(msg);
        if (msg.method === "Runtime.exceptionThrown") {
          const d = msg.params.exceptionDetails;
          this.exceptions.push(d.exception?.description || d.text);
        }
        if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
          this.consoleErrors.push(msg.params.args.map((a) => a.value || a.description || "").join(" "));
        }
      }
    });
  }
  send(method, params = {}) {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  close() { try { this.ws.close(); } catch {} }
}

let cdp;
let passed = 0;
const findings = [];

function assert(cond, message) {
  if (!cond) throw new Error("ASSERT: " + message);
  passed += 1;
  console.log("  ✓ " + message);
}

async function evaluate(expression) {
  const r = await cdp.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) {
    throw new Error("Evaluate failed: " + (r.exceptionDetails.exception?.description || r.exceptionDetails.text));
  }
  return r.result.value;
}

async function waitUntil(fn, label, timeout = 8000) {
  const start = Date.now();
  let lastErr = null;
  while (Date.now() - start < timeout) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { lastErr = e; }
    await sleep(120);
  }
  throw new Error(`Timed out waiting for ${label}${lastErr ? ": " + lastErr.message : ""}`);
}
const waitExpr = (expr, label, timeout) => waitUntil(() => evaluate(expr), label || expr, timeout);
const waitSel = (sel, timeout) => waitUntil(() => evaluate(`!!document.querySelector(${JSON.stringify(sel)})`), sel, timeout);

async function click(sel) {
  const r = await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return 'missing'; if(el.disabled) return 'disabled'; el.click(); return 'ok';})()`);
  if (r === "missing") throw new Error("Click: missing " + sel);
  if (r === "disabled") throw new Error("Click: disabled " + sel);
  await sleep(130);
}
async function clickAction(action, extra = "") {
  return click(`[data-action="${action}"]${extra}`);
}
async function setInput(sel, val, eventName = "input") {
  const r = await evaluate(`(()=>{const el=document.querySelector(${JSON.stringify(sel)}); if(!el) return 'missing'; const proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype; const setter=Object.getOwnPropertyDescriptor(proto,'value').set; setter.call(el, ${JSON.stringify(val)}); el.dispatchEvent(new Event(${JSON.stringify(eventName)},{bubbles:true})); return 'ok';})()`);
  if (r === "missing") throw new Error("setInput missing " + sel);
  await sleep(100);
}
async function gotoHash(hash) {
  await evaluate(`location.hash=${JSON.stringify(hash)}`);
  await sleep(220);
}
async function bodyText() { return evaluate("document.body.innerText"); }
const storage = () => evaluate(`JSON.parse(localStorage.getItem('jintianchisha_web_v1')||'null')`);
async function shot(name) {
  const r = await cdp.send("Page.captureScreenshot", { format: "png", fromSurface: true });
  const file = path.join(OUT, name + ".png");
  fs.writeFileSync(file, Buffer.from(r.data, "base64"));
  return file;
}

async function main() {
  fs.rmSync(PROFILE, { recursive: true, force: true });
  const proc = spawn(EDGE, [
    "--headless=new", "--disable-gpu", "--hide-scrollbars", "--no-first-run", "--disable-extensions",
    `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${PROFILE}`, "--window-size=1440,1100", "about:blank"
  ], { stdio: "ignore" });
  let browser;
  try {
    const version = await waitUntil(async () => {
      try { const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`); return r.ok ? await r.json() : null; } catch { return null; }
    }, "Edge remote debugging", 15000);
    console.log("Browser:", version.Browser);
    const pages = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json();
    const page = pages.find((p) => p.type === "page");
    cdp = new CDP(page.webSocketDebuggerUrl);
    await cdp.connect();
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 1100, deviceScaleFactor: 1, mobile: false });
    await cdp.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });

    console.log("\n[1] 首页首次加载与默认偏好");
    await cdp.send("Page.navigate", { url: BASE + "/#/home" });
    await waitSel(".hero");
    await evaluate("localStorage.clear()");
    await cdp.send("Page.reload");
    await sleep(550);
    await waitSel(".hero");
    assert((await evaluate("document.querySelector('.hero h1').innerText")).includes("三选一"), "首页主标题出现“三选一”");
    const sel0 = await evaluate("Array.from(document.querySelectorAll('.hero .chip.selected')).map(x=>x.dataset.group+':'+x.dataset.value)");
    assert(JSON.stringify(sel0) === JSON.stringify(["budget:25", "taste:all", "time:20"]), "默认偏好为 ¥25 内 / 都行 / 20 分钟内");
    assert((await evaluate("document.querySelectorAll('.bottom-nav .nav-item').length")) === 4, "底部导航固定为 4 个标签");
    assert((await bodyText()).includes("室友总说“随便”？那就投票"), "首页显示饭局投票入口");

    console.log("\n[2] 三选一：默认结果、理由与换一批");
    await click("#hero-pick");
    await waitSel(".rec-grid .dish-card");
    assert((await evaluate("location.hash")) === "#/pick", "首页主按钮进入 #/pick（三选一子页）");
    let names = await evaluate("Array.from(document.querySelectorAll('.dish-card .dish-name')).map(x=>x.textContent)");
    assert(names.length === 3, "三选一只返回 3 个候选");
    assert(names.includes("黄焖鸡米饭") && names.includes("螺蛳粉") && names.includes("番茄鸡蛋面"), "默认偏好下推荐排序符合引擎结果: " + names.join(" / "));
    let reasons = await evaluate("Array.from(document.querySelectorAll('.reason-box p')).map(x=>x.textContent)");
    assert(reasons.every((r) => r.includes("¥") && r.includes("分钟")), "每个候选都有带预算/时间的具体推荐理由");
    await shot("02_pick_default");
    const beforeIds = await evaluate("Array.from(document.querySelectorAll('.btn-eat')).map(x=>x.dataset.id)");
    await clickAction("new-batch");
    const afterIds = await evaluate("Array.from(document.querySelectorAll('.btn-eat')).map(x=>x.dataset.id)");
    assert(afterIds.length === 3 && afterIds.join(",") !== beforeIds.join(","), "“换一批”给出不同的 3 个候选");
    assert((await evaluate("document.body.innerText.includes('完全符合你偏好、又没吃腻的还有')")) , "底部说明剩余可选数量");

    console.log("\n[3] 口味筛选即时生效");
    await click('[data-action="set-pref"][data-group="taste"][data-value="spicy"]');
    await waitExpr("Array.from(document.querySelectorAll('.chip.selected')).some(x=>x.dataset.group==='taste'&&x.dataset.value==='spicy')", "taste spicy selected");
    const spicyIds = await evaluate("Array.from(document.querySelectorAll('.btn-eat')).map(x=>x.dataset.id)");
    const allSpicy = await evaluate(`(${JSON.stringify(spicyIds)}).every(id=>window.AppData.DISH_BY_ID[id].tastes.includes('spicy'))`);
    assert(allSpicy, "选“想吃辣”后，3 个候选都属于辣味推荐");
    const spicyReasons = await evaluate("Array.from(document.querySelectorAll('.reason-box p')).map(x=>x.textContent)");
    assert(spicyReasons.every((r) => r.includes("想吃辣")), "推荐理由明确回应“想吃辣”偏好");
    let st = await storage();
    assert(st && st.prefs.taste === "spicy" && st.prefs.budget === 25 && st.prefs.time === 20, "偏好已保存到 localStorage");
    await shot("03_pick_spicy");

    console.log("\n[4] 收藏与口味饭单");
    const favId = spicyIds[0];
    await click(`.dish-card .fav-btn[data-id="${favId}"]`);
    await waitUntil(async () => { const s = await storage(); return s && s.favorites.includes(favId); }, "favorite saved");
    assert((await evaluate(`document.querySelector('.dish-card .fav-btn[data-id="${favId}"]').classList.contains('is-fav')`)), "收藏按钮立即变为已收藏");
    await click('a.nav-item[href="#/taste"]');
    await waitSel(".favorites-card .fav-item");
    assert((await evaluate("document.querySelectorAll('.favorites-card .fav-item').length")) === 1, "口味饭单出现收藏的菜品");
    assert((await bodyText()).includes((await evaluate(`window.AppData.DISH_BY_ID[${JSON.stringify(favId)}].name`))), "收藏菜名显示正确");
    await shot("04_taste_favorite");

    console.log("\n[5] 忌口排除与冲突处理");
    await click('[data-action="toggle-restriction"][data-id="no_spicy"]');
    await waitExpr("document.querySelector('[data-action=\"toggle-restriction\"][data-id=\"no_spicy\"]').classList.contains('selected')", "no_spicy selected");
    st = await storage();
    assert(st.restrictions.includes("no_spicy"), "忌口“不吃辣”保存成功");
    assert(st.prefs.taste === "all", "勾选不吃辣时，冲突的“想吃辣”自动切回“都行”");
    await shot("05_taste_restriction");
    await gotoHash("#/pick");
    await waitSel(".rec-grid .dish-card");
    const safeIds = await evaluate("Array.from(document.querySelectorAll('.btn-eat')).map(x=>x.dataset.id)");
    const allMild = await evaluate(`(${JSON.stringify(safeIds)}).every(id=>window.AppData.DISH_BY_ID[id].spicy===0)`);
    assert(allMild, "不吃辣后，3 个候选的辣度全部为 0");
    assert(await evaluate("document.querySelector('[data-action=\"set-pref\"][data-group=\"taste\"][data-value=\"spicy\"]').disabled"), "口味栏的“想吃辣”被锁定禁用");
    await shot("06_pick_mild");

    console.log("\n[6] 吃腻 / 恢复与菜品库搜索收藏");
    const tiredId = safeIds[0];
    await click(`.dish-card .tired-btn[data-id="${tiredId}"]`);
    await waitUntil(async () => { const s = await storage(); return s.tired.includes(tiredId); }, "tired saved");
    assert(!(await evaluate(`Array.from(document.querySelectorAll('.btn-eat')).some(x=>x.dataset.id===${JSON.stringify(tiredId)})`)), "标记吃腻后立即从推荐中移除");
    await gotoHash("#/taste");
    await waitSel(".tired-card .tired-item");
    assert((await bodyText()).includes("想吃了"), "口味饭单里能看到吃腻的菜并可恢复");
    await click(`.tired-card .tired-item [data-action="unmark-tired"]`);
    await waitUntil(async () => { const s = await storage(); return !s.tired.includes(tiredId); }, "tired removed");
    assert((await evaluate("document.querySelectorAll('.tired-card .tired-item').length")) === 0, "“想吃了”恢复后从吃腻列表消失");
    // remove restriction again
    await click('[data-action="toggle-restriction"][data-id="no_spicy"]');
    await sleep(180);
    assert(!(await storage()).restrictions.includes("no_spicy"), "再次点击取消“不吃辣”忌口");
    // Dish picker + search + favorite
    await clickAction("open-dish-picker");
    await waitSel(".picker-card");
    assert((await evaluate("document.querySelectorAll('.picker-row').length")) === 32, "菜品库打开时展示 32 道菜");
    await setInput("#dish-search", "麻婆");
    await waitUntil(() => evaluate("document.querySelectorAll('.picker-row').length===1"), "picker search filtered");
    assert((await evaluate("document.querySelector('.picker-row .picker-name').innerText")).includes("素麻婆豆腐盖饭"), "搜索“麻婆”能找到素麻婆豆腐盖饭");
    await click(".picker-fav");
    await waitUntil(async () => { const s = await storage(); return s.favorites.includes("su-mapo-tofu"); }, "picker favorite saved");
    assert((await evaluate("document.querySelector('.picker-fav').innerText")).includes("已收藏"), "菜品库收藏按钮状态即时更新");
    await shot("07_picker_search");
    await clickAction("close-modal");
    await waitUntil(() => evaluate("!document.querySelector('.picker-card')"), "picker closed");
    assert((await evaluate("document.querySelectorAll('.favorites-card .fav-item').length")) === 2, "关闭菜品库后，爱吃的菜增加到 2 道");
    await shot("08_taste_populated");

    console.log("\n[7] 纠结转盘与“就吃它”");
    await gotoHash("#/pick");
    await waitSel(".rec-grid .dish-card");
    await clickAction("open-wheel");
    await waitSel(".wheel-modal");
    assert((await evaluate("document.querySelectorAll('.wheel-label').length")) === 3, "转盘只包含本轮 3 个候选");
    await shot("09_wheel_ready");
    await clickAction("spin-wheel");
    await waitSel(".wheel-result.decided", 4000);
    const wheelResult = await evaluate("({name:document.querySelector('.wheel-result h3').innerText, id:document.querySelector('.wheel-modal [data-action=\"choose-dish\"]').dataset.id})");
    assert(wheelResult.name.length > 1 && wheelResult.id, "转盘在候选内给出一个结果: " + wheelResult.name);
    await shot("10_wheel_result");
    await click('.wheel-modal [data-action="choose-dish"]');
    await waitSel(".choice-modal");
    st = await storage();
    assert(st.lastChoice && st.lastChoice.id === wheelResult.id, "点击“就吃它”后记录本次选择");
    assert(st.history.length >= 1 && st.history.at(-1).dishId === wheelResult.id, "本次选择写入饭历");
    assert(st.stats.decisions === 1, "已定顿数 +1");
    await shot("11_choice_success");
    await click('.choice-modal [data-action="finish-choice"]');
    await waitSel(".last-choice");
    assert((await evaluate("location.hash")) === "#/home", "“出发干饭”回到首页");
    assert((await bodyText()).includes(wheelResult.name), "首页已定提示显示刚选的菜");
    await shot("12_home_with_choice");

    console.log("\n[8] 饭点提醒、昵称与我的页面");
    await gotoHash("#/me");
    await waitSel(".reminder-card");
    assert((await evaluate("document.querySelector('.switch').getAttribute('aria-checked')")) === "false", "饭点提醒默认关闭");
    await click('[data-action="toggle-reminders"]');
    await waitExpr("document.querySelector('.switch').getAttribute('aria-checked')==='true'", "reminder toggled");
    assert(!(await evaluate("document.querySelector('#lunch-time').disabled")), "开启提醒后时间输入框可编辑");
    const hhmm = await evaluate("(()=>{const d=new Date();return String(d.getHours()).padStart(2,'0')+':'+String(d.getMinutes()).padStart(2,'0')})()");
    await setInput("#lunch-time", hhmm, "change");
    // Toggle off/on so the reminder check runs immediately against the new time.
    await click('[data-action="toggle-reminders"]');
    await click('[data-action="toggle-reminders"]');
    await waitSel(".toast.reminder", 4000);
    assert((await evaluate("document.querySelector('.toast.reminder').innerText")).includes("午饭时间到"), "到点后页面内弹出饭点提醒");
    assert((await storage()).reminder.lastFired && Object.keys((await storage()).reminder.lastFired).length >= 1, "当天已提醒标记被记录，避免重复提醒");
    st = await storage();
    assert(st.reminder.enabled === true && st.reminder.lunch === hhmm, "提醒开关与时间已持久化");
    // set back to sensible default, keep enabled
    await setInput("#lunch-time", "11:30", "change");
    await clickAction("edit-name");
    await waitSel('.small-modal form[data-form="name"]');
    await setInput("#name-input", "小满");
    await evaluate("document.querySelector('form[data-form=\"name\"]').requestSubmit()");
    await waitExpr("document.querySelector('.profile-name') && document.querySelector('.profile-name').innerText==='小满'", "nickname updated");
    st = await storage();
    assert(st.nickname === "小满", "昵称“小满”保存成功");
    await waitSel(".profile-card");
    await shot("13_me_desktop");

    console.log("\n[9] 饭局投票：发起、邀请、提交、实时汇总、结束");
    await gotoHash("#/home");
    await waitSel(".hero");
    await click("#hero-pick");
    await waitSel(".rec-grid .dish-card");
    const pollCandidateIds = await evaluate("Array.from(document.querySelectorAll('.btn-eat')).map(x=>x.dataset.id)");
    const pollCandidateNames = await evaluate("Array.from(document.querySelectorAll('.dish-name')).map(x=>x.textContent)");
    await click('[data-action="create-poll"][data-source="pick"]');
    await waitUntil(async () => (await evaluate("location.hash")).startsWith("#/vote?id=") && await evaluate("!!document.querySelector('.vote-room-head')"), "poll room opened", 8000);
    await waitSel(".vote-card");
    st = await storage();
    const pollId = st.activePollId;
    assert(pollId && (await evaluate("location.hash")).includes(pollId), "投票创建后进入专属饭局链接");
    assert((await evaluate("document.querySelectorAll('.vote-card').length")) === 3, "饭局里有 3 个候选");
    assert((await evaluate("document.querySelectorAll('.stance-btn.selected').length")) === 0, "未投票时没有预选态度");
    const share = await evaluate("document.querySelector('#share-link').innerText");
    assert(share.includes("/#/vote?id=" + pollId), "生成可分享的邀请链接: " + share);
    assert((await evaluate("document.querySelector('[data-action=\"submit-vote\"]').disabled")), "未选完时提交按钮呈不可用状态");
    await shot("14_vote_room_empty");

    // Vote #1 as 小满: want / ok / want
    const vote1 = ["want", "ok", "want"];
    for (let i = 0; i < 3; i++) {
      await click(`.vote-card[data-candidate="${pollCandidateIds[i]}"] [data-choice="${vote1[i]}"]`);
    }
    await setInput("#voter-name", "小满");
    assert(!(await evaluate("document.querySelector('[data-action=\"submit-vote\"]').disabled")), "选好三票并填称呼后可以提交");
    await click('[data-action="submit-vote"]');
    await waitExpr("document.querySelector('.vote-state') && document.querySelector('.vote-state').innerText.includes('已投票')", "first vote submitted");
    assert((await evaluate("Array.from(document.querySelectorAll('.toast')).some(t=>t.innerText.includes('投票已提交'))")), "提交投票后有成功反馈");
    await shot("15_vote_one_voter");

    // Pass the device to the next roommate and vote #2 as 小夏: want / no / ok
    await clickAction("change-voter");
    st = await storage();
    const voter2 = st.voterId;
    assert(!(await evaluate("document.querySelector('.vote-card .stance-btn.selected')")), "换位饭搭子后清空上一人的选择");
    const vote2 = ["want", "no", "ok"];
    for (let i = 0; i < 3; i++) {
      await click(`.vote-card[data-candidate="${pollCandidateIds[i]}"] [data-choice="${vote2[i]}"]`);
    }
    await setInput("#voter-name", "小夏");
    await click('[data-action="submit-vote"]');
    await waitExpr("document.querySelector('.vote-state') && document.querySelector('.vote-state').innerText.includes('已投票')", "second vote submitted");
    await waitExpr("document.querySelector('.page-head .sub') && document.querySelector('.page-head .sub').innerText.includes('已有 2 位')", "second vote reflected", 5000);
    const want0 = await evaluate(`document.querySelector('.vote-card[data-candidate="${pollCandidateIds[0]}"] .tally-row.want b').innerText`);
    const no1 = await evaluate(`document.querySelector('.vote-card[data-candidate="${pollCandidateIds[1]}"] .tally-row.no b').innerText`);
    assert(want0 === "2" && no1 === "1", "实时票数正确汇总：候选1想吃 2 票，候选2不吃 1 票");
    assert((await evaluate("document.querySelectorAll('.vote-state').length")) > 0, "第二票展示已投票状态");
    await shot("16_vote_two_voters");

    // Close poll -> confirm -> winner
    await clickAction("close-poll");
    await waitSel(".small-modal");
    assert((await bodyText()).includes("要结束投票了吗"), "结束投票前有确认弹窗");
    await clickAction("confirm-yes");
    await waitSel(".winner-banner", 5000);
    assert((await evaluate("document.querySelectorAll('.vote-card.winner').length")) === 1, "结束后给出唯一胜出候选");
    const winnerText = await evaluate("document.querySelector('.winner-copy h2').innerText");
    // Tally: c0=2*2=4; c1=1(ok)+(-1)(no)=0; c2=1(want)+1(ok)=2 → c0 wins.
    assert(winnerText.includes(pollCandidateNames[0]), "胜出的是两张“想吃”的第一候选: " + winnerText);
    assert((await evaluate("document.querySelector('.ballot-panel')===null")), "结束后隐藏投票面板");
    assert((await evaluate("document.querySelectorAll('.stance-btn').length")) === 9 && (await evaluate("Array.from(document.querySelectorAll('.stance-btn')).every(b=>b.disabled)")), "结束后 9 个态度按钮（3 个候选 × 3 种态度）全部被锁定");
    await shot("17_vote_result");
    // Record winner to meal history
    await click('.winner-banner [data-action="choose-dish"]');
    await waitSel(".choice-modal");
    assert((await storage()).lastChoice.id === pollCandidateIds[0], "饭局结果可记入个人饭历");
    await click('.choice-modal [data-action="close-modal"]');
    await waitSel(".winner-banner");
    // new poll -> lobby
    await click('.page-head [data-action="new-poll"]');
    await waitSel(".lobby-card");
    assert((await storage()).activePollId === null, "“再开一局”清空当前饭局并回到大厅");

    console.log("\n[10] 重置数据确认与响应式冒烟");
    await gotoHash("#/me");
    await waitSel(".settings-card");
    await clickAction("reset-all");
    await waitSel(".small-modal");
    assert((await evaluate("document.querySelector('.confirm-message').innerText")).includes("无法恢复"), "重置全部数据前有不可恢复提示");
    await click('.small-modal [data-action="close-modal"]');
    assert((await evaluate("!document.querySelector('.small-modal')")), "取消重置后弹窗关闭、数据保留");
    assert((await storage()).nickname === "小满", "取消重置后昵称和饭单数据仍在");

    // Mobile viewport smoke + screenshots
    await cdp.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await gotoHash("#/home");
    await waitSel(".hero");
    const overflow = await evaluate("({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})");
    assert(overflow.sw <= overflow.cw + 1, "手机 390px 宽度下首页没有横向溢出");
    await shot("18_mobile_home");
    await click("#hero-pick");
    await waitSel(".rec-grid .dish-card");
    assert((await evaluate("document.querySelectorAll('.dish-card').length")) === 3, "手机宽度下三选一仍为 3 个候选");
    const overflow2 = await evaluate("({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})");
    assert(overflow2.sw <= overflow2.cw + 1, "手机 390px 宽度下三选一页没有横向溢出");
    await shot("19_mobile_pick");
    await gotoHash("#/taste");
    await waitSel(".restrictions-card");
    const overflow3 = await evaluate("({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})");
    assert(overflow3.sw <= overflow3.cw + 1, "手机 390px 宽度下口味饭单没有横向溢出");
    await shot("20_mobile_taste");
    await gotoHash("#/me");
    await waitSel(".profile-card");
    const overflow4 = await evaluate("({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth})");
    assert(overflow4.sw <= overflow4.cw + 1, "手机 390px 宽度下我的页面没有横向溢出");
    await shot("21_mobile_me");

    // Runtime errors collected by CDP
    assert(cdp.exceptions.length === 0, "浏览器运行期间没有未捕获的 JS 异常" + (cdp.exceptions.length ? "：" + cdp.exceptions.join(" | ") : ""));
    const realConsoleErrors = cdp.consoleErrors.filter((x) => x && !x.includes("favicon"));
    assert(realConsoleErrors.length === 0, "浏览器控制台没有 error 级日志" + (realConsoleErrors.length ? "：" + realConsoleErrors.join(" | ") : ""));

    console.log(`\nALL PASSED · ${passed} assertions`);
    fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify({ ok: true, passed, pollId, wheelResult, at: new Date().toISOString() }, null, 2));
  } catch (err) {
    console.error("\nTEST FAILED:", err.stack || err.message);
    try { await shot("_failure"); } catch {}
    if (cdp) {
      console.error("Runtime exceptions:", cdp.exceptions);
      console.error("Console errors:", cdp.consoleErrors);
    }
    fs.writeFileSync(path.join(OUT, "result.json"), JSON.stringify({ ok: false, passed, error: String(err.message || err) }, null, 2));
    process.exitCode = 1;
  } finally {
    if (cdp) cdp.close();
    try { execFileSync("taskkill", ["/PID", String(proc.pid), "/T", "/F"], { stdio: "ignore" }); } catch {}
    await sleep(800);
    try { fs.rmSync(PROFILE, { recursive: true, force: true }); } catch {}
  }
}

await main();
