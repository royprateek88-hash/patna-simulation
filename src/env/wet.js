// Wet world: surface water, puddles, rain rings, tyre spray and the Ganga's seasonal level.
// Reads the shared ENV (src/env/env.js); never writes it. Every material that reacts to the weather
// shares ONE uniform set (WU), so a change in the weather is a uniform update, never a recompile.
//  - WU / WET_GLSL: the uniforms and GLSL helpers (puddle field, rain-drop rings) used by road-look.js,
//    river.js, the post-process reflections and wetPatch()
//  - wetPatch(mat, kind): darker, glossier surfaces and world-space puddles on any standard material
//  - water level: ENV.waterLevel (m above the May low) -> offset of the river surface from the level the
//    river terrain was modelled at; registered water meshes, boats and flotsam follow it
//  - createSpray(): pooled droplets thrown by the player's wheels and close traffic, speed x wetness
import * as THREE from 'three';
import { ENV } from './env.js';

const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const fin = (v, d) => (Number.isFinite(v) ? v : d);
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));

// The OSM river polygon (and the terrain modelled round it) is the early-winter channel, ~2.5 m above the
// May low on env-core's seasonal curve. Offset = ENV.waterLevel - LEVEL_REF: about -2.5 m in May (wider sand
// bars, the channel shelves exposed) to +4.1 m in early September (diara and the lower ghat steps under
// water). The road deck stands 10.7 m above the modelled level, so even the clamp keeps it 6 m clear.
export const LEVEL_REF = 2.5, LEVEL_MIN = -2.6, LEVEL_MAX = 4.6;

// visual state other modules read (boats, flotsam); smoothed once more here so nothing ever pops
export const WET = { wet: 0, puddles: 0, rain: 0, level: 0, abs: LEVEL_REF, wind: [0, 0], windSpeed: 0 };

export const WU = {
  uWetW: { value: 0 },                       // surface wetness 0..1
  uWetP: { value: 0 },                       // puddle amount 0..1
  uWetR: { value: 0 },                       // rain intensity 0..1 (ripple rings)
  uWetT: { value: 0 },                       // own clock (s), wrapped
  uWetOff: { value: new THREE.Vector2() },   // wind-carried offset (m) for gust patches, integrated here
  uWetWind: { value: new THREE.Vector3(1, 0, 0) },   // wind towards x, z (unit) and speed m/s
  uWetLvl: { value: 0 },                     // river level offset from the modelled level (m)
  uWetAbs: { value: LEVEL_REF },             // river level above the May low (m)
  uWetFlow: { value: 0 },                    // current advection clock: faster when the river is high
};

// debug only (headless checks): ?wetfx=wet,puddles[,rain[,level]] overrides what THIS module draws (ENV untouched)
const Q = typeof location !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
const dbg = Q.get('wetfx')?.split(',').map(Number) ?? null;

const waters = [];   // { obj, baseY }: obj.position.y = baseY + level
export function registerWater(obj, baseY = 0) { waters.push({ obj, baseY }); obj.position.y = baseY + WET.level; return obj; }
export function unregisterWater(obj) { const i = waters.findIndex((w) => w.obj === obj); if (i >= 0) waters.splice(i, 1); }
// the river surface height (m) right now, for boats and flotsam
export const waterY = (base) => base + WET.level;

