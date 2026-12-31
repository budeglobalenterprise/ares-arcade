// Rover Arcade engine: one level's game state and its step function. Pure data and maths, no three.js and
// no DOM, so it runs the same in the page, in Node tests (a bot clears levels headless) and for the
// real-rover arcade. The whole state is plain JSON (runtime caches are kept off it), so a saved
// checkpoint resumes exactly.
//
// Frame: x right, y forward on the map, yaw 0 = facing +y, positive yaw = turn left (see grid.js).

import { Rng, NavGrid, lineOfSight, circleHitsRect, pushOut, clamp, wrapAngle, heading, yawTo, TANK_R } from "./grid.js";

export const STATE_VERSION = 1;
export const DT = 1 / 60;

export const KINDS = {
  tank: { hp: 1, speed: 4.4, r: 1.25, range: 26, fire: true, score: 100, keep: 12 },
  chaser: { hp: 1, speed: 6.2, r: 1.0, range: 0, fire: false, score: 80, keep: 0 },
  turret: { hp: 2, speed: 0, r: 1.3, range: 30, fire: true, score: 120, keep: 0 },
  heavy: { hp: 3, speed: 3.0, r: 1.6, range: 24, fire: true, score: 200, keep: 10 },
  mortar: { hp: 2, speed: 2.8, r: 1.3, range: 40, fire: true, score: 180, keep: 0 }, // lobs over walls: see STRIKE
  boss: { hp: 30, speed: 2.4, r: 3.0, range: 36, fire: true, score: 2000, keep: 15 },
};

export const POWERUPS = ["rapid", "spread", "shield", "repair", "emp", "magnet", "nitro"];
export const POWERUP_INFO = {
  rapid: { name: "Rapid fire", secs: 8 },
  spread: { name: "Spread shot", secs: 8 },
  shield: { name: "Shield", secs: 6 },
  repair: { name: "Repair", secs: 0 },
  emp: { name: "EMP", secs: 5 },
  magnet: { name: "Magnet", secs: 10 },
  nitro: { name: "Nitro", secs: 6 },
};

export const UPGRADES = {
  armor: { name: "Armour", desc: "+1 HP", max: 5, cost: [60, 120, 220, 360, 550] },
  fire: { name: "Fire rate", desc: "8 % faster reload", max: 5, cost: [50, 110, 200, 330, 500] },
  turret: { name: "Turret speed", desc: "15 % faster turret", max: 4, cost: [40, 90, 170, 280] },
  shield: { name: "Shield time", desc: "20 % longer shields", max: 4, cost: [50, 100, 180, 300] },
  special: { name: "Special charge", desc: "25 % faster charge", max: 4, cost: [70, 140, 240, 380] },
};

const PLAYER_SPEED = 9;
const SHELL_SPEED = 40;
const ENEMY_SHELL_SPEED = 18;
const BOSS_SHELL_SPEED = 14; // slow and big: you see them coming
const BASE_FIRE_CD = 0.42;
const TURRET_RATE = 4.0;
const ASSIST_RANGE = 34;
const WARN_S = 0.45; // an enemy that sees you always charges its shot this long first (its muzzle glows)
export const DASH = { secs: 0.24, speed: 27, cooldown: 3 }; // a dash can't be hurt while it lasts
export const BARREL = { r: 0.8, blast: 5.5, fuse: 0.13 }; // red barrels: shove them, shoot them, chain them

// A mortar round marks its landing circle this long before it comes down. Keep moving and it misses.
export const STRIKE = { r: 2.7, fuse: 1.25 };

// Every world's boss fights its own way. Between its normal shots it uses these moves in turn:
//   charge: lines up (the lane shows), then rams; if it hits a wall it is stunned and open on every side
//   ring: shells in all directions   mortar: marked circles around you
//   barrels: leaves red barrels, which hurt it too   summon: two chasers
export const BOSSES = [
  { name: "The Ram", moves: ["charge"], tip: "Dodge its charge: a wall stuns it" },
  { name: "Stockpiler", moves: ["barrels", "charge"], tip: "Its own red barrels hurt it" },
  { name: "Carousel", moves: ["ring"], tip: "Slip between the shells, or dash through" },
  { name: "Dune Gun", moves: ["mortar"], tip: "Keep moving: leave the red circles" },
  { name: "Snowplough", moves: ["charge", "ring"], tip: "Turn early on the ice. A wall stuns it" },
  { name: "Blackout", moves: ["summon", "mortar"], tip: "Clear its chasers, leave the red circles" },
  { name: "The Foreman", moves: ["barrels", "mortar", "charge"], tip: "Shoot the barrels it leaves behind" },
  { name: "Thunderhead", moves: ["ring", "mortar"], tip: "The wind pushes you, not its shells" },
  { name: "Caldera", moves: ["mortar", "charge", "barrels"], tip: "The floor shrinks: don't get cornered" },
  { name: "The Core", moves: ["charge", "ring", "mortar", "summon"], tip: "It knows every trick" },
];
export const bossOf = (spec) => BOSSES[((spec.boss ? spec.boss.world : 1) - 1) % BOSSES.length];
const MOVE_EVERY = [5, 4, 3]; // seconds between moves, by phase
const CHARGE = { aim: 0.5, lock: 0.45, speed: 24, secs: 1.7, stun: 2.4 };

// ------------------------------------------------------------------ create / save / restore

export function createGame(spec, opts = {}) {
  const up = { armor: 0, fire: 0, turret: 0, shield: 0, special: 0, ...(opts.upgrades || {}) };
  const maxHp = 5 + up.armor;
  const s = {
    v: STATE_VERSION,
    key: specKey(spec),
    t: 0,
    status: "playing", // playing | won | lost
    why: "",
    mode: opts.mode === "auto" ? "auto" : "manual",
    rng: (spec.seed ^ 0x5bd1e995) >>> 0,
    nextId: 1,
    up,
    player: {
      x: spec.start.x,
      y: spec.start.y,
      yaw: spec.start.yaw,
      vx: 0,
      vy: 0,
      speed: 0,
      turret: spec.start.yaw,
      turretManualT: 0,
      hp: maxHp,
      maxHp,
      fireCd: 0,
      inv: 0,
      special: 0,
      dashT: 0,
      dashCd: 0,
      dashDir: 1,
    },
    pw: { rapid: 0, spread: 0, shield: 0, emp: 0, magnet: 0, nitro: 0 },
    enemies: [],
    shells: [],
    strikes: [], // mortar rounds on their way: { id, x, y, r, t }
    pickups: [],
    crystals: spec.crystals.map((c) => ({ x: c.x, y: c.y, taken: false })),
    barrels: placeBarrels(spec), // [{ id, x, y, fuse }], fuse >= 0 = lit
    cp: 0, // next checkpoint
    sw: 0, // switches done
    gatesOpen: [],
    convoy: spec.convoy
      ? { x: spec.convoy.x, y: spec.convoy.y, yaw: 0, hp: spec.convoy.hp, maxHp: spec.convoy.hp, pi: 0, done: false }
      : null,
    wave: -1,
    waveDelay: 1.2,
    spawnT: 2.5,
    bossPhase: 1,
    kills: 0,
    score: 0,
    combo: 0,
    comboT: 0,
    maxCombo: 0,
    hitsTaken: 0,
    specials: 0,
    shots: 0,
    hits: 0,
    pickupsTaken: 0,
    autoT: 0,
    manualT: 0,
    hurtT: 0,
    wind: spec.wind ? spec.wind.angle : 0,
    auto: { path: [], pathT: 0, tx: 0, ty: 0, stuckT: 0, sx: spec.start.x, sy: spec.start.y, revT: 0, orbit: 1 },
  };
  attachRuntime(s, spec);
  if (spec.template === "race" || spec.template === "puzzle") {
    for (const e of spec.turrets) addEnemy(s, e.kind, e.x, e.y);
  }
  if (spec.template === "boss") {
    const b = addEnemy(s, "boss", spec.boss.x, spec.boss.y);
    b.hp = b.maxHp = spec.boss.hp;
    b.speedBase = spec.boss.speed;
    b.yaw = Math.PI; // facing the player
  }
  return s;
}

export function specKey(spec) {
  return spec.daily ? `daily:${spec.daily}` : `level:${spec.n}`;
}

// The checkpoint you can resume after a reload: plain JSON (no runtime caches).
export function snapshot(s) {
  return JSON.parse(JSON.stringify(s));
}

