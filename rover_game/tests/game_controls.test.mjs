// The arcade's gesture rules (../game/controls.js) must give the same answers as
// 14_hand_gesture_rover/game_controls.py. Both suites read tests/game_control_cases.json there.
//
//   node --test 21_ghost_companion/rover_game/tests/game_controls.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { GameControls } from "../game/controls.js";

const casesPath = fileURLToPath(new URL("./game_control_cases.json", import.meta.url));
const CASES = JSON.parse(readFileSync(casesPath, "utf8"));

test("game controls match Python", () => {
  assert.ok(CASES.sequences.length >= 10);
  for (const c of CASES.sequences) {
    const k = new GameControls(c.mode);
    c.frames.forEach(([g, steer, t, charged], i) => {
      const got = { ...k.update(g, steer, t, charged), mode: k.mode };
      assert.deepEqual(got, c.expect[i], `${c.name} @ ${t}`);
    });
  }
});