let first = true;
export function updateWet(dt) {
  dt = Math.min(0.1, Math.max(0, fin(dt, 0)));
  const wet = clamp01(fin(dbg?.[0], fin(ENV.wetness, 0)));
  const pud = clamp01(fin(dbg?.[1], fin(ENV.puddles, 0)));
  const rain = clamp01(fin(dbg?.[2], fin(ENV.rain, 0)));
  const abs = fin(dbg?.[3], fin(ENV.waterLevel, LEVEL_REF));
  const lvlT = Math.min(LEVEL_MAX, Math.max(LEVEL_MIN, abs - LEVEL_REF));
  const wx = fin(ENV.wind?.[0], 0), wz = fin(ENV.wind?.[1], 0);
  const k = first ? 1e3 : 1;
  WET.wet = damp(WET.wet, wet, 2 * k, dt);
  WET.puddles = damp(WET.puddles, pud, 1.5 * k, dt);
  WET.rain = damp(WET.rain, rain, 3 * k, dt);
  WET.level = damp(WET.level, lvlT, 1.2 * k, dt);   // ENV.waterLevel is already slow; this only rounds off steps
  WET.abs = WET.level + LEVEL_REF;
  WET.wind[0] = damp(WET.wind[0], wx, 1.5 * k, dt); WET.wind[1] = damp(WET.wind[1], wz, 1.5 * k, dt);
  WET.windSpeed = Math.hypot(WET.wind[0], WET.wind[1]);
  first = false;
  WU.uWetW.value = WET.wet; WU.uWetP.value = WET.puddles; WU.uWetR.value = WET.rain;
  WU.uWetT.value = (WU.uWetT.value + dt) % 3600;
  const o = WU.uWetOff.value; o.x += WET.wind[0] * dt; o.y += WET.wind[1] * dt;
  if (Math.abs(o.x) > 2e4 || Math.abs(o.y) > 2e4) o.set(0, 0);   // hours of gale: accept one jump
  const ws = WET.windSpeed; WU.uWetWind.value.set(ws > 1e-3 ? WET.wind[0] / ws : 1, ws > 1e-3 ? WET.wind[1] / ws : 0, ws);
  WU.uWetLvl.value = WET.level; WU.uWetAbs.value = WET.abs;
  // the current runs ~1 m/s at the May low and ~2.4 m/s in flood: integrate, so a change never jumps
  WU.uWetFlow.value = (WU.uWetFlow.value + dt * (0.75 + 0.2 * Math.max(0, WET.abs))) % 20000;
  for (const w of waters) w.obj.position.y = w.baseY + WET.level;
}
export function resetWet() { first = true; waters.length = 0; }

// ------------------------------------------------------------------ shared GLSL
export const WET_DECL = 'uniform float uWetW, uWetP, uWetR, uWetT, uWetLvl, uWetAbs, uWetFlow; uniform vec2 uWetOff; uniform vec3 uWetWind;';
export const WET_GLSL = /* glsl */`
float wetH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float wetN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(wetH(i), wetH(i + vec2(1., 0.)), f.x), mix(wetH(i + vec2(0., 1.)), wetH(i + vec2(1., 1.)), f.x), f.y); }
float wetF(vec2 p) { float a = 0., w = .5; for (int k = 0; k < 3; k++) { a += w * wetN(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 17.1; w *= .5; } return a / .875; }
// rain-drop rings: each cell gets a drop at a random spot and time; the ring runs out and fades.
// Returns the surface slope (x, z). rate = rain 0..1 (share of cells hit per cycle), sc = cells per metre.
vec2 wetRings(vec2 p, float t, float rate, float sc) {
  vec2 g = vec2(0.);
  for (int L = 0; L < 3; L++) {
    float fl = float(L);
    vec2 q = p * sc * (1. + fl * .37) + fl * 7.31;
    vec2 c = floor(q), f = fract(q);
    float h = wetH(c), h2 = wetH(c + 5.17);
    float cyc = t * (.8 + .5 * h) + h2 * 9.;
    float ph = fract(cyc), on = step(wetH(c + floor(cyc) * 1.37 + fl), rate * .9 + .05);
    vec2 d = f - (vec2(h, h2) * .4 + .3);
    float r = length(d), x = r - ph * .3;
    float a = (1. - ph); a *= a;
    g += d / max(r, 1e-3) * sin(x * 55.) * exp(-x * x * 900.) * a * on;
  }
  return g;
}
// puddle coverage at world point p: broad blotches with ragged edges, never tiling or swimming.
// low = how much this spot collects water (gutters, ruts > 0, crowns < 0). pud = 0..1 core, halo = damp rim.
void wetPuddle(vec2 p, float low, out float pud, out float halo) {
  float m = wetF(p * .15) * .66 + wetN(p * .93 + 3.7) * .34 + low;
  float thr = mix(1.3, .56, uWetP);
  float fw = fwidth(m) + .015;
  pud = smoothstep(thr, thr + fw + .03, m) * step(.02, uWetP);
  halo = smoothstep(thr - .16, thr, m) * uWetP;
}
// slope of a puddle's surface: rain rings close up, a fine shiver in the wind
vec2 wetPuddleSlope(vec2 p, float dist) {
  vec2 s = vec2(0.);
  if (uWetR > .01 && dist < 34.) s = wetRings(p, uWetT, uWetR, 2.2) * 1.5 * (1. - smoothstep(14., 34., dist));
  vec2 q = (p - uWetOff * .25) * 2.3;
  s += (vec2(wetN(q), wetN(q + 9.3)) - .5) * .05 * smoothstep(1., 9., uWetWind.z);
  return s;
}
`;

