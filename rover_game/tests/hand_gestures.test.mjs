// The sim page's gesture rules (../hand_gestures.js) must give the same answers as the Python
// module they are ported from. Both suites read 14_hand_gesture_rover/tests/gesture_cases.json.
//
//   node --test 21_ghost_companion/rover_game/tests/hand_gestures.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as HG from "../hand_gestures.js";

const casesPath = fileURLToPath(new URL("./gesture_cases.json", import.meta.url));
const CASES = JSON.parse(readFileSync(casesPath, "utf8"));
const close = (a, b, msg) => assert.ok(Math.abs(a - b) < 1e-5, `${msg}: ${a} vs ${b}`);

test("classify matches Python", () => {
  assert.ok(CASES.classify.length > 50);
  for (const c of CASES.classify) {
    assert.equal(HG.classify(HG.toPixels(c.hand, c.w, c.h)), c.expect, c.name);
  }
});

test("hysteresis sequences match Python", () => {
  for (const c of CASES.sequence) {
    const k = new HG.HandClassifier();
    assert.deepEqual(c.frames.map((f) => k.classify(HG.toPixels(f, c.w, c.h))), c.expect, c.name);
  }
});

test("steering, wheels, stabiliser and smoother match Python", () => {
  for (const c of CASES.steer) close(HG.steerFromX(c.x), c.expect, `steer ${c.x}`);
  for (const c of CASES.wheels) assert.deepEqual(HG.wheels(c.gesture, c.steer), c.expect, `${c.gesture} ${c.steer}`);
  const s = new HG.Stabilizer(0.25, 0.3);
  for (const c of CASES.stabilizer) {
    assert.equal(s.update(c.in, c.t), c.expect, `stab ${c.in}@${c.t}`);
    assert.equal(s.pending, c.pending);
    close(s.progress, c.progress, `progress ${c.t}`);
  }
  const sm = new HG.Smoother(0.12);
  for (const c of CASES.smoother) close(sm.update(c.x, c.t), c.expect, `smooth ${c.t}`);
});

test("MediaPipe-style {x,y,z} landmarks work too", () => {
  const c = CASES.classify.find((k) => k.expect === "back");
  const objs = c.hand.map(([x, y, z]) => ({ x, y, z }));
  assert.equal(HG.classify(HG.toPixels(objs, c.w, c.h)), "back");
  const [px] = HG.palmCenter(objs);
  assert.ok(px > 0 && px < 1);
});