export function restoreGame(saved, spec) {
  if (!saved || saved.v !== STATE_VERSION || saved.key !== specKey(spec)) return null;
  const s = JSON.parse(JSON.stringify(saved));
  // checkpoints from before the dash and the barrels
  s.player = { dashT: 0, dashCd: 0, dashDir: 1, ...s.player };
  if (!Array.isArray(s.barrels)) s.barrels = [];
  if (!Array.isArray(s.strikes)) s.strikes = [];
  attachRuntime(s, spec);
  return s;
}

function attachRuntime(s, spec) {
  // Kept off the JSON: the spec, the nav grid (rebuilt when a gate opens) and distance fields.
  Object.defineProperty(s, "rt", { value: { spec, nav: null, fields: new Map(), fieldT: 0 }, enumerable: false, writable: true });
  rebuildNav(s);
}

// Barrels come from the level's seed with their own random stream, so the levels themselves are unchanged.
// They keep off the start, the objectives and the convoy's road.
function placeBarrels(spec) {
  const r = new Rng((spec.seed ^ 0x2f6e2b1) >>> 0);
  const nav = new NavGrid(spec.half, spec.walls.concat(spec.gates));
  const keep = [[spec.start.x, spec.start.y, 9]];
  for (const o of spec.checkpoints.concat(spec.switches, spec.crystals, spec.goal || [])) keep.push([o.x, o.y, 4.5]);
  if (spec.convoy) for (const [x, y] of spec.convoy.path) keep.push([x, y, 6]);
  const out = [];
  const groups = clamp(Math.round((spec.half * spec.half) / 260), 3, 7);
  for (let k = 0, g = 0; k < 200 && g < groups; k++) {
    const [x, y] = nav.center(r.int(1, nav.n - 2), r.int(1, nav.n - 2));
    const n = r.int(1, 3);
    const spots = [[0, 0], [1.9, 0.3], [0.7, 1.8]].slice(0, n).map(([a, b]) => [x + a, y + b]);
    if (!spots.every(([a, b]) => nav.free(...nav.cellOf(a, b)) && keep.every(([u, v, d]) => Math.hypot(a - u, b - v) > d))) continue;
    if (out.some((b) => Math.hypot(b.x - x, b.y - y) < 9)) continue;
    for (const [a, b] of spots) out.push({ id: -1 - out.length, x: a, y: b, fuse: -1 });
    g++;
  }
  return out;
}

export function walls(s) {
  const spec = s.rt.spec;
  return spec.walls.concat(spec.gates.filter((g) => !s.gatesOpen.includes(g.id)));
}

function rebuildNav(s) {
  s.rt.nav = new NavGrid(s.rt.spec.half, walls(s));
  s.rt.walls = walls(s);
  s.rt.fields.clear();
}

function rng(s) {
  const r = new Rng(s.rng);
  const v = r.next();
  s.rng = r.s;
  return v;
}

function addEnemy(s, kind, x, y) {
  const k = KINDS[kind];
  const tune = s.rt.spec.tune;
  const e = {
    id: s.nextId++,
    kind,
    x,
    y,
    yaw: yawTo(x, y, s.player.x, s.player.y),
    turret: 0,
    hp: k.hp,
    maxHp: k.hp,
    fireCd: 1.2 + rng(s) * tune.enemyFireCd,
    strafe: rng(s) < 0.5 ? -1 : 1,
    strafeT: 0,
    role: "player",
    flash: 0,
    speedBase: k.speed,
    spawnT: 0.6, // grows in; no fire while spawning
  };
  if (s.rt.spec.template === "escort" && kind !== "turret" && kind !== "mortar" && rng(s) < 0.55) e.role = "convoy";
  s.enemies.push(e);
  return e;
}

// ------------------------------------------------------------------ helpers the page also uses

export function objective(s) {
  const spec = s.rt.spec;
  const left = Math.max(0, spec.timeLimit - s.t);
  switch (spec.template) {
    case "arena": {
      const alive = s.enemies.length;
      if (!alive && s.wave + 1 < spec.waves.length) return { text: `Get ready: wave ${s.wave + 2} of ${spec.waves.length}`, done: s.wave + 1, of: spec.waves.length, left };
      return { text: `Wave ${Math.max(1, s.wave + 1)}/${spec.waves.length}: ${alive} enemies left`, done: s.wave + 1, of: spec.waves.length, left };
    }
    case "race":
      return { text: `Checkpoint ${Math.min(s.cp + 1, spec.checkpoints.length)}/${spec.checkpoints.length}`, done: s.cp, of: spec.checkpoints.length, left };
    case "puzzle":
      return s.sw < spec.switches.length
        ? { text: `Hit switch ${s.sw + 1} of ${spec.switches.length}`, done: s.sw, of: spec.switches.length + 1, left }
        : { text: "Gates open: reach the goal", done: s.sw, of: spec.switches.length + 1, left };
    case "collect": {
      const got = s.crystals.filter((c) => c.taken).length;
      return { text: `Crystals ${got}/${s.crystals.length}`, done: got, of: s.crystals.length, left };
    }
    case "survive":
      return { text: `Survive ${Math.ceil(Math.max(0, spec.surviveT - s.t))} s`, done: Math.floor(s.t), of: spec.surviveT, left };
    case "escort":
      return { text: `Convoy ${Math.round((100 * s.convoy.pi) / Math.max(1, spec.convoy.path.length))}% to the exit`, done: s.convoy.pi, of: spec.convoy.path.length, left };
    case "boss": {
      const b = s.enemies.find((e) => e.kind === "boss");
      return { text: !b ? "Boss down!" : stunned(b) ? "Stunned: hit it anywhere!" : `Boss phase ${s.bossPhase}: hit its sides and back`, done: b ? b.maxHp - b.hp : 1, of: b ? b.maxHp : 1, left };
    }
  }
  return { text: "", done: 0, of: 1, left };
}

// The place to go next, for the arrow at the edge of the screen: { x, y, kind } or null.
export function waypoint(s) {
  const spec = s.rt.spec;
  const at = (o, kind) => (o ? { x: o.x, y: o.y, kind } : null);
  if (spec.template === "race") return at(spec.checkpoints[s.cp], "checkpoint");
  if (spec.template === "puzzle") return at(spec.switches[s.sw], "switch") || at(spec.goal, "goal");
  if (spec.template === "escort") return s.convoy.done ? null : at(s.convoy, "convoy");
  if (spec.template === "collect") {
    const d = (c) => Math.hypot(c.x - s.player.x, c.y - s.player.y);
    return at(s.crystals.filter((c) => !c.taken).sort((a, b) => d(a) - d(b))[0], "crystal");
  }
  return null;
}

// Stars: 1 for clearing, 2 with half your HP left, 3 under par time as well (survive: at most one hit).
export function starsFor(s) {
  if (s.status !== "won") return 0;
  const spec = s.rt.spec;
  let stars = 1;
  if (s.player.hp >= s.player.maxHp / 2) {
    stars = 2;
    const third = spec.template === "survive" ? s.hitsTaken <= 1 : s.t <= spec.par;
    if (third) stars = 3;
  }
  return stars;
}

export function comboMult(s) {
  return Math.min(4, 1 + 0.5 * Math.floor(s.combo / 5));
}

export function fireCooldown(s) {
  return BASE_FIRE_CD * (1 - 0.08 * s.up.fire) * (s.pw.rapid > 0 ? 0.4 : 1);
}

export function shrinkHalf(s) {
  const spec = s.rt.spec;
  if (!spec.shrink) return spec.half;
  const f = clamp(s.t / Math.max(30, spec.timeLimit * 0.85), 0, 1);
  return spec.shrink.from + (spec.shrink.to - spec.shrink.from) * f;
}

export function windVector(s) {
  const w = s.rt.spec.wind;
  if (!w) return [0, 0];
  const gust = 0.75 + 0.25 * Math.sin(s.t * 0.7);
  return [Math.cos(s.wind) * w.strength * gust, Math.sin(s.wind) * w.strength * gust];
}

// ------------------------------------------------------------------ the step

