#!/usr/bin/env node
/* 把纯前端静态资源复制到 docs/，供 GitHub Pages（main /docs）直接发布。
 * 在线版会自动识别 *.github.io 并启用 local-polls.js 的本机演示投票。
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");
const SRC = path.join(ROOT, "public");
const DEST = path.join(ROOT, "docs");

fs.rmSync(DEST, { recursive: true, force: true });
fs.mkdirSync(DEST, { recursive: true });
fs.cpSync(SRC, DEST, { recursive: true });
fs.writeFileSync(path.join(DEST, ".nojekyll"), "", "utf8");
const files = fs.readdirSync(DEST, { recursive: true }).filter((f) => fs.statSync(path.join(DEST, f)).isFile());
console.log(`GitHub Pages static bundle built: docs/ (${files.length} files)`);
for (const f of files.sort()) console.log("  -", f.replace(/\\/g, "/"));