// ------------------------------------------------------------------ generic wet patch
// per kind: darkening / gloss when wet, puddle bias, the colour under standing water
const KINDS = {
  stone: { dark: .3, gloss: .45, bias: -.14, tint: 'diffuseColor.rgb * .42' },
  soil: { dark: .4, gloss: .62, bias: .04, tint: 'mix(diffuseColor.rgb * .45, vec3(.07, .058, .042), .65)' },
  street: { dark: .36, gloss: .4, bias: .02, tint: 'diffuseColor.rgb * .35' },
};
const VDECL = 'varying vec3 vWetP;';
const VBODY = `{ vec4 wetWP = vec4(transformed, 1.0);
  #ifdef USE_BATCHING
  wetWP = batchingMatrix * wetWP;
  #endif
  #ifdef USE_INSTANCING
  wetWP = instanceMatrix * wetWP;
  #endif
  vWetP = (modelMatrix * wetWP).xyz; }`;

function fragBody(K, puddles) {
  return /* glsl */`
  float wetPudA = 0.;
  if (uWetW + uWetP > .002) {
    vec3 wWN = inverseTransformDirection(nonPerturbedNormal, viewMatrix);
    float wUp = smoothstep(.86, .97, wWN.y);
    float wDist = length(vViewPosition);
    diffuseColor.rgb *= 1. - uWetW * ${K.dark.toFixed(3)} * (.55 + .45 * wUp);
    roughnessFactor = mix(roughnessFactor, roughnessFactor * ${K.gloss.toFixed(3)}, uWetW * (.4 + .6 * wUp));
    ${puddles ? `
    float wPud, wHalo; wetPuddle(vWetP.xz, ${K.bias.toFixed(3)}, wPud, wHalo);
    wPud *= wUp; wHalo *= wUp;
    diffuseColor.rgb *= 1. - wHalo * .2;
    roughnessFactor = mix(roughnessFactor, roughnessFactor * .55, wHalo);
    if (wPud > 0.) {
      vec2 wS = wetPuddleSlope(vWetP.xz, wDist);
      vec3 wPN = normalize((viewMatrix * vec4(normalize(vec3(wS.x, 1., wS.y)), 0.)).xyz);
      normal = normalize(mix(normal, wPN, wPud));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${K.tint}, wPud);
      roughnessFactor = mix(roughnessFactor, .05, wPud);
      wetPudA = wPud;
    }` : ''}
  }`;
}

// Patch a MeshStandardMaterial (after any onBeforeCompile it already has). puddles: standing water on the
// up-facing parts; reflect: also mark the pixels for the screen-space reflection (see screen-effects.js).
export function wetPatch(mat, kind = 'stone', { puddles = true, reflect = false } = {}) {
  if (!mat || mat.userData.wetKind) return mat;
  const K = KINDS[kind] || KINDS.stone;
  mat.userData.wetKind = kind;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    if (!sh.fragmentShader.includes('#include <lights_physical_fragment>')) return;   // not a PBR material
    Object.assign(sh.uniforms, WU);
    const hasWet = sh.fragmentShader.includes('float wetH(');
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VDECL)
      .replace('#include <project_vertex>', '#include <project_vertex>\n' + VBODY);
    let f = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + VDECL + (hasWet ? '' : WET_DECL + WET_GLSL))
      .replace('#include <lights_physical_fragment>', fragBody(K, puddles) + '\n#include <lights_physical_fragment>');
    if (reflect) f = f.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n gl_FragColor.a = 1.7 + wetPudA * 1.3;');
    sh.fragmentShader = f;
  };
  const k0 = mat.customProgramCacheKey?.() || '';
  mat.customProgramCacheKey = () => k0 + '|wet-' + kind + (puddles ? 'P' : '') + (reflect ? 'R' : '');
  mat.needsUpdate = true;
  return mat;
}