// input: { throttle -1..1, steer -1..1 (+ right), fire, special, aim -1..1 (auto turret, + right),
//          turret -1|0|1 (keyboard turret, + right), dash (a short dodge along the hull),
//          aimAt [x, y] (mouse: the turret points there, in either mode) }
export function step(s, dt, input = {}) {
  const events = [];
  if (s.status !== "playing") return events;
  let left = Math.min(dt, 0.25);
  while (left > 1e-9) {
    const h = Math.min(DT, left);
    tick(s, h, input, events);
    left -= h;
    if (s.status !== "playing") break;
    input = { ...input, special: false, dash: false }; // these fire once per call
  }
  return events;
}

function tick(s, dt, input, ev) {
  const spec = s.rt.spec;
  s.t += dt;
  if (s.mode === "auto") s.autoT += dt;
  else s.manualT += dt;
  for (const k in s.pw) if (s.pw[k] > 0) s.pw[k] = Math.max(0, s.pw[k] - dt);
  if (s.comboT > 0) {
    s.comboT -= dt;
    if (s.comboT <= 0 && s.combo) s.combo = 0;
  }
  if (spec.wind) s.wind += spec.wind.turn * dt;

  const drive = s.mode === "auto" ? autopilot(s, dt) : { throttle: clamp(+input.throttle || 0, -1, 1), steer: clamp(+input.steer || 0, -1, 1) };
  if (input.dash) startDash(s, drive, ev);
  movePlayer(s, dt, drive);
  aimTurret(s, dt, input);
  const p = s.player;
  p.fireCd -= dt;
  p.inv = Math.max(0, p.inv - dt);
  if (input.fire && p.fireCd <= 0) firePlayer(s, ev);
  if (input.special && p.special >= 1) fireSpecial(s, ev);

  updateTemplate(s, dt, ev);
  updateEnemies(s, dt, ev);
  updateShells(s, dt, ev);
  updateStrikes(s, dt, ev);
  updateBarrels(s, dt, ev);
  updatePickups(s, dt, ev);
  if (spec.convoy) updateConvoy(s, dt, ev);

  // lava: the safe floor shrinks
  if (spec.shrink) {
    const sh = shrinkHalf(s);
    if (Math.abs(p.x) > sh || Math.abs(p.y) > sh) {
      s.hurtT -= dt;
      if (s.hurtT <= 0) {
        s.hurtT = 1.5;
        damagePlayer(s, ev, "lava");
      }
    } else s.hurtT = 0.4;
  }
  if (s.status === "playing" && spec.template !== "survive" && s.t >= spec.timeLimit) lose(s, ev, "Time up");
}

function startDash(s, d, ev) {
  const p = s.player;
  if (p.dashCd > 0) return;
  p.dashT = DASH.secs;
  p.dashCd = DASH.cooldown;
  p.dashDir = d.throttle < -0.05 ? -1 : 1;
  ev.push({ type: "dash", x: p.x, y: p.y });
}

function movePlayer(s, dt, d) {
  const spec = s.rt.spec;
  const p = s.player;
  let max = PLAYER_SPEED * (s.pw.nitro > 0 ? 1.45 : 1);
  for (const z of spec.zones) if (z.kind === "sand" && Math.abs(p.x - z.x) < z.w / 2 && Math.abs(p.y - z.y) < z.h / 2) max *= 0.55;
  const target = d.throttle * max;
  const acc = 16;
  p.speed += clamp(target - p.speed, -acc * dt, acc * dt);
  // tracked tank: spins in place with no throttle; car-like when reversing
  const dir = d.throttle < -0.05 || p.speed < -0.5 ? -1 : 1;
  p.yaw = wrapAngle(p.yaw - d.steer * 2.3 * dir * dt);
  const [hx, hy] = heading(p.yaw);
  const grip = spec.mods.grip || 12;
  const k = Math.min(1, grip * dt);
  p.vx += (hx * p.speed - p.vx) * k;
  p.vy += (hy * p.speed - p.vy) * k;
  p.dashCd = Math.max(0, p.dashCd - dt);
  if (p.dashT > 0) {
    p.dashT = Math.max(0, p.dashT - dt);
    p.vx = hx * DASH.speed * p.dashDir;
    p.vy = hy * DASH.speed * p.dashDir;
    p.speed = max * p.dashDir;
    if (p.dashT === 0) {
      p.vx = hx * p.speed;
      p.vy = hy * p.speed;
    }
  }
  let px = p.vx,
    py = p.vy;
  for (const z of spec.zones) {
    if (z.kind === "conveyor" && Math.abs(p.x - z.x) < z.w / 2 && Math.abs(p.y - z.y) < z.h / 2) {
      px += z.vx;
      py += z.vy;
    }
  }
  const [wx, wy] = windVector(s);
  px += wx * 0.6;
  py += wy * 0.6;
  const [nx, ny] = collide(s, p.x + px * dt, p.y + py * dt, TANK_R);
  // a wall takes the speed out of the push into it
  if (Math.hypot(nx - p.x, ny - p.y) < Math.hypot(px, py) * dt * 0.3) p.speed *= 0.9;
  p.x = nx;
  p.y = ny;
}

function collide(s, x, y, r) {
  const half = s.rt.spec.half;
  for (const w of s.rt.walls) [x, y] = pushOut(x, y, r, w);
  x = clamp(x, -half + r, half - r);
  y = clamp(y, -half + r, half - r);
  return [x, y];
}

function visibleEnemies(s, fromX, fromY, range) {
  return s.enemies.filter((e) => e.spawnT <= 0 && Math.hypot(e.x - fromX, e.y - fromY) < range && lineOfSight(fromX, fromY, e.x, e.y, s.rt.walls));
}

function nightRange(s, r) {
  return s.rt.spec.mods.night ? r * 0.7 : r;
}

function lead(p, e, speed) {
  const d = Math.hypot(e.x - p.x, e.y - p.y);
  const t = d / speed;
  return [e.x + (e.vx || 0) * t, e.y + (e.vy || 0) * t];
}

function aimTurret(s, dt, input) {
  const p = s.player;
  const rate = TURRET_RATE * (1 + 0.15 * s.up.turret);
  let want;
  const range = nightRange(s, ASSIST_RANGE);
  if (input.aimAt) {
    // mouse: straight at the pointer, or at the enemy the pointer is on (leading it)
    const [ax, ay] = input.aimAt;
    want = Math.hypot(ax - p.x, ay - p.y) > 0.5 ? yawTo(p.x, p.y, ax, ay) : p.turret;
    for (const e of visibleEnemies(s, p.x, p.y, 60)) {
      if (Math.hypot(e.x - ax, e.y - ay) < KINDS[e.kind].r + 0.9) want = yawTo(p.x, p.y, ...lead(p, e, SHELL_SPEED));
    }
    const d = wrapAngle(want - p.turret);
    p.turret = wrapAngle(p.turret + clamp(d, -rate * 1.8 * dt, rate * 1.8 * dt)); // a mouse is quicker than a stick
    return;
  }
  if (s.mode === "auto") {
    // the hand aims: palm left/right of centre = turret left/right of the hull; locks onto a nearby target
    const aimYaw = p.yaw - clamp(+input.aim || 0, -1, 1) * 1.75;
    want = aimYaw;
    let best = null,
      bd = 0.32;
    for (const e of visibleEnemies(s, p.x, p.y, range)) {
      const [lx, ly] = lead(p, e, SHELL_SPEED);
      const dd = Math.abs(wrapAngle(yawTo(p.x, p.y, lx, ly) - aimYaw));
      if (dd < bd) {
        bd = dd;
        best = [lx, ly];
      }
    }
    if (best) want = yawTo(p.x, p.y, best[0], best[1]);
  } else {
    if (input.turret) {
      p.turretManualT = 1.5;
      p.turret = wrapAngle(p.turret - input.turret * rate * dt);
      return;
    }
    p.turretManualT = Math.max(0, p.turretManualT - dt);
    if (p.turretManualT > 0) return;
    // aim assist: lock onto the nearest enemy roughly ahead of the hull
    want = p.yaw;
    let best = null,
      bd = Infinity;
    for (const e of visibleEnemies(s, p.x, p.y, range)) {
      const dd = Math.abs(wrapAngle(yawTo(p.x, p.y, e.x, e.y) - p.yaw));
      const dist = Math.hypot(e.x - p.x, e.y - p.y);
      if (dd < 0.75 && dist < bd) {
        bd = dist;
        best = lead(p, e, SHELL_SPEED);
      }
    }
    if (best) want = yawTo(p.x, p.y, best[0], best[1]);
  }
  const diff = wrapAngle(want - p.turret);
  p.turret = wrapAngle(p.turret + clamp(diff, -rate * dt, rate * dt));
}

