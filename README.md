# Ares Arcade

A 100-level browser 3D tank game featuring arena battles, races, puzzles, bosses, upgrades, daily challenges, and time attack. Runs entirely as static files with progress saved in your browser.

Play the hosted version at **[games.budeglobal.in](https://games.budeglobal.in/)**.

![Ares Arcade Level 1 gameplay](docs/screenshot.png)

*Captured from `python -m http.server` in headless Chrome.*

## Quick start

Requires **Python 3.10+** (standard library only) and a modern browser with WebGL (Chrome, Edge, or Firefox).

```sh
python -m http.server
```

Open `http://localhost:8000/`. The root `index.html` redirects straight to `rover_game/game/arcade.html`.

> **Windows note:** On some Windows systems, the registry maps `.js` files to `text/plain`, causing browsers to reject ES modules served by `python -m http.server`. If the page stays blank and DevTools reports a MIME-type error, fix the `.js` MIME type or serve with a server that sends `text/javascript`.

## Controls

| Action | Controls |
| --- | --- |
| Drive | `W A S D` or arrow keys |
| Aim / shoot | Mouse aims, `Space` or left click shoots |
| Dash | `C` |
| Auto mode | `M` toggles Auto (tank drives itself while you aim and fire) |
| Gamepad | Supported via `rover_game/game/gamepad.js` |
| Hand gestures (optional) | Enable inside the game menu; loads MediaPipe from CDN when activated (camera stays in the browser) |
| Pause | `Esc` / switching browser tabs |

All saves, upgrades, high scores, and trophies stay in browser `localStorage` in this standalone build (there is no backend server).

## Folder map

```text
index.html              Redirects to rover_game/game/arcade.html
package.json            ES module config + npm test script
brand/
  brand.js              Public name and optional branding hooks
docs/
  screenshot.png        Gameplay screenshot from this repository
rover_game/
  hand_gestures.js      Pure hand-landmark gesture classifier
  game/
    arcade.html         Main game page (adapted for static hosting)
    achievements.js     Trophy definitions and unlock checks
    audio.js            Procedural Web Audio sound effects
    controls.js         Keyboard / pointer / mode input handling
    engine.js           Pure game simulation (levels, bosses, physics)
    gamepad.js          Gamepad polling helper
    gesture_cam.js      Optional lazy MediaPipe webcam controller
    grid.js             RNG, navigation grid, collision and A* helpers
    levels.js           100-level generator, worlds, daily challenge
    look.js             Tank paints, themes, procedural geometry
    render.js           Three.js scene, HUD helpers, effects
    save.js             Browser save schema and migration
    scenery.js          Procedural arena terrain, trees, buildings, water
    three.min.js        Local Three.js r160 script (MIT)
    three.LICENSE.txt   Three.js MIT licence text
  tests/
    game_control_cases.json
    game_controls.test.mjs
    game_page.test.mjs
    game_render.test.mjs
    game_rules.test.mjs
    gesture_cases.json
    hand_gestures.test.mjs
shared/
  gfx.js                Shared graphics helpers (local copy; see note below)
  models.js             Shared procedural 3D model helpers (local copy)
```

> **Note on `shared/`:** This repository carries its own standalone copy of `shared/gfx.js` and `shared/models.js` (also copied into [zeus-dogfight](https://github.com/BUDEGlobalEnterprise/zeus-dogfight)). Edits here do not automatically sync to other repositories.

## Running tests

Requires **Node.js 20+**.

To run all five test suites (including rendering and full page smoke tests):

```sh
npm install --no-save three@0.160.0
npm test
```

Without `three@0.160.0` installed, `game_render.test.mjs` and `game_page.test.mjs` are skipped, while `game_rules.test.mjs`, `game_controls.test.mjs`, and `hand_gestures.test.mjs` still run.

## Known limits

- **Browser-only saves:** All `/api/save` requests from the original rover server are stubbed out with `noServer()` in `arcade.html`; progress is stored in browser `localStorage` only.
- **No rover hardware code:** Everything for the physical rover (serial drivers, voice assistant, RTK, odometry, office mapping, teach-and-repeat, AI training) is excluded.
- **Deprecated `three.min.js` r160 warning:** `three.min.js` logs Three.js's standard deprecation console warning encouraging migration to ES modules.
- **Optional hand gestures need internet:** Enabling camera gestures lazily fetches `@mediapipe/tasks-vision@0.10.21` from `cdn.jsdelivr.net` and model files from Google's CDN. Everything else runs fully offline.
- **Not verified here:** Physical gamepad hardware and live webcam hand-gesture tracking were not tested in this environment.

## Credits & licence

- **Three.js r160** (`rover_game/game/three.min.js`): MIT License — see `rover_game/game/three.LICENSE.txt`.
- **MediaPipe Tasks Vision** (not bundled; lazily loaded from CDN only if hand gestures are enabled): Apache License 2.0.
- Our source code is licensed under the **MIT License** — see [LICENSE](LICENSE). Trademarks and brand names (`Bude Made`, `BUDE Global Enterprise`, `CircuitDigest`) are excluded from the MIT grant.
- Related projects: [games.budeglobal.in](https://games.budeglobal.in/) · [Zeus Dogfight](https://github.com/BUDEGlobalEnterprise/zeus-dogfight) · [Ghost Companion (Debug build)](https://github.com/BUDEGlobalEnterprise/ghost-companion)
