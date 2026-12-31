// Rover Arcade scenery: everything around the arena and the light on it. Sky, mountains, lake, trees, skyline,
// grass, wet floors and mist. Used by render.js only. Nothing in here can be hit, and nothing stands inside the arena
// except grass a few centimetres high.
import { GLSL, makeMirror, makeWaves, noiseTexture } from "../../shared/gfx.js";
import { glsl, bake, treeGeometry, foliageMaterial, buildingGeometry, buildingMaterial, WALLS } from "../../shared/models.js";

// ground, rock, high: colours of the land outside. trees: [kind, share]. city: how many buildings. water: colour of the lake.
// mirror: how much the arena floor reflects; puddles: only in patches. mist: how thick. cover: clouds. bump: relief of the floor.
const LOOK = {
  1: { ground: 0x7f9f5c, rock: 0x8a7763, high: 0xa79b88, trees: [["leaf", 3], ["pine", 2], ["bush", 2]], grass: 15000, water: 0x0f6673, mist: 0.0035, cover: 0.52, bump: 0.5 },
  2: { ground: 0x9a9079, rock: 0x7d6b58, high: 0x988a78, trees: [["leaf", 1], ["bush", 2]], city: 90, water: 0x2b5a63, mist: 0.014, tint: 0xffe2b4, cover: 0.5, bump: 0.5, mirror: 0.12 },
  3: { ground: 0x8fa47c, rock: 0x7f858c, high: 0xb9c0c6, trees: [["leaf", 3], ["bush", 1]], city: 230, water: 0x12607a, mist: 0.004, cover: 0.46, bump: 0.12, mirror: 0.34 },
  4: { ground: 0xdcb670, rock: 0xa65a3c, high: 0xd08e66, trees: [["cactus", 4], ["dead", 1]], tufts: 420, water: 0x1a8a8c, mist: 0.005, tint: 0xffecd0, cover: 0.34, bump: 0.7 },
  5: { ground: 0xf0f6fc, rock: 0x8295a8, high: 0xf7fbff, trees: [["pine", 1]], snow: 1, water: 0x1f6f95, mist: 0.012, cover: 0.52, bump: 0.35, mirror: 1.5 },
  6: { ground: 0x1c2638, rock: 0x222b3a, high: 0x2e3a4d, trees: [["leaf", 1], ["pine", 1]], city: 260, lamp: 1, water: 0x061726, mist: 0.012, tint: 0x9db8ff, cover: 0.4, bump: 0.4, mirror: 0.75, puddles: 1, stars: 1 },
  7: { ground: 0x5a5f63, rock: 0x4d4a48, high: 0x6d6864, trees: [["dead", 1]], city: 130, lamp: 0.35, water: 0x24454a, mist: 0.017, tint: 0xeadfc8, cover: 0.6, bump: 0.25, mirror: 0.24 },
  8: { ground: 0x46544a, rock: 0x3a434c, high: 0x5b6670, trees: [["pine", 3], ["leaf", 1]], water: 0x123440, mist: 0.02, cover: 0.72, bump: 0.45, mirror: 1.25, puddles: 1, rain: 1 },
  9: { ground: 0x2e1b17, rock: 0x231512, high: 0x4a2a20, trees: [["dead", 1]], spikes: 1, water: 0xff5a14, lava: 1, mist: 0.009, tint: 0xffa070, cover: 0.62, bump: 0.8, mirror: 0.14 },
  10: { ground: 0x17113a, rock: 0x251a57, high: 0x40307f, trees: [], spikes: 1, city: 150, lamp: 1, water: 0x3b1fa8, mist: 0.009, tint: 0xc79bff, cover: 0.38, bump: 0.15, mirror: 0.6, stars: 1 },
};
export const lookOf = (id) => LOOK[id] || LOOK[1];

const SKY = `uniform vec3 haze, top, sunTint, sunDir; uniform float stars;
  vec3 skyAt(vec3 n){ float h = max(n.y, 0.0), s = max(dot(n, sunDir), 0.0); vec3 c = mix(haze, top, smoothstep(0.0, 0.62, h)); return c + sunTint * (pow(s, 6.0) * 0.03 + pow(s, 60.0) * 0.12); }`;

