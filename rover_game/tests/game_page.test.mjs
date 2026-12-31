// Smoke test for the arcade page (../game/arcade.html) with a fake DOM and a stub WebGL renderer: the
// title-screen demo runs, a level starts from the keyboard, the HUD fills in, M switches to auto mode,
// a hidden tab pauses the game (and checkpoints it), a level played to the end shows the result screen
// and is saved, and the world map opens. Needs the three
// package (npm i --no-save three@0.160.0 in 21_ghost_companion/rover_game); skipped when it isn't installed.
//
//   node --test 21_ghost_companion/rover_game/tests/game_page.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const GAME = join(HERE, "..", "game");

let THREE = null;
try {
  THREE = await import("three");
} catch {
  THREE = null;
}

function fakeDom() {
  const els = new Map();
  const ctx2d = new Proxy({}, { get: (t, k) => (k in t ? t[k] : () => {}), set: (t, k, v) => ((t[k] = v), true) });
  const make = (id = "") => {
    const cls = new Set();
    const el = {
      id,
      style: {},
      textContent: "",
      innerHTML: "",
      value: "1",
      width: 170,
      height: 170,
      offsetWidth: 1,
      tagName: "DIV",
      onclick: null,
      classList: {
        add: (c) => cls.add(c),
        remove: (c) => cls.delete(c),
        contains: (c) => cls.has(c),
        toggle: (c, on) => ((on ?? !cls.has(c)) ? cls.add(c) : cls.delete(c)),
      },
      get firstElementChild() {
        return (el._child ||= make());
      },
      getContext: () => ctx2d,
      getBoundingClientRect: () => ({ width: 800, height: 450, left: 0, top: 0 }),
      click: () => el.onclick && el.onclick(),
      appendChild: () => {},
      querySelector: () => make(),
      remove: () => {},
      addEventListener: () => {},
      set className(v) {
        cls.clear();
        for (const c of String(v).split(/\s+/).filter(Boolean)) cls.add(c);
      },
      get className() {
        return [...cls].join(" ");
      },
    };
    return el;
  };
  const byId = (id) => {
    if (!els.has(id)) els.set(id, make(id));
    return els.get(id);
  };
  const screens = ["titleScreen", "mapScreen", "shopScreen", "trophyScreen", "profileScreen", "pauseScreen", "resultScreen", "timeScreen", "scoresScreen"];
  byId("titleScreen").classList.add("show");
  const docListeners = {};
  const document = {
    hidden: false,
    body: make("body"),
    getElementById: byId,
    createElement: () => make(),
    querySelectorAll: (sel) =>
      sel === ".screen" ? screens.map(byId) : sel.split(",").map((s) => byId(s.trim().replace(/^#/, ""))),
    addEventListener: (t, f) => ((docListeners[t] ||= []).push(f)),
  };
  return { document, byId, docListeners, isShown: (id) => byId(id).classList.contains("show") };
}

test("the arcade page runs: demo, play, HUD, auto mode, pause, result", { skip: !THREE && "three is not installed" }, async () => {
  const dom = fakeDom();
  const winListeners = {};
  const frames = [];
  let now = 0;
  const errors = [];
  class StubRenderer {
    constructor() {
      this.shadowMap = {};
    }
    render() {}
    setSize() {}
    setPixelRatio() {}
  }
  Object.assign(globalThis, {
    THREE: { ...THREE, WebGLRenderer: StubRenderer },
    document: dom.document,
    window: globalThis,
    innerWidth: 800,
    innerHeight: 450,
    devicePixelRatio: 1,
    addEventListener: (t, f) => ((winListeners[t] ||= []).push(f)),
    requestAnimationFrame: (f) => frames.push(f),
  });
  // the page's performance.now() is our clock
  const realPerf = globalThis.performance;
  Object.defineProperty(globalThis, "performance", { value: { now: () => now }, configurable: true });

  // the page's module, with ./x.js pointing at the files on disk
  const html = readFileSync(join(GAME, "arcade.html"), "utf-8");
  const src = html.match(/<script type="module">([\s\S]*?)<\/script>/)[1].replace(/"\.\/([a-z_]+)\.js"/g, (_, n) => JSON.stringify(pathToFileURL(join(GAME, `${n}.js`)).href));
  const file = join(mkdtempSync(join(tmpdir(), "arcade-")), "page.mjs");
  writeFileSync(file, src);
  try {
    await import(pathToFileURL(file).href);
    const tick = (n, ms = 1000 / 30) => {
      for (let i = 0; i < n; i++) {
        now += ms;
        const f = frames.shift();
        assert.ok(f, "the page keeps asking for frames");
        try {
          f(now);
        } catch (e) {
          errors.push(e);
          throw e;
        }
      }
    };
    const key = (type, code) => (winListeners[type] || []).forEach((f) => f({ code, target: { tagName: "BODY" }, preventDefault() {} }));
    const A = globalThis.Arcade;

    // title screen: the attract demo plays itself
    tick(90);
    assert.ok(A.game.t > 2, "demo runs");
    assert.ok(dom.isShown("titleScreen"));

    // play level 1 from the title screen, drive and shoot with the keyboard
    dom.byId("levelInput").value = "1";
    dom.byId("playBtn").click();
    assert.ok(!dom.isShown("titleScreen"), "title hidden");
    assert.equal(A.game.rt.spec.n, 1);
    key("keydown", "KeyW");
    key("keydown", "Space");
    tick(60);
    assert.ok(A.game.shots > 0, "Space fires");
    assert.ok(A.game.player.speed > 1, "W drives");
    assert.match(dom.byId("levelName").textContent, /^1\. /);
    assert.ok(dom.byId("objective").textContent.length > 0, "objective shown");
    assert.ok(dom.byId("hearts").textContent.includes("♥"), "hearts shown");
    key("keyup", "KeyW");

    // a hidden tab pauses; the timer freezes
    dom.document.hidden = true;
    dom.docListeners.visibilitychange.forEach((f) => f());
    assert.ok(dom.isShown("pauseScreen"), "hidden tab pauses");
    assert.equal(A.save.resume && A.save.resume.n, 1, "and checkpoints the level for a reload");
    const t0 = A.game.t;
    tick(30);
    assert.equal(A.game.t, t0, "paused game does not run");
    dom.document.hidden = false;
    dom.byId("resumeBtn").click();
    tick(5);
    assert.ok(A.game.t > t0, "resumed");

    // M: auto mode; the rover drives itself and the held fire key shoots, until the level ends
    key("keydown", "KeyM");
    assert.equal(A.game.mode, "auto");
    for (let i = 0; i < 4000 && A.game.status === "playing"; i++) tick(1);
    assert.notEqual(A.game.status, "playing", "level 1 ends in auto mode");
    key("keyup", "Space");
    await new Promise((r) => setTimeout(r, 1000)); // the page waits 0.9 s before the result screen
    tick(1);
    assert.ok(dom.isShown("resultScreen"), "result screen shown");
    assert.ok(dom.byId("resultScore").textContent.length > 0);

    // progress is saved; Next / Retry starts a level again; the world map opens
    assert.equal(A.save.levels[1].plays, 1);
    assert.equal(A.save.resume, null, "a finished level leaves nothing to resume");
    dom.byId("nextBtn").click();
    assert.equal(A.game.status, "playing");
    tick(10);
    A.showMap();
    assert.ok(dom.isShown("mapScreen"));
    // the garage sells an upgrade when there are coins; the trophies list opens
    A.save.coins = 1000;
    dom.byId("mapShopBtn").click();
    assert.ok(dom.isShown("shopScreen"));
    dom.byId("trophyBtn").click();
    assert.ok(dom.isShown("trophyScreen"));
    // G6 modes open: Daily Challenge plays, Time Attack lists the cleared level, the score table opens
    dom.byId("dailyBtn").click();
    assert.equal(A.game.status, "playing");
    assert.match(dom.byId("levelName").textContent, /^Daily Challenge /);
    tick(10);
    dom.byId("timeBtn").click();
    assert.ok(dom.isShown("timeScreen"));
    dom.byId("scoresBtn").click();
    assert.ok(dom.isShown("scoresScreen"));
    assert.ok(A.save.scores.length >= 1, "the finished level went in the high-score table");
    assert.deepEqual(errors, []);
  } finally {
    Object.defineProperty(globalThis, "performance", { value: realPerf, configurable: true });
  }
});
