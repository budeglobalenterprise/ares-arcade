// Gamepad for the Rover Arcade pages, same pad and layout as the sim (standard mapping, e.g. Xbox).
// Call poll() once per frame. It gives analog drive values and button presses (edges), so a held
// button acts once. A pad that doesn't report the standard layout is still used with the same button
// numbers (many Linux drivers report an empty mapping), and the page says so.
//
//   left stick / d-pad   drive: up/down = forward/back, left/right = steer
//   right stick          aim the turret (auto mode) / turn the turret (manual)
//   A or RT              fire (hold for automatic fire)
//   B                    stop (held = stopped); in auto mode it also switches to manual
//   X                    special weapon
//   Y                    switch manual / auto
//   LB / RB              turret left / right
//   LT                   dash (arcade sim only)
//   Start                pause / resume
// Menus: A = the main button, B = back.

export const DEADZONE = 0.22; // stick drift; raise it if the tank creeps
export const BUTTONS = { a: 0, b: 1, x: 2, y: 3, lb: 4, rb: 5, lt: 6, rt: 7, back: 8, start: 9, l3: 10, r3: 11, up: 12, down: 13, left: 14, right: 15 };

// Deadzone with the rest of the travel rescaled, so small moves still count once past it.
export function dz(v, d = DEADZONE) {
  v = Number(v) || 0;
  if (Math.abs(v) < d) return 0;
  return (Math.sign(v) * (Math.abs(v) - d)) / (1 - d);
}

function pickPad(pads) {
  const list = Array.from(pads || []).filter((p) => p && p.connected !== false);
  return list.find((p) => p.mapping === "standard") || list[0] || null;
}

export function createPad(getPads = () => (navigator.getGamepads ? navigator.getGamepads() : [])) {
  let prev = {};
  const empty = { connected: false, standard: false, id: "", throttle: 0, steer: 0, aim: 0, turret: 0, fire: false, special: false, dash: false, stop: false, active: false, held: {}, pressed: {} };

  function poll() {
    let pad = null;
    try {
      pad = pickPad(getPads());
    } catch {
      pad = null;
    }
    if (!pad) {
      prev = {};
      return empty;
    }
    const held = {};
    for (const [name, i] of Object.entries(BUTTONS)) {
      const b = pad.buttons[i];
      held[name] = !!(b && (b.pressed || b.value > 0.5));
    }
    const pressed = {};
    for (const name of Object.keys(BUTTONS)) pressed[name] = held[name] && !prev[name];
    prev = held;
    const ax = (i) => dz(pad.axes[i]);
    let throttle = -ax(1),
      steer = ax(0);
    if (held.up || held.down) throttle = held.up ? 1 : -1;
    if (held.left || held.right) steer = held.right ? 1 : -1;
    if (held.b) throttle = steer = 0;
    const aim = ax(2);
    const turret = held.rb ? 1 : held.lb ? -1 : aim;
    const fire = held.a || held.rt;
    const special = pressed.x;
    const dash = pressed.lt;
    const active = throttle !== 0 || steer !== 0 || aim !== 0 || Object.values(held).some(Boolean);
    return { connected: true, standard: pad.mapping === "standard", id: pad.id || "", throttle, steer, aim, turret, fire, special, dash, stop: held.b, active, held, pressed };
  }

  return { poll };
}

export function padLabel(p) {
  if (!p.connected) return "Pad: press a button";
  const name = (p.id.split("(")[0] || "gamepad").trim().slice(0, 24);
  return `Pad: ${name}${p.standard ? "" : " (non-standard layout)"}`;
}
