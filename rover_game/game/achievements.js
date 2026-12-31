// Arcade achievements: checked when a level ends and after a shop purchase. Each one pays 50 coins once.
// Pure: tested with the page check; the page shows a toast for each new one.
import { WORLDS } from "./levels.js";
import { UPGRADES } from "./engine.js";
import { totalStars } from "./save.js";

export const ACH_COINS = 50;

const wonLevel = (save, n) => !!(save.levels[n] && save.levels[n].wins);
const bossesBeaten = (save) => WORLDS.filter((w) => wonLevel(save, 10 * w.id)).length;

// test(save, game): game is the level that just ended (or null after a purchase).
export const ACHIEVEMENTS = [
  { id: "first_win", name: "First blood", desc: "Clear your first level", test: (s) => s.stats.wins >= 1 },
  ...WORLDS.map((w) => ({ id: `world_${w.id}`, name: `${w.name} cleared`, desc: `Beat the boss of world ${w.id}`, test: (s) => wonLevel(s, 10 * w.id) })),
  { id: "stars_50", name: "Rising star", desc: "Earn 50 stars", test: (s) => totalStars(s) >= 50 },
  { id: "stars_100", name: "Star collector", desc: "Earn 100 stars", test: (s) => totalStars(s) >= 100 },
  { id: "stars_200", name: "Constellation", desc: "Earn 200 stars", test: (s) => totalStars(s) >= 200 },
  { id: "stars_300", name: "Galaxy", desc: "Earn all 300 stars", test: (s) => totalStars(s) >= 300 },
  { id: "three_star", name: "Flawless", desc: "Get 3 stars on a level", test: (s) => Object.values(s.levels).some((l) => l.stars >= 3) },
  { id: "untouchable", name: "Untouchable", desc: "Clear a level without being hit", test: (s) => s.stats.perfect >= 1 },
  { id: "combo_10", name: "Combo", desc: "Reach a 10-hit combo", test: (s) => s.stats.maxCombo >= 10 },
  { id: "combo_25", name: "Combo master", desc: "Reach a 25-hit combo", test: (s) => s.stats.maxCombo >= 25 },
  { id: "combo_50", name: "Unstoppable", desc: "Reach a 50-hit combo", test: (s) => s.stats.maxCombo >= 50 },
  { id: "kills_100", name: "Tank buster", desc: "Destroy 100 enemies", test: (s) => s.stats.kills >= 100 },
  { id: "kills_1000", name: "Army of one", desc: "Destroy 1000 enemies", test: (s) => s.stats.kills >= 1000 },
  { id: "boss_first", name: "Giant slayer", desc: "Beat a boss", test: (s) => s.stats.bosses >= 1 },
  { id: "boss_all", name: "Boss rush", desc: "Beat all 10 bosses", test: (s) => bossesBeaten(s) >= 10 },
  { id: "specials_25", name: "Big bang", desc: "Fire the special 25 times", test: (s) => s.stats.specials >= 25 },
  { id: "pickups_100", name: "Collector", desc: "Pick up 100 power-ups", test: (s) => s.stats.pickups >= 100 },
  { id: "auto_win", name: "Co-pilot", desc: "Clear a level in auto mode only", test: (s, g) => !!g && g.status === "won" && g.manualT < 1 },
  { id: "manual_win", name: "Hands on", desc: "Clear a level in manual mode only", test: (s, g) => !!g && g.status === "won" && g.autoT < 1 },
  { id: "sharpshooter", name: "Sharpshooter", desc: "Clear a level with 70 % of 20+ shots on target", test: (s, g) => !!g && g.status === "won" && g.shots >= 20 && g.hits / g.shots >= 0.7 },
  { id: "speedrun", name: "Speed run", desc: "Clear a level in half its par time", test: (s, g) => !!g && g.status === "won" && g.rt && g.t <= g.rt.spec.par / 2 },
  { id: "shop_first", name: "Upgraded", desc: "Buy an upgrade", test: (s) => Object.values(s.upgrades).some((v) => v > 0) },
  { id: "shop_max", name: "Maxed out", desc: "Max out one upgrade", test: (s) => Object.entries(UPGRADES).some(([k, u]) => s.upgrades[k] >= u.max) },
  { id: "shop_all", name: "Fully loaded", desc: "Max out every upgrade", test: (s) => Object.entries(UPGRADES).every(([k, u]) => s.upgrades[k] >= u.max) },
  { id: "rich", name: "Rich", desc: "Hold 1000 coins", test: (s) => s.coins >= 1000 },
  { id: "endless_110", name: "No end", desc: "Reach Endless level 110", test: (s) => s.endless.best >= 110 },
  { id: "daily_1", name: "Daily player", desc: "Clear a Daily Challenge", test: (s) => Object.values(s.daily).some((d) => d.stars > 0) },
];

// Unlock what is newly earned; returns the new ones (coins already added).
export function checkAchievements(save, game = null, now = Date.now()) {
  const out = [];
  for (const a of ACHIEVEMENTS) {
    if (save.achievements[a.id]) continue;
    let ok = false;
    try {
      ok = a.test(save, game);
    } catch {
      ok = false;
    }
    if (ok) {
      save.achievements[a.id] = now;
      save.coins += ACH_COINS;
      out.push(a);
    }
  }
  return out;
}