function firePlayer(s, ev) {
  const p = s.player;
  p.fireCd = fireCooldown(s);
  const yaws = s.pw.spread > 0 ? [p.turret - 0.14, p.turret, p.turret + 0.14] : [p.turret];
  for (const y of yaws) spawnShell(s, "p", p.x, p.y, y, SHELL_SPEED, 1.2, 1);
  s.shots += 1;
  ev.push({ type: "fire", owner: "p", x: p.x, y: p.y });
}

function fireSpecial(s, ev) {
  const p = s.player;
  p.special = 0;
  s.specials += 1;
  const sh = spawnShell(s, "p", p.x, p.y, p.turret, 30, 1.0, 4);
  sh.big = true;
  ev.push({ type: "special", x: p.x, y: p.y });
}

function spawnShell(s, owner, x, y, yaw, speed, ttl, dmg) {
  const [hx, hy] = heading(yaw);
  const off = owner === "p" ? 1.9 : 1.6;
  const sh = { id: s.nextId++, owner, x: x + hx * off, y: y + hy * off, vx: hx * speed, vy: hy * speed, ttl, dmg, big: false };
  s.shells.push(sh);
  return sh;
}

function updateShells(s, dt, ev) {
  const keep = [];
  const p = s.player;
  for (const sh of s.shells) {
    sh.x += sh.vx * dt;
    sh.y += sh.vy * dt;
    sh.ttl -= dt;
    let dead = sh.ttl <= 0;
    if (!dead && s.rt.walls.some((w) => circleHitsRect(sh.x, sh.y, 0.25, w))) dead = true;
    if (!dead && (Math.abs(sh.x) > s.rt.spec.half || Math.abs(sh.y) > s.rt.spec.half)) dead = true;
    if (!dead) {
      const b = s.barrels.find((q) => Math.hypot(sh.x - q.x, sh.y - q.y) < BARREL.r + 0.35);
      if (b) {
        dead = true;
        if (b.fuse < 0) b.fuse = 0;
        if (sh.big && sh.owner === "p") blast(s, sh.x, sh.y, ev);
      }
    }
    if (dead) {
      // spent above
    } else if (sh.owner === "p") {
      // puzzle: a shot can hit the next switch
      const sw = s.rt.spec.switches[s.sw];
      if (sw && Math.hypot(sh.x - sw.x, sh.y - sw.y) < 1.6) {
        hitSwitch(s, ev);
        dead = true;
      }
      for (const e of s.enemies) {
        if (e.spawnT > 0 || e.hp <= 0) continue;
        if (Math.hypot(sh.x - e.x, sh.y - e.y) < KINDS[e.kind].r + 0.3) {
          dead = true;
          if (!sh.big) hitEnemy(s, e, sh, ev);
          break;
        }
      }
      if (dead && sh.big) blast(s, sh.x, sh.y, ev);
    } else {
      if (Math.hypot(sh.x - p.x, sh.y - p.y) < TANK_R + 0.2) {
        dead = true;
        damagePlayer(s, ev, "shell", { x: p.x - sh.vx, y: p.y - sh.vy });
      } else if (s.convoy && !s.convoy.done && Math.hypot(sh.x - s.convoy.x, sh.y - s.convoy.y) < 1.6) {
        dead = true;
        damageConvoy(s, ev);
      }
    }
    if (dead) {
      if (!sh.big) ev.push({ type: "puff", x: sh.x, y: sh.y, owner: sh.owner });
    } else keep.push(sh);
  }
  s.shells = keep;
  s.enemies = s.enemies.filter((e) => e.hp > 0);
}

// Barrels roll out of the way of anything that drives into them (so they never block a path) and blow up
// when shot: 2 damage to enemies in the blast, 1 to you or the convoy, and they set each other off.
function updateBarrels(s, dt, ev) {
  if (!s.barrels.length) return;
  const p = s.player;
  const movers = [[p, TANK_R]];
  for (const e of s.enemies) if (e.spawnT <= 0) movers.push([e, KINDS[e.kind].r]);
  for (const b of s.barrels) {
    for (const [m, r] of movers) {
      const min = r + BARREL.r;
      let dx = b.x - m.x,
        dy = b.y - m.y,
        d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) [dx, dy, d] = [1, 0, 1];
      [b.x, b.y] = collide(s, m.x + (dx / d) * min, m.y + (dy / d) * min, BARREL.r);
      // pinned against a wall: now it is the tank that gives way
      const gap = Math.hypot(b.x - m.x, b.y - m.y);
      if (gap < min - 0.01 && gap > 1e-6) [m.x, m.y] = collide(s, b.x + ((m.x - b.x) / gap) * min, b.y + ((m.y - b.y) / gap) * min, r);
    }
    if (b.fuse >= 0) b.fuse += dt;
  }
  const boom = s.barrels.filter((b) => b.fuse >= BARREL.fuse);
  if (!boom.length) return;
  s.barrels = s.barrels.filter((b) => b.fuse < BARREL.fuse);
  for (const b of boom) {
    ev.push({ type: "barrel", x: b.x, y: b.y, r: BARREL.blast });
    for (const e of s.enemies) {
      if (e.hp > 0 && e.spawnT <= 0 && Math.hypot(e.x - b.x, e.y - b.y) < BARREL.blast + KINDS[e.kind].r) damageEnemy(s, e, 2, ev);
    }
    if (Math.hypot(p.x - b.x, p.y - b.y) < BARREL.blast - 0.5) damagePlayer(s, ev, "barrel", { x: b.x, y: b.y });
    if (s.convoy && !s.convoy.done && Math.hypot(s.convoy.x - b.x, s.convoy.y - b.y) < BARREL.blast - 0.5) damageConvoy(s, ev);
    for (const o of s.barrels) if (o.fuse < 0 && Math.hypot(o.x - b.x, o.y - b.y) < BARREL.blast) o.fuse = 0;
  }
  s.enemies = s.enemies.filter((e) => e.hp > 0);
}

function addStrike(s, x, y, r = STRIKE.r, t = STRIKE.fuse) {
  const lim = s.rt.spec.half - 1;
  s.strikes.push({ id: s.nextId++, x: clamp(x, -lim, lim), y: clamp(y, -lim, lim), r, t });
}

function updateStrikes(s, dt, ev) {
  const p = s.player;
  for (const q of s.strikes) {
    q.t -= dt;
    if (q.t > 0) continue;
    ev.push({ type: "strike", x: q.x, y: q.y, r: q.r });
    if (Math.hypot(p.x - q.x, p.y - q.y) < q.r + 0.4) damagePlayer(s, ev, "mortar", { x: q.x, y: q.y });
    for (const b of s.barrels) if (b.fuse < 0 && Math.hypot(b.x - q.x, b.y - q.y) < q.r) b.fuse = 0;
  }
  s.strikes = s.strikes.filter((q) => q.t > 0);
}

const stunned = (e) => !!e.act && e.act.stage === "stun";

function hitEnemy(s, e, sh, ev) {
  if (e.kind === "boss" && stunned(e)) {
    ev.push({ type: "weakSpot", x: sh.x, y: sh.y });
    damageEnemy(s, e, sh.dmg * 2, ev);
    return;
  }
  if (e.kind === "boss") {
    // front armour: a shot that comes in within 55 degrees of the boss's nose bounces off
    const incoming = Math.atan2(-(-sh.vx), -sh.vy); // yaw pointing back along the shell
    // ... and its exhaust at the back is the weak point: double damage
    const off = Math.abs(wrapAngle(incoming - e.yaw));
    if (off < 0.96) {
      ev.push({ type: "clang", x: sh.x, y: sh.y });
      return;
    }
    if (off > 2.36) {
      ev.push({ type: "weakSpot", x: sh.x, y: sh.y });
      damageEnemy(s, e, sh.dmg * 2, ev);
      return;
    }
  }
  damageEnemy(s, e, sh.dmg, ev);
}

