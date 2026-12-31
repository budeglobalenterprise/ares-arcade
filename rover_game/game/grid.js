// Seeded random numbers, the nav grid, A* and a distance field. Pure functions, tested in Node.
//
// World frame (shared by the level generator, the engine and the renderer):
//   x to the right, y forward on the map, yaw 0 = facing +y, positive yaw turns left (counter-clockwise).
//   The renderer maps (x, y) to three.js (x, -z), and yaw to rotation.y.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A small random-number object whose state is a plain number, so a saved game resumes exactly.
export class Rng {
  constructor(seed) {
    this.s = seed >>> 0;
  }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.next();
  }
  int(a, b) {
    return a + Math.floor(this.next() * (b - a + 1));
  }
  pick(arr) {
    return arr[Math.floor(this.next() * arr.length)];
  }
}

export function hashString(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

export const CELL = 2;
export const TANK_R = 1.25;

export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));
export const heading = (yaw) => [-Math.sin(yaw), Math.cos(yaw)];
// yaw that faces from (x1,y1) to (x2,y2)
export const yawTo = (x1, y1, x2, y2) => Math.atan2(-(x2 - x1), y2 - y1);

// Is a circle at (x, y) of radius r overlapping a wall rect {x, y, w, h} (centre, full width/height)?
export function circleHitsRect(x, y, r, rc) {
  const dx = Math.max(Math.abs(x - rc.x) - rc.w / 2, 0);
  const dy = Math.max(Math.abs(y - rc.y) - rc.h / 2, 0);
  return dx * dx + dy * dy < r * r;
}

// Push a circle out of a rect; returns [x, y] (unchanged if not overlapping).
export function pushOut(x, y, r, rc) {
  const hx = rc.w / 2,
    hy = rc.h / 2;
  const cx = clamp(x, rc.x - hx, rc.x + hx);
  const cy = clamp(y, rc.y - hy, rc.y + hy);
  let dx = x - cx,
    dy = y - cy;
  const d2 = dx * dx + dy * dy;
  if (d2 >= r * r) return [x, y];
  if (d2 > 1e-9) {
    const d = Math.sqrt(d2);
    return [cx + (dx / d) * r, cy + (dy / d) * r];
  }
  // centre inside the rect: leave by the nearest side
  const left = x - (rc.x - hx),
    right = rc.x + hx - x,
    down = y - (rc.y - hy),
    up = rc.y + hy - y;
  const m = Math.min(left, right, down, up);
  if (m === left) return [rc.x - hx - r, y];
  if (m === right) return [rc.x + hx + r, y];
  if (m === down) return [x, rc.y - hy - r];
  return [x, rc.y + hy + r];
}

