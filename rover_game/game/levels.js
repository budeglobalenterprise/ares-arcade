// Level generator: every level is built from its number with a seeded random generator, so level 37
// is always the same level and nothing is stored per level. 10 worlds x 10 levels; level 10 of each
// world is a boss. Every level is checked with A* before it is used: if a goal can't be reached the
// generator tries the next seed. Past 100 the same curve keeps going (Endless), and a date gives the
// Daily Challenge. Pure functions, tested in Node (tests/game_levels.test.mjs).

import { Rng, NavGrid, hashString, clamp, CELL, TANK_R } from "./grid.js";

export const TEMPLATES = {
  arena: { name: "Arena", goal: "Destroy every enemy tank" },
  race: { name: "Race", goal: "Pass every checkpoint before the clock runs out" },
  puzzle: { name: "Puzzle", goal: "Hit the switches in order to open the gates, then reach the goal" },
  collect: { name: "Collect", goal: "Pick up every crystal while enemies chase you" },
  survive: { name: "Survive", goal: "Stay alive until the timer runs out" },
  escort: { name: "Escort", goal: "Keep the convoy truck alive to the exit" },
  boss: { name: "Boss", goal: "Destroy the boss: its front armour blocks shots, hit its sides and back" },
};

// layout: how walls are placed. mods: what the world does to driving. kinds: enemy types in play.
export const WORLDS = [
  { id: 1, name: "Training Yard", layout: "open", mods: {}, kinds: ["tank"], sky: 0xbfdbfe, floor: 0xd6e4c3, wall: 0x64748b },
  { id: 2, name: "Warehouse", layout: "crates", mods: {}, kinds: ["tank", "chaser"], sky: 0xcbd5e1, floor: 0xb8b2a6, wall: 0x92400e },
  { id: 3, name: "Office", layout: "rooms", mods: {}, kinds: ["tank", "chaser", "turret"], sky: 0xe2e8f0, floor: 0xd4d4d8, wall: 0x475569 },
  { id: 4, name: "Desert", layout: "rocks", mods: { sand: true }, kinds: ["tank", "chaser", "turret", "mortar"], sky: 0xfde68a, floor: 0xe9c88a, wall: 0xa16207 },
  { id: 5, name: "Ice", layout: "open", mods: { grip: 2.2 }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0xe0f2fe, floor: 0xdbeafe, wall: 0x7dd3fc },
  { id: 6, name: "Night", layout: "crates", mods: { night: true }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0x0f172a, floor: 0x334155, wall: 0x1e293b },
  { id: 7, name: "Factory", layout: "pillars", mods: { conveyors: true }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0x9ca3af, floor: 0x6b7280, wall: 0x374151 },
  { id: 8, name: "Storm", layout: "open", mods: { wind: true }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0x64748b, floor: 0x94a3b8, wall: 0x334155 },
  { id: 9, name: "Lava", layout: "crates", mods: { shrink: true }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0x7f1d1d, floor: 0x44403c, wall: 0x292524 },
  { id: 10, name: "Core", layout: "rooms", mods: { grip: 4.5, wind: true, conveyors: true, shrink: true }, kinds: ["tank", "chaser", "turret", "heavy", "mortar"], sky: 0x312e81, floor: 0x1e1b4b, wall: 0x6d28d9 },
];

// Templates are introduced gradually (survive from world 2, escort from world 3); boss is always last.
const INTRO = { arena: 1, race: 1, puzzle: 1, collect: 1, survive: 2, escort: 3 };
const CYCLE = ["race", "puzzle", "collect", "survive", "escort", "arena", "puzzle", "race"];

export const LEVELS = 100;
export const VERSION = 1; // bump when the generator changes levels (old best times then don't compare)

export function worldOf(n) {
  return WORLDS[(Math.ceil(n / 10) - 1) % WORLDS.length];
}

export function isBoss(n) {
  return n % 10 === 0;
}

export function templateOf(n) {
  if (isBoss(n)) return "boss";
  const w = ((Math.ceil(n / 10) - 1) % 10) + 1;
  const k = (n - 1) % 10;
  if (k === 0) return "arena"; // level 1 of every world is an arena: a gentle start
  // walk the cycle from a different place in each world, so worlds feel different
  let t = CYCLE[(k - 1 + 3 * (w - 1)) % CYCLE.length];
  if (INTRO[t] > (n > LEVELS ? 10 : w)) t = t === "survive" ? "collect" : "arena";
  return t;
}

