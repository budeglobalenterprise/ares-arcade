// Rules added on 2026-12-25: dash, barrels, mouse aim, the warning before an enemy fires, old checkpoints.
//   node --test 21_ghost_companion/rover_game/tests/game_rules.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { levelSpec } from "../game/levels.js";
import { createGame, restoreGame, snapshot, step, botInput, bossOf, BOSSES, DASH } from "../game/engine.js";

const run = (s, secs, input = {}) => {
  const ev = [];
  for (let i = 0; i < secs * 60; i++) ev.push(...step(s, 1 / 60, typeof input === "function" ? input(i) : input));
  return ev;
};
const barrel = (id, x, y) => ({ id, x, y, fuse: -1 });

test("a dash moves the tank, can't be hurt, and recharges", () => {
  const s = createGame(levelSpec(1));
  const p = s.player,
    y0 = p.y;
  s.shells.push({ id: 999, owner: "e", x: p.x + 1.5, y: p.y + 1, vx: -1, vy: 0, ttl: 1, dmg: 1, big: false });
  step(s, DASH.secs / 2, { dash: true });
  assert.equal(p.hp, p.maxHp);
  run(s, 0.3);
  assert.ok(p.y - y0 > 4);
  assert.ok(!run(s, 0.1, { dash: true }).some((e) => e.type === "dash"), "still recharging");
});

test("barrels roll when pushed, chain when shot, and hurt enemies", () => {
  const s = createGame(levelSpec(1));
  const p = s.player;
  s.barrels = [barrel(-1, p.x, p.y + 3)];
  run(s, 1, { throttle: 1 });
  assert.ok(s.barrels[0].y > p.y + 1.9);
  const g = createGame(levelSpec(1));
  g.barrels = [barrel(-1, g.player.x, g.player.y + 8), barrel(-2, g.player.x, g.player.y + 12)];
  const ev = run(g, 1, (i) => ({ fire: i < 2 }));
  assert.equal(ev.filter((e) => e.type === "barrel").length, 2);
  assert.equal(g.player.hp, g.player.maxHp, "far enough away");
});

test("the turret follows the mouse", () => {
  const s = createGame(levelSpec(1));
  run(s, 1, { aimAt: [s.player.x + 10, s.player.y] });
  assert.ok(Math.abs(s.player.turret + Math.PI / 2) < 0.02);
});

test("no enemy fires without warning first", () => {
  const s = createGame(levelSpec(31), { mode: "auto" });
  s.player.maxHp = s.player.hp = 99;
  const warned = new Map();
  let shots = 0;
  for (let i = 0; i < 1500 && s.status === "playing"; i++) {
    for (const e of s.enemies) warned.set(e.id, e.warn > 0 ? (warned.get(e.id) || 0) + 1 : 0);
    for (const ev of step(s, 1 / 60)) if (ev.type === "fire" && ev.owner === "e") {
      shots++;
      const e = s.enemies.find((q) => q.x === ev.x && q.y === ev.y);
      assert.ok(e && warned.get(e.id) >= 25, "about 0.45 s of glow");
    }
  }
  assert.ok(shots > 3);
});

test("a checkpoint saved before these rules still loads", () => {
  const spec = levelSpec(5);
  const old = snapshot(createGame(spec));
  delete old.barrels;
  delete old.strikes;
  for (const k of ["dashT", "dashCd", "dashDir"]) delete old.player[k];
  const s = restoreGame(old, spec);
  run(s, 1, { throttle: 1, dash: true });
  assert.ok(Number.isFinite(s.player.x) && s.player.dashCd > 0);
});

test("a boss that charges into a wall is stunned, and then even its front takes damage", () => {
  const s = createGame(levelSpec(10));
  const b = s.enemies[0],
    p = s.player;
  Object.assign(b, { spawnT: 0, x: 0, y: 10, yaw: Math.PI, moveCd: 0 });
  Object.assign(p, { x: 0, y: -20 });
  const types = [];
  for (let i = 0; i < 240 && !(b.act && b.act.stage === "stun"); i++) {
    if (b.act && b.act.stage === "run") p.x = 12; // out of the lane
    types.push(...step(s, 1 / 60).map((e) => e.type));
  }
  assert.ok(types.includes("bossMove") && types.includes("stun"));
  assert.equal(p.hp, p.maxHp, "stepping aside is enough");
  Object.assign(b, { x: 0, y: 0 }); // off the wall it hit, so there is room for a shell in front of it
  const hp = b.hp;
  const [hx, hy] = [-Math.sin(b.yaw), Math.cos(b.yaw)];
  s.shells.push({ id: 999, owner: "p", x: b.x + hx * 3.5, y: b.y + hy * 3.5, vx: -hx * 20, vy: -hy * 20, ttl: 1, dmg: 1, big: false });
  step(s, 1 / 30);
  assert.equal(b.hp, hp - 2);
});

test("mortar rounds land on whoever stands still, and miss whoever leaves the circle", () => {
  for (const throttle of [0, 1]) {
    const s = createGame(levelSpec(1));
    s.strikes.push({ id: 999, x: s.player.x, y: s.player.y, r: 2.7, t: 1.25 });
    assert.equal(run(s, 1.4, { throttle }).filter((e) => e.type === "strike").length, 1);
    assert.equal(s.player.hp, s.player.maxHp - (throttle ? 0 : 1));
  }
});

test("every world's boss uses all its own moves, and can be beaten", () => {
  assert.equal(new Set(BOSSES.map((b) => b.name)).size, 10);
  for (let w = 1; w <= 10; w++) {
    const spec = levelSpec(10 * w);
    const s = createGame(spec, { mode: "auto" });
    s.player.hp = s.player.maxHp = 99;
    const used = new Set();
    let fought = 0;
    while (s.status === "playing" && fought < 200) {
      const hold = used.size < bossOf(spec).moves.length;
      for (const e of step(s, 1 / 30, hold ? {} : botInput(s))) if (e.type === "bossMove") used.add(e.move);
      fought += 1 / 30;
    }
    assert.deepEqual([...used].sort(), [...bossOf(spec).moves].sort(), `boss ${w}`);
    assert.equal(s.status, "won", `boss ${w}`);
  }
});