export class NavGrid {
  // half: the arena's half size; rects: walls; pad: how far from a wall a cell centre must be
  constructor(half, rects, pad = TANK_R) {
    this.half = half;
    this.n = Math.max(4, Math.round((2 * half) / CELL));
    this.blocked = new Uint8Array(this.n * this.n);
    for (let j = 0; j < this.n; j++) {
      for (let i = 0; i < this.n; i++) {
        const [x, y] = this.center(i, j);
        if (Math.abs(x) > half - pad || Math.abs(y) > half - pad) {
          this.blocked[j * this.n + i] = 1;
          continue;
        }
        for (const r of rects) {
          if (circleHitsRect(x, y, pad, r)) {
            this.blocked[j * this.n + i] = 1;
            break;
          }
        }
      }
    }
  }
  center(i, j) {
    return [-this.half + (i + 0.5) * CELL, -this.half + (j + 0.5) * CELL];
  }
  cellOf(x, y) {
    const i = clamp(Math.floor((x + this.half) / CELL), 0, this.n - 1);
    const j = clamp(Math.floor((y + this.half) / CELL), 0, this.n - 1);
    return [i, j];
  }
  free(i, j) {
    return i >= 0 && j >= 0 && i < this.n && j < this.n && !this.blocked[j * this.n + i];
  }
  // nearest free cell to (x, y) (a target inside a wall, or a tank pushed against one)
  nearestFree(x, y) {
    const [ci, cj] = this.cellOf(x, y);
    if (this.free(ci, cj)) return [ci, cj];
    for (let r = 1; r < this.n; r++) {
      let best = null,
        bd = Infinity;
      for (let dj = -r; dj <= r; dj++) {
        for (let di = -r; di <= r; di++) {
          if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
          const i = ci + di,
            j = cj + dj;
          if (!this.free(i, j)) continue;
          const d = di * di + dj * dj;
          if (d < bd) {
            bd = d;
            best = [i, j];
          }
        }
      }
      if (best) return best;
    }
    return null;
  }
  // 8-connected neighbours, no corner cutting
  *neighbours(i, j) {
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const a = i + di,
          b = j + dj;
        if (!this.free(a, b)) continue;
        if (di && dj && (!this.free(i + di, j) || !this.free(i, j + dj))) continue;
        yield [a, b, di && dj ? Math.SQRT2 : 1];
      }
    }
  }
  // A* from world point to world point. Returns world points (cell centres, start excluded,
  // the goal point itself last) or null when the goal can't be reached.
  path(x1, y1, x2, y2) {
    const s = this.nearestFree(x1, y1),
      g = this.nearestFree(x2, y2);
    if (!s || !g) return null;
    const n = this.n,
      N = n * n;
    const gk = g[1] * n + g[0],
      sk = s[1] * n + s[0];
    const gScore = new Float64Array(N).fill(Infinity);
    const came = new Int32Array(N).fill(-1);
    const closed = new Uint8Array(N);
    const h = (i, j) => {
      const dx = Math.abs(i - g[0]),
        dy = Math.abs(j - g[1]);
      return dx + dy + (Math.SQRT2 - 2) * Math.min(dx, dy);
    };
    const heap = new MinHeap();
    gScore[sk] = 0;
    heap.push(h(s[0], s[1]), sk);
    while (heap.size) {
      const k = heap.pop();
      if (closed[k]) continue;
      if (k === gk) break;
      closed[k] = 1;
      const i = k % n,
        j = (k - i) / n;
      for (const [a, b, c] of this.neighbours(i, j)) {
        const nk = b * n + a;
        const ng = gScore[k] + c;
        if (ng < gScore[nk]) {
          gScore[nk] = ng;
          came[nk] = k;
          heap.push(ng + h(a, b), nk);
        }
      }
    }
    if (gk !== sk && came[gk] < 0) return null;
    const out = [];
    for (let k = gk; k !== sk && k >= 0; k = came[k]) {
      const i = k % n;
      out.push(this.center(i, (k - i) / n));
    }
    out.reverse();
    if (out.length) out[out.length - 1] = [x2, y2];
    return out;
  }
  pathLength(x1, y1, x2, y2) {
    const p = this.path(x1, y1, x2, y2);
    if (!p) return Infinity;
    let L = 0,
      px = x1,
      py = y1;
    for (const [x, y] of p) {
      L += Math.hypot(x - px, y - py);
      px = x;
      py = y;
    }
    return L;
  }
  // Distance field (in cells) from a world point, for many enemies chasing one target.
  field(x, y) {
    const n = this.n;
    const dist = new Float64Array(n * n).fill(Infinity);
    const g = this.nearestFree(x, y);
    if (!g) return dist;
    const heap = new MinHeap();
    dist[g[1] * n + g[0]] = 0;
    heap.push(0, g[1] * n + g[0]);
    while (heap.size) {
      const d = heap.topKey();
      const k = heap.pop();
      if (d > dist[k]) continue;
      const i = k % n,
        j = (k - i) / n;
      for (const [a, b, c] of this.neighbours(i, j)) {
        const nk = b * n + a;
        if (d + c < dist[nk]) {
          dist[nk] = d + c;
          heap.push(d + c, nk);
        }
      }
    }
    return dist;
  }
  // cells reachable from a world point (a Uint8Array mask)
  reachable(x, y) {
    const f = this.field(x, y);
    const m = new Uint8Array(f.length);
    for (let k = 0; k < f.length; k++) m[k] = f[k] < Infinity ? 1 : 0;
    return m;
  }
}

// Line of sight between two points: no wall rect crosses the segment (sampled every 0.5 units).
export function lineOfSight(x1, y1, x2, y2, rects, pad = 0.1) {
  const d = Math.hypot(x2 - x1, y2 - y1);
  const steps = Math.max(1, Math.ceil(d / 0.5));
  for (let s = 1; s < steps; s++) {
    const t = s / steps;
    const x = x1 + (x2 - x1) * t,
      y = y1 + (y2 - y1) * t;
    for (const r of rects) if (circleHitsRect(x, y, pad, r)) return false;
  }
  return true;
}

export class MinHeap {
  constructor() {
    this.k = [];
    this.v = [];
  }
  get size() {
    return this.k.length;
  }
  topKey() {
    return this.k[0];
  }
  push(key, val) {
    const k = this.k,
      v = this.v;
    k.push(key);
    v.push(val);
    let i = k.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (k[p] <= k[i]) break;
      [k[p], k[i]] = [k[i], k[p]];
      [v[p], v[i]] = [v[i], v[p]];
      i = p;
    }
  }
  pop() {
    const k = this.k,
      v = this.v;
    const top = v[0];
    const lk = k.pop(),
      lv = v.pop();
    if (k.length) {
      k[0] = lk;
      v[0] = lv;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1,
          r = l + 1;
        let m = i;
        if (l < k.length && k[l] < k[m]) m = l;
        if (r < k.length && k[r] < k[m]) m = r;
        if (m === i) break;
        [k[m], k[i]] = [k[i], k[m]];
        [v[m], v[i]] = [v[i], v[m]];
        i = m;
      }
    }
    return top;
  }
}