// Clouds in the distance, and mist over the floor. Each point of the mist asks the sun's shadow map whether the
// sun reaches it, so walls cut shafts of light out of it.
export const VOLUME = `uniform vec3 mistLight, mistShade; uniform float mist, mistTop, hasMap; uniform sampler2D sunMap; uniform mat4 sunView;
  float depthOf(vec4 v){ return dot(v, vec4(255.0 / 256.0 / 16777216.0, 255.0 / 256.0 / 65536.0, 255.0 / 256.0 / 256.0, 255.0 / 256.0)); }
  vec4 volumeAt(vec3 ro, vec3 rd, float l, float j){
    vec4 far = rd.y > -0.05 ? clouds(ro, rd, l, j) : vec4(0.0); if (mist <= 0.0) return far;
    float t0 = ro.y > mistTop ? (mistTop - ro.y) / min(rd.y, -1e-4) : 0.0, t1 = min(l, 95.0); if (rd.y > 0.0) t1 = min(t1, (mistTop - ro.y) / max(rd.y, 1e-4));
    if (t1 <= t0) return far;
    float dt = (t1 - t0) / 18.0, t = t0 + dt * j, clear = 1.0; vec3 sum = vec3(0.0); float m = 0.55 + 0.75 * pow(max(dot(rd, sunDir), 0.0), 3.0);
    for (int i = 0; i < 18; i++, t += dt) { vec3 p = ro + rd * t;
      float n = texture(uNoise, vec3(p.x + time * 0.7, p.y * 2.0 - time * 0.15, p.z + time * 0.4) / 26.0).r, d = mist * smoothstep(mistTop, 0.0, p.y) * smoothstep(0.3, 0.7, n) * 3.2;
      float lit = 1.0; if (hasMap > 0.5) { vec4 c = sunView * vec4(p, 1.0); c.xyz /= c.w; if (c.x > 0.0 && c.x < 1.0 && c.y > 0.0 && c.y < 1.0) lit = step(c.z - 0.002, depthOf(texture2D(sunMap, c.xy))); }
      float cut = 1.0 - exp(-d * dt); sum += clear * cut * (mistShade + mistLight * lit * m); clear *= 1.0 - cut; }
    return vec4(sum + far.rgb * clear, 1.0 - clear * (1.0 - far.a)); }`;