// 0..1 over the 100 levels, with a dip after each boss so a new world starts gently; >1 past 100.
export function difficulty(n) {
  if (n > LEVELS) return 1 + (n - LEVELS) / 60;
  const w = Math.ceil(n / 10),
    k = (n - 1) % 10;
  return ((w - 1) / 9) * 0.8 + (k / 9) * 0.2;
}

// Per-level tuning from the level number (the "about 1.5 % a level" curve, capped).
export function tuning(n) {
  const x = difficulty(n);
  const m = Math.min(n, 140);
  return {
    x,
    enemySpeed: Math.min(2.2, 1 + 0.015 * (m - 1)),
    enemyFireCd: Math.max(0.75, 2.4 / (1 + 0.015 * (m - 1))),
    aimErrorDeg: Math.max(2.5, 14 - 11 * Math.min(1.2, x)),
    timeFactor: Math.max(0.6, 1 - 0.005 * (m - 1)),
    perWave: clamp(Math.round(2 + 10 * x), 2, 12),
    waves: clamp(1 + Math.round(4 * x), 1, 5),
  };
}

const SIZE = { arena: 30, race: 44, puzzle: 30, collect: 34, survive: 28, escort: 42, boss: 30 };

export function levelSeed(n) {
  return hashString(`rover-arcade/${VERSION}/level/${n}`);
}

export function dailySeed(dateStr) {
  return hashString(`rover-arcade/${VERSION}/daily/${dateStr}`);
}

// The level for number n (1..100, or past 100 for Endless).
export function levelSpec(n) {
  return buildLevel({ n, world: worldOf(n), template: templateOf(n), seed: levelSeed(n), tune: tuning(n) });
}

// Today's Daily Challenge: a template and world drawn from the date, at a fixed middle difficulty.
export function dailySpec(dateStr) {
  const seed = dailySeed(dateStr);
  const r = new Rng(seed);
  const template = r.pick(["arena", "race", "collect", "survive", "escort", "puzzle", "boss"]);
  const world = r.pick(WORLDS);
  const n = 10 * (world.id - 1) + 6;
  const spec = buildLevel({ n, world, template, seed, tune: tuning(n) });
  return { ...spec, daily: dateStr, name: `Daily ${dateStr}` };
}

function buildLevel(base) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const spec = tryBuild(base, (base.seed + attempt * 7919) >>> 0, attempt);
    if (spec) return spec;
  }
  return tryBuild(base, base.seed, 99, true); // last resort: no inner walls, always reachable
}

