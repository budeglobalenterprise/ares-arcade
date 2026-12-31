// Rover Arcade view: draws an engine state with three.js. Takes THREE as an argument (the page loads
// three.min.js like the sim does; Node smoke tests pass the npm package), and never changes the state.
// Textures, models and world themes are in look.js, what surrounds the arena in scenery.js, and the effects that
// both games use in ../../shared.
//
// Engine (x, y) is three.js (x, -z); engine yaw is rotation.y.

import { WORLDS } from "./levels.js";
import { KINDS, shrinkHalf } from "./engine.js";
import { circleHitsRect } from "./grid.js";
import { THEMES, PAINTS, shade, paintTexture, tankParts, chaserGeo, barrelGeo, truckGeo } from "./look.js";
import { makeScenery, VOLUME } from "./scenery.js";
import { kitMaterial } from "../../shared/models.js";
import { makePicture, makeParticles, makeQuality, useTone, FLAME, SMOKE, SPARK, CHIP } from "../../shared/gfx.js";

export const PICKUP_COLOURS = {
  rapid: 0xfacc15,
  spread: 0xf97316,
  shield: 0x38bdf8,
  repair: 0x22c55e,
  emp: 0xa855f7,
  magnet: 0xec4899,
  nitro: 0xef4444,
};

export function createView(THREE, canvas, opts = {}) {
  const renderer = opts.renderer || new THREE.WebGLRenderer({ canvas, antialias: true });
  useTone(THREE, renderer, 1);
  if (renderer.shadowMap) {
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  }
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 900);
  const level = new THREE.Group();
  scene.add(level);
  const hemi = new THREE.HemisphereLight(0xffffff, 0x8a8f98, 1.6);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xffefd2, 2.2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.05;
  scene.add(sun);
  scene.add(sun.target);
  const head = new THREE.SpotLight(0xfff7d6, 0, 60, 0.55, 0.5, 1);
  scene.add(head);
  scene.add(head.target);
  const flash = new THREE.PointLight(0xffc36b, 0, 26, 1.2); // muzzle flashes and explosions share it
  scene.add(flash);
  const near = new THREE.PointLight(0xfff1dc, 0, 9, 1.4); // in dark worlds, so your own tank stays easy to see
  scene.add(near);
  for (const l of [hemi, sun, head, flash, near]) l.layers.enableAll();
  const picture = opts.renderer ? null : makePicture(THREE, renderer, { volume: VOLUME, lens: 0.55, bloom: 0.8 }); // null: drawn plainly, as on Low
  const scenery = makeScenery(THREE, scene, renderer, picture);
  if (picture) {
    picture.feed(scenery.uniforms);
    picture.grade.rayPower.value = 0.2;
    picture.grade.sat.value = 1.12;
  }

  const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.75, metalness: 0.1, ...extra });
  const basic = (color, extra = {}) => new THREE.MeshBasicMaterial({ color, ...extra });
  const hot = (color, k = 3) => new THREE.Color(color).multiplyScalar(k); // brighter than white, so it blooms
  const glow = (color, opacity = 1) => basic(color, { transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false });
  const put = (o, x, y, h = 0) => {
    o.position.set(x, h, -y);
    return o;
  };
  const dummy = new THREE.Object3D();
  const tint = new THREE.Color();

  // ---------------------------------------------------------------- models (each baked once)
  const geos = new Map();
  const geo = (key, make) => {
    if (!geos.has(key)) geos.set(key, make());
    return geos.get(key);
  };
  const ball = new THREE.SphereGeometry(1, 10, 8);

  function unit(parts, scale = 1) {
    const g = new THREE.Group();
    const m = kitMaterial(THREE, { panel: 0.62, wear: 0.55 });
    const mesh = (geometry) => {
      const o = new THREE.Mesh(geometry, m);
      o.castShadow = o.receiveShadow = true;
      return o;
    };
    const hull = new THREE.Group(); // pitches and rolls on its own; the group itself only turns
    g.add(hull);
    hull.add(mesh(parts.body));
    if (parts.turret) {
      const tur = new THREE.Group();
      tur.position.y = parts.turretY;
      const barrel = mesh(parts.barrel);
      const muzzle = new THREE.Mesh(ball, glow(0xff5a36, 0.9));
      muzzle.position.set(0, 0.1, -parts.tip);
      muzzle.visible = false;
      tur.add(mesh(parts.turret), barrel, muzzle);
      hull.add(tur);
      Object.assign(g.userData, { turret: tur, barrel, muzzle });
    }
    Object.assign(g.userData, { hull, mat: m, scale, recoil: 0, tip: parts.tip || 0, trackX: null, trackY: null });
    return g;
  }

  const ENEMY = {
    tank: [0xc43a31, 0xdc4a3c, 0x1f2937, 1],
    turret: [0xc43a31, 0xb93a30, 0x1f2937, 1],
    heavy: [0x6b2230, 0x8a2b3b, 0xf59e0b, 1.3],
    mortar: [0xb4530f, 0xd9701f, 0xfacc15, 1.05],
    boss: [0x4c1d95, 0x6d28d9, 0xf0abfc, 2.4],
  };
  function enemyModel(kind) {
    if (kind === "chaser") return unit({ body: geo("chaser", () => chaserGeo(THREE)) });
    const [hull, top, trim, scale] = ENEMY[kind] || ENEMY.tank;
    const g = unit(geo(kind, () => tankParts(THREE, hull, top, trim, kind)), scale);
    if (kind === "boss") {
      // a glowing exhaust at the back: the weak point
      const ex = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.42, 0.24), basic(0xf43f5e));
      ex.position.set(0, 0.7, 1.32);
      g.userData.hull.add(ex);
      g.userData.exhaust = ex;
    }
    if (kind === "heavy") {
      const bar = new THREE.Group();
      const back = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.24), basic(0x0b1220, { transparent: true, opacity: 0.75, depthTest: false }));
      const fill = new THREE.Mesh(new THREE.PlaneGeometry(1.8, 0.15), basic(0xfb7185, { depthTest: false, transparent: true }));
      back.renderOrder = 5;
      fill.renderOrder = 6;
      bar.add(back, fill);
      bar.position.y = 2.2;
      g.add(bar);
      Object.assign(g.userData, { bar, fill });
    }
    return g;
  }

  // ---------------------------------------------------------------- instanced effects
  // Fire, smoke, sparks and dust fly by themselves (shared/gfx.js). Marks on the floor: one draw call each, oldest ones reused.
  function pool(geometry, material, n) {
    const m = new THREE.InstancedMesh(geometry, material, n);
    m.frustumCulled = false;
    dummy.position.set(0, -50, 0);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < n; i++) {
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, tint.setHex(0xffffff));
    }
    scene.add(m);
    return { m, n, next: 0 };
  }
  const flat = (w, h) => new THREE.PlaneGeometry(w, h).rotateX(-Math.PI / 2);
  const decal = (opacity) => basic(0xffffff, { transparent: true, opacity, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const tracks = pool(flat(0.36, 0.5), decal(0.2), 900);
  const scorch = pool(new THREE.CircleGeometry(1, 20).rotateX(-Math.PI / 2), decal(0.28), 40);
  const pools = [tracks, scorch];
  const see = picture ? Object.fromEntries(["hasScene", "tScene", "tDepth", "uPixel", "camNear", "camFar"].map((k) => [k, picture.scene[k]])) : { hasScene: { value: 0 }, tScene: { value: null }, tDepth: { value: null }, uPixel: { value: new THREE.Vector2(1, 1) }, camNear: { value: 0.1 }, camFar: { value: 900 } };
  const dust = makeParticles(THREE, { max: 2600, uniforms: { ...see, hazeTint: scenery.uniforms.haze } });
  scene.add(dust.mesh);

  function stamp(p, x, y, yaw, size, colour) {
    dummy.position.set(x, 0.03 + (p === scorch ? 0.005 : 0), -y);
    dummy.rotation.set(0, yaw, 0);
    dummy.scale.set(size, 1, size);
    dummy.updateMatrix();
    p.m.setMatrixAt(p.next, dummy.matrix);
    p.m.setColorAt(p.next, tint.setHex(colour));
    p.m.instanceMatrix.needsUpdate = p.m.instanceColor.needsUpdate = true;
    p.next = (p.next + 1) % p.n;
  }
  function wipe(p) {
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < p.n; i++) p.m.setMatrixAt(i, dummy.matrix);
    p.m.instanceMatrix.needsUpdate = true;
  }

  // Bright bits glow and are drawn out as they fly, dark ones are chips of metal.
  function burst(x, y, colour, count, speed = 8, size = 1, h = 0.8) {
    tint.setHex(colour);
    const dark = Math.max(tint.r, tint.g, tint.b) < 0.1;
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2,
        v = speed * (0.3 + Math.random());
      dust.emit(dark ? CHIP : SPARK, x, h, -y, Math.cos(a) * v, 2 + Math.random() * speed, Math.sin(a) * v, 0.35 + Math.random() * 0.6, size * (0.4 + Math.random()) * (dark ? 0.13 : 0.055), tint, 0.6, 20);
    }
  }
  function puff(x, y, count, size = 1, colour = 0x6b7280, h = 0.8, spread = 1) {
    tint.setHex(colour);
    for (let i = 0; i < count; i++) dust.emit(SMOKE, x + (Math.random() - 0.5) * spread, h, -y + (Math.random() - 0.5) * spread, (Math.random() - 0.5) * 2, 1 + Math.random() * 2, (Math.random() - 0.5) * 2, 0.8 + Math.random() * 1.1, size * (0.6 + Math.random() * 0.6), tint, 1.4, -0.6);
  }
  const FIRE = new THREE.Color(1, 1, 1);
  function blaze(x, y, count, size, speed, h = 0.8) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2,
        v = speed * Math.random();
      dust.emit(FLAME, x + Math.cos(a) * size * 0.3, h + Math.random() * size * 0.4, -y + Math.sin(a) * size * 0.3, Math.cos(a) * v, 1 + Math.random() * speed * 0.8, Math.sin(a) * v, 0.45 + Math.random() * 0.75, size * (0.6 + Math.random() * 0.7), FIRE, 2.2, -2.5);
    }
  }

  // shock waves: a ring that opens on the floor, and a fireball
  const rings = Array.from({ length: 8 }, () => {
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1, 56).rotateX(-Math.PI / 2), glow(0xffffff));
    const core = new THREE.Mesh(ball, glow(0xffffff));
    ring.visible = core.visible = false;
    scene.add(ring, core);
    return { ring, core, t: 1, r: 1 };
  });
  let ringNext = 0;
  function wave(x, y, r, colour, fire = true) {
    const w = rings[ringNext++ % rings.length];
    put(w.ring, x, y, 0.12);
    put(w.core, x, y, 0.9);
    w.ring.material.color.setHex(colour);
    w.core.material.color.setHex(fire ? 0xffb347 : colour);
    w.t = 0;
    w.r = r;
    w.fire = fire;
  }
  function light(x, y, colour, power) {
    put(flash, x, y, 2.2);
    flash.color.setHex(colour);
    flash.intensity = Math.max(flash.intensity, power);
  }
  function explosion(x, y, big, colour = 0xf97316) {
    blaze(x, y, big ? 26 : 12, big ? 2 : 1.15, big ? 9 : 5.5);
    burst(x, y, 0xfff1b8, big ? 26 : 12, big ? 15 : 10, big ? 1.3 : 0.9);
    burst(x, y, colour, big ? 40 : 18, big ? 13 : 9, big ? 1.6 : 1);
    burst(x, y, 0x292e37, big ? 18 : 8, big ? 11 : 8, big ? 1.8 : 1.1);
    puff(x, y, big ? 14 : 7, big ? 2.4 : 1.4, 0x4a4541, 1.4, big ? 4 : 1.6);
    wave(x, y, big ? 7.5 : 3.6, 0xffd08a);
    light(x, y, 0xffa94d, big ? 60 : 30);
    stamp(scorch, x, y, 0, big ? 2.6 : 1.4, 0x0a0a0a);
  }

  // ---------------------------------------------------------------- level geometry
  let world = WORLDS[0];
  let theme = THEMES[1];
  let spec = null;
  const lava = [];
  const gateMeshes = new Map();
  const cpMeshes = [];
  const swMeshes = [];
  const crystalMeshes = [];
  const conveyorArrows = [];
  let goalMesh = null;
  const textures = new Map();
  const surface = (kind, colour) => {
    const k = `${kind}:${colour}`;
    if (!textures.has(k)) textures.set(k, paintTexture(THREE, kind, colour));
    return textures.get(k);
  };

  function clearGroup(g) {
    while (g.children.length) {
      const o = g.children.pop();
      o.traverse((c) => {
        if (c.geometry && c.geometry !== ball && !scenery.keep.has(c.geometry)) c.geometry.dispose();
        if (c.isInstancedMesh) c.dispose();
        if (c.material && c.material.dispose && !c.userData.keep) c.material.dispose(); // keep: used again in the next level
      });
    }
  }

  // a box whose texture keeps its size on the wall whatever the box measures (one tile = 3 units)
  function wallBox(w, h, d, m) {
    const g = new THREE.BoxGeometry(w, h, d);
    const uv = g.attributes.uv;
    const size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const [a, b] = size[Math.floor(i / 4)];
      uv.setXY(i, uv.getX(i) * Math.max(1, Math.round(a / 3)), uv.getY(i) * (b === h ? 1 : Math.max(1, Math.round(b / 3))));
    }
    const o = new THREE.Mesh(g, m);
    o.castShadow = o.receiveShadow = true;
    return o;
  }

  // weather: points that fall (or rise) in a box around the player and wrap round
  const WEATHER = {
    snow: { n: 900, c: 0xffffff, size: 0.16, v: [1.5, -5, 0.8] },
    rain: { n: 900, c: 0xaecbe8, size: 0.12, v: [4, -38, 2] },
    sand: { n: 380, c: 0xf3d9a0, size: 0.16, v: [15, -0.6, 5] },
    dust: { n: 120, c: 0xf5f0e0, size: 0.1, v: [0.6, -0.2, 0.4] },
    embers: { n: 320, c: 0xff8a3c, k: 4, size: 0.18, v: [1.2, 3.4, 0.6] },
    motes: { n: 260, c: 0xe9a8ff, k: 3, size: 0.16, v: [0.5, 1.1, 0.3] },
  };
  let weather = null;
  function setWeather(kind) {
    if (weather) {
      scene.remove(weather.m);
      weather.m.geometry.dispose();
      weather.m.material.dispose();
      weather = null;
    }
    const w = WEATHER[kind];
    if (!w) return;
    const g = new THREE.BufferGeometry();
    const p = new Float32Array(w.n * 3);
    for (let i = 0; i < w.n; i++) [p[3 * i], p[3 * i + 1], p[3 * i + 2]] = [(Math.random() - 0.5) * 70, Math.random() * 22, (Math.random() - 0.5) * 70];
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const pm = new THREE.PointsMaterial({ color: hot(w.c, w.k || 0.9), size: kind === "rain" ? 0.9 : w.size, transparent: true, opacity: 0.75, depthWrite: false });
    pm.onBeforeCompile = (s) => { // round flakes, and rain as thin lines
      s.fragmentShader = s.fragmentShader.replace("#include <logdepthbuf_fragment>", `#include <logdepthbuf_fragment>\nvec2 at = abs(gl_PointCoord - 0.5); diffuseColor.a *= ${kind === "rain" ? "smoothstep(0.035, 0.0, at.x) * smoothstep(0.5, 0.1, at.y) * 0.55" : "smoothstep(0.5, 0.2, length(at))"};`);
    };
    pm.customProgramCacheKey = () => `drop${kind === "rain"}`;
    const m = new THREE.Points(g, pm);
    m.frustumCulled = false;
    scene.add(m);
    weather = { m, w };
  }
  function runWeather(dt, x, z) {
    if (!weather) return;
    const { m, w } = weather;
    const a = m.geometry.attributes.position.array;
    const wrap = (v, c, half) => (v < c - half ? v + 2 * half : v > c + half ? v - 2 * half : v);
    for (let i = 0; i < a.length; i += 3) {
      a[i] = wrap(a[i] + w.v[0] * dt, x, 35);
      a[i + 1] = wrap(a[i + 1] + w.v[1] * dt, 11, 11);
      a[i + 2] = wrap(a[i + 2] + w.v[2] * dt, z, 35);
    }
    m.geometry.attributes.position.needsUpdate = true;
  }

  function load(newSpec) {
    spec = newSpec;
    world = WORLDS[(newSpec.world - 1) % WORLDS.length];
    theme = THEMES[world.id] || THEMES[1];
    clearGroup(level);
    clearEntities();
    gateMeshes.clear();
    cpMeshes.length = swMeshes.length = crystalMeshes.length = lava.length = conveyorArrows.length = 0;
    const night = !!spec.mods.night;
    const dim = night ? 0.4 : { 8: 0.65, 9: 0.6, 10: 0.7 }[world.id] || 1;
    hemi.intensity = night ? 0.8 : dim < 1 ? 1.1 : 0.42;
    sun.intensity = night ? 1.7 : 5 * dim;
    sun.color.setHex(night ? 0xaec6ff : world.id === 9 ? 0xffb48a : world.id === 10 ? 0xd9b8ff : 0xffefd2);
    near.intensity = dim < 1 ? 9 : 0;
    head.intensity = night ? 320 : dim < 0.8 ? 14 : 0;
    const H = spec.half;
    sun.position.set(H * 0.95, 46, H * 0.55);
    sun.target.position.set(0, 0, 0);
    const sc = sun.shadow.camera;
    sc.left = sc.bottom = -H * 1.25;
    sc.right = sc.top = H * 1.25;
    sc.far = 260;
    sc.updateProjectionMatrix();

    // what surrounds the arena, then its floor
    const place = scenery.build(level, spec, world, theme, sun, hemi, dim);
    dust.uniforms.sunTint.value.copy(sun.color).multiplyScalar(sun.intensity * 0.28);
    dust.uniforms.skyTint.value.copy(scenery.uniforms.haze.value).lerp(scenery.uniforms.top.value, 0.4).multiplyScalar(0.55);
    dust.uniforms.haze.value.set(scenery.uniforms.fogNear.value, scenery.uniforms.fogFar.value);
    const ground = theme.ground || world.floor;
    const ft = surface(theme.floor, ground);
    const fg = new THREE.PlaneGeometry(2 * H, 2 * H).rotateX(-Math.PI / 2);
    const tiles = Math.round(H / 5); // one tile = 10 units
    const fuv = fg.attributes.uv;
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * tiles, fuv.getY(i) * tiles);
    const floor = new THREE.Mesh(fg, scenery.relief(mat(ft ? 0xffffff : ground, { map: ft, roughness: place.puddles ? 0.7 : place.mirror ? 0.55 : 0.93, metalness: 0 }), { bump: place.bump, size: theme.floor === "sand" ? 2.6 : 1.4, shade: true }));
    floor.receiveShadow = true;
    level.add(floor);

    // walls: textured sides, a paler cap and a thin line of the world's accent colour under it
    const wt = surface(theme.wall, world.wall);
    const wm = scenery.relief(mat(wt ? 0xffffff : world.wall, { map: wt, roughness: theme.wall === "panel" || theme.wall === "tech" ? 0.42 : 0.85, metalness: theme.wall === "tech" || theme.wall === "hazard" ? 0.45 : 0.05 }), { bump: theme.wall === "rock" || theme.wall === "stone" ? 1 : 0.35, size: 0.9 });
    if (theme.wall === "ice") Object.assign(wm, { roughness: 0.15, transparent: true, opacity: 0.9 });
    const cap = scenery.relief(mat(shade(world.wall, night || world.id >= 9 ? 1.25 : 1.45), { roughness: 0.6, metalness: 0.2 }), { bump: 0.3, size: 0.9 });
    const trim = basic(hot(theme.accent, night || world.id >= 9 ? 3.2 : 1));
    const wall = (x, y, w, d, h) => {
      level.add(put(wallBox(w, h, d, wm), x, y, h / 2));
      const line = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, 0.09, d + 0.06), trim);
      level.add(put(line, x, y, h - 0.06));
      const c = new THREE.Mesh(new THREE.BoxGeometry(w + 0.2, 0.16, d + 0.2), cap);
      c.castShadow = c.receiveShadow = true;
      level.add(put(c, x, y, h + 0.06));
    };
    for (const [x, y, w, d] of [[0, H + 0.5, 2 * H + 2, 1], [0, -H - 0.5, 2 * H + 2, 1], [H + 0.5, 0, 1, 2 * H], [-H - 0.5, 0, 1, 2 * H]]) wall(x, y, w, d, 2.0);
    for (const w of spec.walls) wall(w.x, w.y, w.w, w.h, w.w < 1.7 || w.h < 1.7 ? 2.6 : 2.2);

    setWeather(theme.weather);

    for (const g of spec.gates) {
      const m = put(new THREE.Mesh(new THREE.BoxGeometry(g.w, 2.4, g.h), mat(0xef4444, { emissive: 0xef4444, emissiveIntensity: 0.5, transparent: true, opacity: 0.8 })), g.x, g.y, 1.2);
      level.add(m);
      gateMeshes.set(g.id, m);
    }
    for (const z of spec.zones) {
      const m = new THREE.Mesh(flat(z.w, z.h), z.kind === "sand" ? basic(0xb45309, { transparent: true, opacity: 0.4, depthWrite: false }) : mat(0x1f2937));
      level.add(put(m, z.x, z.y, 0.02));
      if (z.kind !== "conveyor") continue;
      const n = Math.round(Math.max(z.w, z.h) / 3);
      for (let i = 0; i < n; i++) {
        const a = new THREE.Mesh(new THREE.CircleGeometry(0.75, 3).rotateX(-Math.PI / 2).rotateY(Math.PI / 2), basic(0xfacc15));
        a.rotation.y = Math.atan2(-z.vx, z.vy); // point along the belt
        level.add(a);
        conveyorArrows.push({ m: a, z, i, n });
      }
    }
    for (const [i, c] of spec.checkpoints.entries()) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.6, 0.2, 8, 32), basic(0x22d3ee));
      ring.position.set(c.x, 2.9, -c.y);
      const label = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 14, 24, 1, true), glow(0x22d3ee, 0.16));
      label.material.side = THREE.DoubleSide;
      label.position.set(c.x, 7, -c.y);
      level.add(ring, label);
      cpMeshes.push({ ring, label, i });
    }
    for (const sw of spec.switches) {
      const pad = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.6, 0.4, 18), mat(0x334155, { emissive: 0xf59e0b, emissiveIntensity: 0 }));
      pad.position.set(sw.x, 0.2, -sw.y);
      const knob = new THREE.Mesh(new THREE.SphereGeometry(0.6, 12, 10), mat(0xf59e0b, { emissive: 0xf59e0b, emissiveIntensity: 0.5 }));
      knob.position.set(sw.x, 0.8, -sw.y);
      level.add(pad, knob);
      swMeshes.push({ pad, knob });
    }
    goalMesh = null;
    if (spec.goal) {
      goalMesh = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 2.4, 14, 24, 1, true), glow(0x22c55e, 0.3));
      goalMesh.material.side = THREE.DoubleSide;
      goalMesh.position.set(spec.goal.x, 7, -spec.goal.y);
      level.add(goalMesh);
    }
    for (const c of spec.crystals) {
      const m = new THREE.Mesh(new THREE.OctahedronGeometry(0.8), mat(0x67e8f9, { emissive: 0x0891b2, emissiveIntensity: 1, roughness: 0.15 }));
      m.scale.set(0.8, 1.25, 0.8);
      put(m, c.x, c.y, 1.2);
      level.add(m);
      crystalMeshes.push(m);
    }
    if (spec.shrink) {
      const lt = surface("rock", 0xea580c);
      for (let k = 0; k < 4; k++) {
        const m = new THREE.Mesh(flat(1, 1), basic(lt ? 0xffffff : 0xea580c, { map: lt, transparent: true, opacity: 0.9, depthWrite: false }));
        m.position.y = 0.05;
        level.add(m);
        lava.push(m);
      }
    }
  }

  // ---------------------------------------------------------------- entities
  const ents = new Map(); // id -> mesh
  let player = null,
    convoy = null,
    shieldBubble = null,
    paint = PAINTS[0],
    shake = 0,
    fovKick = 0;
  // where the shot will go: a faint line from the barrel to the first thing in its way
  const sight = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 1).translate(0, 0, -0.5), glow(0xffffff, 0.35));
  const sightDot = new THREE.Mesh(new THREE.RingGeometry(0.28, 0.4, 20).rotateX(-Math.PI / 2), glow(0xffffff, 0.8));
  sight.userData.noMirror = sightDot.userData.noMirror = true;
  scene.add(sight, sightDot);

  const shellGeo = new THREE.CapsuleGeometry(0.17, 0.75, 3, 8).rotateX(Math.PI / 2);
  const shellMats = { p: basic(hot(0xffe27a, 4)), e: basic(hot(0xff5244, 4)), P: basic(hot(0xfdd047, 5)), E: basic(hot(0xf472b6, 5)) };
  const haloMats = { p: glow(0xfacc15, 0.35), e: glow(0xef4444, 0.4), P: glow(0xfb923c, 0.5), E: glow(0xec4899, 0.45) };

  function clearEntities() {
    for (const m of ents.values()) scene.remove(m);
    ents.clear();
    pools.forEach(wipe);
    dust.clear();
    for (const r of rings) (r.t = 1), (r.ring.visible = r.core.visible = false);
    if (player) scene.remove(player);
    if (convoy) scene.remove(convoy);
    player = convoy = null;
    flash.intensity = shake = fovKick = 0;
  }

  function setPaint(id) {
    paint = PAINTS.find((q) => q.id === id) || PAINTS[0];
    if (player) scene.remove(player);
    player = null;
  }

  function ensurePlayer() {
    if (player) return player;
    player = unit(geo(`player:${paint.id}`, () => tankParts(THREE, paint.hull, paint.top, paint.trim)));
    shieldBubble = new THREE.Mesh(new THREE.IcosahedronGeometry(2.1, 2), glow(0x38bdf8, 0.28));
    shieldBubble.position.y = 0.9;
    player.add(shieldBubble);
    scene.add(player);
    return player;
  }

  // where a charging boss is about to go
  const lane = new THREE.Mesh(new THREE.PlaneGeometry(6, 1).rotateX(-Math.PI / 2).translate(0, 0, -0.5), basic(0xef4444, { transparent: true, opacity: 0.4, depthWrite: false }));
  lane.visible = false;
  scene.add(lane);

  const camPos = new THREE.Vector3(0, 20, 20);
  const camLook = new THREE.Vector3();
  let first = true;

  function muzzleFlash(x, y, yaw, tip, scale, colour) {
    const fx = x - Math.sin(yaw) * tip * scale,
      fy = y + Math.cos(yaw) * tip * scale;
    burst(fx, fy, colour, 6, 7, 0.6 * scale, 1.2 * scale);
    blaze(fx, fy, 3, 0.4 * scale, 2, 1.1 * scale);
    puff(fx, fy, 2, 0.8 * scale, 0xb8bec9, 1.2 * scale, 0.3);
    light(fx, fy, colour, 14 * scale);
  }

  function handleEvents(events, s) {
    for (const e of events) {
      if (e.type === "explode") {
        explosion(e.x, e.y, e.big, e.kind === "chaser" ? 0xfb923c : 0xf97316);
        shake = Math.max(shake, e.kind === "boss" ? 1.6 : e.big ? 0.9 : 0.4);
        if (e.kind === "boss") for (let i = 0; i < 5; i++) explosion(e.x + (Math.random() - 0.5) * 7, e.y + (Math.random() - 0.5) * 7, i < 2);
      } else if (e.type === "barrel") {
        explosion(e.x, e.y, true, 0xfb7a2b);
        shake = Math.max(shake, 0.8);
      } else if (e.type === "strike") {
        explosion(e.x, e.y, true, 0xf87171);
        shake = Math.max(shake, 0.35);
      } else if (e.type === "stun") {
        burst(e.x, e.y, 0xfde047, 26, 12, 1, 1.6);
        puff(e.x, e.y, 10, 2, 0xa8a29e, 1, 4);
        shake = Math.max(shake, 1.1);
      } else if (e.type === "bossMove") wave(e.x, e.y, 6, 0xf0abfc, false);
      else if (e.type === "blast") {
        explosion(e.x, e.y, true, 0xfde047);
        wave(e.x, e.y, e.r + 1.5, 0xfde047, false);
        shake = Math.max(shake, 1.1);
      } else if (e.type === "fire") {
        const u = e.owner === "p" ? player : [...ents.values()].find((m) => m.userData.turret && Math.abs(m.position.x - e.x) < 0.6 && Math.abs(m.position.z + e.y) < 0.6);
        if (u) {
          u.userData.recoil = 1;
          const yaw = e.owner === "p" ? s.player.turret : u.rotation.y + u.userData.turret.rotation.y;
          muzzleFlash(e.x, e.y, yaw, u.userData.tip, u.userData.scale, e.owner === "p" ? 0xffd166 : 0xff7b54);
        }
        if (e.owner === "p") shake = Math.max(shake, 0.1);
      } else if (e.type === "special") {
        if (player) player.userData.recoil = 2;
        muzzleFlash(e.x, e.y, s.player.turret, 2.1, 2, 0xfde047);
        shake = Math.max(shake, 0.5);
      } else if (e.type === "dash") {
        puff(e.x, e.y, 9, 1.5, 0xd6d3d1, 0.4, 1.6);
        fovKick = 1;
      } else if (e.type === "playerHit") {
        burst(e.x, e.y, 0xef4444, 14, 8);
        puff(e.x, e.y, 4, 1.4, 0x27272a, 1.2);
        light(e.x, e.y, 0xef4444, 30);
        shake = Math.max(shake, 0.8);
      } else if (e.type === "lose") {
        if (s.player.hp <= 0) explosion(s.player.x, s.player.y, true);
      } else if (e.type === "hit" || e.type === "weakSpot") {
        burst(e.x, e.y, e.type === "weakSpot" ? 0xf43f5e : 0xfde68a, 9, 7, 0.8, 1.2);
      } else if (e.type === "clang") burst(e.x, e.y, 0xfbbf24, 9, 8, 0.5, 1.6);
      else if (e.type === "puff") burst(e.x, e.y, 0xb0b5bf, 5, 4, 0.5, 1);
      else if (e.type === "shieldBlock") wave(e.x, e.y, 3, 0x38bdf8, false);
      else if (e.type === "crystal") burst(e.x, e.y, 0x67e8f9, 14, 6);
      else if (e.type === "powerup") {
        burst(e.x, e.y, PICKUP_COLOURS[e.kind], 14, 6);
        wave(e.x, e.y, 3.5, PICKUP_COLOURS[e.kind], false);
      } else if (e.type === "checkpoint" || e.type === "switch") {
        burst(e.x, e.y, 0x22d3ee, 20, 8);
        wave(e.x, e.y, 5, 0x22d3ee, false);
      } else if (e.type === "convoyHit") burst(e.x, e.y, 0xef4444, 10, 6);
    }
  }

  // recoil, hull lean and track marks for anything on tracks
  function animate(m, x, y, yaw, dt) {
    const u = m.userData;
    u.recoil = Math.max(0, u.recoil - dt * 5);
    if (u.barrel) u.barrel.position.z = 0.4 * Math.min(1, u.recoil) ** 2;
    if (dt <= 0) return;
    const [hx, hy] = [-Math.sin(yaw), Math.cos(yaw)];
    if (u.px === undefined) Object.assign(u, { px: x, py: y, pyaw: yaw, sp: 0, lean: 0, dip: 0 });
    const sp = ((x - u.px) * hx + (y - u.py) * hy) / dt;
    const turn = Math.atan2(Math.sin(yaw - u.pyaw), Math.cos(yaw - u.pyaw)) / dt;
    const k = 1 - Math.exp(-dt * 8);
    const acc = Math.max(-1, Math.min(1, (sp - u.sp) * 0.25));
    u.sp += (sp - u.sp) * k;
    u.dip += (acc * 0.13 + 0.05 * Math.min(1, u.recoil) - u.dip) * k;
    u.lean += (Math.max(-1, Math.min(1, (turn * u.sp) / 22)) * -0.09 - u.lean) * k;
    u.hull.rotation.x = u.dip;
    u.hull.rotation.z = u.lean;
    Object.assign(u, { px: x, py: y, pyaw: yaw });
    if (u.turret && (u.trackX === null || Math.hypot(x - u.trackX, y - u.trackY) > 0.55 * u.scale)) {
      if (u.trackX !== null) for (const sd of [-1, 1]) stamp(tracks, x + hy * sd * 0.98 * u.scale, y - hx * sd * 0.98 * u.scale, yaw, u.scale, theme.floor === "ice" ? 0x7ba3c4 : 0x15120f);
      u.trackX = x;
      u.trackY = y;
    }
  }

  function syncEntities(s, dt) {
    const seen = new Set();
    for (const e of s.enemies) {
      seen.add(e.id);
      let m = ents.get(e.id);
      if (!m) {
        m = enemyModel(e.kind);
        scene.add(m);
        ents.set(e.id, m);
        if (e.spawnT > 0) wave(e.x, e.y, KINDS[e.kind].r * 2.2, 0xf87171, false);
      }
      const u = m.userData;
      m.position.set(e.x, 0, -e.y);
      m.rotation.y = e.yaw;
      if (e.kind === "chaser") {
        u.hull.rotation.y = s.t * 9;
        u.hull.position.y = 0.15 + 0.12 * Math.sin(s.t * 8 + e.id);
      } else if (e.kind !== "turret") animate(m, e.x, e.y, e.yaw, dt);
      else {
        u.recoil = Math.max(0, u.recoil - dt * 5);
        u.barrel.position.z = 0.4 * Math.min(1, u.recoil) ** 2;
      }
      if (u.turret) {
        u.turret.rotation.y = e.turret - e.yaw;
        const w = e.warn || 0;
        u.muzzle.visible = w > 0;
        u.muzzle.scale.setScalar(0.12 + 0.34 * w);
      }
      const grow = e.spawnT > 0 ? 1 - e.spawnT / 0.6 : 1;
      m.scale.setScalar(u.scale * Math.max(0.05, grow));
      u.mat.emissive.setHex(e.flash > 0 ? 0xffffff : 0x000000);
      u.mat.emissiveIntensity = e.flash > 0 ? 0.7 : 0;
      if (u.exhaust) u.exhaust.material.color.setHex(Math.sin(s.t * 10) > 0 ? 0xf43f5e : 0xffa0b4);
      if (u.bar) {
        u.bar.visible = e.hp < e.maxHp;
        u.bar.rotation.y = Math.atan2(camPos.x - e.x, camPos.z + e.y) - e.yaw;
        const f = Math.max(0.01, e.hp / e.maxHp);
        u.fill.scale.x = f;
        u.fill.position.set(-0.9 * (1 - f), 0, 0.01);
      }
      // a badly hurt one smokes
      if (e.maxHp > 1 && e.hp <= e.maxHp / 3 && dt > 0 && Math.random() < dt * 9) puff(e.x, e.y, 1, u.scale, 0x27272a, 1.4 * u.scale, 0.6);
    }
    for (const b of s.barrels || []) {
      seen.add(b.id);
      let m = ents.get(b.id);
      if (!m) {
        m = unit({ body: geo("barrel", () => barrelGeo(THREE)) });
        scene.add(m);
        ents.set(b.id, m);
      }
      m.position.set(b.x, 0, -b.y);
      m.userData.mat.emissive.setHex(b.fuse >= 0 ? 0xffffff : 0x000000);
    }
    const boss = s.enemies.find((e) => e.act && e.act.move === "charge" && e.act.stage === "wind");
    lane.visible = !!boss;
    if (boss) {
      put(lane, boss.x, boss.y, 0.07);
      lane.rotation.y = boss.yaw;
      lane.scale.z = 41;
      lane.material.opacity = boss.act.t < 0.45 ? 0.6 : 0.3;
    }
    // mortar rounds: a red circle that fills up, and the round coming down at the end
    for (const q of s.strikes || []) {
      seen.add(q.id);
      let m = ents.get(q.id);
      if (!m) {
        m = new THREE.Group();
        const red = (opacity) => basic(0xef4444, { transparent: true, opacity, depthWrite: false });
        const rim = new THREE.Mesh(geo("rim", () => new THREE.RingGeometry(0.9, 1, 36).rotateX(-Math.PI / 2)), red(0.95));
        const fill = new THREE.Mesh(geo("disc", () => new THREE.CircleGeometry(1, 36).rotateX(-Math.PI / 2)), red(0.38));
        const round = new THREE.Mesh(shellGeo, shellMats.e);
        rim.scale.setScalar(q.r);
        round.rotation.x = Math.PI / 2;
        round.scale.setScalar(2);
        m.add(rim, fill, round);
        Object.assign(m.userData, { fill, round, t0: q.t });
        put(m, q.x, q.y, 0.08);
        scene.add(m);
        ents.set(q.id, m);
      }
      m.userData.fill.scale.setScalar(Math.max(0.01, q.r * (1 - q.t / m.userData.t0)));
      m.userData.round.position.y = 1 + q.t * 45;
    }
    for (const sh of s.shells) {
      seen.add(sh.id);
      let m = ents.get(sh.id);
      if (!m) {
        const k = sh.owner === "p" ? (sh.big ? "P" : "p") : sh.big ? "E" : "e";
        m = new THREE.Mesh(shellGeo, shellMats[k]);
        const halo = new THREE.Mesh(ball, haloMats[k]);
        halo.scale.set(0.34, 0.34, 0.95);
        m.add(halo);
        if (sh.big) m.scale.setScalar(sh.owner === "p" ? 2.4 : 2);
        m.rotation.y = Math.atan2(-sh.vx, sh.vy);
        scene.add(m);
        ents.set(sh.id, m);
      }
      m.position.set(sh.x, 1.15, -sh.y);
      if (sh.big && dt > 0 && Math.random() < 0.5) puff(sh.x, sh.y, 1, 0.9, sh.owner === "p" ? 0xfbbf24 : 0xbe5a8c, 1.1, 0.3);
    }
    for (const u of s.pickups) {
      seen.add(u.id);
      let m = ents.get(u.id);
      if (!m) {
        const c = PICKUP_COLOURS[u.type];
        m = new THREE.Group();
        const gem = new THREE.Mesh(geo("gem", () => new THREE.OctahedronGeometry(0.75)), mat(c, { emissive: c, emissiveIntensity: 0.7, roughness: 0.2 }));
        const beam = new THREE.Mesh(geo("beam", () => new THREE.CylinderGeometry(0.75, 1.1, 5, 16, 1, true).translate(0, 2.5, 0)), glow(c, 0.22));
        m.add(gem, beam);
        m.userData.gem = gem;
        scene.add(m);
        ents.set(u.id, m);
      }
      m.position.set(u.x, 0, -u.y);
      m.userData.gem.position.y = 1.2 + 0.3 * Math.sin(s.t * 3 + u.id);
      m.userData.gem.rotation.y = s.t * 2;
      m.visible = u.ttl > 3 || Math.sin(s.t * 18) > 0; // blinks before it goes
    }
    for (const [id, m] of ents) {
      if (!seen.has(id)) {
        scene.remove(m);
        ents.delete(id);
      }
    }
  }

  function drawSight(s) {
    const p = s.player;
    sight.visible = sightDot.visible = s.status === "playing";
    if (!sight.visible) return;
    const [dx, dy] = [-Math.sin(p.turret), Math.cos(p.turret)];
    const walls = (s.rt && s.rt.walls) || spec.walls;
    let d = 2,
      on = false;
    for (; d < 34; d += 0.5) {
      const x = p.x + dx * d,
        y = p.y + dy * d;
      if (Math.abs(x) > spec.half || Math.abs(y) > spec.half || walls.some((w) => circleHitsRect(x, y, 0.2, w))) break;
      if (s.enemies.some((e) => e.spawnT <= 0 && Math.hypot(e.x - x, e.y - y) < KINDS[e.kind].r + 0.2) || (s.barrels || []).some((b) => Math.hypot(b.x - x, b.y - y) < 0.9)) {
        on = true;
        break;
      }
    }
    put(sight, p.x + dx * 2, p.y + dy * 2, 0.25);
    sight.rotation.y = p.turret;
    sight.scale.z = Math.max(0.01, d - 2);
    put(sightDot, p.x + dx * d, p.y + dy * d, 0.27);
    sight.material.color.setHex(on ? 0xff6b5e : 0xffffff);
    sightDot.material.color.setHex(on ? 0xff3b30 : 0xffffff);
    sightDot.scale.setScalar(on ? 2 + 0.3 * Math.sin(s.t * 12) : 1);
  }

  // ---------------------------------------------------------------- per frame
  function sync(s, events = [], dt = 1 / 60, pose = null) {
    const p = ensurePlayer();
    handleEvents(events, s);
    const pl = pose || s.player;
    p.position.set(pl.x, 0, -pl.y);
    p.rotation.y = pl.yaw;
    p.userData.turret.rotation.y = s.player.turret - pl.yaw;
    animate(p, pl.x, pl.y, pl.yaw, dt);
    const dead = s.status === "lost" && s.player.hp <= 0;
    p.visible = !dead && !(s.player.inv > 0 && Math.sin(s.t * 40) > 0.3);
    shieldBubble.visible = s.pw.shield > 0;
    shieldBubble.material.opacity = 0.22 + 0.1 * Math.sin(s.t * 6);
    if (dt > 0 && s.status === "playing") {
      const back = [pl.x + Math.sin(pl.yaw) * 1.4, pl.y - Math.cos(pl.yaw) * 1.4];
      if (s.player.dashT > 0 || s.pw.nitro > 0) puff(...back, 1, 1.2, s.pw.nitro > 0 ? 0xfb923c : 0xd6d3d1, 0.5, 0.8);
      else if (Math.abs(s.player.speed) > 4 && Math.random() < dt * 12) puff(...back, 1, 0.6, shade(theme.land, 1.3), 0.2, 1.4);
      if (s.player.hp <= 1 && Math.random() < dt * 9) puff(pl.x, pl.y, 1, 1, 0x27272a, 1.3, 0.5);
    }
    syncEntities(s, dt);
    drawSight(s);
    // objectives
    cpMeshes.forEach(({ ring, label, i }) => {
      const next = i === s.cp;
      ring.visible = i >= s.cp;
      label.visible = next;
      ring.material.color.setHex(next ? 0x22d3ee : 0x64748b);
      ring.rotation.y = next ? s.t * 2 : 0;
    });
    swMeshes.forEach(({ pad, knob }, i) => {
      const done = i < s.sw,
        next = i === s.sw;
      knob.material.color.setHex(done ? 0x22c55e : next ? 0xf59e0b : 0x475569);
      knob.material.emissive.setHex(done ? 0x22c55e : next ? 0xf59e0b : 0x000000);
      knob.position.y = 0.8 + (next ? 0.25 * Math.sin(s.t * 5) : 0);
      pad.material.emissiveIntensity = next ? 0.5 + 0.4 * Math.sin(s.t * 5) : 0;
    });
    for (const [id, m] of gateMeshes) {
      if (s.gatesOpen.includes(id)) m.position.y = Math.max(-1.3, m.position.y - dt * 3);
    }
    if (goalMesh) {
      const ready = spec.template !== "puzzle" || s.sw >= spec.switches.length;
      goalMesh.material.opacity = ready ? 0.3 + 0.12 * Math.sin(s.t * 4) : 0.06;
    }
    s.crystals.forEach((c, i) => {
      const m = crystalMeshes[i];
      if (!m) return;
      m.visible = !c.taken;
      m.position.set(c.x, 1.3 + 0.3 * Math.sin(s.t * 2.5 + i), -c.y);
      m.rotation.y = s.t * 1.5 + i;
    });
    for (const a of conveyorArrows) {
      const { z, i, n } = a;
      const along = Math.abs(z.vx) > 0;
      const L = along ? z.w : z.h;
      const f = (((i / n) * L + s.t * (z.vx || z.vy)) % L + L) % L - L / 2;
      a.m.position.set(z.x + (along ? f : 0), 0.06, -(z.y + (along ? 0 : f)));
    }
    if (s.convoy) {
      if (!convoy) {
        convoy = unit({ body: geo("truck", () => truckGeo(THREE)) });
        scene.add(convoy);
      }
      convoy.position.set(s.convoy.x, 0, -s.convoy.y);
      convoy.rotation.y = s.convoy.yaw;
      convoy.visible = !s.convoy.done;
      if (s.convoy.hp <= 3 && dt > 0 && Math.random() < dt * 8) puff(s.convoy.x, s.convoy.y, 1, 1.3, 0x27272a, 2, 0.8);
    }
    if (lava.length) {
      const H = spec.half,
        sh = shrinkHalf(s),
        band = H - sh;
      const set = (m, x, y, w, h) => {
        m.visible = band > 0.05;
        m.position.x = x;
        m.position.z = -y;
        m.scale.set(Math.max(0.01, w), 1, Math.max(0.01, h));
        const uv = m.geometry.attributes.uv; // one tile = 8 units however far the lava has come
        [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([u, v], i) => uv.setXY(i, (x + (u - 0.5) * w) / 8, (y + (v - 0.5) * h) / 8));
        uv.needsUpdate = true;
      };
      set(lava[0], 0, sh + band / 2, 2 * H, band);
      set(lava[1], 0, -sh - band / 2, 2 * H, band);
      set(lava[2], sh + band / 2, 0, band, 2 * sh);
      set(lava[3], -sh - band / 2, 0, band, 2 * sh);
      for (const m of lava) m.material.opacity = 0.82 + 0.12 * Math.sin(s.t * 3);
    }
    // effects
    dust.tick(dt);
    scenery.update(dt, camPos.x, camPos.z, sun);
    if (dt > 0) {
      runWeather(dt, pl.x, -pl.y);
    }
    for (const r of rings) {
      if (r.t >= 1) continue;
      r.t += dt / 0.42;
      const f = Math.min(1, r.t);
      r.ring.visible = f < 1;
      r.core.visible = f < 0.55 && r.fire;
      r.ring.scale.setScalar(Math.max(0.01, r.r * (1 - (1 - f) ** 3)));
      r.ring.material.opacity = 0.9 * (1 - f);
      r.core.scale.setScalar(r.r * (0.25 + 0.4 * f));
      r.core.material.opacity = Math.max(0, 0.85 - f * 1.6);
    }
    flash.intensity *= Math.exp(-dt * 13);
    // chase camera: behind the hull, looking a little towards where the turret points
    const [hx, hy] = [-Math.sin(pl.yaw), Math.cos(pl.yaw)];
    const [tx, ty] = [-Math.sin(s.player.turret), Math.cos(s.player.turret)];
    const dist = opts.camDist || 11.5,
      height = opts.camHeight || 8;
    const want = new THREE.Vector3(pl.x - hx * dist, height, -(pl.y - hy * dist));
    const look = new THREE.Vector3(pl.x + hx * 5 + tx * 2.5, 0.5, -(pl.y + hy * 5 + ty * 2.5));
    const k = first ? 1 : 1 - Math.exp(-dt * 5);
    first = false;
    camPos.lerp(want, k);
    camLook.lerp(look, k);
    shake = Math.max(0, shake - dt * 2.4);
    fovKick = Math.max(0, fovKick - dt * 2);
    const fov = 60 + 9 * Math.max(fovKick, s.pw.nitro > 0 ? 0.6 : 0);
    if (Math.abs(fov - camera.fov) > 0.05) {
      camera.fov += (fov - camera.fov) * Math.min(1, dt * 10);
      camera.updateProjectionMatrix();
    }
    camera.position.copy(camPos);
    if (shake > 0 && dt > 0) camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake));
    camera.lookAt(camLook);
    camera.updateMatrixWorld();
    near.position.set(pl.x - hx * 1.5, 4, -(pl.y - hy * 1.5));
    head.position.set(pl.x + hx, 2.4, -(pl.y + hy));
    head.target.position.set(pl.x + tx * 16, 0, -(pl.y + ty * 16));
  }

  // The picture chain draws see-through things in a second pass, so they live on layer 1. Those that the floor
  // mirrors too (fire, smoke, shells) are also on layer 2; solid things (layer 0) always are in the mirror.
  const sort = (o) => {
    const m = o.material;
    if (!m || o.userData.clear === m.transparent) return;
    o.layers.set((o.userData.clear = m.transparent) ? 1 : 0);
    if (m.transparent && m.depthTest && !o.userData.noMirror) o.layers.enable(2);
  };
  const mirrorFloor = () => scenery.reflect(camera);
  let rich = false,
    clock = 0;
  function render() {
    scene.traverse(sort);
    if (rich) return picture.render(scene, camera, scenery.sun, (clock += 1 / 60), mirrorFloor);
    camera.layers.enableAll();
    renderer.render(scene, camera);
  }

  function resize(w, h) {
    [wide, high] = [w, h];
    if (renderer.setSize) renderer.setSize(w, h, false);
    camera.aspect = w / Math.max(1, h);
    camera.updateProjectionMatrix();
  }

  // engine point -> pixel position on the canvas (for floating score numbers)
  function project(x, y, h, w, hgt) {
    const v = new THREE.Vector3(x, h, -y).project(camera);
    return [(v.x * 0.5 + 0.5) * w, (-v.y * 0.5 + 0.5) * hgt, v.z < 1];
  }

  // pixel on the canvas -> engine point at shell height (for the mouse). Above the horizon: far away.
  function pick(px, py, w, h) {
    const d = new THREE.Vector3((px / w) * 2 - 1, 1 - (py / h) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    const t = d.y < -0.02 ? Math.min(200, (camera.position.y - 1.1) / -d.y) : 200;
    return [camera.position.x + d.x * t, -(camera.position.z + d.z * t)];
  }

  // which way a point lies from the middle of the screen: 0 = up (ahead), + = to the right
  function bearing(x, y) {
    const v = new THREE.Vector3(x, 1, -y).applyMatrix4(camera.matrixWorldInverse);
    return Math.atan2(v.x, -v.z - 11);
  }

  // How much is drawn: "auto" steps down by itself when frames take too long.
  let wide = 0,
    high = 0;
  const quality = makeQuality(
    opts.graphics,
    (step) => {
      rich = !!picture && step.name !== "low";
      if (renderer.setPixelRatio) renderer.setPixelRatio(Math.min(step.ratio, globalThis.devicePixelRatio || 1));
      if (wide && renderer.setSize) renderer.setSize(wide, high, false);
      sun.castShadow = !step.last;
      scenery.detail(rich ? step.name : "low");
      if (rich) picture.detail(step.name === "high");
    },
    opts.phone,
  );

  function resetCamera() {
    first = true;
  }

  return { scene, camera, load, sync, render, resize, project, pick, bearing, setPaint, pace: quality.pace, setGraphics: quality.set, resetCamera, get entityCount() { return ents.size; } };
}
