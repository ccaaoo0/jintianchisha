/* 今天吃啥 · 网页版交互
 * 纯原生 JavaScript，单页应用；无第三方依赖。
 */
(function () {
  "use strict";

  const D = window.AppData;
  const R = window.Recommender;
  const app = document.getElementById("app");
  const modalRoot = document.getElementById("modal-root");
  const toastRoot = document.getElementById("toast-root");
  const STORAGE_KEY = "jintianchisha_web_v1";

  // ---------------------------------------------------------------------------
  // Utilities
  // ---------------------------------------------------------------------------
  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, (ch) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    }[ch]));
  }

  function uid(prefix) {
    const core = (window.crypto && typeof window.crypto.randomUUID === "function")
      ? window.crypto.randomUUID()
      : Math.random().toString(36).slice(2) + Date.now().toString(36);
    return `${prefix || "id"}_${core}`;
  }

  function randomInt(n) {
    if (window.crypto && window.crypto.getRandomValues) {
      const arr = new Uint32Array(1);
      window.crypto.getRandomValues(arr);
      return arr[0] % n;
    }
    return Math.floor(Math.random() * n);
  }

  function pad(n) { return String(n).padStart(2, "0"); }

  function localDateKey(d) {
    const date = d || new Date();
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  }

  function timeToMinutes(value) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(value || ""));
    if (!m) return NaN;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function relativeTime(ts) {
    const diff = Math.max(0, Date.now() - Number(ts || 0));
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "刚刚";
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    return `${Math.floor(hours / 24)} 天前`;
  }

  function sameDay(a, b) {
    const da = new Date(a), db = new Date(b);
    return da.toDateString() === db.toDateString();
  }

  const ICONS = {
    home: '<path d="M3.5 10.8 12 3.5l8.5 7.3v8.6a1.1 1.1 0 0 1-1.1 1.1h-4.8v-5.8H9.4v5.8H4.6a1.1 1.1 0 0 1-1.1-1.1z"/>',
    vote: '<rect x="4" y="10" width="16" height="10.5" rx="2.2"/><path d="M8.5 10V6.5h7V10"/><path d="m8.5 15 2.2 2.2 4.6-4.6"/>',
    heart: '<path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 1 0-7.78 7.78L12 21.23l8.84-8.84a5.5 5.5 0 0 0 0-7.78Z"/>',
    user: '<circle cx="12" cy="8" r="3.7"/><path d="M4.8 20.1c.6-4 3.3-6.2 7.2-6.2s6.6 2.2 7.2 6.2"/>',
    arrow: '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
    clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
    refresh: '<path d="M20 11a8.1 8.1 0 0 0-15.4-3.2L4 9"/><path d="M4 4v5h5"/><path d="M4 13a8.1 8.1 0 0 0 15.4 3.2L20 15"/><path d="M20 20v-5h-5"/>',
    link: '<path d="M10 13a5 5 0 0 0 7.07.07l2-2A5 5 0 0 0 12 4l-1.1 1.1"/><path d="M14 11a5 5 0 0 0-7.07-.07l-2 2A5 5 0 0 0 12 20l1.1-1.1"/>',
    close: '<path d="m6 6 12 12M18 6 6 18"/>',
    edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L8 18l-4 1 1-4Z"/>',
    share: '<circle cx="18" cy="5" r="2.6"/><circle cx="6" cy="12" r="2.6"/><circle cx="18" cy="19" r="2.6"/><path d="m8.3 10.8 7.4-4.4M8.3 13.2l7.4 4.4"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    reset: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>',
    pen: '<path d="m14 4 6 6L8 22H2v-6Z"/><path d="m12 6 6 6"/>',
    check: '<path d="m5 12 4 4L19 6"/>',
    lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>'
  };

  function ico(name, cls) {
    return `<svg class="ico ${cls || ""}" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`;
  }

  // ---------------------------------------------------------------------------
  // State
  // ---------------------------------------------------------------------------
  function freshState() {
    return {
      version: 1,
      prefs: { ...D.DEFAULT_PREFS },
      favorites: [],
      restrictions: [],
      tired: [],
      history: [],
      lastChoice: null,
      voterId: uid("voter"),
      voterName: "",
      activePollId: null,
      pollAdminTokens: {},
      stats: { decisions: 0, pollsCreated: 0, votesCast: 0 },
      reminder: { enabled: false, lunch: "11:30", dinner: "17:30", lastFired: {} },
      joinedAt: Date.now(),
      nickname: "干饭同学"
    };
  }

  function loadState() {
    const base = freshState();
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return base;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== "object") return base;
      const s = { ...base, ...saved };
      s.prefs = { ...base.prefs, ...(saved.prefs || {}) };
      s.stats = { ...base.stats, ...(saved.stats || {}) };
      s.reminder = { ...base.reminder, ...(saved.reminder || {}) };
      s.reminder.lastFired = (saved.reminder && saved.reminder.lastFired) || {};
      for (const key of ["favorites", "restrictions", "tired", "history"]) {
        if (!Array.isArray(s[key])) s[key] = base[key];
      }
      if (!s.pollAdminTokens || typeof s.pollAdminTokens !== "object" || Array.isArray(s.pollAdminTokens)) s.pollAdminTokens = {};
      s.favorites = s.favorites.filter((id) => D.DISH_BY_ID[id]);
      s.tired = s.tired.filter((id) => D.DISH_BY_ID[id]);
      s.history = s.history.filter((h) => h && D.DISH_BY_ID[h.dishId]);
      if (!s.voterId) s.voterId = base.voterId;
      if (!s.nickname) s.nickname = base.nickname;
      if (s.prefs.taste === "spicy" && s.restrictions.includes("no_spicy")) s.prefs.taste = "all";
      s.prefs = R.normalizePrefs(s.prefs);
      return s;
    } catch (err) {
      return base;
    }
  }

  let state = loadState();

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      // 忽略隐私模式下的存储失败，当前会话仍然可以继续使用。
    }
  }

  function profileOf() {
    return {
      favorites: state.favorites,
      restrictions: state.restrictions,
      tired: state.tired,
      history: state.history
    };
  }

  let ui = {
    route: null,
    batch: 0,
    recResult: null,
    lobbyRec: null,
    poll: null,
    pollError: null,
    pollLoading: false,
    voteDraft: null,
    voteSubmitting: false,
    creatingPoll: false,
    modal: null,
    pickerQuery: "",
    network: { lanUrls: [] },
    online: true
  };

  let pollTimer = null;
  let wheelTimer = null;
  let reminderTimer = null;

  // ---------------------------------------------------------------------------
  // API
  // ---------------------------------------------------------------------------
  async function apiRequest(path, options) {
    const opts = { ...(options || {}), headers: { ...(options && options.headers ? options.headers : {}) } };
    if (opts.body && typeof opts.body !== "string") {
      opts.body = JSON.stringify(opts.body);
      opts.headers["Content-Type"] = "application/json";
    }
    if (typeof AbortSignal !== "undefined" && AbortSignal.timeout) opts.signal = AbortSignal.timeout(9000);
    let res;
    try {
      res = await fetch(path, opts);
    } catch (err) {
      const e = new Error("连不上饭局服务，请确认网页服务还在运行");
      e.status = 0;
      throw e;
    }
    let data = null;
    try { data = await res.json(); } catch (err) { /* ignore */ }
    if (!res.ok) {
      const e = new Error((data && data.error) || "服务开小差了，请再试一次");
      e.status = res.status;
      throw e;
    }
    return data;
  }

  const LocalPolls = window.LocalPolls || null;

  // 在 GitHub Pages / 无后端的静态环境里自动切换到本机演示投票（不弹报错、不要求安装任何东西）。
  const Api = {
    network: () => apiRequest("/api/network"),
    createPoll: (payload) => ui.online ? apiRequest("/api/polls", { method: "POST", body: payload }) : LocalPolls.createPoll(payload),
    getPoll: (id, voterId) => ui.online ? apiRequest(`/api/polls/${encodeURIComponent(id)}?voterId=${encodeURIComponent(voterId)}`) : LocalPolls.getPoll(id, voterId),
    vote: (id, payload) => ui.online ? apiRequest(`/api/polls/${encodeURIComponent(id)}/votes`, { method: "POST", body: payload }) : LocalPolls.vote(id, payload),
    closePoll: (id, voterId, adminToken) => ui.online ? apiRequest(`/api/polls/${encodeURIComponent(id)}/close`, { method: "POST", body: { voterId, adminToken } }) : LocalPolls.closePoll(id, voterId, adminToken)
  };

  // ---------------------------------------------------------------------------
  // Routing and rendering
  // ---------------------------------------------------------------------------
  function parseRoute() {
    let raw = (location.hash || "#/home").replace(/^#\/?/, "");
    if (!raw) raw = "home";
    const parts = raw.split("?");
    const page = parts[0].split("/")[0] || "home";
    const allowed = ["home", "pick", "vote", "taste", "me"];
    const p = allowed.includes(page) ? page : "home";
    const params = new URLSearchParams(parts[1] || "");
    const id = params.get("id") || null;
    return { page: p, id, key: p + (id ? "|" + id : "") };
  }

  function getMealContext() {
    const now = new Date();
    const h = now.getHours() + now.getMinutes() / 60;
    const mealName = h < 10.5 ? "早饭" : h < 14.5 ? "午饭" : h < 21 ? "晚饭" : "宵夜";
    const greeting = h < 5 ? "夜深了" : h < 10.5 ? "早上好" : h < 14.5 ? "中午好" : h < 18 ? "下午好" : h < 23 ? "晚上好" : "夜深了";
    const emoji = mealName === "早饭" ? "🌅" : mealName === "午饭" ? "☀️" : mealName === "晚饭" ? "🌇" : "🌙";
    let dateText = "";
    try {
      dateText = new Intl.DateTimeFormat("zh-CN", { month: "numeric", day: "numeric", weekday: "short" }).format(now);
    } catch (err) { dateText = `${now.getMonth() + 1}月${now.getDate()}日`; }
    return { mealName, greeting, emoji, dateText, now };
  }

  function defaultPollTitle() {
    const ctx = getMealContext();
    return `${ctx.mealName}吃什么？`;
  }

  function getRecommendation(offsetBatch) {
    return R.recommend(state.prefs, profileOf(), { offsetBatch: offsetBatch == null ? ui.batch : offsetBatch, now: Date.now() });
  }

  function preferredLanBase() {
    const arr = (ui.network && ui.network.lanUrls) || [];
    return arr.find((u) => /\/\/192\.168\./.test(u)) || arr.find((u) => /\/\/(10\.|172\.)/.test(u)) || arr[0] || "";
  }

  function getShareUrl(pollId) {
    if (!pollId) return "";
    let pathPart = location.pathname.replace(/index\.html?$/i, "");
    if (!pathPart.endsWith("/")) pathPart += "/";
    let base = location.origin + pathPart;
    const host = location.hostname;
    const loopback = host === "127.0.0.1" || host === "localhost" || host === "::1";
    if (loopback && ui.online) {
      const lan = preferredLanBase();
      if (lan) base = lan.replace(/\/$/, "") + pathPart;
    }
    return `${base}#/vote?id=${encodeURIComponent(pollId)}`;
  }

  function renderHeader() {
    const ctx = getMealContext();
    return `<header class="site-header">
      <a class="brand" href="#/home" aria-label="今天吃啥 · 返回首页">
        <span class="brand-mark" aria-hidden="true">3</span>
        <span class="brand-text"><strong>今天吃啥</strong><small>别刷了，三选一！</small></span>
      </a>
      <div class="top-chip" aria-label="当前时间与饭点">
        <span class="top-chip-dot"></span>
        <span>${esc(ctx.dateText)} · ${esc(ctx.greeting)}</span>
        <span class="top-chip-sep">/</span>
        <strong>${esc(ctx.mealName)}时间</strong>
      </div>
    </header>`;
  }

  function renderNav(active) {
    const items = [
      { id: "home", href: "#/home", label: "首页", icon: "home" },
      { id: "vote", href: "#/vote", label: "饭局", icon: "vote" },
      { id: "taste", href: "#/taste", label: "饭单", icon: "heart" },
      { id: "me", href: "#/me", label: "我的", icon: "user" }
    ];
    return `<nav class="bottom-nav" aria-label="底部导航">
      ${items.map((it) => `<a class="nav-item ${active === it.id ? "active" : ""}" href="${it.href}" ${active === it.id ? 'aria-current="page"' : ""}>
        ${ico(it.icon)}<span>${it.label}</span>
      </a>`).join("")}
    </nav>`;
  }

  function renderPage(options) {
    const opt = options || {};
    let page = ui.route ? ui.route.page : "home";
    let active = page === "pick" || page === "home" ? "home" : page;
    let body = "";
    try {
      if (page === "home") body = renderHome();
      else if (page === "pick") body = renderPick();
      else if (page === "vote") body = renderVote();
      else if (page === "taste") body = renderTaste();
      else if (page === "me") body = renderMe();
      else body = renderHome();
    } catch (err) {
      console.error("[render]", err);
      body = `<section class="error-card"><div class="error-emoji">🍽️</div><h1>碗筷摆歪了…</h1><p>页面刚刚遇到一点小问题，刷新一下再试试。</p><button class="btn btn-primary" data-action="reload-page">重新加载</button></section>`;
    }
    app.innerHTML = `${renderHeader()}<main id="main" class="page ${opt.animate ? "page-enter" : ""}" tabindex="-1">${body}</main>${renderNav(active)}`;
    if (opt.animate) window.scrollTo(0, 0);
  }

  function rerenderKeepScroll() {
    const y = window.scrollY;
    renderPage({ animate: false });
    window.scrollTo(0, y);
  }

  // ---------------------------------------------------------------------------
  // Shared UI pieces
  // ---------------------------------------------------------------------------
  function renderPrefRow(group, icon, label, options, hero) {
    const current = state.prefs[group];
    const chips = options.map((opt) => {
      const raw = opt.value === null ? "all" : String(opt.value);
      const selected = group === "taste" ? current === opt.id : current === opt.value;
      const disabled = group === "taste" && opt.id === "spicy" && state.restrictions.includes("no_spicy");
      const text = opt.emoji ? `${opt.emoji} ${opt.label}` : opt.label;
      const title = disabled ? ' title="你在口味饭单里勾了「不吃辣」，先关掉这个忌口才能选它"' : "";
      return `<button type="button" class="chip ${selected ? "selected" : ""}" data-action="set-pref" data-group="${group}" data-value="${group === "taste" ? opt.id : raw}" aria-pressed="${selected}" ${disabled ? "disabled" : ""}${title}>${esc(text)}</button>`;
    }).join("");
    return `<div class="pref-row">
      <span class="pref-label"><span aria-hidden="true">${icon}</span>${esc(label)}</span>
      <div class="chips" role="group" aria-label="${esc(label)}">${chips}</div>
    </div>`;
  }

  function renderPrefs(theme) {
    return `<div class="pref-list ${theme === "hero" ? "hero-prefs" : "prefs-light"}">
      ${renderPrefRow("budget", "💰", "预算", D.BUDGETS)}
      ${renderPrefRow("taste", "😋", "口味", D.TASTES)}
      ${renderPrefRow("time", "⏱️", "时间", D.TIME_OPTIONS)}
    </div>`;
  }

  function dishMetaPills(dish) {
    const pills = [`<span class="meta-pill">${ico("clock")}约 ${dish.wait} 分钟</span>`];
    (dish.tastes || []).slice(0, 2).forEach((t) => {
      const info = D.TASTE_BY_ID[t];
      if (info) pills.push(`<span class="meta-pill taste-pill">${info.emoji} ${esc(info.label)}</span>`);
    });
    if ((!dish.tastes || !dish.tastes.length) && dish.veggie) {
      pills.push('<span class="meta-pill taste-pill">🥚 蛋奶素</span>');
    }
    return pills.join("");
  }

  function renderHome() {
    const ctx = getMealContext();
    const last = state.lastChoice && D.DISH_BY_ID[state.lastChoice.id] ? D.DISH_BY_ID[state.lastChoice.id] : null;
    const lastHtml = last ? (() => {
      const isToday = sameDay(state.lastChoice.at, Date.now());
      return `<section class="last-choice" aria-label="最近一次选择">
        <div class="lc-emoji" style="--dish-hue:${last.hue}">${last.emoji}</div>
        <div class="lc-copy">
          <p class="lc-eyebrow">${isToday ? "今天这一顿 · 已定" : "上一顿帮你定的是"}</p>
          <h2>${esc(last.name)}<span>¥${last.price} · 约 ${last.wait} 分钟</span></h2>
        </div>
        <div class="lc-actions">
          <span class="lc-time">${relativeTime(state.lastChoice.at)} 记入饭历</span>
          <a href="#/pick" class="btn btn-soft btn-sm">再选一顿 ${ico("arrow")}</a>
        </div>
      </section>`;
    })() : "";

    const favCount = state.favorites.length;
    const favEmojis = state.favorites.slice(0, 5).map((id) => D.DISH_BY_ID[id]).filter(Boolean)
      .map((d) => `<span title="${esc(d.name)}">${d.emoji}</span>`).join("");
    const activeVote = !!state.activePollId;
    const rememberLine = favCount
      ? `三选一时会优先推荐它们${state.restrictions.length ? `，并严格避开你的 <b>${state.restrictions.length}</b> 个忌口` : ""}。收藏越多，推荐越懂你。`
      : `收藏爱吃的、勾上忌口、标记吃腻的，三选一会更懂你。`;

    return `
      <section class="hero">
        <div class="hero-copy">
          <div class="hero-eyebrow">
            <span class="meal-pill">${ctx.emoji} ${esc(ctx.greeting)}，干饭人</span>
            <span class="hero-eyebrow-text">这一顿，别再纠结啦</span>
          </div>
          <h1>这一顿，<br><span class="hl">三选一</span>就定！</h1>
          <p class="hero-lead">别刷半小时外卖了。选好预算、口味和用餐时间，我们只给你 <strong class="nowrap">3 个有理由的候选</strong>；室友总说“随便”？还能拉他们一键投票。</p>
          <div class="hero-prefs">${renderPrefs("hero")}</div>
          <div class="hero-actions">
            <a class="btn btn-cream btn-lg" href="#/pick" id="hero-pick">帮我三选一 ${ico("arrow")}</a>
            <button type="button" class="btn btn-ghost-light btn-lg" data-action="open-wheel">🎡 纠结转盘</button>
          </div>
        </div>
        <div class="hero-art" aria-hidden="true">
          <div class="art-glow"></div>
          <div class="art-plate">
            <span class="art-emoji">${last && sameDay(state.lastChoice.at, Date.now()) ? last.emoji : "🍜"}</span>
            <span class="art-sparkle sparkle-a">✦</span>
            <span class="art-sparkle sparkle-b">✦</span>
          </div>
          <div class="float-tag tag-1">💰 ${state.prefs.budget === null ? "预算不限" : `¥${state.prefs.budget} 内`}</div>
          <div class="float-tag tag-2">✨ 只给 3 个</div>
          <div class="float-tag tag-3">⏱️ ${state.prefs.time === null ? "时间不限" : `${state.prefs.time} 分钟内`}</div>
          <div class="float-tag tag-4">别刷了，开吃！</div>
        </div>
      </section>
      ${lastHtml}
      <div class="home-grid">
        <article class="home-card vote-home-card">
          <div class="home-card-copy">
            <span class="mini-label">${ico("vote")} 饭局投票</span>
            <h2>${activeVote ? "饭局正在等你们开饭" : "室友总说“随便”？那就投票"}</h2>
            <p>把这一轮的 3 个候选发给饭搭子，大家点选“想吃 / 都行 / 不吃”，结果实时汇总。</p>
            <a href="#/vote" class="card-link">${activeVote ? "回到进行中的饭局" : "去开一桌饭局"} ${ico("arrow")}</a>
          </div>
          <div class="home-illustration vote-illo" aria-hidden="true"><span>🗳️</span></div>
        </article>
        <article class="home-card taste-home-card">
          <div class="home-card-copy">
            <span class="mini-label">${ico("heart")} 口味饭单</span>
            <h2>${favCount ? `已记住 ${favCount} 道爱吃的` : "让三选一，越用越懂你"}</h2>
            <p>${rememberLine}</p>
            ${favEmojis ? `<div class="home-fav-emojis" aria-label="已收藏的菜">${favEmojis}${favCount > 5 ? `<span class="more-fav">+${favCount - 5}</span>` : ""}</div>` : ""}
            <a href="#/taste" class="card-link">管理我的口味饭单 ${ico("arrow")}</a>
          </div>
          <div class="home-illustration taste-illo" aria-hidden="true"><span>💛</span></div>
        </article>
      </div>
      <section class="flow-strip" aria-label="今天吃啥怎么用">
        <div class="flow-lead"><span class="mini-label">三步就定</span><strong>不猜了，去吃吧。</strong></div>
        <div class="flow-steps">
          <div class="flow-step"><span class="flow-num">1</span><div><b>选 3 个小偏好</b><small>预算 · 口味 · 用时</small></div></div>
          <span class="flow-arrow" aria-hidden="true">→</span>
          <div class="flow-step"><span class="flow-num">2</span><div><b>收下 3 个候选</b><small>每个都写清推荐理由</small></div></div>
          <span class="flow-arrow" aria-hidden="true">→</span>
          <div class="flow-step"><span class="flow-num">3</span><div><b>就吃它 / 叫饭搭子</b><small>还纠结？转盘救急</small></div></div>
        </div>
      </section>`;
  }

  function renderDishCard(item, index) {
    const d = item.dish;
    const fav = state.favorites.includes(d.id);
    return `<article class="dish-card" style="--dish-hue:${d.hue}">
      <div class="dish-visual">
        <span class="dish-rank">候选 0${index + 1}</span>
        <button type="button" class="fav-btn ${fav ? "is-fav" : ""}" data-action="toggle-favorite" data-id="${d.id}" data-fav-id="${d.id}" aria-pressed="${fav}" aria-label="${fav ? "取消收藏" : "收藏"}「${esc(d.name)}」" title="${fav ? "已收藏，点一下移除" : "加入口味饭单"}">${ico("heart")}</button>
        <span class="dish-emoji" aria-hidden="true">${d.emoji}</span>
      </div>
      <div class="dish-body">
        <div class="dish-title-row"><h2 class="dish-name">${esc(d.name)}</h2><span class="dish-price">¥${d.price}</span></div>
        <p class="dish-desc">${esc(d.desc)}</p>
        <div class="dish-meta">${dishMetaPills(d)}</div>
        <div class="reason-box"><span class="reason-spark" aria-hidden="true">✨</span><p>${esc(item.reason)}</p></div>
        <div class="dish-actions">
          <button type="button" class="btn btn-primary btn-eat" data-action="choose-dish" data-id="${d.id}" data-source="pick">就吃它！${ico("arrow")}</button>
          <button type="button" class="btn btn-text tired-btn" data-action="toggle-tired" data-id="${d.id}" title="${state.tired.includes(d.id) ? "把它从吃腻列表放回来" : "最近不想再看到它"}">${state.tired.includes(d.id) ? "想吃了" : "吃腻了"}</button>
        </div>
      </div>
    </article>`;
  }

  function renderPick() {
    const rec = getRecommendation(ui.batch);
    ui.recResult = rec;
    if (!rec.items.length) {
      return `<section class="error-card"><div class="error-emoji">🥲</div><h1>能选的菜太少啦</h1><p>把忌口或“吃腻了”的菜放宽一点，马上再帮你三选一。</p><a class="btn btn-primary" href="#/taste">去口味饭单看看</a></section>`;
    }
    const cards = rec.items.map((item, i) => renderDishCard(item, i)).join("");
    const notice = rec.relaxed
      ? `<div class="relaxed-notice"><span class="notice-icon" aria-hidden="true">🧩</span><div><strong>全部条件都匹配的候选不足 3 个，帮你放宽了一点口味、预算或时间。</strong><p>你的忌口不会被放宽${rec.usedTired ? "；不过没吃腻的菜不够选，只好先把几道吃腻的菜请回来救场。" : "。“吃腻了”的菜也仍然靠边站。"}</p></div></div>`
      : "";
    const remaining = Math.max(0, rec.strictCount - 3);
    return `
      <section class="page-head pick-head">
        <div>
          <span class="eyebrow">三选一 · 只给 3 个</span>
          <h1><span class="h-line">这一顿，</span><span class="h-line">从这 3 个里选。</span></h1>
          <p class="sub">不用再翻几百家店。我先替你把不合适、吃腻的、最近刚吃过的往旁边挪了挪；每一个候选都写清为什么是它。</p>
        </div>
        <button type="button" class="btn btn-soft btn-refresh" data-action="new-batch" ${rec.totalBatches <= 1 ? "disabled" : ""}>${ico("refresh")} 换一批</button>
      </section>
      <section class="filter-card" aria-label="调整这一顿的偏好">
        <div class="filter-head">
          <div><span class="mini-label">微调这一顿</span><p>改一改下面任意一项，3 个候选立刻重新排队。</p></div>
          <button type="button" class="btn btn-text btn-sm" data-action="reset-prefs">恢复默认</button>
        </div>
        ${renderPrefs("light")}
      </section>
      ${notice}
      <div class="rec-toolbar">
        <div class="rec-toolbar-left"><span class="pulse-dot"></span><span>按你的口味，从 <b>${rec.poolSize}</b> 道可选的菜里，先端出这 <b>3</b> 个</span></div>
        <span class="rec-filter-summary">${esc(R.describePrefs(state.prefs))}</span>
      </div>
      <div class="rec-grid">${cards}</div>
      <div class="extras-grid">
        <div class="extra-card">
          <div class="extra-icon wheel-extra" aria-hidden="true">🎡</div>
          <div class="extra-copy"><h3>还是拿不定主意？</h3><p>让转盘只在这 3 个里替你拍板。</p></div>
          <button type="button" class="btn btn-soft btn-sm" data-action="open-wheel">转一下</button>
        </div>
        <div class="extra-card">
          <div class="extra-icon vote-extra" aria-hidden="true">🗳️</div>
          <div class="extra-copy"><h3>想听听饭搭子的？</h3><p>把这 3 个发成投票，专治“随便”。</p></div>
          <button type="button" class="btn btn-soft btn-sm" data-action="create-poll" data-source="pick" ${ui.creatingPoll ? "disabled" : ""}>${ui.creatingPoll ? "正在开饭局…" : "发起投票"}</button>
        </div>
      </div>
      <p class="pick-footnote">${remaining > 0 ? `完全符合你偏好、又没吃腻的还有 <b>${remaining}</b> 道——点右上角“换一批”就能看到别的。` : rec.relaxed ? "条件放宽只发生在这一轮；把忌口设清楚，推荐会更合你心意。" : "不喜欢这几个？点“换一批”或改改偏好，三选一不会只给你一个答案。"}${ico("heart")} 收藏、<span>吃腻了</span> 都会马上影响下一轮推荐。</p>`;
  }

  function renderVote() {
    if (ui.pollLoading) {
      return `<section class="loading-state"><div class="loader-bowl">🍜</div><h1>正在端上饭局…</h1><p>马上就好，别走开。</p></section>`;
    }
    if (ui.pollError) {
      return `<section class="error-card"><div class="error-emoji">😵‍💫</div><h1>饭局加载失败</h1><p>${esc(ui.pollError)}</p><div class="error-actions"><button type="button" class="btn btn-primary" data-action="retry-poll">重新加载</button><button type="button" class="btn btn-soft" data-action="new-poll">回饭局大厅</button></div></section>`;
    }
    if (!ui.poll) return renderVoteLobby();
    return renderVoteRoom(ui.poll);
  }

  function renderVoteLobby() {
    const rec = getRecommendation(0);
    ui.lobbyRec = rec;
    const staticMode = !ui.online;
    const preview = rec.items.map(({ dish }) => `<div class="preview-row">
      <span class="pv-emoji" style="--dish-hue:${dish.hue}">${dish.emoji}</span>
      <span class="pv-name">${esc(dish.name)}</span>
      <span class="pv-meta">¥${dish.price} · ${dish.wait} 分钟</span>
    </div>`).join("");
    return `
      <section class="page-head vote-head">
        <div><span class="eyebrow">饭局投票 · 一起选</span><h1><span class="h-line">人一多，</span><span class="h-line">“随便”就更多。</span></h1><p class="sub">${staticMode ? "把这一轮的 3 个候选发成投票。GitHub Pages 静态演示版会把这一局保存在当前浏览器：同屏轮流投，也能把“随便”变成结果。" : "把这一轮的 3 个候选发成投票。饭搭子不用注册，点开链接就能选“想吃 / 都行 / 不吃”，结果实时汇总。"}</p></div>
      </section>
      <section class="vote-lobby">
        <div class="lobby-card">
          <div class="lobby-icon" aria-hidden="true">🗳️</div>
          <span class="mini-label">发起新饭局</span>
          <h2>开一桌，让饭搭子来表态</h2>
          <p class="lobby-desc">${staticMode ? "这是 GitHub Pages 静态演示版：不需要服务器，本局投票只保存在当前浏览器。创建后把设备递给饭搭子，或提交后点「换位饭搭子」轮流表态。" : "投票创建后会生成一条邀请链接；同 Wi-Fi 的饭搭子用手机或电脑打开就能投，一刷新就能看到最新票数。"}</p>
          <label class="field-label" for="poll-title">给这顿饭起个名字</label>
          <input type="text" class="text-input" id="poll-title" maxlength="24" value="${esc(defaultPollTitle())}" placeholder="比如：午饭吃什么？" autocomplete="off">
          <button type="button" class="btn btn-primary btn-lg btn-block" data-action="create-poll" data-source="lobby" ${ui.creatingPoll ? "disabled" : ""}>${ui.creatingPoll ? "正在摆桌…" : "用这 3 个发起饭局投票"}${ui.creatingPoll ? "" : ico("arrow")}</button>
          <p class="lobby-footnote">${staticMode ? "🧪" : ico("link")} ${staticMode ? "演示模式 · 不联网上传，数据只保存在本浏览器。" : "创建后复制链接发到群里，饭搭子打开即可投票。"}</p>
        </div>
        <aside class="lobby-preview">
          <div class="lobby-preview-head"><span class="mini-label">本轮候选</span><span class="pv-count">3 个</span></div>
          <h3>这一局，先端上这 3 个</h3>
          <div class="preview-list">${preview}</div>
          <div class="lobby-preview-foot"><span>${esc(R.describePrefs(state.prefs))}</span><a href="#/pick">先去换一批 ${ico("arrow")}</a></div>
        </aside>
      </section>`;
  }

  function ballotDirty(poll, draft, voterName) {
    if (!poll) return false;
    if (!poll.myVote) return true;
    const name = String(voterName || "").trim() || "饭搭子";
    return poll.candidates.some((c) => !draft || draft[c.id] !== poll.myVote.choices[c.id]) || name !== poll.myVote.name;
  }

  function ballotComplete(poll, draft) {
    return !!poll && poll.candidates.every((c) => !!draft && ["want", "ok", "no"].includes(draft[c.id]));
  }

  function renderVoteRoom(poll) {
    const closed = !!poll.closed;
    const staticMode = !ui.online;
    const isOwner = !!(state.pollAdminTokens && state.pollAdminTokens[poll.id]);
    const counts = poll.counts || [];
    const scores = counts.map((c) => c.want * 2 + c.ok - c.no);
    const maxScore = poll.voterCount > 0 ? Math.max(...scores) : -1;
    const leaders = poll.voterCount > 0 ? scores.filter((s) => s === maxScore).length : 0;
    const draft = ui.voteDraft || {};
    const voted = !!poll.myVote;
    const dirty = ballotDirty(poll, draft, state.voterName);
    const canSubmit = !closed && ballotComplete(poll, draft) && dirty;
    const shareUrl = getShareUrl(poll.id);
    const winner = closed && poll.winnerId ? poll.candidates.find((c) => c.id === poll.winnerId) : null;
    const winnerIndex = winner ? poll.candidates.findIndex((c) => c.id === winner.id) : -1;

    const cards = poll.candidates.map((c, i) => {
      const cnt = counts[i] || { want: 0, ok: 0, no: 0 };
      const isLeading = !closed && poll.voterCount > 0 && scores[i] === maxScore;
      const isWinner = closed && poll.winnerId === c.id;
      const total = Math.max(1, poll.voterCount);
      const stance = (choice, emoji, label) => `<button type="button" class="stance-btn ${draft[c.id] === choice ? "selected" : ""}" data-action="set-stance" data-id="${c.id}" data-choice="${choice}" aria-pressed="${draft[c.id] === choice}" ${closed ? "disabled" : ""}><span class="stance-emoji" aria-hidden="true">${emoji}</span><span>${label}</span></button>`;
      const tallyRow = (key, label) => `<div class="tally-row ${key}"><span>${label}</span><div class="tally-bar"><i style="width:${(cnt[key] / total * 100).toFixed(1)}%"></i></div><b>${cnt[key]}</b></div>`;
      return `<article class="vote-card ${isLeading ? "leading" : ""} ${isWinner ? "winner" : ""}" style="--dish-hue:${c.hue}" data-candidate="${esc(c.id)}">
        <div class="dish-visual">
          ${isWinner ? '<span class="lead-badge">🏆 胜出</span>' : isLeading ? `<span class="lead-badge">👑 ${leaders > 1 ? "并列领先" : "当前领先"}</span>` : `<span class="dish-rank">候选 0${i + 1}</span>`}
          <span class="dish-emoji" aria-hidden="true">${esc(c.emoji)}</span>
        </div>
        <div class="voting-body">
          <div class="dish-title-row"><h2 class="dish-name">${esc(c.name)}</h2><span class="dish-price">¥${c.price}</span></div>
          <p class="dish-desc">${esc(c.desc)}</p>
          <p class="vote-wait">${ico("clock")} 约 ${c.wait} 分钟</p>
          <div class="stance-group" role="group" aria-label="你对「${esc(c.name)}」的态度">
            ${stance("want", "😋", "想吃")}${stance("ok", "🙂", "都行")}${stance("no", "🙅", "不吃")}
          </div>
          <div class="tally" aria-label="「${esc(c.name)}」的实时票数">
            ${tallyRow("want", "想吃")}${tallyRow("ok", "都行")}${tallyRow("no", "不吃")}
          </div>
        </div>
      </article>`;
    }).join("");

    const winnerBanner = winner ? `<section class="winner-banner">
      <div class="winner-emoji" aria-hidden="true">${esc(winner.emoji)}</div>
      <div class="winner-copy"><p class="winner-eyebrow">🏁 饭局结果出炉</p><h2>就吃它：${esc(winner.name)}</h2><p>${counts[winnerIndex].want} 人想吃 · ${counts[winnerIndex].ok} 人都行 · ${counts[winnerIndex].no} 人不想吃，共 ${poll.voterCount} 人投票。</p></div>
      <div class="winner-actions"><button type="button" class="btn btn-cream" data-action="choose-dish" data-id="${esc(winner.id)}">就吃它，记入饭历 ${ico("arrow")}</button><button type="button" class="btn btn-ghost-light" data-action="new-poll">再开一局</button></div>
    </section>` : "";

    const invite = closed ? "" : staticMode ? `<div class="static-mode-banner">
      <span class="smb-icon" aria-hidden="true">🧪</span>
      <div><strong>GitHub Pages 演示模式</strong><p>这局投票只保存在当前浏览器，不会上传服务器。把设备递给饭搭子，或提交后点「换位饭搭子」轮流投。</p></div>
    </div>` : `<div class="invite-card">
      <div class="invite-label">${ico("link")}<span>邀请饭搭子来投一票</span></div>
      <code class="share-link" id="share-link">${esc(shareUrl)}</code>
      <button type="button" class="btn btn-primary btn-sm" data-action="copy-share-link">复制邀请链接</button>
    </div>`;

    const ballot = closed ? `<p class="closed-note">投票已结束，饭局结果已经锁定。下次再喊上饭搭子，一起三选一吧。</p>` : `<div class="ballot-panel">
      <div class="voter-field">
        <label for="voter-name">你的称呼</label>
        <input type="text" id="voter-name" class="text-input text-input-compact" maxlength="12" placeholder="比如：小明" value="${esc(state.voterName || (poll.myVote && poll.myVote.name) || "")}" autocomplete="nickname" aria-label="你的称呼">
      </div>
      <div class="ballot-actions">
        ${voted ? `<span class="vote-state ${dirty ? "dirty" : ""}" id="vote-state-label">${dirty ? "有改动还没提交" : "✓ 已投票，可修改"}</span>` : `<span class="vote-state">每个候选点一个态度</span>`}
        ${voted ? `<button type="button" class="btn btn-soft btn-sm" data-action="change-voter" title="同一台设备换下一位饭搭子投票">换位饭搭子</button>` : ""}
        <button type="button" class="btn btn-primary" data-action="submit-vote" ${(!canSubmit || ui.voteSubmitting) ? "disabled" : ""}>${ui.voteSubmitting ? "提交中…" : voted ? "保存我的投票" : "提交我的投票"}</button>
      </div>
    </div>
    <div class="poll-footer">
      <span class="poll-hint">${staticMode ? "演示模式 · 票只保存在本浏览器。" : ""}${poll.myVote ? "已记下你的选择。结束投票前，随时可以改。" : "三样都选好后提交，就能看到大家的态度啦。"}</span>
      ${isOwner ? `<button type="button" class="btn btn-soft btn-sm btn-close-poll" data-action="close-poll" ${poll.voterCount === 0 ? "disabled" : ""}>🏁 结束投票，按票数定结果</button>` : `<span class="poll-owner-note">${ico("lock")} 由发起人决定何时结束投票</span>`}
    </div>`;

    return `<section class="page-head vote-room-head">
        <div><span class="eyebrow">饭局投票 · ${closed ? "已结束" : "进行中"}</span><h1>${esc(poll.title)}</h1>
          <p class="sub">${poll.voterCount > 0 ? `已有 <b>${poll.voterCount}</b> 位饭搭子投了票。` : "还没有人投票，第一个来表态吧。"}${closed ? "投票已经锁定。" : `<span class="live-text"><span class="live-dot"></span>结果每 2 秒自动刷新</span>`}</p>
        </div>
        ${closed ? `<button type="button" class="btn btn-soft" data-action="new-poll">${ico("plus")} 再开一局</button>` : staticMode ? `<span class="static-badge" title="GitHub Pages 静态演示版：投票只保存在当前浏览器">🧪 本机演示</span>` : `<button type="button" class="btn btn-soft" data-action="copy-share-link">${ico("share")} 分享给饭搭子</button>`}
      </section>
      ${winnerBanner}
      ${invite}
      <div class="poll-grid">${cards}</div>
      ${ballot}`;
  }

  function renderTaste() {
    const restrictionsOn = new Set(state.restrictions);
    const restrictionChips = D.RESTRICTIONS.map((r) => {
      const on = restrictionsOn.has(r.id);
      return `<button type="button" class="restriction-chip ${on ? "selected" : ""}" data-action="toggle-restriction" data-id="${r.id}" aria-pressed="${on}"><span class="r-emoji" aria-hidden="true">${r.emoji}</span><span>${esc(r.label)}</span><span class="r-check" aria-hidden="true">${on ? "✓" : "+"}</span></button>`;
    }).join("");

    const favorites = state.favorites.map((id) => D.DISH_BY_ID[id]).filter(Boolean);
    const favHtml = favorites.length ? `<div class="fav-list">${favorites.map((d) => `<div class="fav-item" style="--dish-hue:${d.hue}">
      <div class="fav-emoji" aria-hidden="true">${d.emoji}</div>
      <div class="fav-info"><strong>${esc(d.name)}</strong><small>¥${d.price} · 约 ${d.wait} 分钟</small></div>
      <button type="button" class="fav-remove" data-action="toggle-favorite" data-id="${d.id}" aria-label="从饭单移除「${esc(d.name)}」" title="从饭单移除">${ico("heart")}</button>
    </div>`).join("")}</div>` : `<div class="empty-state"><div class="empty-emoji" aria-hidden="true">🍽️</div><strong>饭单还是空的</strong><p>从菜品库挑几道爱吃的，三选一时它们会优先出现。</p><button type="button" class="btn btn-primary" data-action="open-dish-picker">${ico("plus")} 去添几道爱吃的</button></div>`;

    const tiredDishes = state.tired.map((id) => D.DISH_BY_ID[id]).filter(Boolean);
    const tiredHtml = tiredDishes.length ? `<div class="tired-list">${tiredDishes.map((d) => `<div class="tired-item"><span class="tired-emoji" aria-hidden="true">${d.emoji}</span><span class="tired-name">${esc(d.name)}</span><button type="button" class="btn btn-text btn-sm" data-action="unmark-tired" data-id="${d.id}">想吃了</button></div>`).join("")}</div>` : `<div class="empty-state compact"><div class="empty-emoji" aria-hidden="true">😌</div><strong>最近没有吃腻的菜</strong><p>在“三选一”里点一下“吃腻了”，就会暂时把它从推荐里收起来。</p></div>`;

    const historyIds = [];
    for (let i = state.history.length - 1; i >= 0 && historyIds.length < 8; i--) {
      const h = state.history[i];
      if (h && D.DISH_BY_ID[h.dishId] && !historyIds.some((x) => x.dishId === h.dishId)) historyIds.push(h);
    }
    const historyHtml = historyIds.length ? `<section class="history-card" aria-label="最近吃过">
      <div class="history-copy"><span class="mini-label">${ico("clock")} 最近吃过</span><p>48 小时内吃过的会悄悄降权，帮你换换口味；三餐之外偶尔换家店，也算给生活加个菜。</p></div>
      <div class="history-chips">${historyIds.map((h) => { const d = D.DISH_BY_ID[h.dishId]; return `<span class="history-chip"><span aria-hidden="true">${d.emoji}</span>${esc(d.name)}<small>${relativeTime(h.at)}</small></span>`; }).join("")}</div>
    </section>` : "";

    const restrictionSummary = state.restrictions.length ? `已避开：${state.restrictions.map((id) => (D.RESTRICTIONS.find((r) => r.id === id) || {}).label).filter(Boolean).join("、")}` : "还没有忌口。勾上不能吃的，推荐会严格绕开。";
    return `<section class="page-head taste-head">
        <div><span class="eyebrow">口味饭单 · 越用越懂你</span><h1><span class="h-line">把你的口味，</span><span class="h-line">说给三选一听。</span></h1><p class="sub">收藏、忌口、吃腻——这三件事会真正改变推荐结果，不是摆设。改完去“三选一”，马上能看到差别。</p></div>
      </section>
      <section class="taste-card restrictions-card">
        <div class="section-heading"><div class="heading-icon green" aria-hidden="true">🌿</div><div><span class="mini-label">忌口与偏好</span><h2>不能吃的，先划掉</h2><p>勾上的忌口不会被推荐；不吃辣时，“想吃辣”选项也会自动锁定。</p></div></div>
        <div class="restriction-grid">${restrictionChips}</div>
        <p class="restriction-summary"><span class="dot-green"></span>${esc(restrictionSummary)}</p>
      </section>
      <div class="taste-grid">
        <section class="taste-card favorites-card">
          <div class="section-heading"><div class="heading-icon orange" aria-hidden="true">${ico("heart")}</div><div><span class="mini-label">我的常点</span><h2>爱吃的，放进饭单</h2><p>加进饭单的菜会优先出现在三选一里。</p></div>${favorites.length ? `<button type="button" class="btn btn-soft btn-sm heading-action" data-action="open-dish-picker">${ico("plus")} 添加菜品</button>` : ""}</div>
          ${favHtml}
        </section>
        <section class="taste-card tired-card">
          <div class="section-heading"><div class="heading-icon muted" aria-hidden="true">😌</div><div><span class="mini-label">换换口味</span><h2>最近吃腻了</h2><p>标记后先不推荐，等你点“想吃了”再放回来。</p></div></div>
          ${tiredHtml}
        </section>
      </div>
      ${historyHtml}`;
  }

  function notificationStateText() {
    if (!("Notification" in window)) return "当前浏览器不支持系统通知，仍会在页面内提醒你。";
    if (Notification.permission === "granted") return "系统通知已开启：切到后台也能收到饭点提醒。";
    if (Notification.permission === "denied") return "系统通知被浏览器拦住了；页面开着时仍会弹出提醒。";
    return "还没允许系统通知；不开也能收到页面内提醒。";
  }

  function renderMe() {
    const rem = state.reminder;
    const joinedDays = Math.max(1, Math.ceil((Date.now() - Number(state.joinedAt || Date.now())) / 86400000));
    let canAskNotify = "Notification" in window && Notification.permission === "default";
    let notifyLabel = !("Notification" in window) ? "浏览器不支持系统通知" : Notification.permission === "granted" ? "浏览器通知已开启 ✓" : Notification.permission === "denied" ? "浏览器已拦截通知" : "允许浏览器通知";
    return `<section class="page-head me-head">
        <div><span class="eyebrow">我的 · 饭点小档案</span><h1><span class="h-line">把饭点，</span><span class="h-line">留给自己。</span></h1><p class="sub">不纠结吃什么，也是认真生活的一部分。这里是你的饭点记录和小设置。</p></div>
      </section>
      <div class="me-layout">
        <div class="me-col">
          <section class="profile-card">
            <div class="profile-deco" aria-hidden="true">🍚</div>
            <div class="profile-top"><div class="avatar-big" aria-hidden="true">🍚</div><button type="button" class="btn btn-soft btn-sm" data-action="edit-name">${ico("edit")} 改称呼</button></div>
            <p class="mini-label">今天也在认真干饭</p>
            <h2 class="profile-name">${esc(state.nickname)}</h2>
            <p class="profile-quote">“别刷了，三选一！”——你的饭点搭子已就位。</p>
            <div class="stats-grid">
              <div class="stat-box"><span class="stat-num">${Number(state.stats.decisions) || 0}</span><span class="stat-label">已定几顿</span></div>
              <div class="stat-box"><span class="stat-num">${state.favorites.length}</span><span class="stat-label">饭单收藏</span></div>
              <div class="stat-box"><span class="stat-num">${Number(state.stats.votesCast) || 0}</span><span class="stat-label">投过票</span></div>
            </div>
            <p class="profile-foot">饭单已陪伴你 <b>${joinedDays}</b> 天 · 已开过 <b>${Number(state.stats.pollsCreated) || 0}</b> 桌饭局</p>
          </section>
          <section class="settings-card data-card">
            <div class="settings-head"><div class="setting-icon" aria-hidden="true">🧾</div><div><span class="mini-label">口味饭单数据</span><h2>我记住的你的口味</h2></div></div>
            <p class="settings-desc">收藏 <b>${state.favorites.length}</b> 道 · 忌口 <b>${state.restrictions.length}</b> 项 · 吃腻 <b>${state.tired.length}</b> 道 · 最近吃过 <b>${Math.min(state.history.length, 999)}</b> 条记录。数据只保存在当前浏览器里。</p>
            <button type="button" class="btn btn-outline-danger btn-sm" data-action="reset-all">${ico("reset")} 重置全部数据</button>
          </section>
        </div>
        <div class="me-col">
          <section class="settings-card reminder-card">
            <div class="settings-head">
              <div class="setting-icon" aria-hidden="true">⏰</div>
              <div><span class="mini-label">饭点提醒</span><h2>到点了，别饿过头</h2></div>
              <button type="button" class="switch ${rem.enabled ? "on" : ""}" role="switch" aria-checked="${rem.enabled}" aria-label="开启或关闭饭点提醒" data-action="toggle-reminders"><span></span></button>
            </div>
            <p class="settings-desc">开启后，饭点到点会提醒你选饭。页面开着时一定有页面内提醒；允许浏览器通知后，切到后台也能收到消息。</p>
            <div class="time-grid ${rem.enabled ? "" : "is-off"}">
              <label class="time-field" for="lunch-time"><span>🌤️ 午饭提醒</span><input type="time" id="lunch-time" data-reminder-meal="lunch" value="${esc(rem.lunch)}" ${rem.enabled ? "" : "disabled"}></label>
              <label class="time-field" for="dinner-time"><span>🌙 晚饭提醒</span><input type="time" id="dinner-time" data-reminder-meal="dinner" value="${esc(rem.dinner)}" ${rem.enabled ? "" : "disabled"}></label>
            </div>
            <div class="reminder-actions">
              <button type="button" class="btn btn-soft btn-sm" data-action="request-notify" ${canAskNotify ? "" : "disabled"}>${notifyLabel}</button>
              <button type="button" class="btn btn-soft btn-sm" data-action="test-reminder">试一下提醒</button>
            </div>
            <p class="notify-state"><span class="dot-green"></span>${esc(notificationStateText())}</p>
          </section>
          <section class="quote-card" aria-label="今天吃啥小提醒">
            <div class="quote-mark" aria-hidden="true">“</div>
            <p>好好吃饭，是今天最容易做到的小事。</p>
            <span>—— 今天吃啥 · 你的三选一饭搭子</span>
          </section>
        </div>
      </div>`;
  }

  // ---------------------------------------------------------------------------
  // Modal and toast
  // ---------------------------------------------------------------------------
  function showToast(message, options) {
    const opt = options || {};
    const el = document.createElement("div");
    el.className = `toast ${opt.type || ""}`;
    const iconText = opt.icon || (opt.type === "success" ? "✓" : opt.type === "reminder" ? "⏰" : "🍽️");
    const iconEl = document.createElement("span");
    iconEl.className = "toast-icon";
    iconEl.setAttribute("aria-hidden", "true");
    iconEl.textContent = iconText;
    const textEl = document.createElement("span");
    textEl.className = "toast-text";
    textEl.textContent = message;
    el.append(iconEl, textEl);
    toastRoot.appendChild(el);
    const ms = opt.duration == null ? 3200 : opt.duration;
    window.setTimeout(() => {
      el.classList.add("out");
      window.setTimeout(() => el.remove(), 300);
    }, ms);
    while (toastRoot.children.length > 2) toastRoot.firstElementChild.remove();
  }

  function openModal(modal) {
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = null; }
    ui.modal = modal;
    renderModal();
    document.body.classList.add("modal-open");
  }

  function closeModal() {
    if (wheelTimer) { clearTimeout(wheelTimer); wheelTimer = null; }
    ui.modal = null;
    modalRoot.innerHTML = "";
    document.body.classList.remove("modal-open");
  }

  function modalCloseButton() {
    return `<button type="button" class="modal-close" data-action="close-modal" aria-label="关闭弹窗">${ico("close")}</button>`;
  }

  function renderModal() {
    if (!ui.modal) { modalRoot.innerHTML = ""; return; }
    let html = "";
    if (ui.modal.type === "choice") html = renderChoiceModal(ui.modal.id);
    else if (ui.modal.type === "wheel") html = renderWheelModal();
    else if (ui.modal.type === "confirm") html = renderConfirmModal(ui.modal);
    else if (ui.modal.type === "picker") html = renderPickerModal();
    else if (ui.modal.type === "name") html = renderNameModal();
    modalRoot.innerHTML = html;
    document.body.classList.add("modal-open");
  }

  function renderChoiceModal(dishId) {
    const d = D.DISH_BY_ID[dishId];
    if (!d) return "";
    let confetti = "";
    const colors = ["#FFD36E", "#EF7540", "#2CA58A", "#FFB8A1", "#FFF1C7"];
    for (let i = 0; i < 16; i++) {
      const left = 6 + i * 5.8;
      const delay = ((i * 37) % 7) * 0.06;
      const rot = (i % 2 ? 1 : -1) * (16 + i * 7);
      const drift = ((i % 5) - 2) * 16;
      confetti += `<span style="left:${left.toFixed(1)}%;background:${colors[i % colors.length]};animation-delay:${delay.toFixed(2)}s;--rot:${rot}deg;--drift:${drift}px"></span>`;
    }
    return `<div class="modal-backdrop">
      <section class="modal-card choice-modal" role="dialog" aria-modal="true" aria-labelledby="choice-title">
        ${modalCloseButton()}
        <div class="confetti" aria-hidden="true">${confetti}</div>
        <div class="choice-emoji" style="--dish-hue:${d.hue}" aria-hidden="true">${d.emoji}</div>
        <p class="modal-eyebrow">🎉 就吃这个！</p>
        <h2 id="choice-title">${esc(d.name)}</h2>
        <div class="choice-facts"><span>¥${d.price}</span><span>约 ${d.wait} 分钟</span></div>
        <p class="choice-desc">${esc(d.desc)}</p>
        <div class="choice-note">已经记入你的饭历，下次三选一会优先避开最近吃过的它，帮你换换口味。</div>
        <div class="modal-actions"><button type="button" class="btn btn-primary btn-lg btn-block" data-action="finish-choice">好，出发干饭！${ico("arrow")}</button></div>
      </section>
    </div>`;
  }

  function renderConfirmModal(m) {
    return `<div class="modal-backdrop">
      <section class="modal-card small-modal" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        ${modalCloseButton()}
        <div class="confirm-emoji" aria-hidden="true">${m.emoji || "🤔"}</div>
        <p class="modal-eyebrow">${esc(m.eyebrow || "确认一下")}</p>
        <h2 id="confirm-title">${esc(m.title)}</h2>
        <p class="confirm-message">${esc(m.message)}</p>
        <div class="modal-actions split-actions">
          <button type="button" class="btn btn-soft" data-action="close-modal">${esc(m.cancelLabel || "先不要")}</button>
          <button type="button" class="btn ${m.danger ? "btn-danger" : "btn-primary"}" data-action="confirm-yes">${esc(m.confirmLabel || "确定")}</button>
        </div>
      </section>
    </div>`;
  }

  function renderNameModal() {
    return `<div class="modal-backdrop">
      <section class="modal-card small-modal" role="dialog" aria-modal="true" aria-labelledby="name-title">
        ${modalCloseButton()}
        <div class="confirm-emoji" aria-hidden="true">✏️</div>
        <p class="modal-eyebrow">饭搭子，怎么称呼你？</p>
        <h2 id="name-title">改个称呼</h2>
        <form data-form="name" autocomplete="off">
          <label class="sr-only" for="name-input">你的称呼</label>
          <input class="text-input" id="name-input" type="text" maxlength="12" value="${esc(state.nickname)}" placeholder="比如：小明" autocomplete="nickname">
          <div class="modal-actions split-actions">
            <button type="button" class="btn btn-soft" data-action="close-modal">取消</button>
            <button type="submit" class="btn btn-primary">保存称呼</button>
          </div>
        </form>
      </section>
    </div>`;
  }

  function pickerRows() {
    const q = ui.pickerQuery.trim().toLowerCase();
    const list = D.DISHES.filter((d) => {
      if (!q) return true;
      const fields = [d.name, d.desc, ...d.tastes.map((t) => D.tasteLabel(t)), d.spicy ? "辣" : "", d.veggie ? "蛋奶素 素" : ""].join(" ").toLowerCase();
      return fields.includes(q);
    });
    if (!list.length) return `<div class="empty-state compact"><div class="empty-emoji">🔍</div><strong>没找到这道菜</strong><p>换个关键词试试，比如“面”“清淡”“鸡”。</p></div>`;
    return list.map((d) => {
      const fav = state.favorites.includes(d.id);
      const tired = state.tired.includes(d.id);
      return `<div class="picker-row" style="--dish-hue:${d.hue}">
        <div class="picker-emoji" aria-hidden="true">${d.emoji}</div>
        <div class="picker-info"><div class="picker-name">${esc(d.name)}${tired ? '<span class="tiny-tag">吃腻中</span>' : ""}</div><div class="picker-meta">¥${d.price} · 约 ${d.wait} 分钟 · ${esc(d.desc)}</div></div>
        <button type="button" class="picker-fav ${fav ? "is-fav" : ""}" data-action="toggle-favorite" data-id="${d.id}" data-fav-id="${d.id}" aria-pressed="${fav}">${fav ? "♥ 已收藏" : "♡ 收藏"}</button>
      </div>`;
    }).join("");
  }

  function renderPickerModal() {
    return `<div class="modal-backdrop">
      <section class="modal-card picker-card" role="dialog" aria-modal="true" aria-labelledby="picker-title">
        <div class="modal-head"><div><p class="modal-eyebrow">菜品灵感库 · ${D.DISHES.length} 道</p><h2 id="picker-title">把爱吃的加进饭单</h2></div><button type="button" class="modal-close" data-action="close-modal" aria-label="关闭弹窗">${ico("close")}</button></div>
        <div class="picker-search-wrap"><div class="search-box"><span aria-hidden="true">🔍</span><input type="search" id="dish-search" class="search-input" placeholder="搜菜名或口味，比如“面”“清淡”“鸡”" value="${esc(ui.pickerQuery)}" autocomplete="off" aria-label="搜索菜品"></div></div>
        <div class="picker-list" id="dish-picker-list">${pickerRows()}</div>
      </section>
    </div>`;
  }

  function renderWheelModal() {
    const m = ui.modal;
    const n = m.items.length;
    const seg = 360 / n;
    const colors = ["#FFD36E", "#FFA07F", "#8BD5BE", "#FFE1A8"];
    const stops = m.items.map((_, i) => `${colors[i % colors.length]} ${i * seg}deg ${(i + 1) * seg}deg`).join(", ");
    const rotationNorm = (((Number(m.rotation) || 0) % 360) + 360) % 360;
    const labels = m.items.map((it, i) => {
      const ang = i * seg + seg / 2;
      // The extra counter-rotation keeps labels upright once the wheel has stopped.
      const counter = -(ang + rotationNorm);
      return `<div class="wheel-label" style="--angle:${ang}deg;--neg-angle:${counter}deg"><span class="wl-emoji" aria-hidden="true">${it.dish.emoji}</span><b>${esc(it.dish.name)}</b></div>`;
    }).join("");
    let resultHtml = `<div class="wheel-result placeholder"><p>点一下按钮，让转盘在这 3 个里替你拍板。</p></div>`;
    if (m.spinning) {
      resultHtml = `<div class="wheel-result pending"><span class="wheel-spin-dots" aria-hidden="true"></span><p>转盘正在转，答案马上揭晓…</p></div>`;
    } else if (m.result !== null && m.result !== undefined) {
      const d = m.items[m.result].dish;
      resultHtml = `<div class="wheel-result decided"><span class="wr-emoji" aria-hidden="true">${d.emoji}</span><div><p class="modal-eyebrow">转盘说：就吃它！</p><h3>${esc(d.name)}</h3><p class="wr-meta">¥${d.price} · 约 ${d.wait} 分钟</p></div></div>`;
    }
    let actions;
    if (m.spinning) {
      actions = `<button type="button" class="btn btn-primary btn-lg" disabled>转盘正在转…</button>`;
    } else if (m.result !== null && m.result !== undefined) {
      const d = m.items[m.result].dish;
      actions = `<button type="button" class="btn btn-primary btn-lg" data-action="choose-dish" data-id="${d.id}" data-source="wheel">就吃它！${ico("arrow")}</button><button type="button" class="btn btn-soft btn-lg" data-action="reset-wheel">再转一次</button>`;
    } else {
      actions = `<button type="button" class="btn btn-primary btn-lg" data-action="spin-wheel">🎡 转一下，听天由命</button>`;
    }
    return `<div class="modal-backdrop">
      <section class="modal-card wheel-modal" role="dialog" aria-modal="true" aria-labelledby="wheel-title">
        ${modalCloseButton()}
        <div class="wheel-heading"><p class="modal-eyebrow">纠结救急 · 不增加新选项</p><h2 id="wheel-title">让转盘替你拍板</h2><p>只在下面这 3 个候选里转——选择少了，饭点就快了。</p></div>
        <div class="wheel-stage">
          <div class="wheel-shell">
            <div class="wheel-pointer" aria-hidden="true">▼</div>
            <div class="wheel" id="decision-wheel" style="transform:rotate(${Number(m.rotation) || 0}deg);background:conic-gradient(from 0deg, ${stops});">${labels}</div>
            <div class="wheel-hub" aria-hidden="true">3</div>
          </div>
          <div id="wheel-result-slot">${resultHtml}</div>
        </div>
        <div class="modal-actions wheel-actions">${actions}</div>
      </section>
    </div>`;
  }

  // ---------------------------------------------------------------------------
  // Action handlers
  // ---------------------------------------------------------------------------
  function setPref(group, value) {
    if (group === "budget" || group === "time") {
      state.prefs[group] = value === "all" ? null : Number(value);
    } else if (group === "taste") {
      if (value === "spicy" && state.restrictions.includes("no_spicy")) {
        showToast("你在口味饭单里勾了「不吃辣」，先关掉忌口才能选“想吃辣”。", { icon: "🌶️" });
        return;
      }
      state.prefs.taste = value;
    } else return;
    state.prefs = R.normalizePrefs(state.prefs);
    saveState();
    ui.batch = 0;
    rerenderKeepScroll();
  }

  function toggleRestriction(id) {
    const def = D.RESTRICTIONS.find((r) => r.id === id);
    if (!def) return;
    const i = state.restrictions.indexOf(id);
    let changedTaste = false;
    if (i >= 0) {
      state.restrictions.splice(i, 1);
    } else {
      state.restrictions.push(id);
      if (id === "no_spicy" && state.prefs.taste === "spicy") {
        state.prefs.taste = "all";
        changedTaste = true;
      }
    }
    saveState();
    ui.batch = 0;
    rerenderKeepScroll();
    if (changedTaste) showToast("已勾选「不吃辣」，口味自动切回“都行”，推荐不会踩辣。", { icon: "🌿", type: "success" });
  }

  function syncFavoriteControls(id) {
    const active = state.favorites.includes(id);
    document.querySelectorAll(`[data-fav-id="${id}"]`).forEach((btn) => {
      btn.classList.toggle("is-fav", active);
      btn.setAttribute("aria-pressed", String(active));
      if (btn.classList.contains("picker-fav")) btn.textContent = active ? "♥ 已收藏" : "♡ 收藏";
      else {
        const dish = D.DISH_BY_ID[id];
        btn.setAttribute("aria-label", `${active ? "取消收藏" : "收藏"}「${dish.name}」`);
        btn.title = active ? "已收藏，点一下移除" : "加入口味饭单";
      }
    });
  }

  function toggleFavorite(id) {
    const d = D.DISH_BY_ID[id];
    if (!d) return;
    const i = state.favorites.indexOf(id);
    if (i >= 0) {
      state.favorites.splice(i, 1);
      saveState();
      rerenderKeepScroll();
      syncFavoriteControls(id);
      showToast(`已把「${d.name}」移出口味饭单。`);
    } else {
      state.favorites.push(id);
      const ti = state.tired.indexOf(id);
      if (ti >= 0) state.tired.splice(ti, 1);
      saveState();
      ui.batch = 0;
      rerenderKeepScroll();
      syncFavoriteControls(id);
      showToast(`已收藏「${d.name}」，三选一会更懂你一点。`, { type: "success", icon: "💛" });
    }
  }

  function toggleTired(id) {
    const d = D.DISH_BY_ID[id];
    if (!d) return;
    const i = state.tired.indexOf(id);
    if (i >= 0) {
      state.tired.splice(i, 1);
      saveState();
      ui.batch = 0;
      rerenderKeepScroll();
      showToast(`把「${d.name}」请回推荐池啦。`, { icon: "😋" });
    } else {
      state.tired.push(id);
      saveState();
      ui.batch = 0;
      rerenderKeepScroll();
      showToast(`已标记「${d.name}」吃腻了，最近先不推荐它。`, { icon: "😌" });
    }
  }

  function chooseDish(id) {
    const d = D.DISH_BY_ID[id];
    if (!d) return;
    const now = Date.now();
    state.lastChoice = { id, at: now };
    state.history.push({ dishId: id, at: now });
    if (state.history.length > 200) state.history = state.history.slice(-200);
    const ti = state.tired.indexOf(id);
    if (ti >= 0) state.tired.splice(ti, 1);
    state.stats.decisions = (Number(state.stats.decisions) || 0) + 1;
    saveState();
    closeModal();
    rerenderKeepScroll();
    openModal({ type: "choice", id });
  }

  function openWheel() {
    let items;
    if (ui.route && ui.route.page === "pick" && ui.recResult && ui.recResult.items && ui.recResult.items.length) items = ui.recResult.items;
    else items = R.recommend(state.prefs, profileOf(), { offsetBatch: 0, now: Date.now() }).items;
    if (!items || items.length < 2) {
      showToast("能选的菜太少啦，先去口味饭单放宽一点忌口。");
      return;
    }
    openModal({ type: "wheel", items: items.map((x) => ({ dish: x.dish })), rotation: 0, spinning: false, result: null });
  }

  function spinWheel() {
    const m = ui.modal;
    if (!m || m.type !== "wheel" || m.spinning) return;
    const n = m.items.length;
    const idx = randomInt(n);
    const seg = 360 / n;
    const targetNorm = (360 - (idx * seg + seg / 2)) % 360;
    const currentNorm = ((m.rotation % 360) + 360) % 360;
    const delta = (targetNorm - currentNorm + 360) % 360;
    const finalRotation = m.rotation + 360 * 6 + delta;
    m.spinning = true;
    m.result = null;
    m.chosenIndex = idx;
    m.targetRotation = finalRotation;
    renderModal();
    const reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const duration = reduced ? 550 : 4200;
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        const wheel = document.getElementById("decision-wheel");
        if (!wheel || !ui.modal || ui.modal.type !== "wheel") return;
        wheel.style.transition = `transform ${duration}ms cubic-bezier(0.16, 0.82, 0.16, 1)`;
        wheel.style.transform = `rotate(${finalRotation}deg)`;
      });
    });
    wheelTimer = window.setTimeout(() => {
      wheelTimer = null;
      if (!ui.modal || ui.modal.type !== "wheel") return;
      ui.modal.rotation = finalRotation;
      ui.modal.spinning = false;
      ui.modal.result = idx;
      renderModal();
    }, duration + 100);
  }

  function resetWheel() {
    if (!ui.modal || ui.modal.type !== "wheel") return;
    ui.modal.result = null;
    ui.modal.chosenIndex = null;
    renderModal();
  }

  function openDishPicker() {
    ui.pickerQuery = "";
    openModal({ type: "picker" });
  }

  function setVoteDraftFromPoll(poll) {
    ui.voteDraft = poll && poll.myVote ? { ...poll.myVote.choices } : {};
    if (poll && poll.myVote && poll.myVote.name) state.voterName = poll.myVote.name;
  }

  function setStance(id, choice) {
    if (!ui.poll || ui.poll.closed) return;
    if (!["want", "ok", "no"].includes(choice)) return;
    if (!ui.voteDraft) ui.voteDraft = {};
    ui.voteDraft[id] = choice;
    rerenderKeepScroll();
  }

  function updateBallotDirtyUI() {
    const poll = ui.poll;
    if (!poll || (ui.route && ui.route.page !== "vote") || poll.closed) return;
    const btn = document.querySelector('[data-action="submit-vote"]');
    if (!btn) return;
    const dirty = ballotDirty(poll, ui.voteDraft, state.voterName);
    btn.disabled = !dirty || !ballotComplete(poll, ui.voteDraft) || ui.voteSubmitting;
    const st = document.getElementById("vote-state-label");
    if (st) st.textContent = dirty ? "有改动还没提交" : "✓ 已投票，可修改";
    if (st) st.classList.toggle("dirty", dirty);
  }

  async function submitVote() {
    const poll = ui.poll;
    if (!poll || poll.closed || ui.voteSubmitting) return;
    const choices = {};
    for (const c of poll.candidates) {
      if (!["want", "ok", "no"].includes(ui.voteDraft && ui.voteDraft[c.id])) {
        showToast("还有候选没选态度呢，每个都要点一下“想吃 / 都行 / 不吃”。", { icon: "🤔" });
        return;
      }
      choices[c.id] = ui.voteDraft[c.id];
    }
    const name = String(state.voterName || "").trim().slice(0, 12) || "饭搭子";
    ui.voteSubmitting = true;
    rerenderKeepScroll();
    try {
      const data = await Api.vote(poll.id, { voterId: state.voterId, name, choices });
      ui.poll = data.poll;
      state.voterName = name;
      state.stats.votesCast = (Number(state.stats.votesCast) || 0) + 1;
      saveState();
      ui.voteDraft = { ...data.poll.myVote.choices };
      showToast(poll.myVote ? "投票已更新 ✓" : "投票已提交，饭搭子们看到啦 ✓", { type: "success" });
    } catch (err) {
      showToast(err.message || "投票没成功，再试一次吧。", { icon: "😵" });
      if (err.status === 409) {
        try { const data = await Api.getPoll(poll.id, state.voterId); ui.poll = data.poll; setVoteDraftFromPoll(ui.poll); } catch (e2) {}
      }
    } finally {
      ui.voteSubmitting = false;
      rerenderKeepScroll();
    }
  }

  function changeVoter() {
    if (!ui.poll || !ui.poll.myVote) {
      showToast("先提交你的这一票，再换下一位饭搭子。");
      return;
    }
    state.voterId = uid("voter");
    state.voterName = "";
    saveState();
    ui.voteDraft = {};
    ui.poll = { ...ui.poll, myVote: null };
    rerenderKeepScroll();
    showToast("已切换，下一位饭搭子请填称呼再投票～", { icon: "🙋" });
  }

  async function doClosePoll() {
    const poll = ui.poll;
    if (!poll || poll.closed || ui.voteSubmitting) return;
    ui.voteSubmitting = true;
    rerenderKeepScroll();
    try {
      const adminToken = (state.pollAdminTokens && state.pollAdminTokens[poll.id]) || "";
      const data = await Api.closePoll(poll.id, state.voterId, adminToken);
      ui.poll = data.poll;
      showToast("饭局结果出炉！快看看大家共同选了什么。", { type: "success", icon: "🏁" });
    } catch (err) {
      showToast(err.message || "结束投票失败了，请再试一次。", { icon: "😵" });
    } finally {
      ui.voteSubmitting = false;
      rerenderKeepScroll();
    }
  }

  async function createPoll(source) {
    if (ui.creatingPoll) return;
    const titleEl = document.getElementById("poll-title");
    const title = (titleEl && titleEl.value.trim()) || defaultPollTitle();
    let rec = source === "pick" ? ui.recResult : ui.lobbyRec;
    if (!rec || !rec.items || !rec.items.length) rec = getRecommendation(0);
    const candidates = rec.items.map(({ dish }) => ({
      id: dish.id, name: dish.name, emoji: dish.emoji, desc: dish.desc, price: dish.price, wait: dish.wait, hue: dish.hue
    }));
    ui.creatingPoll = true;
    rerenderKeepScroll();
    try {
      const data = await Api.createPoll({ title, voterId: state.voterId, candidates });
      const poll = data.poll;
      ui.poll = poll;
      ui.pollError = null;
      ui.voteDraft = poll.myVote ? { ...poll.myVote.choices } : {};
      state.activePollId = poll.id;
      if (data.adminToken) state.pollAdminTokens[poll.id] = data.adminToken;
      state.stats.pollsCreated = (Number(state.stats.pollsCreated) || 0) + 1;
      saveState();
      ui.creatingPoll = false;
      const target = `#/vote?id=${encodeURIComponent(poll.id)}`;
      if (location.hash !== target) location.hash = target;
      else await onRouteChange();
      showToast(ui.online ? "饭局已开好！复制邀请链接发给饭搭子吧。" : "演示饭局已开好！把设备递给饭搭子，或用「换位饭搭子」轮流投。", { type: "success", icon: "🎉" });
    } catch (err) {
      ui.creatingPoll = false;
      rerenderKeepScroll();
      showToast(err.message || "饭局没开成，请稍后再试。", { icon: "😵" });
    }
  }

  async function copyShareLink() {
    const poll = ui.poll;
    if (!poll) return;
    const url = getShareUrl(poll.id);
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(url);
        ok = true;
      }
    } catch (err) { ok = false; }
    if (!ok) {
      try {
        const ta = document.createElement("textarea");
        ta.value = url;
        ta.setAttribute("readonly", "");
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand("copy");
        ta.remove();
      } catch (err) { ok = false; }
    }
    if (ok) showToast("邀请链接已复制，快发到群里吧。", { type: "success", icon: "🔗" });
    else showToast("复制没成功，长按或拖动选中页面上的链接手动复制吧。", { icon: "📋" });
  }

  async function requestNotify() {
    if (!("Notification" in window)) {
      showToast("这个浏览器不支持系统通知，页面内提醒仍然可用。");
      return;
    }
    if (Notification.permission === "granted") {
      showToast("系统通知已经开启啦。", { type: "success", icon: "🔔" });
      return;
    }
    if (Notification.permission === "denied") {
      showToast("浏览器已经拦住了通知，可以去浏览器设置里重新允许。", { icon: "🔕" });
      return;
    }
    try {
      const result = await Notification.requestPermission();
      rerenderKeepScroll();
      if (result === "granted") showToast("浏览器通知已开启，饭点会来喊你。", { type: "success", icon: "🔔" });
      else showToast("没关系，页面开着时还是会弹出饭点提醒。", { icon: "⏰" });
    } catch (err) {
      showToast("没拿到通知权限，页面内提醒仍然有效。", { icon: "⏰" });
    }
  }

  function fireReminder(meal, isTest) {
    const label = meal === "dinner" ? "晚饭" : "午饭";
    const message = `${isTest ? "试一下：" : ""}${label}时间到！今天想吃点啥？`;
    showToast(message, { type: "reminder", icon: "⏰", duration: 8000 });
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        const n = new Notification("今天吃啥 · 饭点提醒", { body: message, tag: "jintianchisha-reminder" });
        n.onclick = () => { try { window.focus(); location.hash = "#/pick"; } catch (err) {} };
      }
    } catch (err) { /* 系统通知失败不影响页面内提醒 */ }
  }

  function checkReminders() {
    const rem = state.reminder;
    if (!rem || !rem.enabled) return;
    const now = new Date();
    const mins = now.getHours() * 60 + now.getMinutes();
    const key = localDateKey(now);
    let changed = false;
    for (const k of Object.keys(rem.lastFired || {})) {
      if (!k.startsWith(key + ":")) { delete rem.lastFired[k]; changed = true; }
    }
    for (const meal of ["lunch", "dinner"]) {
      const target = timeToMinutes(rem[meal]);
      if (!Number.isFinite(target)) continue;
      const fireKey = `${key}:${meal}`;
      if (mins >= target && mins <= target + 29 && !rem.lastFired[fireKey]) {
        rem.lastFired[fireKey] = true;
        changed = true;
        fireReminder(meal, false);
      }
    }
    if (changed) saveState();
  }

  function resetAllData() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (err) {}
    closeModal();
    stopPolling();
    if (location.hash === "#/home" || !location.hash) location.reload();
    else { location.hash = "#/home"; location.reload(); }
  }

  async function runConfirmed(action) {
    if (action === "close-poll") { await doClosePoll(); }
    else if (action === "reset-data") { resetAllData(); }
  }

  // ---------------------------------------------------------------------------
  // Event delegation
  // ---------------------------------------------------------------------------
  async function handleClick(event) {
    if (event.target && event.target.classList && event.target.classList.contains("modal-backdrop")) {
      closeModal();
      return;
    }
    const el = event.target.closest ? event.target.closest("[data-action]") : null;
    if (!el || el.disabled) return;
    const action = el.dataset.action;
    try {
      switch (action) {
        case "set-pref": setPref(el.dataset.group, el.dataset.value); break;
        case "reset-prefs":
          state.prefs = { ...D.DEFAULT_PREFS }; saveState(); ui.batch = 0; rerenderKeepScroll();
          showToast("偏好已恢复到默认：¥25 内、都行、20 分钟内。", { icon: "✨" }); break;
        case "new-batch": {
          const total = (ui.recResult && ui.recResult.totalBatches) || 1;
          if (total > 1) { ui.batch = (((ui.recResult && ui.recResult.batch) || 0) + 1) % total; rerenderKeepScroll(); }
          break;
        }
        case "toggle-favorite": toggleFavorite(el.dataset.id); break;
        case "toggle-tired": toggleTired(el.dataset.id); break;
        case "unmark-tired": toggleTired(el.dataset.id); break;
        case "toggle-restriction": toggleRestriction(el.dataset.id); break;
        case "choose-dish": chooseDish(el.dataset.id); break;
        case "finish-choice": {
          closeModal();
          if (location.hash === "#/home" || !location.hash) { rerenderKeepScroll(); }
          else location.hash = "#/home";
          break;
        }
        case "close-modal": closeModal(); break;
        case "open-wheel": openWheel(); break;
        case "spin-wheel": spinWheel(); break;
        case "reset-wheel": resetWheel(); break;
        case "open-dish-picker": openDishPicker(); break;
        case "create-poll": await createPoll(el.dataset.source || (ui.route && ui.route.page === "vote" ? "lobby" : "pick")); break;
        case "copy-share-link": await copyShareLink(); break;
        case "retry-poll": ui.poll = null; ui.pollError = null; await onRouteChange(); break;
        case "new-poll": {
          closeModal(); stopPolling(); state.activePollId = null; saveState(); ui.poll = null; ui.pollError = null; ui.voteDraft = null;
          if (location.hash === "#/vote" || location.hash === "" || location.hash === "#/") { await onRouteChange(); }
          else { history.replaceState(null, "", "#/vote"); await onRouteChange(); }
          break;
        }
        case "submit-vote": await submitVote(); break;
        case "set-stance": setStance(el.dataset.id, el.dataset.choice); break;
        case "change-voter": changeVoter(); break;
        case "close-poll": {
          if (!ui.poll || ui.poll.voterCount === 0) { showToast("还没有人投票，先把链接发给饭搭子吧。", { icon: "🔗" }); break; }
          openModal({ type: "confirm", eyebrow: "结束这一局", emoji: "🏁", title: "要结束投票了吗？", message: "结束后饭搭子不能再改票，就按现在的票数定出这一顿。", confirmLabel: "结束并开饭", cancelLabel: "再等一会儿", danger: false, confirmAction: "close-poll" });
          break;
        }
        case "confirm-yes": {
          const c = ui.modal && ui.modal.confirmAction;
          closeModal();
          if (c) await runConfirmed(c);
          break;
        }
        case "toggle-reminders":
          state.reminder.enabled = !state.reminder.enabled; saveState(); rerenderKeepScroll();
          showToast(state.reminder.enabled ? "饭点提醒已开启，到点会喊你吃饭。" : "饭点提醒已关闭。", { icon: "⏰", type: state.reminder.enabled ? "success" : "" });
          if (state.reminder.enabled) window.setTimeout(checkReminders, 250);
          break;
        case "request-notify": await requestNotify(); break;
        case "test-reminder": fireReminder("lunch", true); break;
        case "edit-name": openModal({ type: "name" }); break;
        case "reset-all": openModal({ type: "confirm", eyebrow: "重置全部数据", emoji: "🧹", title: "要和现在的口味饭单说再见吗？", message: "收藏、忌口、吃腻记录、偏好、提醒设置都会清空，无法恢复。饭局链接不会受影响。", confirmLabel: "全部重置", cancelLabel: "保留我的饭单", danger: true, confirmAction: "reset-data" }); break;
        case "reload-page": location.reload(); break;
        default: break;
      }
    } catch (err) {
      console.error("[click]", action, err);
      showToast(err && err.message ? err.message : "点了没反应？再试一次吧。", { icon: "😵" });
    }
  }

  function handleInput(event) {
    const t = event.target;
    if (!t) return;
    if (t.id === "dish-search") {
      ui.pickerQuery = t.value;
      const list = document.getElementById("dish-picker-list");
      if (list) list.innerHTML = pickerRows();
    } else if (t.id === "voter-name") {
      state.voterName = t.value;
      saveState();
      updateBallotDirtyUI();
    }
  }

  function handleChange(event) {
    const t = event.target;
    if (!t) return;
    if (t.dataset && t.dataset.reminderMeal) {
      const meal = t.dataset.reminderMeal;
      if (["lunch", "dinner"].includes(meal)) {
        state.reminder[meal] = t.value || (meal === "lunch" ? "11:30" : "17:30");
        state.reminder.lastFired = {};
        saveState();
        showToast(`${meal === "lunch" ? "午饭" : "晚饭"}提醒时间已改为 ${state.reminder[meal]}。`, { icon: "⏰" });
        if (state.reminder.enabled) window.setTimeout(checkReminders, 300);
      }
    }
  }

  function handleSubmit(event) {
    const form = event.target;
    if (form && form.matches && form.matches('form[data-form="name"]')) {
      event.preventDefault();
      const input = form.querySelector("#name-input");
      const val = (input && input.value.trim()).slice(0, 12) || "干饭同学";
      state.nickname = val;
      saveState();
      closeModal();
      rerenderKeepScroll();
      showToast(`好的，${val}，今天也要好好吃饭。`, { type: "success", icon: "😋" });
    }
  }

  function handleKeydown(event) {
    if (event.key === "Escape" && ui.modal) { closeModal(); }
    if (event.key === "Enter" && ui.modal && ui.modal.type === "name" && document.activeElement && document.activeElement.id === "name-input") {
      // Let the form's native submit handle it.
    }
  }

  // ---------------------------------------------------------------------------
  // Polling
  // ---------------------------------------------------------------------------
  function stopPolling() {
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
  }

  async function pollNow() {
    const poll = ui.poll;
    if (!poll || (ui.route && ui.route.page !== "vote") || ui.pollLoading) return;
    if (document.activeElement && document.activeElement.id === "voter-name") return;
    try {
      const fresh = (await Api.getPoll(poll.id, state.voterId)).poll;
      if (!ui.poll || ui.poll.id !== poll.id || (ui.route && ui.route.page !== "vote")) return;
      if (JSON.stringify(fresh) === JSON.stringify(ui.poll)) return;
      const wasClean = ui.poll.myVote ? JSON.stringify(ui.voteDraft) === JSON.stringify(ui.poll.myVote.choices) : false;
      ui.poll = fresh;
      if (wasClean) setVoteDraftFromPoll(fresh);
      rerenderKeepScroll();
    } catch (err) { /* 轮询失败保持当前画面，下一次再试 */ }
  }

  function startPolling(id) {
    stopPolling();
    pollTimer = window.setInterval(() => {
      if (document.hidden) return;
      if (ui.poll && ui.poll.id === id) pollNow();
    }, 2200);
  }

  // ---------------------------------------------------------------------------
  // Route lifecycle
  // ---------------------------------------------------------------------------
  async function onRouteChange() {
    const route = parseRoute();
    const prev = ui.route;
    const prevKey = prev ? prev.key : "";
    if (prevKey && prevKey !== route.key) {
      closeModal();
      stopPolling();
    }
    ui.route = route;
    if (route.page === "pick" && (!prev || prev.page !== "pick")) ui.batch = 0;

    if (route.page !== "vote") {
      ui.poll = null; ui.pollLoading = false; ui.pollError = null;
      renderPage({ animate: prevKey !== route.key });
      return;
    }

    const id = route.id || state.activePollId;
    if (route.id && route.id !== state.activePollId) {
      state.activePollId = route.id;
      ui.poll = null; ui.voteDraft = null; ui.pollError = null; ui.pollLoading = false;
      saveState();
    }
    if (!id) {
      ui.poll = null; ui.pollLoading = false; ui.pollError = null;
      renderPage({ animate: prevKey !== route.key });
      return;
    }
    if (ui.poll && ui.poll.id === id) {
      renderPage({ animate: prevKey !== route.key });
      startPolling(id);
      return;
    }
    ui.poll = null; ui.pollError = null; ui.pollLoading = true;
    renderPage({ animate: prevKey !== route.key });
    try {
      const data = await Api.getPoll(id, state.voterId);
      const stillRoute = parseRoute();
      if (stillRoute.page !== "vote" || (stillRoute.id || state.activePollId) !== id) return;
      ui.pollLoading = false;
      ui.poll = data.poll;
      ui.pollError = null;
      setVoteDraftFromPoll(data.poll);
      state.activePollId = id;
      saveState();
      renderPage({ animate: false });
      startPolling(id);
    } catch (err) {
      if ((ui.route && ui.route.page) !== "vote") return;
      ui.pollLoading = false;
      ui.pollError = err.message || "加载失败";
      if (err.status === 404) {
        if (state.activePollId === id) { state.activePollId = null; saveState(); }
      }
      renderPage({ animate: false });
    }
  }

  async function init() {
    const forceStatic = location.protocol === "file:" || /\.github\.io$/i.test(location.hostname) || new URLSearchParams(location.search).has("static");
    if (forceStatic) {
      ui.online = false;
      ui.network = { lanUrls: [] };
    } else {
      try {
        ui.network = await Api.network();
        ui.online = true;
      } catch (err) {
        ui.online = false;
        ui.network = { lanUrls: [] };
      }
    }
    window.addEventListener("hashchange", onRouteChange);
    document.addEventListener("click", handleClick);
    document.addEventListener("input", handleInput);
    document.addEventListener("change", handleChange);
    document.addEventListener("submit", handleSubmit);
    document.addEventListener("keydown", handleKeydown);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) {
        checkReminders();
        if (ui.route && ui.route.page === "vote" && ui.poll) pollNow();
      }
    });
    if (!location.hash) history.replaceState(null, "", "#/home");
    await onRouteChange();
    window.setInterval(checkReminders, 15000);
    window.setTimeout(checkReminders, 900);
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();
