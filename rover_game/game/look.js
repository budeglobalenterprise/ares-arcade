// Rover Arcade looks: the ground and wall textures (drawn on a canvas, no image files), the models and
// each world's theme. Used by render.js only; nothing here knows the game's rules.
import { bake as join, slab } from "../../shared/models.js";

// floor / wall: texture kinds below (ground: a floor colour of its own instead of the world's). What stands outside the arena is in scenery.js. top: sky colour overhead.
export const THEMES = {
  1: { floor: "grass", ground: 0x9cbc74, wall: "concrete", top: 0x3b82f6, accent: 0xfacc15, weather: null, land: 0x7f9f63 },
  2: { floor: "slabs", wall: "crate", top: 0x64748b, accent: 0xf59e0b, weather: "dust", land: 0x8d8778 },
  3: { floor: "tiles", wall: "panel", top: 0x60a5fa, accent: 0x0ea5e9, weather: null, land: 0x9ca3af },
  4: { floor: "sand", wall: "stone", top: 0x38a3d8, accent: 0xea580c, weather: "sand", land: 0xd9b26c },
  5: { floor: "ice", wall: "ice", top: 0x5aa9e6, accent: 0x0ea5e9, weather: "snow", land: 0xf1f7ff },
  6: { floor: "slabs", wall: "crate", top: 0x020617, accent: 0x22d3ee, weather: null, land: 0x111a2e },
  7: { floor: "plates", wall: "hazard", top: 0x57606f, accent: 0xfacc15, weather: "dust", land: 0x4b5563 },
  8: { floor: "slabs", wall: "concrete", top: 0x1e293b, accent: 0x38bdf8, weather: "rain", land: 0x475569 },
  9: { floor: "rock", wall: "rock", top: 0x1c0606, accent: 0xf97316, weather: "embers", land: 0x2a1512 },
  10: { floor: "grid", wall: "tech", top: 0x0b0630, accent: 0xe879f9, weather: "motes", land: 0x140f33 },
};

// Tank paints, earned with stars (nothing to buy). hull, turret, trim.
export const PAINTS = [
  { id: "olive", name: "Olive", stars: 0, hull: 0x5d7a2e, top: 0x71933a, trim: 0x38bdf8 },
  { id: "desert", name: "Desert", stars: 10, hull: 0xc99a52, top: 0xdab06a, trim: 0x7c2d12 },
  { id: "arctic", name: "Arctic", stars: 25, hull: 0xdfe8f2, top: 0xffffff, trim: 0x2563eb },
  { id: "racer", name: "Racer", stars: 50, hull: 0x1d4ed8, top: 0x2563eb, trim: 0xfacc15 },
  { id: "stealth", name: "Stealth", stars: 100, hull: 0x23272f, top: 0x323844, trim: 0xef4444 },
  { id: "gold", name: "Gold", stars: 200, hull: 0xd4a017, top: 0xf2c14e, trim: 0x111827 },
];

export function shade(hex, f) {
  const c = [hex >> 16, (hex >> 8) & 255, hex & 255].map((v) => Math.max(0, Math.min(255, Math.round(f <= 1 ? v * f : 255 - (255 - v) / f))));
  return (c[0] << 16) | (c[1] << 8) | c[2];
}
const css = (hex) => "#" + hex.toString(16).padStart(6, "0");

