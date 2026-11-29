import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const src = readFileSync(new URL("../skills/responsive-qa/scripts/layout-check.js", import.meta.url), "utf8");
// Same file the browser evaluates; with no `document` it returns the rules.
const R = vm.runInNewContext(src, {});

const rect = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height });
const style = (o = {}) => ({ display: "block", visibility: "visible", opacity: "1", overflowX: "visible", overflowY: "visible",
  textOverflow: "clip", webkitLineClamp: "none", position: "static", top: "auto", bottom: "auto", ...o });

test("file is a single expression that returns rules outside a browser", () => {
  assert.equal(typeof R.isClipped, "function");
  assert.equal(typeof R.stickyGap, "function");
});

test("isVisible", () => {
  assert.ok(R.isVisible(style(), rect(0, 0, 10, 10)));
  assert.ok(!R.isVisible(style({ display: "none" }), rect(0, 0, 10, 10)));
  assert.ok(!R.isVisible(style({ visibility: "hidden" }), rect(0, 0, 10, 10)));
  assert.ok(!R.isVisible(style({ opacity: "0" }), rect(0, 0, 10, 10)));
  assert.ok(!R.isVisible(style(), rect(0, 0, 0, 10)));
});

test("overflow and offscreen", () => {
  assert.ok(R.pageOverflows(600, 390));
  assert.ok(!R.pageOverflows(391, 390)); // 1px rounding tolerance
  assert.ok(R.pastEdge(rect(0, 0, 600, 10), 390));
  assert.ok(R.pastEdge(rect(-20, 0, 100, 10), 390));
  assert.ok(!R.pastEdge(rect(0, 0, 390, 10), 390));
  for (const v of ["auto", "scroll", "hidden", "clip"]) assert.ok(R.containsX(v), v);
  assert.ok(!R.containsX("visible"));
});

test("deepest keeps only innermost culprits", () => {
  const tree = { outer: ["inner", "leaf"], inner: ["leaf"], leaf: [], other: [] };
  const contains = (a, b) => tree[a].includes(b);
  assert.deepEqual([...R.deepest(["outer", "inner", "leaf", "other"], contains)], ["leaf", "other"]);
});

test("isClipped: truncated text without ellipsis", () => {
  const box = { leafText: true, scrollWidth: 300, clientWidth: 100, scrollHeight: 20, clientHeight: 20 };
  assert.ok(R.isClipped(style({ overflowX: "hidden", overflowY: "hidden" }), box));
  assert.ok(!R.isClipped(style({ overflowX: "hidden", overflowY: "hidden", textOverflow: "ellipsis" }), box));
  assert.ok(!R.isClipped(style({ overflowX: "hidden", overflowY: "hidden", webkitLineClamp: "2" }), box));
  assert.ok(!R.isClipped(style(), box), "overflow visible never clips");
  assert.ok(!R.isClipped(style({ overflowX: "hidden", overflowY: "hidden" }), { ...box, leafText: false }));
});

test("isClipped: per axis (regression: overflow-x hidden + vertical scroll is not clipping)", () => {
  // overflow-x: hidden makes overflow-y compute to auto; tall content scrolls, it is not cut.
  const box = { leafText: true, scrollWidth: 100, clientWidth: 100, scrollHeight: 500, clientHeight: 100 };
  assert.ok(!R.isClipped(style({ overflowX: "hidden", overflowY: "auto" }), box));
  assert.ok(R.isClipped(style({ overflowX: "auto", overflowY: "hidden" }), box));
});

test("isClipped: cover image cropped hard", () => {
  const base = { leafText: false, scrollWidth: 0, clientWidth: 300, scrollHeight: 0, clientHeight: 100 };
  const st = style({ overflowX: "hidden", overflowY: "hidden" });
  const img = { objectFit: "cover", naturalWidth: 100, naturalHeight: 100 };
  assert.ok(R.isClipped(st, { ...base, img }));
  assert.ok(!R.isClipped(st, { ...base, img, cropOk: true }));
  assert.ok(!R.isClipped(st, { ...base, img: { ...img, objectFit: "contain" } }));
  assert.ok(!R.isClipped(st, { ...base, img: { ...img, naturalWidth: 300 } }), "same aspect is fine");
  // regression: an image that has not loaded (0x0) must not divide by zero into a false positive
  assert.ok(!R.isClipped(st, { ...base, img: { ...img, naturalWidth: 0, naturalHeight: 0 } }));
  assert.ok(!R.isClipped(st, { ...base, img: { ...img, naturalHeight: 0 } }));
});

