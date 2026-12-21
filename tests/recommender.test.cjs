#!/usr/bin/env node
"use strict";
const assert = require("node:assert/strict");
const D = require("../public/data.js");
const R = require("../public/recommender.js");
let checks = 0;
function ok(cond, msg) { assert.ok(cond, msg); checks++; console.log("  ✓ " + msg); }
const NOW = new Date("2026-12-21T05:30:00Z").getTime();
const empty = { favorites: [], restrictions: [], tired: [], history: [] };
const prefs = (p) => Object.assign({}, D.DEFAULT_PREFS, p);

console.log("今天吃啥 · 推荐引擎测试");

// Data sanity
ok(D.DISHES.length >= 30, `菜品库有 ${D.DISHES.length} 道菜`);
ok(new Set(D.DISHES.map((d) => d.id)).size === D.DISHES.length, "菜品 id 无重复");
ok(D.DISHES.every((d) => d.name && d.emoji && d.price > 0 && d.wait > 0 && Array.isArray(d.tastes)), "每道菜都有完整的价格、等待时间和标签");
ok(D.DISHES.some((d) => d.veggie) && D.DISHES.some((d) => !d.veggie), "同时包含蛋奶素与非素菜，以验证忌口过滤");

let r = R.recommend(prefs(), empty, { now: NOW });
ok(r.items.length === 3 && new Set(r.items.map((x) => x.dish.id)).size === 3, "默认偏好返回 3 个不重复候选");
ok(r.items.every((x) => x.strict) && !r.relaxed, "完全匹配充足时，3 个候选都满足全部偏好");
ok(r.items.map((x) => x.dish.name).join("/") === "黄焖鸡米饭/螺蛳粉/番茄鸡蛋面", "默认结果排序稳定且可复现");
ok(r.items.every((x) => /¥\d+ 在 ¥25 预算内/.test(x.reason) && /约 \d+ 分钟能吃上/.test(x.reason)), "理由中具体说明预算和等待时间");
ok(R.recommend(prefs({ taste: "spicy" }), empty, { now: NOW }).items.every((x) => x.dish.tastes.includes("spicy")), "想吃辣：3 个结果全部带辣味标签");
ok(R.recommend(prefs({ taste: "light" }), empty, { now: NOW }).items.every((x) => x.dish.tastes.includes("light")), "清淡：3 个结果全部带清淡标签");
ok(R.recommend(prefs({ taste: "rice" }), empty, { now: NOW }).items.every((x) => x.dish.tastes.includes("rice")), "下饭：3 个结果全部带下饭标签");
ok(R.recommend(prefs({ taste: "noodle" }), empty, { now: NOW }).items.every((x) => x.dish.tastes.includes("noodle")), "面食：3 个结果全部带面食标签");
ok(R.recommend(prefs({ taste: "fresh", budget: 35, time: 20 }), empty, { now: NOW }).items.every((x) => x.dish.tastes.includes("fresh")), "轻食：3 个结果全部带轻食标签");

r = R.recommend(prefs({ budget: 15, time: 10 }), empty, { now: NOW });
ok(r.items.every((x) => x.dish.price <= 15 && x.dish.wait <= 10), "预算 ¥15 内 + 10 分钟内：全部候选满足价格和时间");
ok(R.recommend(prefs({ budget: null, time: null }), empty, { now: NOW }).items.length === 3, "预算/时间不限时仍然只给 3 个");

r = R.recommend(prefs({ budget: 15, taste: "fresh", time: 10 }), empty, { now: NOW });
ok(r.items.length === 3 && r.relaxed && r.strictCount === 0, "条件太严格时给出 3 个候选并标记已放宽");
ok(r.items.every((x) => x.score < R.recommend(prefs({ taste: "fresh", budget: 35 }), empty, { now: NOW }).items[0].score + 1), "放宽轮次的得分不会假装成完全匹配");