// One square tile of a surface. Returns null where there is no canvas (Node): plain colour is used then.
export function paintTexture(THREE, kind, colour) {
  if (typeof document === "undefined" || !document.createElement) return null;
  const S = 256; // drawn in these units, on four times as many dots
  const cv = document.createElement("canvas");
  cv.width = cv.height = 2 * S;
  const g = cv.getContext && cv.getContext("2d");
  if (!g) return null;
  g.scale(2, 2);
  const rect = (c, x, y, w, h, a = 1) => {
    g.globalAlpha = a;
    g.fillStyle = css(c);
    g.fillRect(x, y, w, h);
    g.globalAlpha = 1;
  };
  const line = (c, w, a, pts) => {
    g.globalAlpha = a;
    g.strokeStyle = css(c);
    g.lineWidth = w;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
    g.globalAlpha = 1;
  };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647); // the same tile every time
  const speckle = (n, max, dark, light, a) => {
    for (let i = 0; i < n; i++) rect(shade(colour, rnd() < 0.5 ? dark : light), rnd() * S, rnd() * S, 1 + rnd() * max, 1 + rnd() * max, a);
  };
  const dark = shade(colour, 0.72),
    lite = shade(colour, 1.35);
  const jag = (c, w, a) => {
    let x = rnd() * S,
      y = rnd() * S,
      t = rnd() * 6.28;
    const pts = [[x, y]];
    for (let i = 0; i < 7; i++) {
      t += rnd() * 1.6 - 0.8;
      pts.push([(x += Math.cos(t) * 22), (y += Math.sin(t) * 22)]);
    }
    line(c, w, a, pts);
  };
  rect(colour, 0, 0, S, S);
  if (kind === "grass") {
    speckle(260, 22, 0.88, 1.12, 0.22);
    for (let i = 0; i < 260; i++) {
      const x = rnd() * S,
        y = rnd() * S;
      line(shade(colour, rnd() < 0.6 ? 0.7 : 1.4), 1.5, 0.5, [[x, y], [x + rnd() * 5 - 2.5, y - 5 - rnd() * 4]]);
    }
  } else if (kind === "sand") {
    speckle(500, 3, 0.85, 1.25, 0.35);
    for (let k = 0; k < 8; k++) line(k % 2 ? dark : lite, 4, 0.16, Array.from({ length: 17 }, (_, i) => [i * 16, k * 32 + 10 + 7 * Math.sin((i / 16) * 6.283 + k)]));
  } else if (kind === "ice") {
    speckle(60, 40, 0.94, 1.3, 0.2);
    for (let i = 0; i < 9; i++) jag(i % 3 ? 0xffffff : dark, 1 + rnd() * 1.5, 0.55);
  } else if (kind === "rock") {
    speckle(420, 16, 0.7, 1.15, 0.28);
    for (let i = 0; i < 6; i++) {
      seed += 11;
      const at = seed;
      jag(0x7c2d12, 6, 0.5);
      seed = at;
      jag(0xf97316, 2, 0.85); // the same crack again, thinner: it glows inside
    }
  } else if (kind === "grid" || kind === "tech") {
    speckle(120, 14, 0.8, 1.2, 0.2);
    for (let i = 0; i <= 4; i++) {
      for (const [w, a] of [[7, 0.12], [2, 0.6]]) {
        line(0xa78bfa, w, a, [[i * 64, 0], [i * 64, S]]);
        line(0xa78bfa, w, a, [[0, i * 64], [S, i * 64]]);
      }
    }
    if (kind === "tech") for (let i = 0; i < 7; i++) rect(rnd() < 0.5 ? 0xe879f9 : 0x22d3ee, 12 + 64 * Math.floor(rnd() * 4), 14 + 64 * Math.floor(rnd() * 4), 26, 6, 0.9);
  } else if (kind === "crate") {
    for (let i = 0; i < 6; i++) {
      rect(shade(colour, 0.9 + rnd() * 0.35), 0, i * 43, S, 40);
      for (let k = 0; k < 6; k++) rect(dark, 0, i * 43 + rnd() * 40, S, 1, 0.25);
      rect(shade(colour, 0.45), 0, i * 43 + 40, S, 3);
    }
    for (const x of [0, S - 26]) rect(shade(colour, 1.2), x, 0, 26, S), rect(shade(colour, 0.5), x ? x - 3 : 26, 0, 3, S);
    for (const [x, y] of [[13, 20], [13, 236], [243, 20], [243, 236]]) rect(0x27272a, x - 3, y - 3, 6, 6);
  } else if (kind === "stone") {
    for (let j = 0; j < 4; j++) {
      for (let i = -1; i < 3; i++) {
        const x = i * 100 + (j % 2) * 50;
        rect(shade(colour, 0.85 + rnd() * 0.45), x + 3, j * 64 + 3, 94, 58);
      }
    }
    speckle(260, 5, 0.75, 1.3, 0.3);
  } else {
    // concrete, slabs, tiles, panel, plates, hazard: a surface with joints
    const n = { tiles: 4, slabs: 2, plates: 2, panel: 2, concrete: 1, hazard: 1 }[kind] || 2;
    const c = S / n;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        rect(shade(colour, (i + j) % 2 ? 0.94 : 1.08), i * c, j * c, c, c);
        rect(lite, i * c, j * c, c, 3, 0.5);
        rect(shade(colour, 0.5), i * c, (j + 1) * c - 3, c, 3, 0.6);
        rect(shade(colour, 0.5), (i + 1) * c - 3, j * c, 3, c, 0.6);
        if (kind === "plates") for (const [u, v] of [[10, 10], [c - 16, 10], [10, c - 16], [c - 16, c - 16]]) rect(shade(colour, 1.7), i * c + u, j * c + v, 6, 6);
      }
    }
    speckle(kind === "tiles" ? 90 : 320, kind === "tiles" ? 3 : 7, 0.82, 1.18, 0.25);
    if (kind === "concrete" || kind === "slabs") for (let i = 0; i < 3; i++) jag(shade(colour, 0.5), 1.4, 0.4);
    if (kind === "hazard") {
      for (let i = -1; i < 9; i++) {
        g.fillStyle = i % 2 ? "#facc15" : "#18181b";
        g.beginPath();
        g.moveTo(i * 32, S);
        g.lineTo(i * 32 + 32, S);
        g.lineTo(i * 32 + 74, S - 42);
        g.lineTo(i * 32 + 42, S - 42);
        g.fill();
      }
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// Several simple shapes baked into one geometry with vertex colours: a whole tank is three draw calls.
// part: [geometry, colour, x, y, z, rx, ry, rz, metal, roughness, own light]
export function bake(THREE, parts) {
  return join(THREE, parts.map(([g, c, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, m = 0.25, r = 0.6, e = 0]) => ({ g, c, at: [x, y, z], rot: [rx, ry, rz], m, r, e })));
}

// { body, turret, barrel, turretY, tip } for a tank-like unit, facing -z. tip: how far the muzzle is from the middle.
export function tankParts(THREE, hull, top, trim, kind = "tank") {
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const C = (r1, r2, h, n = 16) => new THREE.CylinderGeometry(r1, r2, h, n);
  const H = Math.PI / 2, heavy = kind === "heavy" || kind === "boss";
  const STEEL = [0x4b5058, 0.85, 0.42], DARK = [0x17191d, 0.4, 0.7], RUBBER = [0x141518, 0, 0.92], TRACK = [0x3a3632, 0.75, 0.55];
  const body = [], turret = [], barrel = [];
  // a painted part, or one of the materials above
  const put = (to, g, look, at, rot = [0, 0, 0]) => { const [c, m, r, e = 0] = Array.isArray(look) ? look : [look, 0.3, 0.58]; to.push({ g, c, at, rot, m, r, e }); };
  const box = (w, zf, zb) => [[-w, zf], [w, zf], [w, zb], [-w, zb]];

  // hull: a boat-shaped tub, sloped nose plate, engine deck with grilles
  put(body, slab(THREE, box(0.66, -0.92, 0.98), 0.2, box(0.74, -1.3, 1.2), 0.56), shade(hull, 0.8), [0, 0, 0]);
  put(body, slab(THREE, box(0.74, -1.3, 1.2), 0.56, box(0.7, -0.72, 1.14), 0.96), hull, [0, 0, 0]);
  put(body, B(1.16, 0.035, 0.62), shade(hull, 0.72), [0, 0.975, 0.78]);
  for (let i = 0; i < 7; i++) put(body, B(0.44, 0.03, 0.03), DARK, [-0.29, 1.0, 0.54 + i * 0.075]), put(body, B(0.44, 0.03, 0.03), DARK, [0.29, 1.0, 0.54 + i * 0.075]);
  put(body, C(0.13, 0.15, 0.04, 14), shade(hull, 0.9), [-0.36, 0.975, -0.5]); put(body, B(0.2, 0.05, 0.07), [0x0c1a24, 0.6, 0.12], [-0.36, 1.0, -0.64]); // driver's hatch and glass
  put(body, C(0.13, 0.15, 0.04, 14), shade(hull, 0.9), [0.36, 0.975, -0.5]);
  for (const s of [-1, 1]) {
    // tracks: links all the way round, wheels inside, rollers above
    const path = [], R = 0.27, zf = -0.98, zb = 0.98, straight = zb - zf, around = 2 * straight + 2 * Math.PI * R, n = 40;
    for (let i = 0; i < n; i++) { let d = (i / n) * around; if (d < straight) path.push([zf + d, 0.05, 0]); else if ((d -= straight) < Math.PI * R) path.push([zb + Math.sin(d / R) * R, 0.32 - Math.cos(d / R) * R, -d / R]); else if ((d -= Math.PI * R) < straight) path.push([zb - d, 0.59, 0]); else { d -= straight; path.push([zf - Math.sin(d / R) * R, 0.32 + Math.cos(d / R) * R, -d / R]); } }
    for (const [z, y, a] of path) put(body, B(0.36, 0.05, 0.105), TRACK, [s * 0.98, y, z], [a, 0, 0]), put(body, B(0.3, 0.035, 0.03), [0x2b2825, 0.7, 0.6], [s * 0.98, y + (a ? 0 : y < 0.3 ? -0.03 : 0.03), z], [a, 0, 0]);
    for (let i = 0; i < 5; i++) { const z = -0.72 + i * 0.36; put(body, C(0.185, 0.185, 0.3, 18), RUBBER, [s * 0.98, 0.265, z], [0, 0, H]); put(body, C(0.125, 0.125, 0.325, 16), shade(hull, 0.9), [s * 0.98, 0.265, z], [0, 0, H]); put(body, C(0.045, 0.045, 0.37, 8), STEEL, [s * 0.98, 0.265, z], [0, 0, H]); }
    for (const z of [zf, zb]) { put(body, C(0.215, 0.215, 0.26, 18), STEEL, [s * 0.98, 0.32, z], [0, 0, H]); for (let i = 0; i < 9; i++) { const a = (i / 9) * 6.283; put(body, B(0.29, 0.05, 0.05), STEEL, [s * 0.98, 0.32 + Math.sin(a) * 0.225, z + Math.cos(a) * 0.225], [-a, 0, 0]); } put(body, C(0.09, 0.09, 0.34, 10), shade(hull, 0.8), [s * 0.98, 0.32, z], [0, 0, H]); }
    // mudguards, skirt plates, boxes and tools
    put(body, B(0.46, 0.035, 2.42), shade(hull, 0.95), [s * 0.98, 0.68, 0]); put(body, B(0.46, 0.03, 0.26), shade(hull, 0.95), [s * 0.98, 0.62, -1.3], [-0.5, 0, 0]); put(body, B(0.46, 0.03, 0.2), shade(hull, 0.95), [s * 0.98, 0.63, 1.28], [0.5, 0, 0]);
    for (let i = 0; i < 4; i++) put(body, B(0.035, 0.27, 0.5), i === 3 ? shade(hull, 0.7) : heavy ? trim : shade(hull, 0.88), [s * 1.205, 0.56, -0.79 + i * 0.527]);
    put(body, B(0.3, 0.16, 0.56), shade(hull, 0.84), [s * 0.96, 0.78, 0.62]); put(body, B(0.28, 0.14, 0.4), shade(hull, 1.08), [s * 0.96, 0.77, 0.06]);
    put(body, C(0.022, 0.022, 0.72, 6), [0x7a5a36, 0, 0.85], [s * 0.86, 0.715, -0.62], [H, 0, 0]); put(body, B(0.1, 0.02, 0.12), STEEL, [s * 0.86, 0.715, -1.0]);
    put(body, C(0.065, 0.055, 0.09, 12), DARK, [s * 0.52, 0.84, -1.0], [H, 0, 0]); put(body, new THREE.CircleGeometry(0.052, 12), [0xfff1cf, 0, 0.3, 2.2], [s * 0.52, 0.84, -1.048], [0, Math.PI, 0]);
    put(body, B(0.14, 0.07, 0.03), [0xd3201c, 0, 0.35, 0.9], [s * 0.56, 0.78, 1.18]);
    put(body, C(0.055, 0.055, 0.36, 10), [0x5b4334, 0.7, 0.75], [s * 0.36, 0.72, 1.24], [H, 0, 0]); put(body, new THREE.CircleGeometry(0.045, 10), [0x050505, 0, 1], [s * 0.36, 0.72, 1.421]);
    put(body, new THREE.TorusGeometry(0.06, 0.02, 6, 12), STEEL, [s * 0.4, 0.46, -1.2], [0.3, 0, 0]);
  }
  put(body, new THREE.TorusGeometry(0.34, 0.018, 6, 20, Math.PI), [0x6b6660, 0.7, 0.5], [0, 0.77, -1.02], [-0.95, 0, 0]); // tow cable on the nose

  // turret: faceted sides, bustle, commander's hatch, grenade launchers, antennas
  const ringOf = (k, front, back) => [[-0.3 * k, front], [0.3 * k, front], [0.62 * k, front * 0.42], [0.62 * k, back * 0.62], [0.42 * k, back], [-0.42 * k, back], [-0.62 * k, back * 0.62], [-0.62 * k, front * 0.42]];
  put(turret, C(0.6, 0.62, 0.08, 24), DARK, [0, -0.08, 0]);
  put(turret, slab(THREE, ringOf(1.08, -0.74, 0.74), -0.05, ringOf(1.0, -0.68, 0.8), 0.14), top, [0, 0, 0]);
  put(turret, slab(THREE, ringOf(1.0, -0.68, 0.8), 0.14, ringOf(0.74, -0.42, 0.68), 0.36), shade(top, 1.06), [0, 0, 0]);
  put(turret, C(0.17, 0.19, 0.1, 16), shade(top, 0.82), [-0.2, 0.4, 0.16]); put(turret, C(0.14, 0.14, 0.03, 16), shade(top, 0.68), [-0.2, 0.46, 0.16]);
  for (let i = 0; i < 6; i++) { const a = i * 1.047; put(turret, B(0.06, 0.04, 0.025), [0x0c1a24, 0.6, 0.1], [-0.2 + Math.sin(a) * 0.185, 0.4, 0.16 - Math.cos(a) * 0.185], [0, -a, 0]); }
  put(turret, C(0.12, 0.13, 0.05, 14), shade(top, 0.8), [0.2, 0.38, 0.2]);
  put(turret, B(0.13, 0.12, 0.14), shade(top, 0.75), [0.24, 0.42, -0.2]); put(turret, B(0.09, 0.07, 0.01), [0x10324a, 0.7, 0.08], [0.24, 0.43, -0.274]); // sight
  put(turret, B(0.9, 0.2, 0.26), shade(top, 0.86), [0, 0.06, 0.88]); for (let i = 0; i < 6; i++) put(turret, B(0.015, 0.22, 0.015), STEEL, [-0.42 + i * 0.168, 0.12, 1.03]); for (const y of [0.02, 0.12, 0.22]) put(turret, B(0.88, 0.014, 0.014), STEEL, [0, y, 1.03]);
  put(turret, B(0.3, 0.14, 0.2), [0x6d6247, 0, 0.95], [-0.24, 0.2, 0.9]); put(turret, C(0.07, 0.07, 0.4, 10), [0x5a5f44, 0, 0.95], [0.2, 0.2, 0.9], [0, 0, H]); // packs
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) put(turret, C(0.035, 0.035, 0.14, 8), DARK, [s * (0.56 + i * 0.045), 0.17, -0.34 + i * 0.09], [-0.9, 0, s * -0.5]);
  put(turret, B(0.07, 0.05, 0.62), trim, [0.36, 0.375, 0.24]);
  put(turret, C(0.006, 0.014, 1.15, 5), DARK, [0.4, 0.92, 0.6]); put(turret, C(0.006, 0.012, 0.8, 5), DARK, [-0.42, 0.74, 0.58], [0.08, 0, 0.1]);
  put(turret, C(0.018, 0.018, 0.5, 8), DARK, [-0.2, 0.55, -0.16], [H, 0, 0]); put(turret, B(0.05, 0.08, 0.2), DARK, [-0.2, 0.54, 0.1]); // machine gun

  const L = heavy ? 1.5 : 1.35, r = heavy ? 0.12 : 0.078;
  if (kind === "mortar") {
    put(barrel, slab(THREE, box(0.3, -0.5, -0.1), 0.05, box(0.24, -0.62, -0.1), 0.5), shade(top, 0.75), [0, 0, 0]);
    put(barrel, C(0.27, 0.23, 1.1, 20), STEEL, [0, 0.5, -0.5], [-0.75, 0, 0]); put(barrel, C(0.32, 0.32, 0.16, 20), trim, [0, 0.86, -0.84], [-0.75, 0, 0]); put(barrel, C(0.21, 0.21, 0.02, 18), [0x050505, 0, 1], [0, 0.93, -0.905], [-0.75, 0, 0]);
  } else {
    const gun = (x) => {
      put(barrel, slab(THREE, box(0.2, -0.86, -0.5), -0.02, box(0.15, -0.8, -0.5), 0.26), shade(top, 0.78), [x, 0, 0]);
      put(barrel, C(r, r * 1.2, L, 16), [shade(top, 0.62), 0.55, 0.45], [x, 0.12, -0.7 - L / 2], [-H, 0, 0]);
      put(barrel, C(r * 1.55, r * 1.55, 0.3, 16), [shade(top, 0.7), 0.5, 0.45], [x, 0.12, -0.7 - L * 0.52], [-H, 0, 0]); // fume extractor
      for (const k of [0.22, 0.8]) put(barrel, C(r * 1.28, r * 1.28, 0.04, 16), DARK, [x, 0.12, -0.7 - L * k], [-H, 0, 0]);
      put(barrel, C(r * 1.65, r * 1.5, 0.22, 16), STEEL, [x, 0.12, -0.7 - L], [-H, 0, 0]); for (const s of [-1, 1]) put(barrel, B(0.012, r * 1.5, 0.07), [0x050505, 0, 1], [x + s * r * 1.58, 0.12, -0.7 - L]);
      put(barrel, new THREE.CircleGeometry(r * 0.85, 14), [0x030303, 0, 1], [x, 0.12, -0.812 - L], [0, Math.PI, 0]);
    };
    gun(kind === "heavy" ? -0.15 : 0); if (kind === "heavy") gun(0.15);
  }
  if (kind === "boss") {
    const GOLD = [0xe8a21c, 0.85, 0.3];
    put(body, slab(THREE, box(1.02, -1.62, -1.3), 0.28, box(0.9, -1.44, -1.3), 0.94), GOLD, [0, 0, 0]);
    for (const s of [-1, 1]) for (let i = 0; i < 3; i++) put(body, new THREE.ConeGeometry(0.09, 0.42, 8), GOLD, [s * (0.3 + i * 0.28), 0.6, -1.72 + i * 0.04], [-H, 0, 0]);
    for (const s of [-1, 1]) { put(turret, slab(THREE, box(0.1, -0.35, 0.5), -0.02, box(0.07, -0.1, 0.42), 0.5), trim, [s * 0.76, 0, 0]); put(turret, B(0.02, 0.06, 0.5), [trim, 0, 0.3, 2.4], [s * 0.86, 0.2, 0.1]); }
  }
  const out = { turret: join(THREE, turret), barrel: join(THREE, barrel) };
  if (kind === "turret") {
    const base = [];
    put(base, C(1.12, 1.42, 0.5, 8), [0x6a6d72, 0, 0.9], [0, 0.25, 0]); put(base, C(0.8, 1.0, 0.4, 24), [0x84888f, 0.5, 0.5], [0, 0.7, 0]); put(base, C(1.2, 1.2, 0.09, 8), hull, [0, 0.5, 0]);
    for (let i = 0; i < 8; i++) { const a = i * 0.785 + 0.39; put(base, C(0.05, 0.05, 0.06, 8), STEEL, [Math.cos(a) * 1.0, 0.57, Math.sin(a) * 1.0]); }
    return { ...out, body: join(THREE, base), turretY: 1.05, tip: 0.8 + L };
  }
  return { ...out, body: join(THREE, body), turretY: 1.04, tip: kind === "mortar" ? 0.95 : 0.8 + L };
}