// ------------------------------------------------------------------ tyre spray
// One Points cloud, a fixed pool, ring-allocated. Each wheel sheds droplets at a rate proportional to
// speed x surface water; droplets leave the tread, fly back and up, slow in the air and fall. A thin mist
// curtain trails fast cars. Soft, semi-transparent, normal blending, lit with the rain tint: mist, not glow.
export function createSpray(scene, quality = {}) {
  const N = quality.low ? 500 : 1500;
  const pos = new Float32Array(N * 3), vel = new Float32Array(N * 3), age = new Float32Array(N), life = new Float32Array(N), size = new Float32Array(N), amp = new Float32Array(N);
  const attrA = new Float32Array(N * 2);   // (alpha, size) per particle for the shader
  for (let i = 0; i < N; i++) { pos[i * 3 + 1] = -1e4; life[i] = 1; age[i] = 2; }
  const geo = new THREE.BufferGeometry();
  const pAttr = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage);
  const aAttr = new THREE.BufferAttribute(attrA, 2).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position', pAttr); geo.setAttribute('pa', aAttr);
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e7);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, fog: true,
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tint: { value: new THREE.Color(.6, .64, .68) }, px: { value: 600 } }]),
    vertexShader: /* glsl */`
      attribute vec2 pa; uniform float px; varying float vA;
      #include <fog_pars_vertex>
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.);
        gl_Position = projectionMatrix * mvPosition;
        float d = max(.5, -mvPosition.z);
        gl_PointSize = clamp(pa.y * px / d, 1., 80.);
        vA = pa.x * smoothstep(2., 6., d) * (1. - smoothstep(60., 90., d));   // never a blob on the lens
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */`
      uniform vec3 tint; varying float vA;
      #include <fog_pars_fragment>
      void main() {
        vec2 c = gl_PointCoord * 2. - 1.; float r = dot(c, c);
        if (r > 1.) discard;
        float a = exp(-r * 3.) * (1. - r) * vA;
        gl_FragColor = vec4(tint, a);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
  const pts = new THREE.Points(geo, mat);
  pts.name = 'tyre spray'; pts.frustumCulled = false; pts.renderOrder = 4;
  scene.add(pts);
  let head = 0, alive = 0, acc = 0, scan = 0, nearN = 0;
  const near = new Array(8).fill(null), found = [];
  let seed = 1234567;
  const R = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);

  const emit = (x, y, z, vx, vy, vz, sz, lf, am) => {
    const i = head; head = (head + 1) % N;
    pos[i * 3] = x; pos[i * 3 + 1] = y; pos[i * 3 + 2] = z;
    vel[i * 3] = vx; vel[i * 3 + 1] = vy; vel[i * 3 + 2] = vz;
    age[i] = 0; life[i] = lf; size[i] = sz; amp[i] = am;
  };
  // one vehicle (forward = (sin yaw, cos yaw)): the wheels throw a fan behind them, a mist curtain at speed
  const vehicle = (x, ground, z, yaw, spd, W, L, k, dt, budget) => {
    const s = Math.abs(spd); if (s < 2.5) return;
    const sn = Math.sin(yaw), cs = Math.cos(yaw), dir = spd >= 0 ? 1 : -1;
    const rate = Math.min(budget, (s - 2.5) * 16 * k);     // droplets / s
    const n = rate * dt; let cnt = Math.floor(n) + (R() < n - Math.floor(n) ? 1 : 0);
    while (cnt-- > 0) {
      const side = R() < .5 ? -1 : 1, front = R() < .3;
      const lx = side * (W * .5 - .14), lz = (front ? .34 : -.33) * L * dir;   // contact patch (local: x right, z forward)
      const px = x + lx * cs + lz * sn, pz = z - lx * sn + lz * cs;
      const back = s * (.25 + .4 * R()), up = 1.1 + s * (.05 + .08 * R()), out = side * (.3 + 1.5 * R());
      const vx = sn * (spd - dir * back) + cs * out, vz = cs * (spd - dir * back) - sn * out;
      emit(px, ground + .1, pz, vx, up, vz, .04 + .06 * R() + s * .002, .3 + .45 * R(), .13);
    }
    const m = Math.max(0, s - 9) * 1.5 * k * dt; let mc = Math.floor(m) + (R() < m - Math.floor(m) ? 1 : 0);
    while (mc-- > 0) {
      const lx = (R() - .5) * W, lz = -L * .55 * dir;
      emit(x + lx * cs + lz * sn, ground + .25 + R() * .45, z - lx * sn + lz * cs, sn * spd * .55, .35 + R() * .6, cs * spd * .55, .5 + R() * .6, .8 + .7 * R(), .045);
    }
  };
  // car: { x, y, z, yaw, vf|speed, dims }, traffic: Traffic (near()), walker: { x, y, z, speed }
  const update = (dt, { car, carActive, walker, traffic, tint } = {}) => {
    dt = Math.min(.1, Math.max(0, dt || 0));
    const wet = WET.wet, pud = WET.puddles;
    const k = clamp01((wet - .1) / .5) * (.5 + .9 * pud) + WET.rain * .2 * wet;   // how much water is on the road
    if (tint) mat.uniforms.tint.value.copy(tint).multiplyScalar(1.1);
    if (k > .01 && dt > 0) {
      if (car && carActive) vehicle(car.x, car.y, car.z, car.yaw, car.vf ?? car.speed, car.dims?.W ?? 1.85, car.dims?.L ?? 4.6, k, dt, 170);
      const fx = carActive ? car?.x : walker?.x, fz = carActive ? car?.z : walker?.z;
      if ((scan -= dt) <= 0 && traffic?.near && fx !== undefined) {   // rescan a few times a second
        scan = .25; nearN = 0;
        for (const v of traffic.near(fx, fz, 36, found)) {
          if (nearN >= near.length) break;
          if (v.active !== false && (v.speed ?? 0) > 3 && v.dims && v.type !== 'bike') near[nearN++] = v;
        }
      }
      for (let j = 0; j < nearN; j++) { const v = near[j]; vehicle(v.x, v.y ?? 0, v.z, v.yaw, v.speed, v.dims.W, v.dims.L, k * .6, dt, 70); }
      if (walker && !carActive && pud > .15 && (walker.speed ?? 0) > 1.2) {   // footsteps through standing water
        acc += dt * walker.speed * 2 * pud;
        while (acc > 1) { acc -= 1; for (let q = 0; q < 4; q++) emit(walker.x + (R() - .5) * .3, (walker.y ?? 0) + .03, walker.z + (R() - .5) * .3, (R() - .5) * 1.1, .7 + R(), (R() - .5) * 1.1, .03 + R() * .03, .3 + R() * .2, .25); }
      }
    } else nearN = 0;
    alive = 0;
    const drag = Math.exp(-2.2 * dt);
    for (let i = 0; i < N; i++) {
      if (age[i] >= life[i]) { if (attrA[i * 2] !== 0) { attrA[i * 2] = 0; pos[i * 3 + 1] = -1e4; } continue; }
      age[i] += dt; alive++;
      vel[i * 3] *= drag; vel[i * 3 + 2] *= drag; vel[i * 3 + 1] = vel[i * 3 + 1] * drag - 9.8 * dt * .55;
      pos[i * 3] += vel[i * 3] * dt; pos[i * 3 + 1] += vel[i * 3 + 1] * dt; pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
      const t = age[i] / life[i];
      attrA[i * 2] = amp[i] * Math.min(1, t * 8) * (1 - t) * (1 - t);
      attrA[i * 2 + 1] = size[i] * (1 + t * 3);
    }
    pts.visible = alive > 0;
    if (alive) { pAttr.needsUpdate = true; aAttr.needsUpdate = true; }
  };
  const setPixelScale = (renderer, camera) => { mat.uniforms.px.value = renderer.domElement.height * .5 / Math.tan(camera.fov * Math.PI / 360); };
  const dispose = () => { scene.remove(pts); geo.dispose(); mat.dispose(); };
  return { update, setPixelScale, dispose, get alive() { return alive; }, points: pts };
}
