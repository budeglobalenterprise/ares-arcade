// Rover Arcade progress: one plain JSON object per profile, kept in the browser (localStorage) and, from
// G4, on the Jetson as well. Pure functions; the page calls load/store. When two copies differ, the one
// with the newer "updated" time wins.

export const STORAGE_KEY = "rover-arcade-v1";
export const SAVE_VERSION = 1;
export const RESUME_EVERY_S = 30; // a level in progress is checkpointed this often (and on pause / tab hide)

export function defaultSave(profile = "player") {
  return {
    v: SAVE_VERSION,
    profile,
    updated: 0,
    unlocked: 1, // highest level you may play
    levels: {}, // n -> { stars, best (score), bestTime (s), plays, wins }
    coins: 0,
    upgrades: { armor: 0, fire: 0, turret: 0, shield: 0, special: 0 },
    achievements: {}, // id -> time unlocked
    stats: { plays: 0, wins: 0, kills: 0, bosses: 0, shots: 0, hits: 0, specials: 0, pickups: 0, maxCombo: 0, autoS: 0, manualS: 0, perfect: 0 },
    settings: { mode: "manual", sound: true, gestures: false },
    resume: null, // { key, n, state, at }
    endless: { best: 0 }, // furthest Endless level cleared
    daily: {}, // date -> { best, stars }
    timeAttack: {}, // n -> best time (s)
    scores: [], // [{ score, mode, label, at }] top 10
    rover: { unlocked: 1, levels: {}, plays: 0, wins: 0, kills: 0, cards: 0, pickups: 0 }, // real-rover arcade (G5)
  };
}

// Fill in anything a save from an older build is missing, and drop junk.
export function normalize(raw, profile) {
  const d = defaultSave(profile || (raw && raw.profile) || "player");
  if (!raw || typeof raw !== "object" || raw.v !== SAVE_VERSION) return d;
  const out = { ...d, ...raw };
  for (const k of ["upgrades", "stats", "settings", "endless", "rover"]) out[k] = { ...d[k], ...(raw[k] || {}) };
  for (const k of ["levels", "achievements", "daily", "timeAttack"]) out[k] = raw[k] && typeof raw[k] === "object" ? raw[k] : {};
  out.scores = Array.isArray(raw.scores) ? raw.scores.slice(0, 10) : [];
  out.unlocked = Math.max(1, Math.min(100, Math.floor(+raw.unlocked || 1)));
  out.coins = Math.max(0, Math.floor(+raw.coins || 0));
  out.updated = +raw.updated || 0;
  return out;
}

export function load(storage, profile = "player") {
  try {
    const all = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
    return normalize(all.profiles && all.profiles[profile], profile);
  } catch {
    return defaultSave(profile);
  }
}

export function store(storage, save, now = Date.now()) {
  save.updated = now;
  let all;
  try {
    all = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
  } catch {
    all = {};
  }
  all.profiles = { ...(all.profiles || {}), [save.profile]: save };
  all.current = save.profile;
  storage.setItem(STORAGE_KEY, JSON.stringify(all));
  return save;
}

export function localProfiles(storage) {
  try {
    const all = JSON.parse(storage.getItem(STORAGE_KEY) || "{}");
    return { names: Object.keys(all.profiles || {}), current: all.current || "player" };
  } catch {
    return { names: [], current: "player" };
  }
}

// Two copies of the same profile (browser and Jetson): the newer one wins.
export function newer(a, b) {
  if (!a) return b;
  if (!b) return a;
  return (b.updated || 0) > (a.updated || 0) ? b : a;
}

export function totalStars(save) {
  let n = 0;
  for (const k in save.levels) n += save.levels[k].stars || 0;
  return n;
}

export function starsOf(save, n) {
  return (save.levels[n] && save.levels[n].stars) || 0;
}

// Coins for a finished level: a share of the score, plus a bonus for each new star.
export function coinsFor(score, newStars, won) {
  return won ? Math.round(score / 40) + 15 * newStars : Math.round(score / 120);
}

// Record a finished level. game is the engine state; stars from engine.starsFor.
export function recordLevel(save, n, game, stars) {
  const won = game.status === "won";
  const prev = save.levels[n] || { stars: 0, best: 0, bestTime: 0, plays: 0, wins: 0 };
  const rec = { ...prev, plays: prev.plays + 1 };
  const newStars = Math.max(0, stars - prev.stars);
  const newBest = game.score > prev.best;
  if (newBest) rec.best = game.score;
  if (won) {
    rec.wins = prev.wins + 1;
    rec.stars = Math.max(prev.stars, stars);
    if (!prev.bestTime || game.t < prev.bestTime) rec.bestTime = +game.t.toFixed(2);
    if (n < 100) save.unlocked = Math.max(save.unlocked, n + 1);
  }
  save.levels[n] = rec;
  const coins = coinsFor(game.score, newStars, won);
  save.coins += coins;
  addStats(save, game);
  return { won, newStars, newBest, coins };
}

export function addStats(save, game) {
  const st = save.stats;
  st.plays += 1;
  if (game.status === "won") st.wins += 1;
  st.kills += game.kills;
  st.shots += game.shots;
  st.hits += game.hits;
  st.specials += game.specials;
  st.pickups += game.pickupsTaken;
  st.maxCombo = Math.max(st.maxCombo, game.maxCombo);
  st.autoS += game.autoT;
  st.manualS += game.manualT;
  if (game.status === "won" && game.hitsTaken === 0) st.perfect += 1;
  if (game.status === "won" && game.rt && game.rt.spec.template === "boss") st.bosses += 1;
}

// High-score table (G6): top 10 runs over every mode.
export function addScore(save, entry) {
  save.scores.push(entry);
  save.scores.sort((a, b) => b.score - a.score);
  save.scores = save.scores.slice(0, 10);
  return save.scores.indexOf(entry); // -1 when it didn't make the table
}
