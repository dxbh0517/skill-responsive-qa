# Changelog

All notable changes to this skill are documented here. Format: [Keep a Changelog](https://keepachangelog.com/en/1.1.0/); versions follow [SemVer](https://semver.org/).

## [1.0.0] - 2026-11-28

### Added
- `scripts/run.mjs`: Playwright runner that opens each URL at 390×844, 768×1024, 1440×900 (+360 with `--mobile-bug`) in Chromium and optionally WebKit (`--webkit`), injects `layout-check.js`, saves full-page screenshots, and writes `report.json` + `report.md`. Replaces the manual paste-into-evaluate step outside T3 Code.
- Harness notes: T3 Code `preview_*` tools, Playwright everywhere else.
- Node tests for the layout rules and the runner; optional e2e CI job on static fixtures.
- `skill.json`, trigger evals, CI, README.

### Changed
- Moved the skill to `skills/responsive-qa/`.
- Screenshots and reports go to the scratchpad or `${TMPDIR:-/tmp}/responsive-qa/<repo>-<stamp>/`, not `/tmp` directly.
- `layout-check.js` keeps working as one browser expression but exposes its pure rules when evaluated outside a browser.

### Fixed
- `clipped`: judged per axis. An element with `overflow-x: hidden` whose content scrolls vertically is no longer reported as clipped.
- `clipped`: an image or video that has not loaded (0×0 natural size) no longer counts as a hard crop.
- `smallTargets`: a target under 44 px in *either* dimension is flagged (a 200×20 button was missed); inline text links are exempt.
- `stickyGaps`: an unscrolled sticky header that sits below other content is no longer a false gap; sticky bars are judged after scrolling. Fixed bars pinned to `bottom: 0` are now checked too.
- `tallDialogs`: a dialog inside a scrolling overlay counts as scrollable.
- `overflowX.culprits` prefers elements outside horizontal scrollers (carousels are no longer listed as the cause).