function damageEnemy(s, e, dmg, ev) {
  e.hp -= dmg;
  e.flash = 0.15;
  s.hits += 1;
  s.combo += 1;
  s.comboT = 5;
  s.maxCombo = Math.max(s.maxCombo, s.combo);
  s.player.special = Math.min(1, s.player.special + 0.08 * (1 + 0.25 * s.up.special));
  if (s.combo > 0 && s.combo % 5 === 0) ev.push({ type: "combo", n: s.combo, mult: comboMult(s) });
  if (e.hp > 0) {
    ev.push({ type: "hit", x: e.x, y: e.y, id: e.id });
    if (e.kind === "boss") bossPhaseCheck(s, e, ev);
    return;
  }
  const k = KINDS[e.kind];
  const pts = Math.round(k.score * comboMult(s) * (1 + 0.02 * (s.rt.spec.n - 1)));
  s.score += pts;
  s.kills += 1;
  s.player.special = Math.min(1, s.player.special + 0.04 * (1 + 0.25 * s.up.special));
  ev.push({ type: "explode", x: e.x, y: e.y, big: e.kind === "boss" || e.kind === "heavy", kind: e.kind, id: e.id });
  ev.push({ type: "floater", x: e.x, y: e.y, text: `+${pts}` });
  if (e.kind === "boss") {
    win(s, ev);
    return;
  }
  if (rng(s) < (e.kind === "heavy" ? 0.35 : 0.18)) {
    const type = POWERUPS[Math.floor(rng(s) * POWERUPS.length)];
    s.pickups.push({ id: s.nextId++, type, x: e.x, y: e.y, ttl: 15 });
  }
}

function bossPhaseCheck(s, b, ev) {
  const f = b.hp / b.maxHp;
  const phase = f > 0.66 ? 1 : f > 0.33 ? 2 : 3;
  if (phase > s.bossPhase) {
    s.bossPhase = phase;
    ev.push({ type: "bossPhase", phase });
    s.pickups.push({ id: s.nextId++, type: "repair", x: b.x + 4, y: b.y - 4, ttl: 15 });
  }
}

function blast(s, x, y, ev) {
  ev.push({ type: "blast", x, y, r: 8 });
  for (const e of s.enemies) {
    if (e.hp > 0 && Math.hypot(e.x - x, e.y - y) < 8 + KINDS[e.kind].r) damageEnemy(s, e, 4, ev);
  }
  for (const b of s.barrels) if (b.fuse < 0 && Math.hypot(b.x - x, b.y - y) < 8) b.fuse = 0;
  for (const sh of s.shells) if (sh.owner !== "p" && Math.hypot(sh.x - x, sh.y - y) < 8) sh.ttl = 0; // and clears their shells
}

// from: a point in the direction the hit came from (the page points at it)
function damagePlayer(s, ev, why, from = null) {
  const p = s.player;
  if (s.pw.shield > 0) {
    ev.push({ type: "shieldBlock", x: p.x, y: p.y });
    return;
  }
  if (p.inv > 0 || (p.dashT > 0 && why !== "lava")) return;
  p.hp -= 1;
  p.inv = 1.0;
  s.hitsTaken += 1;
  if (s.combo >= 5) ev.push({ type: "comboBreak", n: s.combo });
  s.combo = 0;
  ev.push({ type: "playerHit", x: p.x, y: p.y, why, hp: p.hp, from });
  if (p.hp <= 0) lose(s, ev, why === "lava" ? "Burned in the lava" : "Your tank was destroyed");
}

function damageConvoy(s, ev) {
  const c = s.convoy;
  c.hp -= 1;
  ev.push({ type: "convoyHit", x: c.x, y: c.y, hp: c.hp });
  if (c.hp <= 0) lose(s, ev, "The convoy was destroyed");
}

function win(s, ev) {
  if (s.status !== "playing") return;
  const spec = s.rt.spec;
  s.status = "won";
  const timeLeft = spec.template === "survive" ? 0 : Math.max(0, spec.timeLimit - s.t);
  s.bonus = 500 + Math.floor(timeLeft) * 10 + s.player.hp * (spec.template === "survive" ? 150 : 100);
  s.score += s.bonus;
  ev.push({ type: "win", stars: starsFor(s) });
}

function lose(s, ev, why) {
  if (s.status !== "playing") return;
  s.status = "lost";
  s.why = why;
  ev.push({ type: "lose", why });
}

// ------------------------------------------------------------------ templates

function freeSpawn(s, minDist) {
  const nav = s.rt.nav;
  const p = s.player;
  for (let k = 0; k < 200; k++) {
    const i = Math.floor(rng(s) * nav.n),
      j = Math.floor(rng(s) * nav.n);
    if (!nav.free(i, j)) continue;
    const [x, y] = nav.center(i, j);
    if (s.rt.spec.shrink) {
      const sh = shrinkHalf(s) - 2;
      if (Math.abs(x) > sh || Math.abs(y) > sh) continue;
    }
    if (Math.hypot(x - p.x, y - p.y) < minDist) continue;
    return [x, y];
  }
  return null;
}

function updateTemplate(s, dt, ev) {
  const spec = s.rt.spec;
  const p = s.player;
  switch (spec.template) {
    case "arena": {
      if (s.enemies.length === 0) {
        if (s.wave + 1 >= spec.waves.length) return win(s, ev);
        s.waveDelay -= dt;
        if (s.waveDelay <= 0) {
          s.wave += 1;
          s.waveDelay = 2;
          for (const e of spec.waves[s.wave]) {
            let x = e.x,
              y = e.y;
            if (Math.hypot(x - p.x, y - p.y) < 16) {
              const f = freeSpawn(s, 18);
              if (f) [x, y] = f;
            }
            addEnemy(s, e.kind, x, y);
          }
          ev.push({ type: "wave", n: s.wave + 1, of: spec.waves.length });
        }
      }
      break;
    }
    case "race": {
      const c = spec.checkpoints[s.cp];
      if (c && Math.hypot(p.x - c.x, p.y - c.y) < 3.6) {
        s.cp += 1;
        s.score += 150;
        ev.push({ type: "checkpoint", n: s.cp, x: c.x, y: c.y });
        if (s.cp >= spec.checkpoints.length) win(s, ev);
      }
      break;
    }
    case "puzzle": {
      const sw = spec.switches[s.sw];
      if (sw && Math.hypot(p.x - sw.x, p.y - sw.y) < 2.6) hitSwitch(s, ev);
      if (!sw && spec.goal && Math.hypot(p.x - spec.goal.x, p.y - spec.goal.y) < 3.2) win(s, ev);
      break;
    }
    case "collect": {
      const magnet = s.pw.magnet > 0;
      for (const c of s.crystals) {
        if (c.taken) continue;
        const d = Math.hypot(p.x - c.x, p.y - c.y);
        if (magnet && d < 12) {
          c.x += ((p.x - c.x) / d) * 10 * dt;
          c.y += ((p.y - c.y) / d) * 10 * dt;
        }
        if (d < 2.3) {
          c.taken = true;
          s.score += 100;
          ev.push({ type: "crystal", x: c.x, y: c.y });
        }
      }
      if (s.crystals.every((c) => c.taken)) win(s, ev);
      spawner(s, dt, ev, ["chaser", "tank"]);
      break;
    }
    case "survive":
      if (s.t >= spec.surviveT) return win(s, ev);
      spawner(s, dt, ev, null);
      break;
    case "escort":
      spawner(s, dt, ev, null);
      break;
    case "boss": {
      if (s.bossPhase >= 3) {
        s.spawnT -= dt;
        if (s.spawnT <= 0 && s.enemies.length < 4) {
          s.spawnT = 8;
          const b = s.enemies.find((e) => e.kind === "boss");
          if (b) for (const side of [-1, 1]) addEnemy(s, "chaser", ...collide(s, b.x + side * 4, b.y, 1));
        }
      }
      break;
    }
  }
}

function spawner(s, dt, ev, kinds) {
  const spec = s.rt.spec;
  s.spawnT -= dt;
  if (s.spawnT > 0 || s.enemies.length >= spec.maxAlive) return;
  s.spawnT = spec.spawnEvery * (0.8 + 0.4 * rng(s));
  const f = freeSpawn(s, 20);
  if (!f) return;
  const pool = kinds || worldKinds(spec);
  addEnemy(s, pool[Math.floor(rng(s) * pool.length)], f[0], f[1]);
}

function worldKinds(spec) {
  const w = ((spec.world - 1) % 10) + 1;
  if (w >= 5) return ["tank", "chaser", "heavy", "tank", "mortar"];
  if (w >= 2) return ["tank", "chaser", "tank"];
  return ["tank"];
}

