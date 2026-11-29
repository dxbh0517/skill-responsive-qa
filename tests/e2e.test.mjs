// Optional end-to-end run on a static fixture with known problems.
// Skipped unless playwright (and its chromium) is installed; CI's e2e job installs both
// and sets RQA_E2E_REQUIRED=1 so a missing browser fails instead of skipping.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadPlaywright } from "../skills/responsive-qa/scripts/run.mjs";

const SCRIPT = fileURLToPath(new URL("../skills/responsive-qa/scripts/run.mjs", import.meta.url));
const FIXTURE = new URL("./fixtures/overflow.html", import.meta.url).href;
const FIXED = new URL("./fixtures/fixed-hidden.html", import.meta.url).href;
const PRE = new URL("./fixtures/pre.html", import.meta.url).href;
const CLEAN = new URL("./fixtures/clean.html", import.meta.url).href;

test("e2e: fixture with known overflow fails at phone width", async (t) => {
  const required = process.env.RQA_E2E_REQUIRED === "1";
  if (!(await loadPlaywright())) {
    assert.ok(!required, "RQA_E2E_REQUIRED=1 but playwright is not resolvable");
    return t.skip("playwright not installed");
  }
  const out = mkdtempSync(join(tmpdir(), "rqa-e2e-"));
  const r = spawnSync(process.execPath, [SCRIPT, FIXTURE, FIXED, PRE, CLEAN, "--out", out, "--wait", "0"], { encoding: "utf8" });
  if (/could not launch/.test(r.stderr) && !/pass|FAIL/.test(r.stdout)) {
    assert.ok(!required, r.stderr);
    return t.skip("chromium not installed");
  }
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const report = JSON.parse(readFileSync(join(out, "report.json"), "utf8"));
  const row = (url, w) => report.rows.find((x) => x.url === url && x.width === w).result;
  const phone = row(FIXTURE, 390);
  assert.ok(phone.overflowX, "overflowX at 390");
  assert.ok(phone.overflowX.culprits.some((c) => c.includes("div#wide")), JSON.stringify(phone.overflowX));
  assert.ok(phone.clipped.some((c) => c.el.includes("p#cut")), JSON.stringify(phone.clipped));
  assert.ok(phone.tallDialogs.some((d) => d.el.includes("#tall")), JSON.stringify(phone.tallDialogs));
  assert.ok(phone.stickyGaps.some((g) => g.el.includes("#bar") && g.gapTop === 10), JSON.stringify(phone.stickyGaps));
  assert.ok(phone.smallTargets.some((s) => s.el.includes("button#tiny")));
  assert.ok(!phone.clipped.some((c) => c.el.includes("#scroller")), "vertical scroller is not clipped");
  assert.equal(row(FIXTURE, 1440).overflowX, null, "no overflow at desktop");
  for (const w of [390, 768, 1440]) assert.equal(row(CLEAN, w).pass, true, `clean page passes at ${w}`);
  const fixed = row(FIXED, 390);
  assert.ok(fixed.offscreen.some((o) => o.el.includes("div#stray")), JSON.stringify(fixed));
  const pre = row(PRE, 390);
  assert.ok(pre.overflowX, "pre page overflows");
  assert.deepEqual(pre.overflowX.culprits.map((c) => c.split(" ")[0]), ["pre#code"], JSON.stringify(pre.overflowX));
  assert.match(readFileSync(join(out, "report.md"), "utf8"), /\| FAIL \|/);
});
