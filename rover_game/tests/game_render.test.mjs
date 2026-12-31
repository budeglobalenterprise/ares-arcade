// Smoke test for the arcade's 3D view (../game/render.js): builds every template's level and plays a
// few seconds of each through the view with a stub renderer. Needs the three package
// (npm i --no-save three@0.160.0 in 21_ghost_companion/rover_game); skipped when it isn't installed.
//
//   node --test 21_ghost_companion/rover_game/tests/game_render.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { levelSpec, dailySpec } from "../game/levels.js";
import { createGame, step, botInput } from "../game/engine.js";
import { createView } from "../game/render.js";

let THREE = null;
try {
  THREE = await import("three");
} catch {
  THREE = null;
}

test("the view draws every template and world without errors", { skip: !THREE && "three is not installed" }, () => {
  const renderer = { render() {}, setSize() {}, setPixelRatio() {}, shadowMap: {} };
  const view = createView(THREE, null, { renderer });
  view.resize(800, 450);
  // one level of each template, plus every world's look
  const ns = [1, 2, 3, 4, 10, 12, 26, 33, 41, 52, 61, 71, 81, 91, 95, 100];
  for (const spec of ns.map(levelSpec).concat([dailySpec("2026-12-12")])) {
    view.load(spec);
    const s = createGame(spec, { mode: "auto" });
    for (let i = 0; i < 240 && s.status === "playing"; i++) {
      const ev = step(s, 1 / 30, botInput(s));
      view.sync(s, ev, 1 / 30);
      view.render();
    }
    const [x, y, inFront] = view.project(s.player.x, s.player.y, 1, 800, 450);
    assert.ok(Number.isFinite(x) && Number.isFinite(y) && inFront, `${spec.n} projects the player on screen`);
  }
});