function hitSwitch(s, ev) {
  const spec = s.rt.spec;
  const sw = spec.switches[s.sw];
  if (!sw) return;
  s.sw += 1;
  s.score += 200;
  s.gatesOpen.push(sw.id);
  rebuildNav(s);
  ev.push({ type: "switch", n: s.sw, x: sw.x, y: sw.y });
  ev.push({ type: "gateOpen", id: sw.id });
}

function updateConvoy(s, dt, ev) {
  const c = s.convoy;
  if (c.done) return;
  const path = s.rt.spec.convoy.path;
  const target = path[Math.min(c.pi, path.length - 1)];
  const d = Math.hypot(target[0] - c.x, target[1] - c.y);
  if (d < 1.2) {
    c.pi += 1;
    if (c.pi >= path.length) {
      c.done = true;
      win(s, ev);
      return;
    }
  }
  const want = yawTo(c.x, c.y, target[0], target[1]);
  c.yaw = wrapAngle(c.yaw + clamp(wrapAngle(want - c.yaw), -2 * dt, 2 * dt));
  const [hx, hy] = heading(c.yaw);
  const sp = s.rt.spec.convoy.speed * (Math.abs(wrapAngle(want - c.yaw)) > 0.8 ? 0.4 : 1);
  c.x += hx * sp * dt;
  c.y += hy * sp * dt;
}

// ------------------------------------------------------------------ enemies

function fieldTo(s, key, x, y) {
  // distance fields are shared by every enemy chasing the same target, refreshed twice a second
  const f = s.rt.fields.get(key);
  if (f && s.t - f.t < 0.5) return f.d;
  const d = s.rt.nav.field(x, y);
  s.rt.fields.set(key, { t: s.t, d });
  return d;
}

// The boss's special moves. True while one is under way: it then neither drives nor fires as usual.
function bossMove(s, b, dt, ev) {
  const p = s.player;
  const a = b.act;
  if (!a) {
    b.moveCd = (b.moveCd ?? 3.5) - dt;
    if (b.moveCd > 0 || s.pw.emp > 0) return false;
    const moves = bossOf(s.rt.spec).moves;
    b.moveN = (b.moveN || 0) + 1;
    b.act = { move: moves[(b.moveN - 1) % moves.length], stage: "wind", t: 0.7 };
    if (b.act.move === "charge") b.act.t = CHARGE.aim + CHARGE.lock;
    ev.push({ type: "bossMove", move: b.act.move, x: b.x, y: b.y });
    return true;
  }
  a.t -= dt;
  b.vx = b.vy = 0;
  b.warn = a.stage === "wind" ? 1 : 0;
  const end = () => {
    b.act = null;
    b.moveCd = MOVE_EVERY[s.bossPhase - 1];
    b.fireCd = Math.max(b.fireCd, 0.8);
  };
  if (a.move === "charge") {
    if (a.stage === "wind") {
      const d = wrapAngle(yawTo(b.x, b.y, p.x, p.y) - b.yaw);
      if (a.t > CHARGE.lock) b.yaw = wrapAngle(b.yaw + clamp(d, -5 * dt, 5 * dt)); // then the lane is fixed
      b.turret = b.yaw;
      if (a.t <= 0) Object.assign(a, { stage: "run", t: CHARGE.secs });
    } else if (a.stage === "run") {
      const [hx, hy] = heading(b.yaw);
      const [nx, ny] = collide(s, b.x + hx * CHARGE.speed * dt, b.y + hy * CHARGE.speed * dt, KINDS.boss.r);
      const crash = Math.hypot(nx - b.x, ny - b.y) < CHARGE.speed * dt * 0.5;
      b.x = nx;
      b.y = ny;
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      const min = KINDS.boss.r + TANK_R;
      if (d < min + 0.1) {
        damagePlayer(s, ev, "ram", { x: b.x, y: b.y });
        const [ux, uy] = d > 1e-6 ? [(p.x - b.x) / d, (p.y - b.y) / d] : [hy, -hx];
        [p.x, p.y] = collide(s, b.x + ux * (min + 0.1), b.y + uy * (min + 0.1), TANK_R);
      }
      if (crash) {
        Object.assign(a, { stage: "stun", t: CHARGE.stun });
        ev.push({ type: "stun", x: b.x + hx * 3, y: b.y + hy * 3 });
      } else if (a.t <= 0) end();
    } else if (a.t <= 0) end();
    return true;
  }
  if (a.t > 0) return true;
  if (a.move === "ring") {
    const n = 14 + 2 * s.bossPhase;
    const off = rng(s) * 6.28;
    for (let i = 0; i < n; i++) spawnShell(s, "e", b.x, b.y, off + (i / n) * Math.PI * 2, 11, 3, 1);
  } else if (a.move === "mortar") {
    addStrike(s, p.x + p.vx * 0.9, p.y + p.vy * 0.9, 3.2);
    for (let i = 0; i < 2 + s.bossPhase; i++) addStrike(s, p.x + (rng(s) - 0.5) * 18, p.y + (rng(s) - 0.5) * 18, 3.2, STRIKE.fuse + 0.2 * (i + 1));
  } else if (a.move === "barrels") {
    for (let i = 0; i < 3 && s.barrels.length < 18; i++) {
      const [hx, hy] = heading(b.yaw + Math.PI + (i - 1) * 0.8);
      const [x, y] = collide(s, b.x + hx * 4.6, b.y + hy * 4.6, BARREL.r);
      s.barrels.push({ id: -1000 - s.nextId++, x, y, fuse: -1 });
    }
  } else if (a.move === "summon" && s.enemies.length < 5) {
    for (const side of [-1, 1]) addEnemy(s, "chaser", ...collide(s, b.x + side * 4, b.y, 1));
  }
  end();
  return true;
}

