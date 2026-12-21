/* 今天吃啥 · GitHub Pages 静态演示模式的本地饭局
 * 没有后端时，把饭局保存在当前浏览器的 localStorage，用「换位饭搭子」即可同设备轮流投票。
 */
(function (global) {
  "use strict";
  const KEY = "jintianchisha_local_polls_v1";
  const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

  function makeError(message, status) {
    const e = new Error(message);
    e.status = status;
    return e;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch (err) {
      return {};
    }
  }

  function save(polls) {
    try { localStorage.setItem(KEY, JSON.stringify(polls)); }
    catch (err) { throw makeError("当前浏览器的本地存储不可用，无法保存演示饭局。", 500); }
  }

  function newId(polls) {
    for (let tries = 0; tries < 50; tries++) {
      let id = "";
      if (global.crypto && global.crypto.getRandomValues) {
        const arr = new Uint32Array(6);
        global.crypto.getRandomValues(arr);
        for (let i = 0; i < 6; i++) id += ALPHABET[arr[i] % ALPHABET.length];
      } else {
        for (let i = 0; i < 6; i++) id += ALPHABET[Math.floor(Math.random() * ALPHABET.length)];
      }
      if (!polls[id]) return id;
    }
    return Math.random().toString(36).slice(2, 8).toUpperCase();
  }

  function clean(value, max, fallback) {
    const s = String(value == null ? "" : value).replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
    return s || fallback;
  }

  function tally(poll) {
    const counts = poll.candidates.map(() => ({ want: 0, ok: 0, no: 0 }));
    for (const voter of Object.values(poll.voters || {})) {
      poll.candidates.forEach((c, i) => {
        const choice = voter.choices && voter.choices[c.id];
        if (choice === "want" || choice === "ok" || choice === "no") counts[i][choice] += 1;
      });
    }
    return counts;
  }

  function ranking(poll) {
    return tally(poll).map((c, index) => ({ index, id: poll.candidates[index].id, want: c.want, ok: c.ok, no: c.no, score: c.want * 2 + c.ok - c.no }))
      .sort((a, b) => b.score - a.score || b.want - a.want || b.ok - a.ok || a.index - b.index);
  }

  function publicPoll(poll, voterId) {
    const votes = poll.voters || {};
    const mine = voterId ? votes[voterId] : null;
    return {
      id: poll.id,
      title: poll.title,
      candidates: JSON.parse(JSON.stringify(poll.candidates)),
      createdAt: poll.createdAt,
      updatedAt: poll.updatedAt,
      closed: !!poll.closed,
      closedAt: poll.closedAt || null,
      winnerId: poll.winnerId || null,
      voterCount: Object.keys(votes).length,
      counts: tally(poll),
      myVote: mine ? { name: mine.name, choices: { ...mine.choices }, updatedAt: mine.updatedAt } : null
    };
  }

  function newAdminToken() {
    const bytes = new Uint8Array(18);
    if (global.crypto && global.crypto.getRandomValues) global.crypto.getRandomValues(bytes);
    else for (let i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function getStored(id) {
    const polls = load();
    if (!Object.prototype.hasOwnProperty.call(polls, id)) {
      throw makeError("当前浏览器里找不到这个饭局。GitHub Pages 静态演示版的投票只保存在发起它的设备上；要跨设备实时投票，请按 README 运行 Node 版，或让发起人用「换位饭搭子」在这台设备上轮流投。", 404);
    }
    return { polls, poll: polls[id] };
  }

  function createPoll(payload) {
    const polls = load();
    const now = Date.now();
    const id = newId(polls);
    const rawCandidates = Array.isArray(payload.candidates) ? payload.candidates.slice(0, 3) : [];
    if (rawCandidates.length < 2) throw makeError("至少需要 2 个候选菜品", 400);
    const seen = new Set();
    const candidates = rawCandidates.map((raw, i) => {
      let cid = clean(raw && raw.id, 40, `dish-${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, "") || `dish-${i + 1}`;
      if (seen.has(cid)) cid = `${cid}-${i + 1}`;
      seen.add(cid);
      return {
        id: cid,
        name: clean(raw && raw.name, 24, `候选 ${i + 1}`),
        emoji: Array.from(clean(raw && raw.emoji, 8, "🍽️")).slice(0, 2).join("") || "🍽️",
        desc: clean(raw && raw.desc, 60, ""),
        price: Math.max(0, Math.round(Number(raw && raw.price) || 0)),
        wait: Math.max(0, Math.round(Number(raw && raw.wait) || 0)),
        hue: Math.max(0, Math.min(360, Math.round(Number(raw && raw.hue) || 0)))
      };
    });
    polls[id] = {
      id,
      title: clean(payload.title, 28, "这一顿吃什么？"),
      candidates, createdAt: now, updatedAt: now, closed: false, closedAt: null, winnerId: null, voters: {}, adminToken: newAdminToken()
    };
    save(polls);
    return { poll: publicPoll(polls[id], clean(payload.voterId, 80, "")), adminToken: polls[id].adminToken };
  }

  function getPoll(id, voterId) {
    const { poll } = getStored(id);
    return { poll: publicPoll(poll, clean(voterId, 80, "")) };
  }

  function vote(id, payload) {
    const { polls, poll } = getStored(id);
    if (poll.closed) throw makeError("饭局已经结束啦，不能再改票了", 409);
    const voterId = clean(payload.voterId, 80, "");
    if (!voterId) throw makeError("缺少投票人标识", 400);
    const name = clean(payload.name, 12, (poll.voters[voterId] && poll.voters[voterId].name) || "饭搭子");
    const choices = payload.choices && typeof payload.choices === "object" ? payload.choices : {};
    const normalized = {};
    for (const c of poll.candidates) {
      const choice = choices[c.id];
      if (!["want", "ok", "no"].includes(choice)) throw makeError("每个候选都要选择一个态度：想吃、都行或不吃", 400);
      normalized[c.id] = choice;
    }
    const now = Date.now();
    poll.voters[voterId] = { name, choices: normalized, updatedAt: now };
    poll.updatedAt = now;
    save(polls);
    return { poll: publicPoll(poll, voterId) };
  }

  function closePoll(id, voterId, adminToken) {
    const { polls, poll } = getStored(id);
    if (!adminToken || adminToken !== poll.adminToken) throw makeError("只有发起人可以结束投票", 403);
    if (poll.closed) return { poll: publicPoll(poll, clean(voterId, 80, "")) };
    if (Object.keys(poll.voters || {}).length === 0) throw makeError("还没有人投票，先让饭搭子投一票吧", 400);
    const rank = ranking(poll);
    poll.closed = true;
    poll.closedAt = Date.now();
    poll.updatedAt = poll.closedAt;
    poll.winnerId = rank[0].id;
    save(polls);
    return { poll: publicPoll(poll, clean(voterId, 80, "")) };
  }

  global.LocalPolls = { createPoll, getPoll, vote, closePoll, _key: KEY };
})(typeof globalThis !== "undefined" ? globalThis : window);
