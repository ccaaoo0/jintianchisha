#!/usr/bin/env node
"use strict";
const assert = require("node:assert/strict");
const BASE = process.env.APP_URL || "http://127.0.0.1:4317";
let checks = 0;

async function req(path, options) {
  const res = await fetch(BASE + path, options);
  let body = null;
  try { body = await res.json(); } catch { body = null; }
  return { status: res.status, body, headers: res.headers };
}
function ok(cond, message) {
  assert.ok(cond, message);
  checks++;
  console.log("  ✓ " + message);
}
function json(method, data) {
  return { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) };
}
const cands = [
  { id: "fanqie-danmian", name: "番茄鸡蛋面", emoji: "🍜", desc: "酸甜开胃，热汤面很暖胃", price: 16, wait: 10, hue: 28 },
  { id: "huangmenji", name: "黄焖鸡米饭", emoji: "🍗", desc: "酱香浓郁，土豆和鸡肉超下饭", price: 22, wait: 18, hue: 36 },
  { id: "luosifen", name: "螺蛳粉", emoji: "🍜", desc: "酸笋酸辣上头，配料很满足", price: 16, wait: 15, hue: 5 }
];

(async () => {
  console.log("今天吃啥 · API 测试:", BASE);
  let r = await req("/api/health");
  ok(r.status === 200 && r.body.ok === true, "健康检查返回 200");
  r = await req("/api/network");
  ok(r.status === 200 && Array.isArray(r.body.lanUrls) && r.body.port, "网络信息接口返回端口与局域网地址");
  r = await req("/api/polls/DOESNOTEXIST");
  ok(r.status === 404 && r.body.error.includes("不存在"), "不存在的饭局返回 404");
  r = await req("/api/polls", json("POST", { title: "太少候选", candidates: [cands[0]] }));
  ok(r.status === 400, "少于 2 个候选时拒绝创建");
  r = await req("/api/polls", json("POST", { title: "  测试饭局  ", voterId: "voter_creator", candidates: cands }));
  ok(r.status === 201 && /^[A-Z2-9]{6}$/.test(r.body.poll.id), "创建饭局返回 201 与 6 位邀请码");
  const id = r.body.poll.id;
  const adminToken = r.body.adminToken;
  ok(typeof adminToken === "string" && adminToken.length >= 20, "仅创建响应返回发起人管理凭证（adminToken）");
  ok(r.body.poll.title === "测试饭局" && r.body.poll.candidates.length === 3 && r.body.poll.voterCount === 0, "新饭局标题、候选、票数初始化正确");
  ok(Array.isArray(r.body.poll.counts) && r.body.poll.counts.every((x) => x.want === 0 && x.ok === 0 && x.no === 0), "新饭局各项票数为 0");
  r = await req(`/api/polls/${id}?voterId=voter_creator`);
  ok(r.status === 200 && r.body.poll.myVote === null && r.body.poll.id === id && r.body.adminToken === undefined, "读取饭局成功，未投票时 myVote 为空，且不泄露 adminToken");

  // validation
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_a", name: "小满", choices: { "fanqie-danmian": "want" } }));
  ok(r.status === 400, "候选没有全部选择态度时投票被拒绝");
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_a", name: "小满", choices: { "fanqie-danmian": "love", huangmenji: "ok", luosifen: "no" } }));
  ok(r.status === 400, "非法态度值被拒绝");
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "__proto__", name: "坏饭搭子", choices: { "fanqie-danmian": "want", huangmenji: "ok", luosifen: "no" } }));
  ok(r.status === 400, "畸形 voterId（原型污染探测）被拒绝");
  r = await req(`/api/polls/${id}/close`, json("POST", { voterId: "voter_a" }));
  ok(r.status === 403, "没有 adminToken 的普通参与者不能结束投票");
  r = await req(`/api/polls/${id}/close`, json("POST", { voterId: "voter_a", adminToken: "wrong-token" }));
  ok(r.status === 403, "伪造 adminToken 不能结束投票");
  r = await req(`/api/polls/${id}/close`, json("POST", { voterId: "voter_a", adminToken }));
  ok(r.status === 400, "即使有管理凭证，无人投票时也不能结束饭局");

  // first vote
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_a", name: "小满", choices: { "fanqie-danmian": "want", huangmenji: "ok", luosifen: "want" } }));
  ok(r.status === 200 && r.body.poll.voterCount === 1 && r.body.poll.myVote.name === "小满", "第一票提交成功并可按 voterId 找回");
  ok(r.body.poll.counts[0].want === 1 && r.body.poll.counts[1].ok === 1 && r.body.poll.counts[2].want === 1, "第一票实时计入三个候选");
  // update same vote
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_a", name: "小满", choices: { "fanqie-danmian": "want", huangmenji: "want", luosifen: "ok" } }));
  ok(r.body.poll.voterCount === 1 && r.body.poll.counts[0].want === 1 && r.body.poll.counts[1].want === 1 && r.body.poll.counts[0].ok === 0, "同一 voterId 再次投票是更新而不是重复计数");
  // second vote
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_b", name: "小夏", choices: { "fanqie-danmian": "want", huangmenji: "no", luosifen: "ok" } }));
  ok(r.status === 200 && r.body.poll.voterCount === 2, "第二票提交后人数累加为 2");
  ok(r.body.poll.counts[0].want === 2 && r.body.poll.counts[1].want === 1 && r.body.poll.counts[1].no === 1 && r.body.poll.counts[2].ok === 2, "两位饭搭子的票数汇总正确");
  ok(r.body.poll.voters === undefined && r.body.poll.voterCount === 2, "公开响应只返回人数与汇总票数，不暴露投票人名单");
  r = await req(`/api/polls/${id}?voterId=voter_a`);
  ok(r.body.poll.myVote.choices.huangmenji === "want" && r.body.poll.myVote.choices.x === undefined, "按不同 voterId 返回各自的投票选择");
  // close
  r = await req(`/api/polls/${id}/close`, json("POST", { voterId: "voter_a", adminToken }));
  ok(r.status === 200 && r.body.poll.closed === true && r.body.poll.winnerId === "fanqie-danmian", "结束投票后按得分（想吃×2 + 都行 − 不吃）确定胜出候选");
  ok(r.body.poll.closedAt && r.body.poll.winnerId, "记录结束时间与胜出者");
  r = await req(`/api/polls/${id}/votes`, json("POST", { voterId: "voter_c", name: "迟到的饭搭子", choices: { "fanqie-danmian": "no", huangmenji: "no", luosifen: "no" } }));
  ok(r.status === 409, "结束后的投票请求被拒绝（409）");
  r = await req(`/api/polls/${id}`);
  ok(r.body.poll.closed === true && r.body.poll.voterCount === 2 && r.body.poll.winnerId === "fanqie-danmian", "关闭后的饭局读取结果保持锁定");
  r = await req(`/api/polls/${id}/close`, json("POST", { voterId: "voter_a", adminToken }));
  ok(r.status === 200 && r.body.poll.winnerId === "fanqie-danmian", "对已结束饭局重复结束是幂等的");

  // static + path traversal basics
  let res = await fetch(BASE + "/");
  ok(res.status === 200 && (await res.text()).includes("今天吃啥"), "静态首页可访问");
  res = await fetch(BASE + "/app.js");
  ok(res.status === 200 && res.headers.get("content-type").includes("javascript"), "前端脚本 MIME 类型正确");
  ok(res.headers.get("x-content-type-options") === "nosniff" && res.headers.get("x-frame-options") === "DENY" && (res.headers.get("content-security-policy") || "").includes("default-src 'self'"), "静态资源带 CSP、X-Frame-Options 与 nosniff 安全响应头");
  res = await fetch(BASE + "/..%2Fserver.js");
  ok(res.status === 403 || res.status === 404, "编码路径穿越被拦截");
  console.log(`\nAPI TESTS PASSED · ${checks} assertions · test poll ${id}`);
})().catch((err) => { console.error("API TEST FAILED:", err); process.exit(1); });