function updateEnemies(s, dt, ev) {
  const spec = s.rt.spec;
  const tune = spec.tune;
  const p = s.player;
  const emp = s.pw.emp > 0 ? 0.3 : 1;
  const nav = s.rt.nav;
  for (const e of s.enemies) {
    const k = KINDS[e.kind];
    e.flash = Math.max(0, e.flash - dt);
    if (e.spawnT > 0) {
      e.spawnT -= dt;
      continue;
    }
    if (e.kind === "boss" && bossMove(s, e, dt, ev)) continue;
    const tgt = e.role === "convoy" && s.convoy && !s.convoy.done ? s.convoy : p;
    const dist = Math.hypot(tgt.x - e.x, tgt.y - e.y);
    const los = lineOfSight(e.x, e.y, tgt.x, tgt.y, s.rt.walls);
    // the boss has its own pace (spec.boss.speed); it turns slower than you can circle it
    let speed = (e.kind === "boss" ? e.speedBase * (s.bossPhase === 2 ? 1.15 : s.bossPhase === 3 ? 1.3 : 1) : e.speedBase * tune.enemySpeed) * emp;
    if (e.kind === "chaser") speed = Math.min(speed, PLAYER_SPEED * 0.92);
    let mx = 0,
      my = 0;
    if (speed > 0) {
      if (los && k.keep && dist < k.keep) {
        // close enough: strafe around the target instead of ramming it
        e.strafeT -= dt;
        if (e.strafeT <= 0) {
          e.strafeT = 1.5 + 2 * rng(s);
          if (rng(s) < 0.5) e.strafe = -e.strafe;
        }
        const [hx, hy] = heading(yawTo(e.x, e.y, tgt.x, tgt.y));
        mx = -hy * e.strafe * 0.55;
        my = hx * e.strafe * 0.55;
        if (dist < k.keep * 0.6) {
          mx -= hx * 0.5;
          my -= hy * 0.5;
        }
      } else if (e.kind === "mortar" && dist < 24) {
        // near enough to lob: stay put, and back away when you come close
        if (dist < 10) [mx, my] = heading(yawTo(tgt.x, tgt.y, e.x, e.y));
      } else if (los && dist < 6) {
        const [hx, hy] = heading(yawTo(e.x, e.y, tgt.x, tgt.y));
        mx = hx;
        my = hy;
      } else {
        // follow the distance field downhill towards the target
        const field = fieldTo(s, tgt === p ? "p" : "c", tgt.x, tgt.y);
        const [ci, cj] = nav.cellOf(e.x, e.y);
        let best = null,
          bd = field[cj * nav.n + ci];
        if (!isFinite(bd)) bd = Infinity;
        for (const [a, b] of nav.neighbours(ci, cj)) {
          const v = field[b * nav.n + a];
          if (v < bd) {
            bd = v;
            best = nav.center(a, b);
          }
        }
        if (best) {
          const dx = best[0] - e.x,
            dy = best[1] - e.y,
            dd = Math.hypot(dx, dy) || 1;
          mx = dx / dd;
          my = dy / dd;
        } else {
          const [hx, hy] = heading(yawTo(e.x, e.y, tgt.x, tgt.y));
          mx = hx;
          my = hy;
        }
      }
      const mlen = Math.hypot(mx, my);
      if (mlen > 0.01) {
        const want = Math.atan2(-mx, my);
        const turn = e.kind === "boss" ? 0.4 + 0.02 * (s.rt.spec.boss.world || 1) + (s.bossPhase === 3 ? 0.1 : 0) : 3.2;
        e.yaw = wrapAngle(e.yaw + clamp(wrapAngle(want - e.yaw), -turn * dt, turn * dt));
        const align = Math.max(0, Math.cos(wrapAngle(want - e.yaw)));
        const sp = speed * Math.min(1, mlen) * (0.35 + 0.65 * align);
        let nx = e.x + mx / mlen * sp * dt,
          ny = e.y + my / mlen * sp * dt;
        // keep apart from other enemies
        for (const o of s.enemies) {
          if (o === e) continue;
          const dx = nx - o.x,
            dy = ny - o.y,
            dd = Math.hypot(dx, dy),
            min = k.r + KINDS[o.kind].r;
          if (dd > 1e-6 && dd < min) {
            nx += (dx / dd) * (min - dd) * 0.5;
            ny += (dy / dd) * (min - dd) * 0.5;
          }
        }
        [nx, ny] = collide(s, nx, ny, k.r);
        e.vx = (nx - e.x) / dt;
        e.vy = (ny - e.y) / dt;
        e.x = nx;
        e.y = ny;
      }
    } else {
      e.vx = e.vy = 0;
    }
    // ram: a chaser that reaches its target explodes on it
    if (e.kind === "chaser" && dist < k.r + (tgt === p ? TANK_R : 1.4) + 0.3) {
      e.hp = 0;
      ev.push({ type: "explode", x: e.x, y: e.y, big: false, kind: e.kind, id: e.id });
      if (tgt === p) damagePlayer(s, ev, "ram", { x: e.x, y: e.y });
      else damageConvoy(s, ev);
      continue;
    }
    // tanks touching the player push it (no damage)
    if (e.kind !== "chaser") {
      const dd = Math.hypot(p.x - e.x, p.y - e.y),
        min = TANK_R + k.r;
      if (dd > 1e-6 && dd < min) {
        [p.x, p.y] = collide(s, p.x + ((p.x - e.x) / dd) * (min - dd), p.y + ((p.y - e.y) / dd) * (min - dd), TANK_R);
      }
    }
    // fire
    if (!k.fire) continue;
    // enemies lead a moving target only partly (more in later levels), so moving is how you dodge
    const leadK = e.kind === "boss" ? 0.3 : Math.min(0.75, 0.15 + 0.6 * tune.x);
    const [lx, ly] = lead(e, { x: tgt.x, y: tgt.y, vx: (tgt.vx || 0) * leadK, vy: (tgt.vy || 0) * leadK }, e.kind === "boss" ? BOSS_SHELL_SPEED : ENEMY_SHELL_SPEED);
    const aimYaw = yawTo(e.x, e.y, lx, ly);
    e.turret = aimYaw;
    e.fireCd -= dt * emp;
    e.warn = 0;
    if (emp < 1) continue; // EMP: enemies hold fire
    const range = nightRange(s, k.range);
    // no snap shots: coming into view always gives you the length of the warning glow
    const lobs = e.kind === "mortar"; // it needs no line of sight
    const sees = (los || lobs) && dist < range;
    if (!sees) e.fireCd = Math.max(e.fireCd, WARN_S);
    e.warn = sees && e.fireCd < WARN_S ? 1 - Math.max(0, e.fireCd) / WARN_S : 0;
    if (e.fireCd <= 0 && sees) {
      const err = ((tune.aimErrorDeg * Math.PI) / 180) * (rng(s) * 2 - 1);
      if (e.kind === "boss") {
        // phase 1: single shots; 2: a three-shot fan; 3: a wider fan plus chasers (see updateTemplate)
        const n = s.bossPhase === 1 ? 1 : 3;
        const fan = s.bossPhase === 3 ? 0.42 : 0.32;
        for (let i = 0; i < n; i++) {
          const sh = spawnShell(s, "e", e.x, e.y, aimYaw + err + (i - (n - 1) / 2) * fan, BOSS_SHELL_SPEED, 3.0, 1);
          sh.big = true;
          sh.x += heading(aimYaw)[0] * 1.6;
          sh.y += heading(aimYaw)[1] * 1.6;
        }
        e.fireCd = (s.bossPhase === 1 ? 1.8 : 2.3) * Math.max(0.75, 1.25 - 0.05 * (s.rt.spec.boss.world || 1));
      } else if (lobs) {
        const miss = 1 + tune.aimErrorDeg * 0.12;
        addStrike(s, tgt.x + (tgt.vx || 0) * leadK + (rng(s) - 0.5) * 2 * miss, tgt.y + (tgt.vy || 0) * leadK + (rng(s) - 0.5) * 2 * miss);
        e.fireCd = Math.max(2.4, tune.enemyFireCd * 1.7) * (0.8 + 0.5 * rng(s));
      } else {
        spawnShell(s, "e", e.x, e.y, aimYaw + err, ENEMY_SHELL_SPEED * (e.kind === "turret" ? 1.15 : 1), 2.0, 1);
        e.fireCd = tune.enemyFireCd * (e.kind === "turret" ? 0.8 : 1) * (0.8 + 0.5 * rng(s));
      }
      ev.push({ type: "fire", owner: "e", x: e.x, y: e.y, kind: e.kind });
    }
  }
}

function updatePickups(s, dt, ev) {
  const p = s.player;
  const keep = [];
  for (const u of s.pickups) {
    u.ttl -= dt;
    const d = Math.hypot(p.x - u.x, p.y - u.y);
    if (s.pw.magnet > 0 && d < 12 && d > 0.01) {
      u.x += ((p.x - u.x) / d) * 10 * dt;
      u.y += ((p.y - u.y) / d) * 10 * dt;
    }
    if (d < 2.4) {
      applyPowerup(s, u.type, ev);
      continue;
    }
    if (u.ttl > 0) keep.push(u);
  }
  s.pickups = keep;
}

export function applyPowerup(s, type, ev = []) {
  const p = s.player;
  s.pickupsTaken += 1;
  if (type === "repair") p.hp = Math.min(p.maxHp, p.hp + 2);
  else if (type === "shield") s.pw.shield = POWERUP_INFO.shield.secs * (1 + 0.2 * s.up.shield);
  else s.pw[type] = POWERUP_INFO[type].secs;
  ev.push({ type: "powerup", kind: type, x: p.x, y: p.y });
}

// ------------------------------------------------------------------ autopilot (auto mode)

