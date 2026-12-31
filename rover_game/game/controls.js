// Rover Arcade controls: what a hand gesture does in the game. A line-for-line port of
// 14_hand_gesture_rover/game_controls.py; both are pinned by
// 14_hand_gesture_rover/tests/game_control_cases.json (tests/game_controls.test.mjs here).
// If a rule changes, change both files, regenerate the cases (make_game_cases.py) and run both suites.
//
//   gesture      manual mode                        auto mode
//   open palm    FIRE, the rover keeps its gear     FIRE
//   fist         STOP (the only stop gesture)       stop and switch to manual
//   point up     cruise forward                     aim the turret (palm left/right)
//   peace        cruise fast                        special weapon, when charged
//   point down   reverse                            nothing
//   unclear      keep the last gear up to 1 s       keep driving, hold fire
//   no hand      stop                               keep driving, hold fire
// Open palm held SPECIAL_HOLD_S with a full charge fires the special weapon in either mode.
// Safety stops (stale data, people, battery, e-stop, hidden tab) live outside this module and pause the game.

export const GEAR_THROTTLE = { point: 0.6, peace: 1.0, back: -0.6 };
export const UNCLEAR_KEEP_S = 1.0;
export const SPECIAL_HOLD_S = 0.8;

const r6 = (v) => Math.round(v * 1e6) / 1e6 + 0;

export class GameControls {
  constructor(mode = "manual") {
    this.mode = mode;
    this.reset();
  }
  reset() {
    this.gear = "stop";
    this.lastClear = -1e9;
    this.openSince = null;
    this.specialDone = false;
    this.prev = "none";
  }
  setMode(mode) {
    if (mode !== this.mode) {
      this.mode = mode;
      this.gear = "stop";
      this.openSince = null;
      this.specialDone = false;
    }
  }
  // gesture: the stabilised gesture (hand_gestures.js Stabilizer), steer: palm -1..1 (+ = right)
  update(gesture, steer, now, charged = false) {
    const g = String(gesture);
    steer = Math.max(-1, Math.min(1, Number(steer) || 0));
    const hand = g !== "none";
    let fire = false,
      special = false,
      toManual = false;
    if (g === "open") {
      if (this.openSince === null) {
        this.openSince = now;
        this.specialDone = false;
      }
      fire = true;
      if (charged && !this.specialDone && now - this.openSince >= SPECIAL_HOLD_S) {
        special = true;
        this.specialDone = true;
      }
    } else {
      this.openSince = null;
      this.specialDone = false;
    }
    if (this.mode === "auto") {
      if (g === "fist") {
        toManual = true;
        this.mode = "manual";
        this.gear = "stop";
      } else if (g === "peace" && this.prev !== "peace" && charged) {
        special = true;
      }
      const aim = hand && g !== "fist" ? steer : 0;
      this.prev = g;
      return out("auto", 0, 0, aim, fire, special, toManual, hand);
    }
    if (g in GEAR_THROTTLE) {
      this.gear = g;
      this.lastClear = now;
    } else if (g === "open") {
      this.lastClear = now;
    } else if (g === "fist" || g === "none") {
      this.gear = "stop";
    } else if (now - this.lastClear > UNCLEAR_KEEP_S) {
      this.gear = "stop";
    }
    this.prev = g;
    const throttle = GEAR_THROTTLE[this.gear] || 0;
    return out(this.gear, throttle, this.gear !== "stop" ? steer : 0, 0, fire, special, false, hand);
  }
}

function out(gear, throttle, steer, aim, fire, special, toManual, hand) {
  return { gear, throttle: r6(throttle), steer: r6(steer), aim: r6(aim), fire, special, to_manual: toManual, hand };
}