function tryBuild({ n, world, template, tune }, seed, attempt, bare = false) {
  const r = new Rng(seed);
  const x = tune.x;
  const half = Math.round(SIZE[template] + (template === "boss" ? 0 : 10 * Math.min(1.2, x)));
  const start = { x: 0, y: -half + 6, yaw: 0 };
  const walls = [];
  const gates = [];
  const keepClear = [[start.x, start.y, 7]];
  const mods = { ...world.mods };

  // Puzzle: the arena is split into rooms by walls across it; each wall has one gate.
  let rooms = 1;
  if (template === "puzzle") {
    rooms = clamp(2 + Math.round(2 * x), 2, 4);
    const span = (2 * half) / rooms;
    for (let g = 1; g < rooms; g++) {
      const y = -half + g * span;
      const gx = r.int(-Math.floor(half / CELL) + 4, Math.floor(half / CELL) - 4) * CELL;
      const gw = 6;
      const lw = gx - gw / 2 - -half,
        rw = half - (gx + gw / 2);
      if (lw > 0.1) walls.push({ x: -half + lw / 2, y, w: lw, h: 1.6 });
      if (rw > 0.1) walls.push({ x: half - rw / 2, y, w: rw, h: 1.6 });
      gates.push({ id: g, x: gx, y, w: gw, h: 1.6 });
      keepClear.push([gx, y - 3, 4], [gx, y + 3, 4]);
    }
  }
  if (template === "boss") {
    // a boss arena is open, with four blocks of cover you can circle behind
    for (const [cx, cy] of [[-13, -6], [13, -6], [-13, 14], [13, 14]]) walls.push({ x: cx, y: cy, w: 4, h: 4 });
  } else if (!bare) addLayout(r, world.layout, template, half, walls, keepClear, x);

  const grid = new NavGrid(half, walls.concat(gates));
  const stage = (openUpTo) =>
    new NavGrid(half, walls.concat(gates.filter((g) => g.id > openUpTo)));

  // Points are drawn from cells reachable from the start (gates closed), then A* checks each one.
  const reach = grid.reachable(start.x, start.y);
  // most of the open floor must be one connected area (with every gate open)
  const open = gates.length ? stage(rooms) : grid;
  let reachCount = 0,
    freeCount = 0;
  for (const v of open === grid ? reach : open.reachable(start.x, start.y)) reachCount += v;
  for (const b of open.blocked) freeCount += b ? 0 : 1;
  if (!bare && reachCount < 0.85 * freeCount) return null;
  const roomOf = (y) => Math.min(rooms - 1, Math.floor(((y + half) / (2 * half)) * rooms));
  const used = [[start.x, start.y]];
  const freePoint = (opts = {}) => {
    const { minStart = 12, spacing = 6, room = null, grids = grid, mask = reach, edge = 3 } = opts;
    for (let k = 0; k < 400; k++) {
      const i = r.int(0, grids.n - 1),
        j = r.int(0, grids.n - 1);
      if (!grids.free(i, j) || !mask[j * grids.n + i]) continue;
      const [px, py] = grids.center(i, j);
      if (Math.abs(px) > half - edge || Math.abs(py) > half - edge) continue;
      if (room !== null && roomOf(py) !== room) continue;
      if (Math.hypot(px - start.x, py - start.y) < minStart) continue;
      if (used.some(([ux, uy]) => Math.hypot(px - ux, py - uy) < spacing)) continue;
      used.push([px, py]);
      return { x: px, y: py };
    }
    return null;
  };

  const kinds = world.kinds;
  const enemyAt = (kind, opts) => {
    const p = freePoint({ minStart: 22, spacing: 4, ...opts });
    return p ? { kind, x: p.x, y: p.y } : null;
  };
  const pickKind = () => {
    const roll = r.next();
    // heavier kinds get commoner as the levels go up
    if (kinds.includes("heavy") && roll < 0.08 + 0.12 * x) return "heavy";
    if (kinds.includes("turret") && roll < 0.22 + 0.1 * x) return "turret";
    if (kinds.includes("chaser") && roll < 0.42 + 0.1 * x) return "chaser";
    if (kinds.includes("mortar") && roll > 0.93 - 0.05 * x) return "mortar"; // the rest of the roll is unchanged, so maps stay as they were
    return "tank";
  };
  const spec = {
    n,
    name: `${world.name} ${((n - 1) % 10) + 1}`,
    world: world.id,
    worldName: world.name,
    template,
    seed,
    attempt,
    half,
    start,
    walls,
    gates,
    mods,
    tune,
    waves: [],
    checkpoints: [],
    switches: [],
    crystals: [],
    goal: null,
    convoy: null,
    boss: null,
    turrets: [],
    zones: [],
    timeLimit: 0,
    par: 0,
    surviveT: 0,
    spawnEvery: 0,
    maxAlive: 0,
  };

  const T = tune;
  if (template === "arena") {
    for (let w = 0; w < T.waves; w++) {
      const list = [];
      const count = clamp(T.perWave - (T.waves - 1 - w), 2, 12);
      for (let e = 0; e < count; e++) {
        const en = enemyAt(w === 0 && e === 0 ? "tank" : pickKind());
        if (en) list.push(en);
      }
      if (!list.length) return null;
      spec.waves.push(list);
    }
    spec.timeLimit = Math.round((45 + 28 * T.waves + 3 * T.perWave * T.waves) / T.timeFactor);
    spec.par = Math.round(spec.timeLimit * 0.55);
  } else if (template === "race") {
    const count = clamp(4 + Math.round(4 * x), 4, 9);
    let px = start.x,
      py = start.y,
      L = 0;
    for (let c = 0; c < count; c++) {
      const p = freePoint({ minStart: 14, spacing: 14 });
      if (!p) return null;
      const d = grid.pathLength(px, py, p.x, p.y);
      if (!isFinite(d)) return null;
      L += d;
      spec.checkpoints.push(p);
      px = p.x;
      py = p.y;
    }
    const tc = clamp(Math.round(1 + 4 * x), 1, 6);
    for (let t = 0; t < tc; t++) {
      const en = enemyAt(kinds.includes("turret") && t % 2 === 0 ? "turret" : "tank", { minStart: 16 });
      if (en) spec.turrets.push(en);
    }
    spec.pathLength = Math.round(L);
    spec.timeLimit = Math.round(((L / 7.2) * 1.55 + 8) * T.timeFactor + 6);
    spec.par = Math.round((L / 8.6) * 1.12 + 4);
  } else if (template === "puzzle") {
    for (let g = 0; g < rooms - 1; g++) {
      const sg = stage(g); // gates up to g are open
      const p = freePoint({ room: g, minStart: g === 0 ? 10 : 0, spacing: 8, grids: sg, mask: sg.reachable(start.x, start.y) });
      if (!p) return null;
      spec.switches.push({ id: g + 1, x: p.x, y: p.y });
    }
    const last = stage(rooms);
    const goal = freePoint({ room: rooms - 1, minStart: 10, spacing: 8, grids: last, mask: last.reachable(start.x, start.y) });
    if (!goal) return null;
    spec.goal = goal;
    const perRoom = clamp(Math.round(1 + 2 * x), 1, 4);
    for (let g = 0; g < rooms; g++) {
      const sg = stage(g);
      for (let e = 0; e < perRoom; e++) {
        const en = enemyAt(pickKind(), { room: g, minStart: 14, grids: sg, mask: sg.reachable(start.x, start.y) });
        if (en) spec.turrets.push(en);
      }
    }
    spec.timeLimit = Math.round((70 + 45 * rooms) / T.timeFactor);
    spec.par = Math.round(spec.timeLimit * 0.5);
  } else if (template === "collect") {
    const count = clamp(6 + Math.round(8 * x), 6, 16);
    for (let c = 0; c < count; c++) {
      const p = freePoint({ minStart: 6, spacing: 5 });
      if (!p) return null;
      spec.crystals.push(p);
    }
    spec.spawnEvery = Math.max(3.2, 9 - 5 * x);
    spec.maxAlive = clamp(Math.round(2 + 6 * x), 2, 9);
    spec.timeLimit = Math.round((60 + 7 * count) / T.timeFactor);
    spec.par = Math.round(spec.timeLimit * 0.5);
  } else if (template === "survive") {
    spec.surviveT = Math.round(40 + 35 * Math.min(1.3, x));
    spec.spawnEvery = Math.max(1.4, 5 - 3.2 * x);
    spec.maxAlive = clamp(Math.round(3 + 8 * x), 3, 12);
    spec.timeLimit = spec.surviveT;
    spec.par = spec.surviveT; // the 3rd star here is for taking at most one hit
  } else if (template === "escort") {
    const exit = { x: r.range(-half + 8, half - 8), y: half - 6 };
    const p = grid.path(start.x + 3, start.y + 2, exit.x, exit.y);
    if (!p || p.length < 6) return null;
    spec.goal = exit;
    spec.convoy = { x: start.x + 3, y: start.y + 2, path: thin(p), speed: 2.4 + 1.2 * Math.min(1, x), hp: 8 };
    const L = grid.pathLength(start.x + 3, start.y + 2, exit.x, exit.y);
    spec.pathLength = Math.round(L);
    spec.spawnEvery = Math.max(3, 8 - 4.5 * x);
    spec.maxAlive = clamp(Math.round(2 + 6 * x), 2, 8);
    spec.timeLimit = Math.round(L / spec.convoy.speed + 60);
    spec.par = Math.round(L / spec.convoy.speed + 12);
  } else if (template === "boss") {
    const bw = Math.ceil(n / 10);
    spec.boss = {
      x: 0,
      y: half * 0.35,
      hp: Math.round(32 + 11 * bw + 20 * Math.max(0, x - 1)),
      speed: 2.2 + 0.25 * bw,
      world: bw,
    };
    spec.timeLimit = Math.round((150 + 6 * bw) / T.timeFactor);
    spec.par = Math.round(spec.timeLimit * 0.45);
  }

  // World extras: sand slows, conveyors push. Never on the start.
  if (mods.sand) {
    for (let z = 0; z < 4; z++) {
      const p = freePoint({ minStart: 10, spacing: 10 });
      if (p) spec.zones.push({ kind: "sand", x: p.x, y: p.y, w: r.range(8, 14), h: r.range(6, 12) });
    }
  }
  if (mods.conveyors) {
    for (let z = 0; z < 3; z++) {
      const p = freePoint({ minStart: 10, spacing: 12 });
      if (!p) continue;
      const along = r.next() < 0.5;
      const s = (r.next() < 0.5 ? -1 : 1) * (3 + 2 * Math.min(1, x));
      spec.zones.push({ kind: "conveyor", x: p.x, y: p.y, w: along ? 16 : 4, h: along ? 4 : 16, vx: along ? s : 0, vy: along ? 0 : s });
    }
  }
  if (mods.wind) spec.wind = { strength: 1.6 + 1.6 * Math.min(1, x), turn: r.range(0.05, 0.12), angle: r.range(0, 6.28) };
  // the lava floor shrinks only where nothing has to be reached near the edge
  if (mods.shrink && ["arena", "survive", "boss"].includes(template)) spec.shrink = { from: half, to: Math.max(14, half * 0.45) };

  // A* check: every place the player must reach (or the convoy must cross) has a path.
  for (const p of spec.checkpoints.concat(spec.crystals)) if (!grid.path(start.x, start.y, p.x, p.y)) return null;
  for (const s of spec.switches) {
    const sg = stage(s.id - 1);
    if (!sg.path(start.x, start.y, s.x, s.y)) return null;
  }
  if (spec.goal && !stage(rooms).path(start.x, start.y, spec.goal.x, spec.goal.y)) return null;
  for (const w of spec.waves) for (const e of w) if (!grid.path(start.x, start.y, e.x, e.y)) return null;
  return spec;
}