// The suicide drone: a spiked hover disc.
export function chaserGeo(THREE) {
  const parts = [
    [new THREE.CylinderGeometry(0.75, 0.55, 0.35, 10), 0xea580c, 0, 0.65, 0],
    [new THREE.SphereGeometry(0.42, 12, 8), 0x27272a, 0, 0.85, 0],
    [new THREE.BoxGeometry(0.4, 0.1, 0.1), 0xfef08a, 0, 0.92, -0.4],
  ];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push([new THREE.ConeGeometry(0.14, 0.55, 6), 0xd4d4d8, Math.cos(a) * 0.95, 0.65, Math.sin(a) * 0.95, 0, -a, -Math.PI / 2]);
  }
  return bake(THREE, parts);
}

export function barrelGeo(THREE) {
  const C = (r, h) => new THREE.CylinderGeometry(r, r, h, 14);
  return bake(THREE, [
    [C(0.68, 1.5), 0xdc2626, 0, 0.75, 0],
    [C(0.72, 0.1), 0x7f1d1d, 0, 0.45, 0],
    [C(0.72, 0.1), 0x7f1d1d, 0, 1.05, 0],
    [C(0.6, 0.06), 0x3f3f46, 0, 1.51, 0],
    [C(0.69, 0.26), 0xfacc15, 0, 0.75, 0],
  ]);
}

export function truckGeo(THREE) {
  const B = (w, h, d) => new THREE.BoxGeometry(w, h, d);
  const parts = [
    [B(1.8, 1.4, 2.9), 0x0ea5e9, 0, 1.25, 0.55],
    [B(1.84, 0.2, 2.94), 0xf8fafc, 0, 1.3, 0.55],
    [B(1.7, 1.15, 1.1), 0xf1f5f9, 0, 1.05, -1.6],
    [B(1.5, 0.45, 0.06), 0x0f172a, 0, 1.3, -2.16],
    [B(1.5, 0.3, 4.2), 0x1f2937, 0, 0.45, 0],
  ];
  for (const s of [-1, 1]) for (const z of [-1.5, 0.4, 1.4]) parts.push([new THREE.CylinderGeometry(0.36, 0.36, 0.3, 12), 0x111827, s * 0.85, 0.36, z, 0, 0, Math.PI / 2]);
  return bake(THREE, parts);
}
