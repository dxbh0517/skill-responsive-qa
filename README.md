# responsive-qa

[![skills.sh](https://skills.sh/b/dxbh0517/skill-responsive-qa)](https://skills.sh/dxbh0517/skill-responsive-qa)

An agent skill that proves a web UI change works on phone, tablet, and desktop, and in Safari/WebKit, before the agent calls it fixed.

It measures instead of eyeballing: horizontal overflow and its culprits, content cut off by the viewport or by `overflow: hidden`, dialogs taller than the screen, sticky/fixed bars that leave a gap, and tap targets under 44 px. It takes a screenshot at every width, checks the known WebKit breaks (`backdrop-filter`, sticky, `100vh`, masks), and flags new markup that duplicates the project's own components or ignores its tokens.

Part of [dxbh skills](https://skills.dxbh.dev) · hub repo: [dxbh0517/dxbh-skills](https://github.com/dxbh0517/dxbh-skills).

## Install

Pick one.

```sh
# 1. skills CLI
npx skills add dxbh0517/skill-responsive-qa

# 2. hub installer
git clone https://github.com/dxbh0517/dxbh-skills && ./dxbh-skills/install.sh responsive-qa

# 3. manual clone + symlink (pick the folder your agent reads)
git clone https://github.com/dxbh0517/skill-responsive-qa
ln -s "$PWD/skill-responsive-qa/skills/responsive-qa" ~/.claude/skills/responsive-qa
#   or ~/.agents/skills/responsive-qa, ~/.cursor/skills/responsive-qa, ~/.codex/skills/responsive-qa
```

## Triggers

Loads after a web UI change, or when you say things like:

- "it's overflowing on my phone", "the modal is cut off", "not fully visible"
- "the header doesn't extend to the top", "the footer is covering the list"
- "check it on mobile / tablet", "broken on mobile"
- "still showing on Safari"

Not for redesigns (see `design-pass`), end-to-end feature checks (see `feature-audit`), Lighthouse/performance work, or native app screens.

## How it runs

| Harness | Browser |
| --- | --- |
| T3 Code | `preview_*` tools; evaluates `scripts/layout-check.js` in the page |
| Claude Code, Codex, Cursor, other | `scripts/run.mjs` drives Playwright |

```sh
node skills/responsive-qa/scripts/run.mjs http://localhost:3000/ http://localhost:3000/cart --webkit
```

Each URL opens at 390×844, 768×1024, and 1440×900 (add `--mobile-bug` for 360 px) in Chromium, and also in WebKit with `--webkit`. The runner saves a full-page screenshot per page × width × engine and writes `report.json` and `report.md` (a page × width × engine → pass/issue table). Exit code: 0 all pass, 1 issues found, 2 setup error.

Output goes to `${TMPDIR:-/tmp}/responsive-qa/<repo>-<YYYYmmdd-HHMM>/`, or to `--out <dir>`. Nothing is written into your repo unless you ask.

## Requirements

- Node 20+.
- [Playwright](https://playwright.dev) for `run.mjs` and WebKit screenshots: `npm i -D playwright && npx playwright install chromium webkit`. The runner looks for it in the current project first, and prints install steps if it can't find it. Without Playwright the agent can still evaluate `layout-check.js` in any browser it controls.
- Optional: `design-pass` and `feature-audit` hand off to this skill if they're installed. It works without them.

## Privacy

The skill loads only the URLs you give it, in a local headless browser. Screenshots of those pages land in your temp folder or scratchpad, so delete them if the pages show private data. Nothing is uploaded.

## Development

```sh
python3 tools/check_skill.py   # repo layout validator
node --test tests/*.test.mjs             # unit tests; the e2e test skips unless playwright is installed
```

## License

MIT