function thin(path) {
  // keep every other point; the convoy follows them with a lookahead
  const out = path.filter((_, i) => i % 2 === 1 || i === path.length - 1);
  return out.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]);
}

function addLayout(r, layout, template, half, walls, keepClear, x) {
  const clearOf = (cx, cy, w, h) =>
    keepClear.every(([kx, ky, kr]) => {
      const dx = Math.max(Math.abs(kx - cx) - w / 2, 0),
        dy = Math.max(Math.abs(ky - cy) - h / 2, 0);
      return dx * dx + dy * dy > (kr + TANK_R) * (kr + TANK_R);
    });
  const area = (2 * half) * (2 * half);
  const add = (w, h, edge = 4) => {
    for (let k = 0; k < 30; k++) {
      const cx = Math.round(r.range(-half + edge + w / 2, half - edge - w / 2));
      const cy = Math.round(r.range(-half + edge + h / 2, half - edge - h / 2));
      if (!clearOf(cx, cy, w, h)) continue;
      // keep a lane between blocks so the map stays open
      if (walls.some((o) => Math.abs(o.x - cx) < (o.w + w) / 2 + 3 && Math.abs(o.y - cy) < (o.h + h) / 2 + 3)) continue;
      walls.push({ x: cx, y: cy, w, h });
      return true;
    }
    return false;
  };
  const denser = template === "race" || template === "escort" ? 0.8 : 1;
  if (layout === "open") {
    const count = Math.round((area / 260) * (0.5 + 0.4 * x) * denser);
    for (let k = 0; k < count; k++) add(r.int(2, 5) * 2, r.int(1, 2) * 2);
  } else if (layout === "crates") {
    const count = Math.round((area / 150) * (0.6 + 0.4 * x) * denser);
    for (let k = 0; k < count; k++) add(r.int(1, 3) * 2, r.int(1, 3) * 2);
  } else if (layout === "rooms") {
    // long office walls with doorways, plus desks
    const lines = Math.round((half / 12) * denser);
    for (let k = 0; k < lines; k++) {
      const horiz = r.next() < 0.5;
      const len = r.int(6, Math.max(7, Math.floor(half / 3))) * 2;
      if (horiz) add(len, 1.2);
      else add(1.2, len);
    }
    const desks = Math.round((area / 400) * (0.5 + 0.5 * x));
    for (let k = 0; k < desks; k++) add(4, 2);
  } else if (layout === "rocks") {
    const count = Math.round((area / 320) * (0.6 + 0.4 * x) * denser);
    for (let k = 0; k < count; k++) add(r.int(2, 4) * 2, r.int(2, 4) * 2);
  } else if (layout === "pillars") {
    const step = 12;
    for (let px = -half + 10; px <= half - 10; px += step) {
      for (let py = -half + 10; py <= half - 10; py += step) {
        if (r.next() < 0.75 && clearOf(px, py, 3, 3)) walls.push({ x: px, y: py, w: 3, h: 3 });
      }
    }
  }
}
