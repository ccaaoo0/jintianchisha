#!/usr/bin/env node
/* 今天吃啥 · 本地网页与饭局投票服务
 * 零第三方依赖，只需要 Node.js 18+。
 */
"use strict";

const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "polls.json");
const PORT = Number(process.env.PORT) || 4317;
const HOST = process.env.HOST || "0.0.0.0";
const MAX_BODY = 120 * 1024;
const POLL_TTL = 72 * 60 * 60 * 1000;

fs.mkdirSync(DATA_DIR, { recursive: true });

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8"
};

function loadPolls() {
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
}

const polls = loadPolls();

function persistPolls() {
  const tmp = DATA_FILE + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(polls, null, 2), "utf8");
  fs.renameSync(tmp, DATA_FILE);
}

function cleanupPolls() {
  const now = Date.now();
  let changed = false;
  for (const [id, p] of Object.entries(polls)) {
    if (!p || now - (Number(p.updatedAt) || 0) > POLL_TTL) {
      delete polls[id];
      changed = true;
    }
  }
  if (changed) persistPolls();
}
cleanupPolls();

function setCommonHeaders(res) {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader("Permissions-Policy", "camera=(), microphone=(), geolocation=()");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
  res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'");
}

function sendJson(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  setCommonHeaders(res);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": body.length,
    "Cache-Control": "no-store"
  });
  res.end(body);
}