// Where auto mode drives: the level's goal. It never stops between goals; only the game ending,
// the pause (a safety stop) or a fist (back to manual) stops it.
function autoTarget(s) {
  const spec = s.rt.spec;
  const p = s.player;
  const nearest = (list) => {
    let best = null,
      bd = Infinity;
    for (const o of list) {
      const d = Math.hypot(o.x - p.x, o.y - p.y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    return best;
  };
  switch (spec.template) {
    case "race":
      return spec.checkpoints[s.cp] || spec.checkpoints[spec.checkpoints.length - 1];
    case "puzzle":
      return spec.switches[s.sw] || spec.goal;
    case "collect":
      return nearest(s.crystals.filter((c) => !c.taken)) || nearest(s.enemies) || { x: 0, y: 0 };
    case "escort": {
      const c = s.convoy;
      const threat = nearest(s.enemies.filter((e) => Math.hypot(e.x - c.x, e.y - c.y) < 16));
      if (threat) return { x: threat.x, y: threat.y, orbit: 9 };
      const path = spec.convoy.path;
      const ahead = path[Math.min(path.length - 1, c.pi + 2)];
      return { x: ahead[0], y: ahead[1] };
    }
    case "boss": {
      const b = s.enemies.find((e) => e.kind === "boss");
      if (!b) return { x: 0, y: 0 };
      // circle it at a distance, going round towards its back (away from the armoured front)
      const rel = wrapAngle(yawTo(b.x, b.y, p.x, p.y) - b.yaw); // where we are, seen from the boss
      return { x: b.x, y: b.y, orbit: 14, dir: rel >= 0 ? 1 : -1 };
    }
    default: {
      const e = nearest(s.enemies.filter((q) => q.spawnT <= 0)) || nearest(s.pickups);
      if (e) return { x: e.x, y: e.y, orbit: e.kind ? 11 : 0 };
      return s.auto.wander || (s.auto.wander = { x: 0, y: 0 });
    }
  }
}

function autopilot(s, dt) {
  const a = s.auto;
  const p = s.player;
  const nav = s.rt.nav;
  a.orbit = Math.floor(s.t / 7) % 2 ? -1 : 1; // change the circling direction now and then
  const t = autoTarget(s);
  if (!t) return { throttle: 0.5, steer: 0 };
  // reached a wander point: pick another
  if (s.auto.wander === t && Math.hypot(t.x - p.x, t.y - p.y) < 4) {
    const f = freeSpawn(s, 10);
    a.wander = f ? { x: f[0], y: f[1] } : { x: 0, y: 0 };
  }
  // unstick: little progress for 1.2 s = back off for a moment
  a.stuckT += dt;
  if (a.stuckT > 1.2) {
    if (Math.hypot(p.x - a.sx, p.y - a.sy) < 1.0 && a.revT <= 0) a.revT = 0.7;
    a.stuckT = 0;
    a.sx = p.x;
    a.sy = p.y;
  }
  if (a.revT > 0) {
    a.revT -= dt;
    a.pathT = 0;
    return { throttle: -0.7, steer: a.orbit };
  }
  let gx = t.x,
    gy = t.y;
  const dist = Math.hypot(gx - p.x, gy - p.y);
  const los = lineOfSight(p.x, p.y, gx, gy, s.rt.walls, 1.0);
  if (t.orbit && dist < t.orbit + 4 && los) {
    // circle the target at a fighting distance (moving across its line of fire)
    const dir = t.dir || a.orbit;
    const [hx, hy] = heading(yawTo(gx, gy, p.x, p.y) + dir * 0.7);
    gx = gx + hx * t.orbit;
    gy = gy + hy * t.orbit;
  }
  let aimX = gx,
    aimY = gy;
  const away = dangerZone(s);
  if (away) {
    const b = wrapAngle(yawTo(0, 0, away[0], away[1]) - p.yaw);
    if (Math.abs(b) > Math.PI / 2) return { throttle: -1, steer: clamp(wrapAngle(b + Math.PI) * 2.2, -1, 1) };
    return { throttle: 1, steer: clamp(-b * 2.2, -1, 1) };
  }
  // dodge: an enemy shell about to pass close = swerve across its line for a moment
  const threat = incomingShell(s);
  if (threat) {
    const [dx, dy] = threat;
    const side = -dy * (p.vx || 0) + dx * (p.vy || 0) >= 0 ? 1 : -1; // keep turning the way we already move
    const ox = p.x - dy * side * 6,
      oy = p.y + dx * side * 6;
    if (lineOfSight(p.x, p.y, ox, oy, s.rt.walls, TANK_R)) {
      aimX = ox;
      aimY = oy;
      const bearing = wrapAngle(yawTo(p.x, p.y, aimX, aimY) - p.yaw);
      return { throttle: 1, steer: clamp(-bearing * 2.2, -1, 1) };
    }
  }
  if (!lineOfSight(p.x, p.y, gx, gy, s.rt.walls, TANK_R)) {
    a.pathT -= dt;
    if (a.pathT <= 0 || Math.hypot(gx - a.tx, gy - a.ty) > 3) {
      a.path = nav.path(p.x, p.y, gx, gy) || [];
      a.pathT = 0.5;
      a.tx = gx;
      a.ty = gy;
    }
    while (a.path.length > 1 && Math.hypot(a.path[0][0] - p.x, a.path[0][1] - p.y) < 2.2) a.path.shift();
    // look as far along the path as there is a clear line
    let pick = a.path[0];
    for (const q of a.path.slice(0, 6)) {
      if (lineOfSight(p.x, p.y, q[0], q[1], s.rt.walls, TANK_R)) pick = q;
      else break;
    }
    if (pick) [aimX, aimY] = pick;
  }
  const bearing = wrapAngle(yawTo(p.x, p.y, aimX, aimY) - p.yaw);
  const steer = clamp(-bearing * 1.8, -1, 1);
  const ab = Math.abs(bearing);
  const throttle = ab > 1.3 ? 0.4 : ab > 0.6 ? 0.7 : 1.0;
  return { throttle, steer };
}

// The way out of a mortar circle or a charging boss's lane, as a direction, or null when there is none.
function dangerZone(s) {
  const p = s.player;
  const b = s.enemies.find((e) => e.act && e.act.move === "charge" && e.act.stage !== "stun");
  if (b) {
    const [hx, hy] = heading(b.yaw);
    const dx = p.x - b.x,
      dy = p.y - b.y;
    const side = dx * -hy + dy * hx;
    if (dx * hx + dy * hy > 0 && Math.abs(side) < 5.5) return side >= 0 ? [-hy, hx] : [hy, -hx];
  }
  for (const q of s.strikes) {
    const x = p.x + p.vx * q.t - q.x,
      y = p.y + p.vy * q.t - q.y;
    if (Math.hypot(x, y) < q.r + 1) return Math.hypot(p.x - q.x, p.y - q.y) > 0.3 ? [p.x - q.x, p.y - q.y] : heading(p.yaw);
  }
  return null;
}

// The unit direction of an enemy shell that will pass within 2.4 units in the next 0.7 s, or null.
function incomingShell(s) {
  const p = s.player;
  let best = null,
    bt = 0.7;
  for (const sh of s.shells) {
    if (sh.owner !== "e") continue;
    const rx = sh.x - p.x,
      ry = sh.y - p.y,
      vx = sh.vx - p.vx,
      vy = sh.vy - p.vy;
    const v2 = vx * vx + vy * vy;
    if (v2 < 1e-6) continue;
    const tc = -(rx * vx + ry * vy) / v2;
    if (tc <= 0 || tc > bt) continue;
    const cx = rx + vx * tc,
      cy = ry + vy * tc;
    if (cx * cx + cy * cy > 2.4 * 2.4) continue;
    bt = tc;
    const n = Math.hypot(sh.vx, sh.vy);
    best = [sh.vx / n, sh.vy / n];
  }
  return best;
}

// ------------------------------------------------------------------ a bot player (tests, attract mode)

// What a good player's hand does in auto mode: aim at the nearest enemy in sight, fire when lined up,
// special when charged and an enemy is close.
export function botInput(s) {
  const p = s.player;
  const vis = visibleEnemies(s, p.x, p.y, nightRange(s, ASSIST_RANGE));
  let best = null,
    bd = Infinity;
  for (const e of vis) {
    const d = Math.hypot(e.x - p.x, e.y - p.y);
    // the boss: only worth shooting from the side or back
    if (e.kind === "boss" && !stunned(e) && Math.abs(wrapAngle(yawTo(e.x, e.y, p.x, p.y) - e.yaw)) < 1.0) continue;
    if (d < bd) {
      bd = d;
      best = e;
    }
  }
  let aim = 0,
    fire = false;
  if (best) {
    const [lx, ly] = lead(p, best, SHELL_SPEED);
    const rel = wrapAngle(yawTo(p.x, p.y, lx, ly) - p.yaw);
    aim = clamp(-rel / 1.75, -1, 1);
    fire = Math.abs(wrapAngle(yawTo(p.x, p.y, lx, ly) - p.turret)) < 0.12;
  }
  // puzzle: shoot the switch when it is in view
  const sw = s.rt.spec.switches[s.sw];
  if (!best && sw && Math.hypot(sw.x - p.x, sw.y - p.y) < 26 && lineOfSight(p.x, p.y, sw.x, sw.y, s.rt.walls)) {
    const rel = wrapAngle(yawTo(p.x, p.y, sw.x, sw.y) - p.yaw);
    aim = clamp(-rel / 1.75, -1, 1);
    fire = Math.abs(wrapAngle(yawTo(p.x, p.y, sw.x, sw.y) - p.turret)) < 0.08;
  }
  const special = p.special >= 1 && best && bd < 14;
  return { aim, fire, special, throttle: 0, steer: 0 };
}
