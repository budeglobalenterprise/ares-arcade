// Hand-gesture rules for the 3D sim page: a line-for-line port of 14_hand_gesture_rover/gestures.py.
// Pure functions, no DOM and no MediaPipe, so Node can test them against the same cases as Python
// (14_hand_gesture_rover/tests/gesture_cases.json, checked by tests/hand_gestures.test.mjs).
// If a rule changes, change both files, regenerate the cases (make_cases.py) and run both suites.
//
// Gestures (one hand; anything else means stop):
//   fist / open palm        STOP (at once)
//   point up   (index)      forward
//   peace      (index+mid)  fast forward
//   point down (index)      reverse
//   no hand, two hands, sideways finger, hand at the frame edge, any other shape: STOP

export const PALM = [0, 5, 9, 13, 17];
export const FINGERS = [
  [5, 6, 8],
  [9, 10, 12],
  [13, 14, 16],
  [17, 18, 20],
];
export const CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

export const MAX_SPEED = 0.5;
export const EXTEND_ON = 1.18;
export const EXTEND_OFF = 1.02;
export const EXTEND_MARGIN = 1.1;
export const UP_MAX_DEG = 60;
export const DOWN_MIN_DEG = 125;
export const TOWARD_CAMERA_RATIO = 0.35;
export const EDGE_MARGIN = 0.04;

export const MOTION = new Set(["point", "peace", "back"]);
export const INSTANT_STOP = new Set(["fist", "open"]);
export const AMBIGUOUS_STOP = new Set(["none", "unknown"]);

const PATTERNS = new Map([
  ["0000", "fist"],
  ["1000", "point"],
  ["1100", "peace"],
  ["1111", "open"],
]);

// Landmarks may be {x, y, z} objects (MediaPipe) or [x, y, z] arrays (the test cases).
const P = (p) => (Array.isArray(p) ? [p[0], p[1], p[2] || 0] : [p.x, p.y, p.z || 0]);
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function toPixels(lms, w, h) {
  return lms.map((p) => {
    const [x, y, z] = P(p);
    return [x * w, y * h, z * w];
  });
}

export function fingerRatios(pts) {
  const wrist = pts[0];
  return FINGERS.map(([, pip, tip]) => dist(pts[tip], wrist) / Math.max(1e-6, dist(pts[pip], wrist)));
}

export function extendedFingers(pts, prev = null) {
  return fingerRatios(pts).map((r, i) => {
    if (!prev) return r > EXTEND_MARGIN;
    if (r >= EXTEND_ON) return true;
    if (r <= EXTEND_OFF) return false;
    return prev[i];
  });
}

export function pointDirection(pts) {
  const mcp = pts[5],
    tip = pts[8];
  const dx = tip[0] - mcp[0],
    dy = tip[1] - mcp[1];
  const palmLen = Math.max(1e-6, Math.hypot(pts[9][0] - pts[0][0], pts[9][1] - pts[0][1]));
  if (Math.hypot(dx, dy) < TOWARD_CAMERA_RATIO * palmLen) return "camera";
  const deg = (Math.atan2(Math.abs(dx), -dy) * 180) / Math.PI; // 0 = straight up
  if (deg <= UP_MAX_DEG) return "up";
  if (deg >= DOWN_MIN_DEG) return "down";
  return "side";
}

export function gestureFrom(flags, pts) {
  const g = PATTERNS.get(flags.map((f) => (f ? "1" : "0")).join("")) || "unknown";
  if (g === "point" || g === "peace") {
    const d = pointDirection(pts);
    if (d === "side") return "unknown";
    if (d === "down") return g === "point" ? "back" : "unknown";
  }
  return g;
}

export function classify(pts) {
  return gestureFrom(extendedFingers(pts), pts);
}

export class HandClassifier {
  constructor() {
    this.prev = null;
  }
  reset() {
    this.prev = null;
  }
  classify(pts) {
    const flags = extendedFingers(pts, this.prev);
    this.prev = flags;
    return gestureFrom(flags, pts);
  }
}

export function palmCenter(lms) {
  let x = 0,
    y = 0;
  for (const i of PALM) {
    const p = P(lms[i]);
    x += p[0];
    y += p[1];
  }
  return [x / PALM.length, y / PALM.length];
}

export function nearEdge(x, y, margin = EDGE_MARGIN) {
  return !(x >= margin && x <= 1 - margin && y >= margin && y <= 1 - margin);
}

export function steerFromX(x, deadzone = 0.08, span = 0.35) {
  const off = Math.min(1, Math.max(0, x)) - 0.5;
  if (Math.abs(off) <= deadzone) return 0;
  const scaled = (Math.abs(off) - deadzone) / Math.max(1e-6, span - deadzone);
  return Math.sign(off) * Math.min(1, scaled);
}

export class Smoother {
  constructor(tauS = 0.12) {
    this.tauS = Math.max(0, tauS);
    this.value = null;
    this.t = 0;
  }
  reset() {
    this.value = null;
  }
  update(x, nowS) {
    if (this.value === null || this.tauS === 0) this.value = x;
    else {
      const dt = Math.max(0, nowS - this.t);
      this.value += (x - this.value) * (1 - Math.exp(-dt / this.tauS));
    }
    this.t = nowS;
    return this.value;
  }
}

const round3 = (v) => Math.round(v * 1000) / 1000;

export function wheels(gesture, steer = 0, { cruise = 0.25, fast = 0.4, reverse = 0.2, turnGain = 0.8 } = {}) {
  let v;
  if (gesture === "point") v = cruise;
  else if (gesture === "peace") v = fast;
  else if (gesture === "back") v = -reverse;
  else return [0, 0];
  let d = Math.max(-1, Math.min(1, steer)) * Math.abs(v) * turnGain;
  if (v < 0) d = -d; // car-like reverse
  const left = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v + d));
  const right = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, v - d));
  return [round3(left) + 0, round3(right) + 0];
}

export class Stabilizer {
  constructor(holdS = 0.25, dropS = 0.3) {
    this.holdS = holdS;
    this.dropS = dropS;
    this.now = 0;
    this.reset();
  }
  reset() {
    this.stable = "none";
    this.candidate = "none";
    this.since = 0;
  }
  get pending() {
    return this.candidate !== this.stable && MOTION.has(this.candidate) ? this.candidate : "none";
  }
  get progress() {
    if (this.pending === "none") return 0;
    return Math.max(0, Math.min(1, (this.now - this.since) / Math.max(1e-6, this.holdS)));
  }
  update(gesture, nowS) {
    this.now = nowS;
    if (gesture === this.stable) {
      this.candidate = gesture;
      this.since = nowS;
      return this.stable;
    }
    if (gesture !== this.candidate) {
      this.candidate = gesture;
      this.since = nowS;
    }
    if (INSTANT_STOP.has(gesture)) {
      this.stable = gesture;
      this.candidate = gesture;
      this.since = nowS;
      return this.stable;
    }
    const need = AMBIGUOUS_STOP.has(gesture) ? this.dropS : this.holdS;
    if (nowS - this.since >= need) {
      this.stable = gesture;
      this.candidate = gesture;
      this.since = nowS;
    }
    return this.stable;
  }
}
