#!/usr/bin/env node
// Responsive QA runner (Node 20+). Opens each URL at phone/tablet/desktop widths
// in Chromium (and WebKit with --webkit), injects layout-check.js, saves
// full-page screenshots and writes report.json + report.md.
//
//   node run.mjs <url> [<url> ...] [--mobile-bug] [--webkit] [--out <dir>] [--wait <ms>]
//
// Uses `playwright` only if it resolves from the current directory or this
// script's directory. Exit: 0 all pass, 1 issues found, 2 setup/usage error.
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

export const BASE_VIEWPORTS = [
  { name: "phone", width: 390, height: 844 },
  { name: "tablet", width: 768, height: 1024 },
  { name: "desktop", width: 1440, height: 900 },
];
export const MOBILE_BUG_VIEWPORT = { name: "small-phone", width: 360, height: 780 };

export const USAGE = `usage: node run.mjs <url> [<url> ...] [--mobile-bug] [--webkit] [--out <dir>] [--wait <ms>]
  --mobile-bug  also test 360 px wide
  --webkit      also run WebKit (Safari engine)
  --out <dir>   output folder (default: $TMPDIR/responsive-qa/<repo>-<stamp>/)
  --wait <ms>   extra settle time after load (default 300)`;

export function parseArgs(argv) {
  const opts = { urls: [], mobileBug: false, webkit: false, out: null, wait: 300, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--mobile-bug") opts.mobileBug = true;
    else if (a === "--webkit") opts.webkit = true;
    else if (a === "-h" || a === "--help") opts.help = true;
    else if (a === "--out" || a === "--wait") {
      const v = argv[++i];
      if (v === undefined) throw new Error(`${a} needs a value`);
      if (a === "--out") opts.out = v;
      else {
        opts.wait = Number(v);
        if (!Number.isFinite(opts.wait) || opts.wait < 0) throw new Error("--wait must be a number of ms");
      }
    } else if (a.startsWith("--")) throw new Error(`unknown option ${a}`);
    else {
      let u;
      try {
        u = new URL(a);
      } catch {
        throw new Error(`invalid url: ${a}`);
      }
      if (!/^(https?|file):$/.test(u.protocol)) throw new Error(`invalid url: ${a}`);
      opts.urls.push(a);
    }
  }
  return opts;
}

export function viewports(mobileBug) {
  return mobileBug ? [MOBILE_BUG_VIEWPORT, ...BASE_VIEWPORTS] : [...BASE_VIEWPORTS];
}

export function engines(webkit) {
  return webkit ? ["chromium", "webkit"] : ["chromium"];
}

export function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}

function repoName(cwd) {
  try {
    const top = execFileSync("git", ["rev-parse", "--show-toplevel"], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    return basename(top.toString().trim());
  } catch {
    return basename(resolve(cwd));
  }
}

export function defaultOutDir({ env = process.env, cwd = process.cwd(), date = new Date(), repo } = {}) {
  const root = env.TMPDIR || tmpdir();
  return join(root, "responsive-qa", `${repo || repoName(cwd)}-${stamp(date)}`);
}

export function slug(url) {
  let s;
  try {
    const u = new URL(url);
    s = u.protocol === "file:" ? basename(u.pathname) : `${u.host}${u.pathname}`;
  } catch {
    s = url;
  }
  s = s.replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "").toLowerCase();
  return s.slice(0, 60) || "page";
}

// One-line issue summary for a layout-check result.
export function summarize(r) {
  if (r.error) return `error: ${r.error}`;
  const parts = [];
  if (r.overflowX) parts.push(`overflow-x ${r.overflowX.docWidth}px (${r.overflowX.culprits.slice(0, 2).join(", ")})`);
  for (const [k, label] of [["offscreen", "off-screen"], ["clipped", "clipped"], ["tallDialogs", "tall dialog"], ["stickyGaps", "sticky gap"]]) {
    if (r[k] && r[k].length) parts.push(`${r[k].length} ${label}: ${r[k][0].el}`);
  }
  if (r.smallTargets && r.smallTargets.length) parts.push(`${r.smallTargets.length} small target(s) (advisory)`);
  return parts.join("; ") || "—";
}

export function markdownReport(rows, meta = {}) {
  const esc = (s) => String(s).replace(/\|/g, "\\|").replace(/\n/g, " ");
  const lines = [
    "# Responsive QA",
    "",
    meta.when ? `Run: ${meta.when}` : null,
    meta.skipped && meta.skipped.length ? `Not tested: ${meta.skipped.join("; ")}` : null,
    "",
    "| Page | Width | Engine | Result | Issues | Screenshot |",
    "| --- | --- | --- | --- | --- | --- |",
  ].filter((l) => l !== null);
  for (const row of rows) {
    const result = row.result.error ? "error" : row.result.pass ? "pass" : "FAIL";
    lines.push(`| ${esc(row.url)} | ${row.width}×${row.height} | ${row.engine} | ${result} | ${esc(summarize(row.result))} | ${row.screenshot ? esc(row.screenshot) : "—"} |`);
  }
  return lines.join("\n") + "\n";
}

