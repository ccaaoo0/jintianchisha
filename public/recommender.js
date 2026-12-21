/* 今天吃啥 · 三选一推荐引擎
 * 规则真实生效：预算、口味、用餐时间、忌口、收藏、吃腻与最近吃过都会影响结果。
 */
(function (global) {
  "use strict";

  const Data =
    typeof module !== "undefined" && module.exports
      ? require("./data.js")
      : global.AppData;

  const DEFAULT_PROFILE = Object.freeze({
    favorites: [],
    restrictions: [],
    tired: [],
    history: []
  });

  function uniq(list) {
    return Array.from(new Set(Array.isArray(list) ? list : []));
  }

  function normalizePrefs(prefs) {
    const p = prefs || {};
    let budget = p.budget;
    if (budget === "" || budget === "null" || budget === undefined) budget = null;
    if (budget !== null) budget = Number(budget);
    if (!Number.isFinite(budget)) budget = Data.DEFAULT_PREFS.budget;

    let time = p.time;
    if (time === "" || time === "null" || time === undefined) time = null;
    if (time !== null) time = Number(time);
    if (!Number.isFinite(time)) time = Data.DEFAULT_PREFS.time;

    const taste = Data.TASTE_BY_ID[p.taste] ? p.taste : "all";
    return { budget, taste, time };
  }

  function normalizeProfile(profile) {
    const p = profile || {};
    return {
      favorites: uniq(p.favorites).filter((id) => Data.DISH_BY_ID[id]),
      restrictions: uniq(p.restrictions),
      tired: uniq(p.tired).filter((id) => Data.DISH_BY_ID[id]),
      history: Array.isArray(p.history) ? p.history : []
    };
  }

  function violatesRestrictions(dish, restrictions) {
    const rs = uniq(restrictions);
    if (rs.includes("no_spicy") && dish.spicy > 0) return true;
    if (rs.includes("no_cilantro") && dish.contains.includes("cilantro")) return true;
    if (rs.includes("no_seafood") && dish.contains.includes("seafood")) return true;
    if (rs.includes("no_beef") && dish.contains.includes("beef")) return true;
    if (rs.includes("no_pork") && dish.contains.includes("pork")) return true;
    if (rs.includes("veggie") && !dish.veggie) return true;
    return false;
  }

  function tasteMatch(dish, taste) {
    return taste === "all" || dish.tastes.includes(taste);
  }

  function budgetMatch(dish, budget) {
    return budget === null || dish.price <= budget;
  }

  function timeMatch(dish, time) {
    return time === null || dish.wait <= time;
  }

  function isStrictMatch(dish, prefs) {
    return tasteMatch(dish, prefs.taste) && budgetMatch(dish, prefs.budget) && timeMatch(dish, prefs.time);
  }

  function lastEatenMap(history) {
    const map = new Map();
    for (const h of history || []) {
      if (!h || !h.dishId) continue;
      const at = Number(h.at) || 0;
      if (!map.has(h.dishId) || at > map.get(h.dishId)) map.set(h.dishId, at);
    }
    return map;
  }

  function scoreDish(dish, prefs, profile, now) {
    const p = normalizePrefs(prefs);
    const prof = normalizeProfile(profile);
    let score = dish.popularity;

    if (p.taste !== "all") score += tasteMatch(dish, p.taste) ? 120 : -35;
    if (budgetMatch(dish, p.budget)) score += 35;
    else score -= Math.max(0, dish.price - p.budget) * 2.4;
    if (timeMatch(dish, p.time)) score += 30;
    else score -= Math.max(0, dish.wait - p.time) * 1.6;

    const strict = isStrictMatch(dish, p);
    if (strict) score += 92;

    const isFavorite = prof.favorites.includes(dish.id);
    if (isFavorite) {
      score += 44;
    } else {
      // 喜欢同类口味，也会被轻微偏爱——让饭单“越用越懂你”。
      const favoriteTastes = new Set();
      for (const fid of prof.favorites) {
        const fav = Data.DISH_BY_ID[fid];
        if (fav) fav.tastes.forEach((t) => favoriteTastes.add(t));
      }
      if (dish.tastes.some((t) => favoriteTastes.has(t))) score += 5;
    }

    const lastAt = lastEatenMap(prof.history).get(dish.id);
    if (lastAt) {
      const hours = (now - lastAt) / 3600000;
      if (hours >= 0 && hours < 48) score -= Math.max(12, 34 - hours * 0.25);
    }
    if (prof.tired.includes(dish.id)) score -= 18;
    return { score, strict, isFavorite };
  }

  const TASTE_OPENERS = {
    spicy: (d) => `想吃辣？${d.name}正对味。`,
    light: (d) => `想清淡点，${d.name}正合适。`,
    rice: (d) => `想找下饭的，${d.name}很能打。`,
    noodle: (d) => `今天想吃面食，${d.name}不会错。`,
    fresh: (d) => `想吃轻食，${d.name}清爽又管饱。`
  };

  function buildReason(dish, prefs, profile, now) {
    const p = normalizePrefs(prefs);
    const prof = normalizeProfile(profile);
    let opener;
    if (p.taste === "all") {
      opener = `${dish.desc}，稳妥不踩雷。`;
    } else if (tasteMatch(dish, p.taste)) {
      opener = TASTE_OPENERS[p.taste](dish);
    } else {
      const label = Data.tasteLabel(p.taste);
      opener = `虽不算「${label}」，但${dish.desc}，换换口味也不错。`;
    }

    const logistics = [];
    if (p.budget === null) {
      logistics.push(`人均 ¥${dish.price}`);
    } else if (budgetMatch(dish, p.budget)) {
      logistics.push(`¥${dish.price} 在 ¥${p.budget} 预算内`);
    } else {
      logistics.push(`¥${dish.price}，比 ¥${p.budget} 预算高 ¥${dish.price - p.budget}`);
    }
    if (p.time === null) {
      logistics.push(`约 ${dish.wait} 分钟能吃上`);
    } else if (timeMatch(dish, p.time)) {
      logistics.push(`约 ${dish.wait} 分钟能吃上`);
    } else {
      logistics.push(`约需 ${dish.wait} 分钟，比期望的 ${p.time} 分钟稍久`);
    }

    let reason = opener + logistics.join("，") + "。";
    if (prof.favorites.includes(dish.id)) {
      reason += "它还在你的口味饭单里。";
    } else {
      const lastAt = lastEatenMap(prof.history).get(dish.id);
      if (lastAt && now - lastAt < 48 * 3600000) reason += "最近刚吃过，这次是来救场的熟悉味道。";
    }
    return reason;
  }

  /**
   * 返回本轮 3 个候选。
   * @param {object} prefs {budget:number|null, taste:string, time:number|null}
   * @param {object} profile {favorites, restrictions, tired, history}
   * @param {object} options {offsetBatch:number, now:number}
   */
  function recommend(prefs, profile, options) {
    const p = normalizePrefs(prefs);
    const prof = normalizeProfile(profile);
    const opt = options || {};
    const now = Number.isFinite(opt.now) ? opt.now : Date.now();

    const safe = Data.DISHES.filter((d) => !violatesRestrictions(d, prof.restrictions));
    if (safe.length < 3) {
      return { items: [], relaxed: true, strictCount: 0, poolSize: safe.length, usedTired: false, batch: 0, totalBatches: 0 };
    }

    const fresh = safe.filter((d) => !prof.tired.includes(d.id));
    const usedTired = fresh.length < 3;
    const pool = usedTired ? safe : fresh;
    const strictCount = pool.filter((d) => isStrictMatch(d, p)).length;

    const ranked = pool
      .map((dish) => {
        const s = scoreDish(dish, p, prof, now);
        return { dish, score: s.score, strict: s.strict };
      })
      .sort((a, b) => b.score - a.score || b.dish.popularity - a.dish.popularity || a.dish.name.localeCompare(b.dish.name, "zh-CN"));

    const totalBatches = Math.ceil(ranked.length / 3);
    let rawBatch = Number.isFinite(Number(opt.offsetBatch)) ? Math.floor(Number(opt.offsetBatch)) : 0;
    rawBatch = ((rawBatch % totalBatches) + totalBatches) % totalBatches;
    const start = rawBatch * 3;
    const items = [];
    for (let i = 0; i < Math.min(3, ranked.length); i++) {
      const entry = ranked[(start + i) % ranked.length];
      items.push({
        dish: entry.dish,
        score: entry.score,
        strict: entry.strict,
        reason: buildReason(entry.dish, p, prof, now)
      });
    }

    return {
      items,
      relaxed: strictCount < 3,
      strictCount,
      poolSize: pool.length,
      usedTired,
      batch: rawBatch,
      totalBatches
    };
  }

  function describePrefs(prefs) {
    const p = normalizePrefs(prefs);
    const budget = p.budget === null ? "预算不限" : `¥${p.budget} 内`;
    const time = p.time === null ? "时间不限" : `${p.time} 分钟内`;
    return `${budget} · ${Data.tasteLabel(p.taste)} · ${time}`;
  }

  const api = {
    normalizePrefs,
    normalizeProfile,
    violatesRestrictions,
    tasteMatch,
    scoreDish,
    recommend,
    describePrefs
  };

  if (typeof module !== "undefined" && module.exports) module.exports = api;
  global.Recommender = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
