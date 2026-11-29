import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import * as run from "../skills/responsive-qa/scripts/run.mjs";

const SCRIPT = fileURLToPath(new URL("../skills/responsive-qa/scripts/run.mjs", import.meta.url));

test("parseArgs", () => {
  const o = run.parseArgs(["http://x/a", "--mobile-bug", "--webkit", "--out", "o", "--wait", "50", "http://x/b"]);
  assert.deepEqual(o.urls, ["http://x/a", "http://x/b"]);
  assert.ok(o.mobileBug && o.webkit);
  assert.equal(o.out, "o");
  assert.equal(o.wait, 50);
  assert.throws(() => run.parseArgs(["--nope"]), /unknown option/);
  assert.throws(() => run.parseArgs(["not a url"]), /invalid url: not a url/);
  assert.throws(() => run.parseArgs(["ftp://x/a"]), /invalid url/);
  assert.deepEqual(run.parseArgs(["file:///tmp/a.html", "https://x/"]).urls, ["file:///tmp/a.html", "https://x/"]);
  assert.throws(() => run.parseArgs(["--out"]), /needs a value/);
  assert.throws(() => run.parseArgs(["--wait", "x"]), /--wait/);
});

test("viewports and engines", () => {
  assert.deepEqual(run.viewports(false).map((v) => [v.width, v.height]), [[390, 844], [768, 1024], [1440, 900]]);
  assert.deepEqual(run.viewports(true).map((v) => v.width), [360, 390, 768, 1440]);
  assert.deepEqual(run.engines(false), ["chromium"]);
  assert.deepEqual(run.engines(true), ["chromium", "webkit"]);
});

test("defaultOutDir uses TMPDIR/responsive-qa/<repo>-<stamp>", () => {
  const d = run.defaultOutDir({ env: { TMPDIR: "/scratch" }, date: new Date(2026, 10, 28, 9, 5), repo: "shop" });
  assert.equal(d, join("/scratch", "responsive-qa", "shop-20261128-0905"));
});

test("slug", () => {
  assert.equal(run.slug("https://example.com/shop/items?x=1"), "example-com-shop-items");
  assert.equal(run.slug("file:///tmp/a/overflow.html"), "overflow-html");
  assert.equal(run.slug("http://localhost:3000/"), "localhost-3000");
});

test("summarize and markdown report", () => {
  const fail = { pass: false, overflowX: { docWidth: 600, culprits: ['div.wide'] }, offscreen: [], clipped: [{ el: "p.t" }],
    tallDialogs: [], stickyGaps: [], smallTargets: [{ el: "a" }] };
  const s = run.summarize(fail);
  assert.match(s, /overflow-x 600px \(div\.wide\)/);
  assert.match(s, /1 clipped: p\.t/);
  assert.match(s, /small target.*advisory/);
  assert.equal(run.summarize({ pass: true, overflowX: null, offscreen: [], clipped: [], tallDialogs: [], stickyGaps: [], smallTargets: [] }), "—");
  const md = run.markdownReport([
    { url: "http://x/a|b", engine: "chromium", width: 390, height: 844, screenshot: "/o/a.png", result: fail },
    { url: "http://x/c", engine: "webkit", width: 1440, height: 900, screenshot: null, result: { error: "timeout" } },
  ], { when: "now", skipped: ["webkit missing"] });
  assert.match(md, /\| Page \| Width \| Engine \| Result \| Issues \| Screenshot \|/);
  assert.match(md, /http:\/\/x\/a\\\|b \| 390×844 \| chromium \| FAIL/);
  assert.match(md, /\| webkit \| error \| error: timeout \| — \|/);
  assert.match(md, /Not tested: webkit missing/);
});

test("mergePasses takes sticky gaps from the scrolled pass", () => {
  const top = { overflowX: null, offscreen: [], clipped: [], tallDialogs: [], stickyGaps: [{ el: "header" }], pass: false };
  const merged = run.mergePasses(top, { stickyGaps: [] });
  assert.equal(merged.pass, true);
  assert.equal(run.mergePasses(top, null), top);
});

test("CLI: usage errors exit 2", () => {
  const r = spawnSync(process.execPath, [SCRIPT], { encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /usage:/);
  const h = spawnSync(process.execPath, [SCRIPT, "--help"], { encoding: "utf8" });
  assert.equal(h.status, 0);
});

test("CLI: clear message when playwright is not resolvable", async (t) => {
  if (await run.loadPlaywright()) return t.skip("playwright installed here");
  const cwd = mkdtempSync(join(tmpdir(), "rqa-"));
  const r = spawnSync(process.execPath, [SCRIPT, "http://127.0.0.1:9/"], { cwd, encoding: "utf8" });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /playwright is not installed/);
  assert.match(r.stderr, /npm i -D playwright/);
});

test("loadPlaywright resolves from the working directory", async () => {
  const cwd = mkdtempSync(join(tmpdir(), "rqa-pw-"));
  const pkg = join(cwd, "node_modules", "playwright");
  mkdirSync(pkg, { recursive: true });
  writeFileSync(join(pkg, "package.json"), JSON.stringify({ name: "playwright", main: "index.js" }));
  writeFileSync(join(pkg, "index.js"), "module.exports = { fake: true, chromium: {} };");
  const pw = await run.loadPlaywright(cwd);
  assert.equal(pw.fake, true);
});

test("firstLine skips bare error prefixes", () => {
  assert.equal(run.firstLine("browserType.launch: \n\n  Host system is missing dependencies\n more"), "Host system is missing dependencies");
  assert.equal(run.firstLine("browserType.launch: \n\u2554\u2550\u2550\u2557\n\u2551 Host deps missing \u2551"), "Host deps missing");
  assert.equal(run.firstLine("timeout 30000ms exceeded\nlog"), "timeout 30000ms exceeded");
  assert.equal(run.firstLine(""), "unknown error");
});

test("main: invalid url is a setup error (exit 2)", async () => {
  const errs = [];
  const orig = console.error;
  console.error = (m) => errs.push(String(m));
  try {
    assert.equal(await run.main(["nope"]), 2);
  } finally {
    console.error = orig;
  }
  assert.match(errs.join("\n"), /invalid url: nope/);
});