test("tall dialogs", () => {
  assert.ok(R.isTallDialog(rect(0, 0, 390, 1200), 390, 844, false));
  assert.ok(!R.isTallDialog(rect(0, 0, 390, 1200), 390, 844, true));
  assert.ok(!R.isTallDialog(rect(0, 100, 390, 500), 390, 844, false));
  assert.ok(R.isTallDialog(rect(0, -50, 390, 500), 390, 844, false));
  assert.ok(R.isTallDialog(rect(0, 0, 500, 500), 390, 844, false));
  assert.ok(R.scrollsY("auto", 900, 400));
  assert.ok(!R.scrollsY("auto", 400, 400));
  assert.ok(!R.scrollsY("hidden", 900, 400));
});

test("small targets (regression: a wide but 20px-tall button is too small)", () => {
  assert.ok(R.isSmallTarget(rect(0, 0, 30, 30), style(), "button"));
  assert.ok(R.isSmallTarget(rect(0, 0, 200, 20), style({ display: "inline-block" }), "button"));
  assert.ok(!R.isSmallTarget(rect(0, 0, 44, 44), style(), "button"));
  assert.ok(!R.isSmallTarget(rect(0, 0, 80, 18), style({ display: "inline" }), "a"), "inline text link exempt");
  assert.ok(R.isSmallTarget(rect(0, 0, 80, 18), style({ display: "block" }), "a"));
});

test("sticky/fixed gaps", () => {
  const vw = 390, vh = 844;
  assert.equal(R.stickyGap(style(), rect(0, 10, 390, 50), vw, vh, 0), null, "static ignored");
  assert.deepEqual({ ...R.stickyGap(style({ position: "fixed", top: "0px" }), rect(0, 12, 390, 50), vw, vh, 0) },
    { gapTop: 12, gapBottom: 0, gapSides: 0 });
  assert.equal(R.stickyGap(style({ position: "fixed", top: "0px" }), rect(0, 0, 390, 50), vw, vh, 0), null);
  assert.equal(R.stickyGap(style({ position: "fixed", top: "12px" }), rect(0, 12, 390, 50), vw, vh, 0), null, "intended offset");
  // regression: an unscrolled sticky header sitting below a banner is not a gap
  assert.equal(R.stickyGap(style({ position: "sticky", top: "0px" }), rect(0, 150, 390, 50), vw, vh, 0), null);
  assert.equal(R.stickyGap(style({ position: "sticky", top: "0px" }), rect(0, 8, 390, 50), vw, vh, 844).gapTop, 8);
  // bottom bars
  assert.equal(R.stickyGap(style({ position: "fixed", bottom: "0px" }), rect(0, 780, 390, 50), vw, vh, 0).gapBottom, 14);
  // side gaps on near-full-width bars only
  assert.equal(R.stickyGap(style({ position: "fixed", top: "0px" }), rect(0, 0, 360, 50), vw, vh, 0).gapSides, 30);
  assert.equal(R.stickyGap(style({ position: "fixed", bottom: "16px" }), rect(300, 700, 56, 56), vw, vh, 0), null, "FAB");
});

test("passes ignores advisory small targets", () => {
  const clean = { overflowX: null, offscreen: [], clipped: [], tallDialogs: [], stickyGaps: [], smallTargets: [{}] };
  assert.ok(R.passes(clean));
  assert.ok(!R.passes({ ...clean, clipped: [{}] }));
  assert.ok(!R.passes({ ...clean, overflowX: { docWidth: 600 } }));
});

test("isContained: fixed elements escape ancestor overflow", () => {
  assert.ok(R.isContained("static", ["visible", "hidden"]));
  assert.ok(R.isContained("absolute", ["auto"]));
  assert.ok(!R.isContained("fixed", ["hidden"]));
  assert.ok(!R.isContained("static", ["visible"]));
});

test("contentOverflows: spilling content in a non-scrolling block", () => {
  assert.ok(R.contentOverflows(style(), 900, 390));
  assert.ok(!R.contentOverflows(style(), 391, 390));
  assert.ok(!R.contentOverflows(style({ overflowX: "auto" }), 900, 390));
  assert.ok(!R.contentOverflows(style({ overflowX: "hidden" }), 900, 390));
  assert.ok(!R.contentOverflows(style({ display: "inline" }), 900, 390));
});