function sendText(res, status, text) {
  const body = Buffer.from(text, "utf8");
  setCommonHeaders(res);
  res.writeHead(status, { "Content-Type": "text/plain; charset=utf-8", "Content-Length": body.length });
  res.end(body);
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(Object.assign(new Error("请求内容太长了"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => {
      if (!chunks.length) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
      } catch {
        reject(Object.assign(new Error("请求格式不正确"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function cleanString(value, max, fallback = "") {
  if (typeof value !== "string") return fallback;
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim().slice(0, max) || fallback;
}

function finiteNumber(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.min(max, Math.max(min, n));
}

function secureEquals(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || !a || !b) return false;
  const left = Buffer.from(a, "utf8");
  const right = Buffer.from(b, "utf8");
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function makePollId() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  for (let tries = 0; tries < 50; tries++) {
    let id = "";
    for (let i = 0; i < 6; i++) id += alphabet[crypto.randomInt(alphabet.length)];
    if (!polls[id]) return id;
  }
  return crypto.randomBytes(6).toString("hex").toUpperCase();
}

function tallyPoll(poll) {
  const counts = poll.candidates.map(() => ({ want: 0, ok: 0, no: 0 }));
  for (const voter of Object.values(poll.voters || {})) {
    poll.candidates.forEach((c, i) => {
      const choice = voter.choices && voter.choices[c.id];
      if (choice === "want" || choice === "ok" || choice === "no") counts[i][choice] += 1;
    });
  }
  return counts;
}

function rankedResults(poll) {
  const counts = tallyPoll(poll);
  return counts
    .map((c, index) => ({
      index,
      id: poll.candidates[index].id,
      name: poll.candidates[index].name,
      want: c.want,
      ok: c.ok,
      no: c.no,
      score: c.want * 2 + c.ok - c.no
    }))
    .sort((a, b) => b.score - a.score || b.want - a.want || b.ok - a.ok || a.index - b.index);
}

function publicPoll(poll, voterId) {
  const votes = poll.voters || {};
  const mine = voterId ? votes[voterId] : null;
  return {
    id: poll.id,
    title: poll.title,
    candidates: poll.candidates,
    createdAt: poll.createdAt,
    updatedAt: poll.updatedAt,
    closed: !!poll.closed,
    closedAt: poll.closedAt || null,
    winnerId: poll.winnerId || null,
    voterCount: Object.keys(votes).length,
    counts: tallyPoll(poll),
    myVote: mine ? { name: mine.name, choices: mine.choices, updatedAt: mine.updatedAt } : null
  };
}

function getLanUrls() {
  const urls = [];
  for (const entries of Object.values(os.networkInterfaces())) {
    for (const info of entries || []) {
      if (info.family !== "IPv4" || info.internal) continue;
      if (info.address.startsWith("169.254.")) continue;
      urls.push(`http://${info.address}:${PORT}`);
    }
  }
  return Array.from(new Set(urls));
}

async function handleApi(req, res, pathname) {
  if (req.method === "GET" && pathname === "/api/health") {
    return sendJson(res, 200, { ok: true, service: "今天吃啥", time: Date.now() });
  }
  if (req.method === "GET" && pathname === "/api/network") {
    return sendJson(res, 200, { port: PORT, lanUrls: getLanUrls() });
  }

  if (req.method === "POST" && pathname === "/api/polls") {
    const body = await readJson(req);
    const rawCandidates = Array.isArray(body.candidates) ? body.candidates.slice(0, 3) : [];
    if (rawCandidates.length < 2) return sendJson(res, 400, { error: "至少需要 2 个候选菜品" });
    const seen = new Set();
    const candidates = rawCandidates.map((raw, i) => {
      const name = cleanString(raw && raw.name, 24, `候选 ${i + 1}`);
      let id = cleanString(raw && raw.id, 40, `dish-${i + 1}`).replace(/[^a-zA-Z0-9_-]/g, "") || `dish-${i + 1}`;
      if (seen.has(id)) id = `${id}-${i + 1}`;
      seen.add(id);
      return {
        id,
        name,
        emoji: Array.from(cleanString(raw && raw.emoji, 8, "🍽️")).slice(0, 2).join("") || "🍽️",
        desc: cleanString(raw && raw.desc, 60, ""),
        price: Math.round(finiteNumber(raw && raw.price, 0, 9999)),
        wait: Math.round(finiteNumber(raw && raw.wait, 0, 999)),
        hue: Math.round(finiteNumber(raw && raw.hue, 0, 360))
      };
    });
    if (new Set(candidates.map((c) => c.name)).size < 2) return sendJson(res, 400, { error: "候选菜品不能重复" });
    const now = Date.now();
    const id = makePollId();
    polls[id] = {
      id,
      title: cleanString(body.title, 28, "这一顿吃什么？"),
      candidates,
      createdAt: now,
      updatedAt: now,
      closed: false,
      closedAt: null,
      winnerId: null,
      voters: {},
      adminToken: crypto.randomBytes(18).toString("base64url")
    };
    persistPolls();
    return sendJson(res, 201, { poll: publicPoll(polls[id], cleanString(body.voterId, 80, "")), adminToken: polls[id].adminToken });
  }

  const match = pathname.match(/^\/api\/polls\/([A-Za-z0-9_-]+)(?:\/(votes|close))?$/);
  if (!match) return sendJson(res, 404, { error: "接口不存在" });
  const poll = Object.prototype.hasOwnProperty.call(polls, match[1]) ? polls[match[1]] : null;
  if (!poll) return sendJson(res, 404, { error: "这个饭局不存在，或已经过期了" });
  const action = match[2] || "";

  if (req.method === "GET" && !action) {
    const q = new URL(req.url, "http://localhost").searchParams;
    return sendJson(res, 200, { poll: publicPoll(poll, cleanString(q.get("voterId"), 80, "")) });
  }

  if (req.method === "POST" && action === "votes") {
    if (poll.closed) return sendJson(res, 409, { error: "饭局已经结束啦，不能再改票了" });
    const body = await readJson(req);
    const voterId = cleanString(body.voterId, 80, "");
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/.test(voterId)) return sendJson(res, 400, { error: "投票人标识格式不正确" });
    const name = cleanString(body.name, 12, poll.voters[voterId]?.name || "饭搭子");
    const choices = body.choices && typeof body.choices === "object" ? body.choices : {};
    const normalizedChoices = {};
    for (const c of poll.candidates) {
      const choice = choices[c.id];
      if (choice !== "want" && choice !== "ok" && choice !== "no") {
        return sendJson(res, 400, { error: "每个候选都要选择一个态度：想吃、都行或不吃" });
      }
      normalizedChoices[c.id] = choice;
    }
    const now = Date.now();
    poll.voters[voterId] = { name, choices: normalizedChoices, updatedAt: now };
    poll.updatedAt = now;
    persistPolls();
    return sendJson(res, 200, { poll: publicPoll(poll, voterId) });
  }

  if (req.method === "POST" && action === "close") {
    const body = await readJson(req);
    const voterId = cleanString(body.voterId, 80, "");
    const adminToken = typeof body.adminToken === "string" ? body.adminToken : "";
    if (!secureEquals(adminToken, poll.adminToken)) return sendJson(res, 403, { error: "只有发起人可以结束这局投票" });
    if (poll.closed) return sendJson(res, 200, { poll: publicPoll(poll, voterId) });
    if (Object.keys(poll.voters).length === 0) return sendJson(res, 400, { error: "还没有人投票，先把链接发给饭搭子吧" });
    const ranking = rankedResults(poll);
    poll.closed = true;
    poll.closedAt = Date.now();
    poll.updatedAt = poll.closedAt;
    poll.winnerId = ranking[0].id;
    persistPolls();
    return sendJson(res, 200, { poll: publicPoll(poll, voterId) });
  }

  return sendJson(res, 405, { error: "不支持的请求方式" });
}

function serveStatic(req, res, pathname) {
  if (req.method !== "GET" && req.method !== "HEAD") return sendText(res, 405, "Method Not Allowed");
  let relative;
  try {
    relative = decodeURIComponent(pathname);
  } catch {
    return sendText(res, 400, "Bad Request");
  }
  if (relative === "/") relative = "/index.html";
  const normalized = path.normalize(relative).replace(/^([/\\])+/, "");
  const full = path.resolve(PUBLIC_DIR, normalized);
  if (full !== PUBLIC_DIR && !full.startsWith(PUBLIC_DIR + path.sep)) return sendText(res, 403, "Forbidden");
  fs.stat(full, (err, stat) => {
    if (err || !stat.isFile()) {
      setCommonHeaders(res);
      res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("404 · 这一页好像被吃掉了");
      return;
    }
    const ext = path.extname(full).toLowerCase();
    const type = MIME[ext] || "application/octet-stream";
    setCommonHeaders(res);
    res.writeHead(200, {
      "Content-Type": type,
      "Content-Length": stat.size,
      "Cache-Control": ext === ".html" ? "no-cache" : "no-cache"
    });
    if (req.method === "HEAD") return res.end();
    fs.createReadStream(full).pipe(res);
  });
}

const server = http.createServer(async (req, res) => {
  let pathname = "/";
  try {
    pathname = new URL(req.url, "http://localhost").pathname;
  } catch {
    return sendText(res, 400, "Bad Request");
  }
  try {
    if (pathname.startsWith("/api/")) {
      await handleApi(req, res, pathname);
    } else {
      serveStatic(req, res, pathname);
    }
  } catch (err) {
    if (res.headersSent) return res.end();
    const status = err && Number(err.status) ? Number(err.status) : 500;
    if (status >= 500) console.error("[server]", err);
    sendJson(res, status, { error: err && err.status ? err.message : "服务开小差了，请稍后再试" });
  }
});

server.on("error", (err) => {
  if (err.code === "EADDRINUSE") {
    console.error(`端口 ${PORT} 已被占用，可以换一个端口：set PORT=4321 && node server.js`);
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, HOST, () => {
  console.log(`今天吃啥 · 已启动 http://127.0.0.1:${PORT}`);
  for (const url of getLanUrls()) console.log(`局域网地址（同一 Wi-Fi 的饭搭子）: ${url}`);
});

function shutdown() {
  try { persistPolls(); } catch {}
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 800).unref();
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