export function makeScenery(THREE, scene, renderer, picture) {
  const colour = (hex) => ({ value: new THREE.Color(hex) });
  const waves = makeWaves(THREE, { size: 60, wind: 6, angle: 0.5, height: 0.5, seed: 11 });
  const u = {
    haze: colour(0), top: colour(0), sunTint: colour(0), sunDir: { value: new THREE.Vector3(0, 1, 0) }, stars: { value: 0 }, lamp: { value: 0 }, time: { value: 0 }, uNoise: { value: noiseTexture(THREE) }, ...waves.uniforms,
    cloudBox: { value: new THREE.Vector4(120, 215, 0.5, 330) }, cloudLight: colour(0), cloudShade: colour(0), cloudHaze: colour(0), cloudThick: { value: 0.05 }, cloudFar: { value: 2600 },
    mist: { value: 0 }, mistTop: { value: 5 }, mistLight: colour(0), mistShade: colour(0), sunMap: { value: null }, sunView: { value: new THREE.Matrix4() }, hasMap: { value: 0 },
    fogNear: { value: 100 }, fogFar: { value: 400 },
  };
  const see = picture ? picture.scene : { hasScene: { value: 0 }, tScene: { value: null }, tDepth: { value: null }, uPixel: { value: new THREE.Vector2(1, 1) }, camNear: { value: 0.1 }, camFar: { value: 900 }, viewProj: { value: new THREE.Matrix4() } };
  const mirror = picture ? makeMirror(THREE, renderer) : null;
  const all = { ...u, ...see, ...(mirror ? mirror.uniforms : { tMirror: { value: null }, mirrorProj: { value: new THREE.Matrix4() }, hasMirror: { value: 0 } }) };

  // ---------------------------------------------------------------- sky, and what shiny things mirror
  const dome = (extra) => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: u,
    vertexShader: "varying vec3 d; void main(){ d = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: `varying vec3 d; ${SKY} float hash(vec3 p){ return fract(sin(dot(p, vec3(12.99, 78.23, 37.72))) * 43758.5453); }
      void main(){ vec3 n = normalize(d), c = skyAt(n); ${extra} gl_FragColor = vec4(c, 1.0); ${GLSL.end} }`,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(600, 32, 20), dome("vec3 cell = floor(n * 130.0), at = fract(n * 130.0) - 0.5; c += stars * step(0.996, hash(cell)) * smoothstep(0.32, 0.05, length(at)) * smoothstep(0.02, 0.25, n.y); c += sunTint * smoothstep(0.9993, 0.9996, dot(n, sunDir)) * 9.0;"));
  sky.renderOrder = -10;
  sky.frustumCulled = false;
  scene.add(sky);
  const around = new THREE.Scene();
  const ground = { value: new THREE.Color() };
  const envSky = dome("c = mix(c, floorTint, smoothstep(0.02, -0.1, n.y)); c = min(c * 0.62, vec3(4.0));");
  envSky.uniforms = { ...u, floorTint: ground };
  envSky.fragmentShader = envSky.fragmentShader.replace("varying vec3 d;", "varying vec3 d; uniform vec3 floorTint;");
  around.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), envSky));
  const pmrem = renderer.capabilities && THREE.PMREMGenerator ? new THREE.PMREMGenerator(renderer) : null;
  let mirrored = null;

  // ---------------------------------------------------------------- relief for floors and walls
  // Bumps, wear and passing cloud shadows on a flat face. The noise is read at the place in the world, so nothing repeats.
  function relief(material, { bump = 0.5, size = 1.6, shade = false } = {}) {
    material.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { uNoise: u.uNoise, time: u.time, cloudBox: u.cloudBox });
      s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt, vUp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = (modelMatrix * vec4(position, 1.0)).xyz; vUp = normalize(mat3(modelMatrix) * normal);");
      s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${GLSL.noise} uniform float time; uniform vec4 cloudBox; varying vec3 vAt, vUp;
        float grain(vec3 p){ return texture(uNoise, p / ${(size * 6).toFixed(2)}).r * 1.5 + texture(uNoise, p / ${size.toFixed(2)}).g * 0.35 + texture(uNoise, p / ${(size * 0.31).toFixed(2)}).a * 0.1; }`)
        .replace("#include <map_fragment>", "#include <map_fragment>\nfloat big = texture(uNoise, vAt / 31.0).b, mid = texture(uNoise, vAt / 7.0).r; diffuseColor.rgb *= (0.72 + 0.5 * big) * (0.84 + 0.32 * mid);")
        .replace("#include <roughnessmap_fragment>", "float roughnessFactor = clamp(roughness + (mid - 0.5) * 0.4, 0.06, 1.0);")
        .replace("#include <normal_fragment_maps>", `if (vViewPosition.z < 90.0) { float e = 0.05, o = grain(vAt); vec3 up = normalize(vUp), g = (vec3(grain(vAt + vec3(e, 0.0, 0.0)), grain(vAt + vec3(0.0, e, 0.0)), grain(vAt + vec3(0.0, 0.0, e))) - o) / e;
          normal = normalize((viewMatrix * vec4(normalize(up - (g - dot(g, up) * up) * ${(bump * 0.17).toFixed(3)} * (1.0 - smoothstep(30.0, 90.0, vViewPosition.z))), 0.0)).xyz); }`)
        .replace("#include <lights_fragment_end>", `#include <lights_fragment_end>
          ${shade ? "float over = texture(uNoise, vec3(vAt.x / 130.0 + time * 0.012, 0.31, vAt.z / 130.0 + time * 0.007)).b; reflectedLight.directDiffuse *= 1.0 - 0.45 * smoothstep(0.72 - cloudBox.z * 0.25, 0.86 - cloudBox.z * 0.25, over);" : ""}`);
    };
    material.customProgramCacheKey = () => `relief${bump}/${size}/${shade}`;
    return material;
  }

  // ---------------------------------------------------------------- land outside
  const hash = (x, z, k) => { let h = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ Math.imul(k, 1274126177); h = Math.imul(h ^ (h >>> 13), 1103515245); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
  const noise = (x, z, k) => { const i = Math.floor(x), j = Math.floor(z), s = (t) => t * t * (3 - 2 * t), a = s(x - i), b = s(z - j), n = (p, q) => hash(i + p, j + q, k); return (n(0, 0) * (1 - a) + n(1, 0) * a) * (1 - b) + (n(0, 1) * (1 - a) + n(1, 1) * a) * b; };
  const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  function landOf(H, seed) { // ridged fractal mountains, flat next to the arena, with a lake on one side
    const side = (seed % 628) / 100;
    return (x, z) => {
      const out = Math.max(Math.abs(x), Math.abs(z)) - H;
      if (out < 13) return 0;
      let sum = 0, size = 1, weight = 1;
      for (const d of [120, 52, 23]) { const v = 1 - Math.abs(2 * noise(x / d + 9 * size, z / d, seed) - 1), r = v * v * weight; sum += r * size; weight = Math.min(1, r * 1.7); size *= 0.48; }
      const wet = smooth(0.35, 0.8, Math.cos(Math.atan2(z, x) - side) * 0.75 + noise(x / 70, z / 70, seed + 3) * 0.45) * smooth(15, 30, out) * (1 - smooth(150, 240, out));
      const rise = smooth(32, 190, out) * (12 + 74 * sum) + smooth(13, 40, out) * 1.6 * noise(x / 14, z / 14, seed + 1);
      return rise * (1 - wet) - 5 * wet;
    };
  }

  const water = new THREE.ShaderMaterial({
    transparent: true, depthWrite: true, fog: false, uniforms: { ...all, sea: colour(0), lava: { value: 0 } }, defines: { MIRROR_STEPS: 22 },
    vertexShader: `varying vec3 w; varying vec2 flat0; uniform sampler2D waveMove; uniform float waveSize, lava; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); flat0 = p.xz; p.xyz += texture2D(waveMove, p.xz / waveSize).xyz * (1.0 + lava); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `varying vec3 w; varying vec2 flat0; ${GLSL.noise} ${GLSL.behind} ${SKY} ${GLSL.mirror} ${GLSL.floorMirror} ${GLSL.dither} uniform sampler2D waveMove, waveSlope; uniform float waveSize, time, lava, fogNear, fogFar; uniform vec3 sea;
      void main(){ vec3 away = cameraPosition - w; float dist = length(away); vec3 v = away / dist; vec2 here = gl_FragCoord.xy * uPixel;
        vec2 s = texture2D(waveSlope, flat0 / waveSize).xy + texture2D(waveSlope, flat0.yx / (waveSize * 0.23)).yx * 0.8; s *= mix(1.5, 0.5, smoothstep(30.0, 260.0, dist)); vec3 n = normalize(vec3(-s.x, 1.0, -s.y)); vec3 c; float a = 1.0;
        if (lava > 0.5) { float k = texture(uNoise, vec3(flat0 / 38.0 + s * 0.12, time * 0.01)).r, hot = smoothstep(0.42, 0.62, k + texture2D(waveMove, flat0 / waveSize).w * 1.2 + (texture(uNoise, vec3(flat0 / 9.0, time * 0.03)).g - 0.5) * 0.25); c = mix(vec3(0.035, 0.012, 0.008), sea * 2.6 + vec3(1.2, 0.35, 0.0) * hot, hot); }
        else { float thick = 6.0; vec3 light = sunTint * 0.14 + haze * 0.4 + top * 0.3, body = sea * light; float shore = 9.0;
          if (hasScene > 0.5) { float deep = -(viewMatrix * vec4(w, 1.0)).z; thick = max(metres(texture2D(tDepth, here).x) - deep, 0.0) * dist / deep; vec3 clear = exp(-thick * vec3(0.5, 0.17, 0.15)); body = texture2D(tScene, here + s * 0.02 * min(thick, 1.0)).rgb * clear + body * (1.0 - clear); shore = thick * max(v.y, 0.1); } else a = 0.9;
          float f = 0.02 + 0.9 * pow(1.0 - max(dot(n, v), 0.0), 5.0); vec3 r = reflect(-v, n); r.y = abs(r.y) + 0.01; vec3 up = skyAt(normalize(r));
          #ifdef MIRROR
            if (hasMirror > 0.5) { vec2 q = mirrorAt(w + normalize(r) * 90.0), e = smoothstep(vec2(0.0), vec2(0.06), q) * smoothstep(vec2(0.0), vec2(0.06), 1.0 - q); vec4 m = min(texture2D(tMirror, clamp(q, 0.0, 1.0)), vec4(4.0)); up = mix(up, up * (1.0 - min(m.a, 1.0)) + m.rgb, e.x * e.y); }
            else { vec4 m = mirror(w + vec3(0.0, 0.1, 0.0), normalize(r), 0.8 + dist * 0.02, dither(gl_FragCoord.xy)); up = mix(up, m.rgb, m.a); }
          #endif
          float shine = max(dot(normalize(r), sunDir), 0.0); c = mix(body, up, f) + sunTint * (pow(shine, 400.0) * 5.0 + pow(shine, 60.0) * 0.2); c = mix(c, light, smoothstep(0.5, 0.0, shore) * 0.6); }
        gl_FragColor = vec4(mix(c, haze, smoothstep(fogNear, fogFar, dist)), a); ${GLSL.end} }`,
  });
  // The shine of a wet, icy or polished floor: a thin sheet over the arena that only adds what it mirrors.
  // soft: how blurred the mirror is. A wet floor is damp all over and clear in the puddles, so no reflection is cut off.
  const sheen = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, polygonOffset: true, polygonOffsetFactor: -1,
    uniforms: { ...all, amount: { value: 0 }, puddles: { value: 0 }, rain: { value: 0 }, soft: { value: 0 } },
    vertexShader: "varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }",
    fragmentShader: `varying vec3 w; ${GLSL.noise} ${GLSL.behind} ${SKY} ${GLSL.floorMirror} uniform float amount, puddles, rain, soft, time;
      void main(){ vec3 v = normalize(cameraPosition - w); float k = amount, blur = soft;
        if (puddles > 0.5) { float pool = smoothstep(0.44, 0.58, texture(uNoise, vec3(w.xz / 23.0, 0.4)).b * 0.8 + texture(uNoise, vec3(w.xz / 6.0, 0.8)).r * 0.25); k *= mix(0.38, 1.0, pool); blur *= mix(1.0, 0.15, pool); } else k *= 0.7 + 0.5 * texture(uNoise, vec3(w.xz / 9.0, 0.2)).b;
        vec2 s = (vec2(texture(uNoise, vec3(w.xz / 2.7, 0.1)).b, texture(uNoise, vec3(w.zx / 2.7, 0.6)).b) - 0.5) * 0.05;
        if (rain > 0.5) for (int i = 0; i < 2; i++) { vec2 g = w.xz * (1.1 + float(i) * 0.6), c = floor(g); float a = fract(sin(dot(c, vec2(12.99, 78.23))) * 43758.5), t = fract(time * 1.5 + a); vec2 d = fract(g) - 0.3 - 0.4 * vec2(a, fract(a * 7.0)); float r = length(d); s += d / (r + 0.01) * sin((r - t * 0.45) * 45.0) * smoothstep(0.09, 0.0, abs(r - t * 0.45)) * (1.0 - t) * 0.22; }
        vec3 n = normalize(vec3(s.x, 1.0, s.y)), r = reflect(-v, n); r.y = abs(r.y); float f = min(k * (0.22 + 0.78 * pow(1.0 - max(dot(n, v), 0.0), 3.0)), 0.8);
        vec2 q = mirrorAt(w + vec3(s.x, 0.0, s.y) * 1.8); vec4 m = vec4(0.0); // thirteen soft taps, drawn out downwards as on any wet street
        for (int i = -6; i <= 6; i++) { float a = float(i) / 6.0; vec2 o = vec2(sin(a * 9.0) * 0.45, a) * blur; m += texture2D(tMirror, clamp(q + o, 0.001, 0.999)) * exp(-a * a * 2.0); }
        m = min(m / 7.03, vec4(6.0)); vec3 c = skyAt(r) * (1.0 - min(m.a, 1.0)) + m.rgb;
        c += sunTint * pow(max(dot(r, sunDir), 0.0), 300.0) * 3.0 * k; gl_FragColor = vec4(c * f, f); ${GLSL.end} }`,
  });

  const wood = {}, tall = buildingGeometry(THREE), blade = (() => { // a tuft: five bent blades
    const pos = [], nor = [], col = [], kit = [], root = new THREE.Color(0x7d9e52), end = new THREE.Color(0xbdd68a);
    for (let i = 0; i < 5; i++) { const a = i * 2.4, r = 0.05 + 0.03 * i, x = Math.cos(a) * r, z = Math.sin(a) * r, h = 0.6 + 0.4 * hash(i, 3, 1), c = Math.cos(a * 1.7) * 0.05, s = Math.sin(a * 1.7) * 0.05; pos.push(x - c, 0, z - s, x + c, 0, z + s, x * 2.6, h, z * 2.6); for (let k = 0; k < 3; k++) { nor.push(0, 1, 0); const q = k < 2 ? root : end; col.push(q.r, q.g, q.b); kit.push(k < 2 ? 0 : 2.6, 0, 0); } }
    const g = new THREE.BufferGeometry(); for (const [n, a] of [["position", pos], ["normal", nor], ["color", col], ["kit", kit]]) g.setAttribute(n, new THREE.Float32BufferAttribute(a, 3)); return g;
  })();
  const keep = new Set([tall, blade]); // shared between levels: render.js must not dispose these
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), UP = new THREE.Vector3(0, 1, 0), tint = new THREE.Color();
  const leaves = { 0: foliageMaterial(THREE, { time: u.time, sunDir: u.sunDir }), 1: foliageMaterial(THREE, { time: u.time, sunDir: u.sunDir }, { snow: 1 }), grass: foliageMaterial(THREE, { time: u.time, sunDir: u.sunDir }, { upright: true }) }, facade = buildingMaterial(THREE, { lamp: u.lamp });
  let sheet = null, lake = null, tufts = null, level = "high", look = LOOK[1];

  function many(group, geometry, material, list, shadow = false) {
    if (!list.length) return null;
    const m = new THREE.InstancedMesh(geometry, material, list.length); m.frustumCulled = false; m.castShadow = shadow; m.userData.keep = true;
    list.forEach(([x, y, z, sx, sy, sz, turn, c], i) => { m.setMatrixAt(i, m4.compose(v1.set(x, y, z), q.setFromAxisAngle(UP, turn), v2.set(sx, sy, sz))); if (c !== undefined) m.setColorAt(i, tint.setHex(c)); });
    group.add(m); return m;
  }

  return {
    uniforms: u, relief, keep,
    sun: { dir: u.sunDir.value, tint: u.sunTint.value },
    // Builds what surrounds one level into `group`. sun, hemi: the lights of the scene.
    build(group, spec, world, theme, sun, hemi, dim) {
      const H = spec.half, seed = (spec.seed % 9973) + 7; look = lookOf(world.id);
      const land = landOf(H, seed), night = !!spec.mods.night;
      u.haze.value.setHex(world.sky); u.top.value.setHex(theme.top); u.stars.value = look.stars || 0; u.lamp.value = look.lamp || 0; u.sunDir.value.copy(sun.position).normalize(); u.sunTint.value.copy(sun.color).multiplyScalar(sun.intensity);
      u.fogNear.value = H * 2.4; u.fogFar.value = H * 2 + 330; scene.fog = new THREE.Fog(world.sky, u.fogNear.value, u.fogFar.value);
      const lightOf = new THREE.Color(look.tint || 0xffffff);
      u.mist.value = look.mist; u.mistTop.value = night ? 3.5 : 5; u.mistLight.value.copy(sun.color).multiply(lightOf).multiplyScalar(sun.intensity * 0.26); u.mistShade.value.copy(u.haze.value).lerp(tint.setHex(0xffffff).multiplyScalar(u.haze.value.g), 0.5).multiply(tint.setHex(look.tint || 0xffffff)).multiplyScalar(0.2);
      u.cloudBox.value.z = look.cover; u.cloudLight.value.copy(sun.color).multiplyScalar(sun.intensity * 0.36); u.cloudShade.value.copy(u.haze.value).lerp(u.top.value, 0.25).multiplyScalar(0.8); u.cloudHaze.value.copy(u.haze.value);
      ground.value.setHex(theme.ground || world.floor).multiplyScalar(0.35 * dim + 0.05);
      if (pmrem) { const old = mirrored, tone = renderer.toneMapping; renderer.toneMapping = THREE.NoToneMapping; mirrored = pmrem.fromScene(around, 0, 1, 100); renderer.toneMapping = tone; scene.environment = mirrored.texture; if (old) old.dispose(); }

      // land
      const N = 150, R = H + 240, g = new THREE.PlaneGeometry(1, 1, N, N), p = g.attributes.position, stretch = (t) => Math.sign(t) * (Math.abs(t) * 0.55 + 0.45 * Math.abs(t) ** 2.2) * R;
      for (let j = 0, i = 0; j <= N; j++) for (let k = 0; k <= N; k++, i++) { const x = stretch((k / N) * 2 - 1), z = stretch((j / N) * 2 - 1); p.setXYZ(i, x, land(x, z) - 0.06, z); }
      g.computeVertexNormals();
      const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 }), C = (hex) => glsl(THREE, hex);
      m.onBeforeCompile = (s) => {
        s.uniforms.uNoise = u.uNoise;
        s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec3 vAt, vUp;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvAt = position; vUp = normal;");
        s.fragmentShader = s.fragmentShader.replace("#include <common>", `#include <common>\n${GLSL.noise} varying vec3 vAt, vUp; float steep; float bumps(vec3 p){ return texture(uNoise, vec3(p.x, p.y * 0.4, p.z) / 19.0).r * 2.4 + texture(uNoise, p / 6.0).g * 0.6; }`)
          .replace("#include <color_fragment>", `vec3 p = vAt, up = normalize(vUp); float a = texture(uNoise, p / 90.0).b, b = texture(uNoise, p / 17.0).g, c = texture(uNoise, p / 4.0).a, bands = texture(uNoise, vec3(0.2, p.y * 0.03 + a * 0.25, 0.4)).b;
            vec3 rock = mix(${C(look.rock)}, ${C(look.high)}, smoothstep(0.35, 0.65, bands)) * (0.65 + 0.6 * b), soil = ${C(look.ground)} * (0.7 + 0.6 * a) * (0.8 + 0.4 * c); steep = 1.0 - smoothstep(0.72, 0.88, up.y + (b - 0.5) * 0.2);
            vec3 land = mix(soil, rock, steep); land = mix(land, ${C(look.high)} * (0.8 + 0.4 * c), smoothstep(45.0, 70.0, p.y + b * 14.0) * (1.0 - steep * 0.6)); ${look.snow ? "land = mix(land, vec3(0.9, 0.94, 1.0), smoothstep(0.62, 0.8, up.y) * 0.85);" : ""} land *= 1.0 - 0.5 * smoothstep(0.1, -0.9, p.y); diffuseColor.rgb = land;`)
          .replace("#include <normal_fragment_maps>", "float e = 0.6, o = bumps(p); vec3 gr = (vec3(bumps(p + vec3(e, 0.0, 0.0)), bumps(p + vec3(0.0, e, 0.0)), bumps(p + vec3(0.0, 0.0, e))) - o) / e; normal = normalize((viewMatrix * vec4(normalize(up - (gr - dot(gr, up) * up) * (0.15 + steep * 0.9)), 0.0)).xyz);");
      };
      m.customProgramCacheKey = () => `land${world.id}`;
      const field = new THREE.Mesh(g, m); field.receiveShadow = true; group.add(field);

      // lake
      const lg = new THREE.PlaneGeometry(2 * R, 2 * R, 160, 160).rotateX(-Math.PI / 2);
      lake = new THREE.Mesh(lg, water); lake.position.y = -1.3; lake.renderOrder = -2; lake.userData.keep = lake.userData.noMirror = true; group.add(lake);
      water.uniforms.sea.value.setHex(look.water); water.uniforms.lava.value = look.lava || 0;

      // trees, then buildings, on land that is neither steep nor wet
      const rnd = ((k) => () => hash(k++, seed, 77))(1), total = look.trees.reduce((n, [, w]) => n + w, 0), free = (x, z, slope) => { const y = land(x, z); return y > -0.05 && Math.abs(land(x + 2, z) - y) + Math.abs(land(x, z + 2) - y) < slope ? y : null; };
      const ring = (lo, hi) => { const a = rnd() * 6.2832, d = H + lo + (hi - lo) * rnd() ** 1.6, k = 1 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))); return [Math.cos(a) * d * k, Math.sin(a) * d * k]; };
      const lots = [], used = new Set();
      for (let i = 0; i < (look.city || 0) * 5 && lots.length < look.city; i++) {
        const [x0, z0] = ring(34, 170), ix = Math.round(x0 / 15), iz = Math.round(z0 / 15), key = ix * 1000 + iz, x = ix * 15, z = iz * 15; if (used.has(key)) continue;
        const y = free(x, z, 1.5); if (y === null) continue; used.add(key);
        const w = 8 + 4 * rnd(), d = 8 + 4 * rnd(), out = Math.max(Math.abs(x), Math.abs(z)) - H, h = 7 + 8 * rnd() + 46 * rnd() ** 3 * smooth(30, 90, out), c = WALLS[Math.floor(rnd() * WALLS.length)];
        lots.push([x, y - 5, z, w, h + 5, d, 0, c]); if (h > 24) lots.push([x, y + h, z, w * 0.7, h * 0.22, d * 0.7, 0, c], [x, y + h * 1.22, z, 0.3, 4 + 4 * rnd(), 0.3, 0, 0x3a424a]); else lots.push([x + rnd() * 2, y + h, z - rnd() * 2, 2.2, 1.3, 2, 0, 0x8b939c]);
      }
      many(group, tall, facade, lots, false);
      for (const [kind, share] of look.trees) {
        const list = [], most = Math.round(((look.city ? 90 : 230) * share) / total);
        for (let i = 0; i < most * 2 && list.length < most; i++) { const low = kind === "bush", [x, z] = ring(low ? 12 : 17, low ? 60 : 130), y = free(x, z, 2.4); if (y === null || used.has(Math.round(x / 15) * 1000 + Math.round(z / 15))) continue; const s = (low ? 1.7 : kind === "cactus" ? 4.5 : 6.5) * (0.75 + 0.7 * rnd()); list.push([x, y - 0.15, z, s, s * (0.9 + 0.3 * rnd()), s, rnd() * 6]); }
        const geometry = (wood[kind] ||= treeGeometry(THREE, kind)); keep.add(geometry); many(group, geometry, leaves[look.snow ? 1 : 0], list, true);
      }
      if (look.spikes) {
        const cone = (r, h, x, z, a, b) => ({ g: new THREE.ConeGeometry(r, h, 5, 3), c: world.id === 9 ? 0x3a2722 : 0x4a35a0, at: [x, h / 2 - 0.4, z], rot: [a, r * 9, b], m: world.id === 9 ? 0.1 : 0.7, r: world.id === 9 ? 0.85 : 0.2 }), geometry = bake(THREE, [cone(0.24, 1.3, 0, 0, 0.1, 0), cone(0.16, 0.85, 0.25, 0.1, 0, -0.35), cone(0.13, 0.62, -0.22, -0.08, 0, 0.42)]).deleteAttribute("uv");
        const list = []; for (let i = 0; i < 90; i++) { const [x, z] = ring(17, 120), s = 5 + 8 * rnd(); if (land(x, z) > -0.5) list.push([x, land(x, z) - 0.2, z, s, s, s, rnd() * 6]); }
        const mm = many(group, geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: world.id === 9 ? 0.9 : 0.25, metalness: world.id === 9 ? 0 : 0.6, emissive: world.id === 9 ? 0x2a0600 : 0x1c0a55, emissiveIntensity: 1 }), list, true); if (mm) mm.userData.keep = false;
      }
      // grass: in the arena too, but not inside walls or on belts
      tufts = null;
      if (look.grass || look.tufts) {
        const list = [], n = look.grass || look.tufts, solid = spec.walls.concat(spec.zones, spec.gates);
        for (let i = 0; i < n; i++) { const out = rnd() < 0.3, [x, z] = out ? ring(1.5, 14) : [(rnd() * 2 - 1) * (H - 0.4), (rnd() * 2 - 1) * (H - 0.4)]; if (noise(x / 6, z / 6, seed + 5) < 0.28 || solid.some((w) => Math.abs(x - w.x) < w.w / 2 + 0.3 && Math.abs(-z - w.y) < w.h / 2 + 0.3)) continue; const s = look.grass ? 0.16 + 0.24 * rnd() ** 2 : 0.35 + 0.35 * rnd(); list.push([x, 0, z, s * 1.7, s, s * 1.7, rnd() * 6, look.grass ? [0xffffff, 0xf4e9c4, 0xdcf0c6][i % 3] : 0xe8c98a]); }
        tufts = many(group, blade, leaves.grass, list); tufts.receiveShadow = true;
      }
      // shine on the floor
      sheet = null;
      if (look.mirror) { sheet = new THREE.Mesh(new THREE.PlaneGeometry(2 * H, 2 * H).rotateX(-Math.PI / 2), sheen); sheet.position.y = 0.012; sheet.renderOrder = -1; sheet.userData.keep = sheet.userData.noMirror = true; group.add(sheet); sheen.uniforms.amount.value = look.mirror; sheen.uniforms.puddles.value = look.puddles || 0; sheen.uniforms.rain.value = look.rain || 0; sheen.uniforms.soft.value = look.puddles ? 0.009 : look.snow ? 0.01 : 0.006; }
      this.detail(level);
      hemi.color.copy(u.haze.value).lerp(tint.setHex(0xffffff), dim < 1 ? 0.6 : 0.4); hemi.groundColor.setHex(theme.ground || world.floor).multiplyScalar(0.6);
      return look;
    },
    detail(name) {
      level = name; if (sheet) sheet.visible = name !== "low"; if (tufts) { tufts.userData.full ??= tufts.count; tufts.count = Math.round(tufts.userData.full * (name === "high" ? 1 : name === "medium" ? 0.55 : 0.2)); }
      water.defines = { MIRROR_STEPS: name === "high" ? 22 : 14, ...(name === "low" ? {} : { MIRROR: 1 }) }; water.needsUpdate = true;
      all.hasMirror.value = mirror && sheet && name !== "low" ? 1 : 0;
    },
    // The floor's mirror picture, in worlds whose floor shines.
    reflect(camera) {
      if (!all.hasMirror.value) return;
      sky.visible = false; mirror.draw(scene, camera, 0.5); sky.visible = true;
    },
    update(dt, x, z, sun) {
      u.time.value += dt; waves.update(u.time.value * (look.lava ? 0.35 : 1)); sky.position.set(x, 0, z);
      const map = sun.castShadow && sun.shadow.map; u.hasMap.value = map ? 1 : 0; if (map) { u.sunMap.value = map.texture; u.sunView.value.copy(sun.shadow.matrix); }
    },
  };
}
