// Arcade sound effects made with the Web Audio API (no sound files): short synth blips and noise bursts.
// Created on the first click (browsers block audio until then); muted state is saved with the progress.

export function createAudio() {
  let ctx = null,
    master = null,
    noiseBuf = null,
    enabled = true;
  const last = {};

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = 0.35;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 0.6, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function tone(freq, dur, { type = "square", vol = 0.25, slide = 0, delay = 0 } = {}) {
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator(),
      g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, { vol = 0.4, freq = 900, delay = 0 } = {}) {
    const t = ctx.currentTime + delay;
    const s = ctx.createBufferSource(),
      f = ctx.createBiquadFilter(),
      g = ctx.createGain();
    s.buffer = noiseBuf;
    f.type = "lowpass";
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    s.connect(f).connect(g).connect(master);
    s.start(t);
    s.stop(t + dur + 0.02);
  }

  const SOUNDS = {
    fire: () => (noise(0.08, { vol: 0.18, freq: 2400 }), tone(220, 0.07, { slide: 0.5, vol: 0.08 })),
    enemyFire: () => noise(0.07, { vol: 0.08, freq: 1200 }),
    hit: () => tone(520, 0.06, { type: "triangle", vol: 0.12 }),
    explode: () => (noise(0.45, { vol: 0.45, freq: 1400 }), tone(90, 0.35, { slide: 0.4, vol: 0.2, type: "sawtooth" })),
    barrel: () => (noise(0.6, { vol: 0.55, freq: 900 }), tone(65, 0.5, { slide: 0.4, vol: 0.28, type: "sawtooth" })),
    dash: () => noise(0.28, { vol: 0.28, freq: 3800 }),
    shieldBlock: () => tone(700, 0.14, { type: "triangle", slide: 1.4, vol: 0.12 }),
    clang: () => (tone(1250, 0.12, { type: "triangle", vol: 0.15 }), tone(1870, 0.1, { type: "triangle", vol: 0.08 })),
    weakSpot: () => tone(880, 0.12, { slide: 1.5, vol: 0.15 }),
    playerHit: () => (noise(0.25, { vol: 0.35, freq: 700 }), tone(140, 0.25, { slide: 0.5, vol: 0.2, type: "sawtooth" })),
    pickup: () => (tone(660, 0.07, { vol: 0.12 }), tone(990, 0.09, { vol: 0.12, delay: 0.06 })),
    powerup: () => [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.09, { vol: 0.12, delay: i * 0.05 })),
    checkpoint: () => (tone(784, 0.08, { vol: 0.14 }), tone(1175, 0.12, { vol: 0.14, delay: 0.07 })),
    combo: () => tone(440, 0.2, { slide: 2.2, vol: 0.12 }),
    special: () => (noise(0.7, { vol: 0.5, freq: 3000 }), tone(60, 0.6, { slide: 0.5, vol: 0.3, type: "sawtooth" })),
    bossPhase: () => [196, 185, 175].forEach((f, i) => tone(f, 0.25, { type: "sawtooth", vol: 0.16, delay: i * 0.18 })),
    gate: () => tone(300, 0.4, { slide: 0.5, type: "sawtooth", vol: 0.12 }),
    win: () => [523, 659, 784, 1046, 1318].forEach((f, i) => tone(f, 0.16, { vol: 0.14, delay: i * 0.11, type: "triangle" })),
    lose: () => [392, 330, 262, 196].forEach((f, i) => tone(f, 0.25, { vol: 0.14, delay: i * 0.18, type: "triangle" })),
    unlock: () => [784, 988, 1318].forEach((f, i) => tone(f, 0.14, { vol: 0.13, delay: i * 0.09, type: "triangle" })),
    click: () => tone(1000, 0.03, { vol: 0.06 }),
    coin: () => (tone(988, 0.06, { vol: 0.1 }), tone(1318, 0.12, { vol: 0.1, delay: 0.05 })),
  };
  const MIN_GAP = { fire: 0.05, enemyFire: 0.08, hit: 0.04, clang: 0.06, explode: 0.05, barrel: 0.08 };

  // The tank's engine: a low hum that rises with speed (0..1). Off = faded out.
  let motor = null;
  function engine(speed, on) {
    on = on && enabled;
    if (!ctx || (!motor && !on)) return; // no sound before the first click
    if (!motor) {
      const o = ctx.createOscillator(),
        o2 = ctx.createOscillator(),
        f = ctx.createBiquadFilter(),
        g = ctx.createGain();
      o.type = "sawtooth";
      o2.type = "square";
      f.type = "lowpass";
      f.frequency.value = 260;
      g.gain.value = 0;
      o.connect(f);
      o2.connect(f);
      f.connect(g).connect(master);
      o.start();
      o2.start();
      motor = { o, o2, f, g };
    }
    const t = ctx.currentTime;
    motor.o.frequency.setTargetAtTime(38 + 34 * speed, t, 0.12);
    motor.o2.frequency.setTargetAtTime(19.5 + 17 * speed, t, 0.12);
    motor.f.frequency.setTargetAtTime(200 + 320 * speed, t, 0.12);
    motor.g.gain.setTargetAtTime(on ? 0.05 + 0.07 * speed : 0, t, 0.08);
  }

  function play(name) {
    if (!enabled || !SOUNDS[name] || !init()) return;
    if (ctx.state === "suspended") ctx.resume();
    const now = ctx.currentTime;
    if (now - (last[name] || -1) < (MIN_GAP[name] || 0)) return; // a burst of the same sound is one sound
    last[name] = now;
    try {
      SOUNDS[name]();
    } catch {
      /* audio is never worth breaking the game */
    }
  }

  return {
    play,
    engine,
    unlock: () => init() && ctx.state === "suspended" && ctx.resume(),
    get enabled() {
      return enabled;
    },
    set enabled(v) {
      enabled = !!v;
    },
  };
}
