# Contributing to Ares Arcade

Thanks for your interest in contributing to **Ares Arcade**!

## Setup

You only need:
- **Python 3.10+** (standard library only) to serve the static game files.
- **Node.js 20+** to run the tests.
- To run the Three.js-dependent tests (`game_render.test.mjs` and `game_page.test.mjs`), install `three@0.160.0` temporarily without modifying `package.json`:

```sh
npm install --no-save three@0.160.0
```

Start the game locally:

```sh
python -m http.server
```

Then open `http://localhost:8000/`. (On Windows, if the registry maps `.js` to `text/plain` and the browser refuses ES modules, run a small script that sets `.js` to `text/javascript` or check the MIME-type note in `README.md`.)

## Running tests

```sh
npm test
```

Or run individual test files with `node --test`:

```sh
node --test rover_game/tests/game_rules.test.mjs
node --test rover_game/tests/game_controls.test.mjs
node --test rover_game/tests/hand_gestures.test.mjs
node --test rover_game/tests/game_render.test.mjs
node --test rover_game/tests/game_page.test.mjs
```

Without `three@0.160.0` installed, `game_render.test.mjs` and `game_page.test.mjs` report as skipped; the other three suites run with zero dependencies.

## How to propose a change

1. Fork the repository and create a branch from `main`.
2. Keep changes focused and small. Do not commit rover hardware drivers, secrets, or `node_modules/`.
3. Run `npm test` (with `three@0.160.0` installed when changing rendering, `arcade.html`, or levels) and check the game in a browser with DevTools open.
4. Open a pull request describing what changed, why, and how you tested it.

## Good first issues

These come from real gaps in the current codebase:

1. **Migrate `three.min.js` to ES module `three.module.min.js`** — `rover_game/game/three.min.js` is the deprecated r160 global script build (it logs a deprecation warning in the console). Switch `arcade.html`, `render.js`, `look.js`, and `scenery.js` to ES module imports matching `zeus-dogfight`.
2. **Add `noServer()` cleanup and remove dead `/api/save` error paths** — In the static build, `rover_game/game/arcade.html` stubs `fetch("/api/...")` with `noServer()`, leaving server-sync code that always rejects. Refactor `save.js` / `arcade.html` to support a clean browser-only adapter.
3. **Add unit tests for `rover_game/game/save.js` and `achievements.js`** — Level rules, controls, gestures, rendering, and the page smoke test exist, but save migration/validation and achievement unlocking have no direct unit tests yet.
4. **Add a root `play.py` or MIME-type note helper for Windows** — Plain `python -m http.server` can fail on Windows machines where `.js` is registered as `text/plain`. An optional helper script (or troubleshooting link) would make first-time setup smoother.
5. **Update `brand/brand.js` for standalone use** — `brand/brand.js` still carries `roverName` / `planeName` keys from the original multi-game workspace.