// Resolve playwright from the user's project first, then next to this script.
export async function loadPlaywright(cwd = process.cwd()) {
  for (const base of [join(cwd, "noop.js"), join(HERE, "noop.js")]) {
    try {
      const p = createRequire(base).resolve("playwright");
      const mod = await import(pathToFileURL(p).href);
      return mod.default || mod;
    } catch {
      // try next
    }
  }
  return null;
}

export const NO_PLAYWRIGHT = `playwright is not installed where this script can find it.
Install it in the project (or a scratch folder you run from):
  npm i -D playwright && npx playwright install chromium   # add webkit for --webkit
Or measure by hand: open each page in your harness browser and evaluate scripts/layout-check.js.`;

// First non-empty line of an error message ("browserType.launch: " alone says nothing).
export function firstLine(msg) {
  const lines = String(msg).split("\n").map((l) => l.replace(/[\u2500-\u257f]/g, "").trim()).filter(Boolean);
  const useful = lines.find((l) => /[A-Za-z]{3}/.test(l) && !/^[\w.]+:$/.test(l)) || lines[0] || "unknown error";
  return useful.slice(0, 200);
}

// Sticky bars only stick after scrolling: take stickyGaps from the scrolled pass.
export function mergePasses(top, scrolled) {
  if (!scrolled) return top;
  const merged = { ...top, stickyGaps: scrolled.stickyGaps || [] };
  merged.pass = !merged.overflowX && !merged.offscreen.length && !merged.clipped.length &&
    !merged.tallDialogs.length && !merged.stickyGaps.length;
  return merged;
}

async function checkPage(browser, url, vp, check, wait, shotPath) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, hasTouch: vp.width <= 1024 });
  const page = await context.newPage();
  try {
    try {
      await page.goto(url, { waitUntil: "networkidle", timeout: 30000 });
    } catch {
      await page.goto(url, { waitUntil: "load", timeout: 30000 });
    }
    if (wait) await page.waitForTimeout(wait);
    const top = JSON.parse(await page.evaluate(check));
    await page.screenshot({ path: shotPath, fullPage: true });
    let scrolled = null;
    const canScroll = await page.evaluate(() => document.documentElement.scrollHeight > window.innerHeight + 1);
    if (canScroll) {
      await page.evaluate(() => window.scrollTo(0, window.innerHeight));
      await page.waitForTimeout(100);
      scrolled = JSON.parse(await page.evaluate(check));
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    return mergePasses(top, scrolled);
  } finally {
    await context.close();
  }
}

export async function main(argv = process.argv.slice(2)) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (e) {
    console.error(`${e.message}\n${USAGE}`);
    return 2;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  if (!opts.urls.length) {
    console.error(USAGE);
    return 2;
  }
  const pw = await loadPlaywright();
  if (!pw) {
    console.error(NO_PLAYWRIGHT);
    return 2;
  }
  const check = readFileSync(join(HERE, "layout-check.js"), "utf8");
  const out = resolve(opts.out || defaultOutDir());
  mkdirSync(out, { recursive: true });
  const rows = [];
  const skipped = [];
  for (const engine of engines(opts.webkit)) {
    let browser;
    try {
      browser = await pw[engine].launch();
    } catch (e) {
      const msg = `${engine} could not launch (${firstLine(e.message)}); try: npx playwright install --with-deps ${engine}`;
      console.error(msg);
      skipped.push(msg);
      continue;
    }
    try {
      for (const url of opts.urls) {
        for (const vp of viewports(opts.mobileBug)) {
          const shot = join(out, `${slug(url)}-${engine}-${vp.width}.png`);
          let result;
          try {
            result = await checkPage(browser, url, vp, check, opts.wait, shot);
          } catch (e) {
            result = { error: firstLine(e.message) };
          }
          const row = { url, engine, width: vp.width, height: vp.height, screenshot: result.error ? null : shot, result };
          rows.push(row);
          console.log(`${result.error ? "ERR " : result.pass ? "pass" : "FAIL"}  ${engine} ${vp.width}  ${url}  ${summarize(result)}`);
        }
      }
    } finally {
      await browser.close();
    }
  }
  const when = new Date().toISOString();
  writeFileSync(join(out, "report.json"), JSON.stringify({ when, skipped, rows }, null, 2));
  writeFileSync(join(out, "report.md"), markdownReport(rows, { when, skipped }));
  console.log(`\nreport: ${join(out, "report.md")}`);
  if (!rows.length) return 2;
  return rows.every((r) => r.result.pass) ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  main().then((code) => process.exit(code), (e) => {
    console.error(e);
    process.exit(2);
  });
}