// Exhaustive hard restrictions: never recommend a conflict
let combos = 0;
for (let mask = 0; mask < (1 << D.RESTRICTIONS.length); mask++) {
  const rs = D.RESTRICTIONS.filter((_, i) => mask & (1 << i)).map((x) => x.id);
  const res = R.recommend(prefs({ budget: 25, taste: "all", time: 20 }), { ...empty, restrictions: rs }, { now: NOW });
  if (res.poolSize > 0) {
    ok(res.items.every((x) => !R.violatesRestrictions(x.dish, rs)), `忌口组合 [${rs.join(",") || "无"}]：不推荐任何违反忌口的菜`);
    combos++;
  }
}
ok(combos === 64, "全部 64 种忌口组合都进行了硬过滤验证");
ok(R.recommend(prefs({ taste: "spicy" }), { ...empty, restrictions: ["no_spicy"] }, { now: NOW }).items.every((x) => x.dish.spicy === 0), "忌口优先于口味偏好：不吃辣时不会推辣菜");

// Favorite effect
const withoutFav = R.recommend(prefs(), empty, { now: NOW }).items.map((x) => x.dish.id);
const withFav = R.recommend(prefs(), { ...empty, favorites: ["jianbing"] }, { now: NOW });
ok(!withoutFav.includes("jianbing"), "未收藏时，煎饼果子不在默认前 3");
ok(withFav.items[0].dish.id === "jianbing" && withFav.items[0].reason.includes("口味饭单"), "收藏煎饼果子后它排到第一，并在理由中提到饭单");

// Tired effect
let res = R.recommend(prefs(), { ...empty, tired: ["huangmenji"] }, { now: NOW });
ok(!res.items.some((x) => x.dish.id === "huangmenji"), "标记黄焖鸡米饭吃腻后，它不再出现在推荐里");
res = R.recommend(prefs(), { ...empty, tired: D.DISHES.map((d) => d.id) }, { now: NOW });
ok(res.items.length === 3 && res.usedTired, "所有菜都吃腻时仍能给出 3 个救场候选并提示 usedTired");

// Recent history penalty
const hungryAgain = R.recommend(prefs(), { ...empty, history: [{ dishId: "huangmenji", at: NOW - 3600 * 1000 }] }, { now: NOW });
ok(!hungryAgain.items.some((x) => x.dish.id === "huangmenji"), "1 小时前刚吃过的黄焖鸡被降权，退出前三");
const longAgo = R.recommend(prefs(), { ...empty, history: [{ dishId: "huangmenji", at: NOW - 5 * 86400000 }] }, { now: NOW });
ok(longAgo.items.some((x) => x.dish.id === "huangmenji"), "5 天前吃过的菜不再受 48 小时降权影响");

// Pagination / variety
const batches = [];
for (let b = 0; b < 3; b++) batches.push(R.recommend(prefs(), empty, { now: NOW, offsetBatch: b }).items.map((x) => x.dish.id).join(","));
ok(new Set(batches).size === 3, "“换一批”前三批结果各不相同");
const totalBatches = R.recommend(prefs(), empty, { now: NOW }).totalBatches;
ok(totalBatches > 3 && R.recommend(prefs(), empty, { now: NOW, offsetBatch: totalBatches }).items.map((x) => x.dish.id).join(",") === batches[0], "换一批循环到末尾后回到第一批");

// Wrapper behavior
ok(R.describePrefs(prefs()).includes("¥25 内") && R.describePrefs(prefs()).includes("都行") && R.describePrefs(prefs()).includes("20 分钟内"), "偏好摘要文字正确");
ok(R.violatesRestrictions(D.DISH_BY_ID["luosifen"], ["no_spicy"]) === true, "不吃辣正确识别辣味菜");
ok(R.violatesRestrictions(D.DISH_BY_ID["fanqie-danmian"], ["veggie"]) === false, "蛋奶素正确放行番茄鸡蛋面");

console.log(`\nRECOMMENDER TESTS PASSED · ${checks} assertions`);
