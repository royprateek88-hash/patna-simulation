// [rx-road] Photo-real road surfaces for the real map (and cheap reuse in the compact world).
//  - asphaltLook: CC0 aggregate (Poly Haven asphalt_pit_lane) in world space with a macro layer (aerial_asphalt_01),
//    tyre polish in the wheel paths, patch repairs, sealed and open cracks, oil drips (heavier near junctions),
//    wind-blown sand and dust at the kerbs, worn thermoplastic markings with ragged edges and a raised normal,
//    and a contact-AO strip against the barriers and kerbs.
//  - concreteLook: triplanar concrete_wall_008 with formwork lifts and tie holes, rain streaks, dust on top faces,
//    a grimy base where a barrier meets the road, chipped spots, and painted kerb stripes.
//  - medianLook: dusty brown median earth with patchy, sun-dried grass.
//  - paverLook: granite pavers with dirt in the joints, rocked slabs and stains (promenade).
// All of it is shader work on the existing batched meshes: no extra draw calls except the road studs.
import * as THREE from 'three';
import { A } from '../core/assets.js';
import { lampSurface } from './batch.js';
import { WU, WET_DECL, WET_GLSL } from '../env/wet.js';   // [wet] shared weather uniforms (src/env/wet.js)

// ---------------------------------------------------------------- shared GLSL
export const RX_NOISE = /* glsl */`
float rxH(vec2 p) { vec3 p3 = fract(vec3(p.xyx) * .1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y) * p3.z); }
float rxN(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3. - 2. * f);
  return mix(mix(rxH(i), rxH(i + vec2(1., 0.)), f.x), mix(rxH(i + vec2(0., 1.)), rxH(i + vec2(1., 1.)), f.x), f.y); }
float rxF(vec2 p) { float a = 0., w = .5; for (int k = 0; k < 4; k++) { a += w * rxN(p); p = p * 2.03 + 17.1; w *= .5; } return a / .9375; }
float rxCov(float d, float r, float fw) { fw = max(fw, 1e-4); return clamp((min(d + fw * .5, r) - max(d - fw * .5, -r)) / fw, 0., 1.); }
// Integrate a repeating painted band over the pixel footprint. Filtering just
// one interval loses its neighbour at the wrap and flickers at grazing angles.
float rxBand(float x, float period, float width, float footprint) {
  float w = max(footprint, .001);
  float phase = mod(x, period);
  vec2 ends = phase + vec2(-.5,.5)*w;
  vec2 cycles = floor(ends/period);
  vec2 paint = cycles*width + clamp(ends-cycles*period, 0., width);
  float value = clamp((paint.y-paint.x)/w,0.,1.);
  return mix(value,width/period,smoothstep(.7,1.5,w/period));
}
// distance to the nearest cell edge of a jittered grid (for crazing / alligator cracks and leaf clusters)
float rxCell(vec2 p, out vec2 id) {
  vec2 i = floor(p), f = fract(p); float d1 = 8., d2 = 8.; id = i;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(float(x), float(y)), o = vec2(rxH(i + g), rxH(i + g + 19.7)) * .8 + .1, r = g + o - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = i + g; } else if (d < d2) d2 = d;
  }
  return sqrt(d2) - sqrt(d1);
}
// bump from a height field (metres) using screen-space derivatives
vec3 rxBump(vec3 pos, vec3 n, float h) {
  vec3 sx = dFdx(pos), sy = dFdy(pos); vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 r1 = cross(sy, n), r2 = cross(n, sx); float det = dot(sx, r1);
  vec3 g = sign(det) * (dh.x * r1 + dh.y * r2);
  return normalize(abs(det) * n - g);
}
`;

const VERT_DECL = 'varying vec3 rxPW; varying vec3 rxWN; varying vec2 rxUV;';
const VERT_BODY = `rxUV = uv; rxWN = normalize(mat3(modelMatrix) * objectNormal);
  #ifdef USE_INSTANCING
  rxPW = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz; rxWN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * objectNormal);
  #else
  rxPW = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif`;

function inject(mat, key, { uniforms, decl = '', color = '', rough = '', normal = '', ao = '', emissive = '', last = '' }) {
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, uniforms);
    const first = !sh.vertexShader.includes('varying vec3 rxPW;');   // a material can be injected more than once
    if (first) sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VERT_DECL)
      .replace('#include <fog_vertex>', '#include <fog_vertex>\n' + VERT_BODY);
    let f = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + (first ? VERT_DECL + RX_NOISE : '') + decl)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + color)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + rough)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + normal)
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\n' + ao);
    if (emissive) f = f.replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + emissive);
    if (last) f = f.replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + last);
    sh.fragmentShader = f;
  };
  const k0 = mat.customProgramCacheKey?.() || '';
  mat.customProgramCacheKey = () => k0 + '|rx-' + key;
  return mat;
}

// texture sets (loaded in assets.js, [rx-road] block); fall back to the older sets if missing
const T = () => A.tex.rx || {};

// Neutralise the warm scan before applying dust. Fade the extra stone
// contrast at grazing angles where subpixel detail would shimmer.
const BITUMEN = /* glsl */`
// Break up the 1.96 m repeat without another scan or a texture seam.
// Both roads and decks sample the same continuous world-space coordinates.
vec2 asphaltCoords(vec2 p) {
  vec2 phase = mat2(.37, -.19, .23, .43) * p;
  return (p + .24 * sin(phase)) / 1.96;
}
vec3 bitumen(vec3 scan, float macroTone, vec2 metres) {
  float stone = dot(scan, vec3(.25, .65, .10));
  float resolved = 1. - smoothstep(.025, .16, length(fwidth(metres)));
  float grit = clamp((stone - .052) * 6., -.22, .24);
  vec3 base = mix(vec3(stone), scan, .18) * vec3(.97, 1.04, 1.12);
  return base * mix(.71, 1.36, smoothstep(.055, .23, macroTone)) * (1. + grit * resolved);
}
`;

// ---------------------------------------------------------------- asphalt
// mode 'gp': the Ganga Path carriageway, uv = (0..1 across from the median edge over 11 m, s / 24)
// mode 'deck': a bridge / flyover deck, uv = (lateral offset m, s m), vertex colour = (half width / 16, two-way, lanes / 4)
// mode 'plain': any other blacktop (pads, links): texture, macro, polish-free
export function asphaltLook(opts = {}) {
  const { mode = 'gp', wet = { value: 0 }, low = false, base = {} } = opts;
  const { asphalt: pbr, macro } = T();
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.82, metalness: 0.04, envMapIntensity: 0.42, vertexColors: true, ...base });
  const junctions = Array.from({ length: 24 }, () => new THREE.Vector4(0, 0, 0, 0));
  const u = {
    rxAD: { value: pbr.map }, rxAN: { value: pbr.nor }, rxAR: { value: pbr.rough },
    rxSD: { value: A.tex.sand.map }, rxMD: { value: macro.map },
    rxWet: WU.uWetW, rxJ: { value: junctions }, rxDrift: { value: new THREE.Vector4(0, 0, 0, 0) },
  };
  mat.userData.junctions = junctions; mat.userData.drift = u.rxDrift.value;   // drift = (x, z, radius, strength)
  const M = mode === 'gp' ? 1 : mode === 'deck' ? 2 : 0;
  inject(mat, 'asphalt' + M + (low ? 'L' : ''), {
    // [wet] reflective when wet (screen-effects.js WET_MASK), mirror in puddles; only the road top, never a face turned from the sky
    last: 'gl_FragColor.a = normalize(rxWN).y > .7 ? 2.0 + wPud : 1.0;',
    uniforms: { ...u, ...WU },
    decl: `${BITUMEN}
      uniform sampler2D rxAD, rxAN, rxAR, rxSD, rxMD; uniform float rxWet; uniform vec4 rxJ[24]; uniform vec4 rxDrift;
      ${WET_DECL}
      ${WET_GLSL}
      #define RX_MODE ${M}
      #define RX_LOW ${low ? 1 : 0}`,
    color: /* glsl */`
      float rxDist = length(vViewPosition);
      vec2 P = rxPW.xz;
      vec2 tuv = asphaltCoords(P);
      vec3 ad = texture2D(rxAD, tuv).rgb;
      float macroTone = dot(texture2D(rxMD, P / 43.).rgb, vec3(.25, .65, .10));
      // The close scan supplies aggregate and the aerial scan supplies cured patches and tyre wear.
      vec3 col = bitumen(ad, macroTone, P);
      float deckJoint = 0.;
      float A = 0., Wd = 11., S = 0., trk = 0., laneC = 9., paintY = 0., paintW = 0., sandA = 0., dustF = 0., ao = 1.;
      float oil = 0., wearF = .5;
      #if RX_MODE > 0
        #if RX_MODE == 1
          A = rxUV.x * 11.; Wd = 11.; S = rxUV.y * 24.;
        #else
          float e = vColor.r * 16.; A = rxUV.x + e; Wd = 2. * e; S = rxUV.y;
        #endif
        float fa = fwidth(A), fs = fwidth(S), far = smoothstep(70., 240., rxDist);
        // ---- lanes and subtle wheel-path darkening (no white longitudinal stripe artifacts)
        #if RX_MODE == 1
          laneC = abs(mod(A - .20, 3.7) - 1.85);
          trk = exp(-pow(abs(laneC - .72) / .42, 2.)) * step(.6, A) * step(A, 7.2);
        #else
          float nl = max(1., floor(vColor.b * 8. + .5)), lw = (Wd - .8) / nl, loc = mod(A - .4, lw) - lw * .5;
          laneC = abs(loc);
          trk = exp(-pow(abs(laneC - .76) / .39, 2.)) * step(.45, A) * step(A, Wd - .45);
          deckJoint = rxBand(S + .065, 30., .13, fs);
        #endif
        // ---- junctions nearby (subtle oil/rubber darkening)
        float jn = 0.;
        if (rxDist < 120.) {
          for (int k = 0; k < 24; k++) { vec4 j = rxJ[k]; if (j.w <= 0.) break; float d = length(P - j.xy); jn = max(jn, 1. - smoothstep(j.z * .35, j.z, d)); }
          oil = smoothstep(.62, .85, rxN(vec2(A * 2.5, S * .7))) * exp(-pow(laneC / .40, 2.)) * (.2 + .5 * jn) * (1. - far);
        }
        // ---- crisp road markings: white dashed lane dividers + solid yellow edge lines
        float en = (rxN(vec2(A * 24., S * 3.7)) - .5) * .012
          * (1. - smoothstep(.25, 1., max(fa*24.,fs*3.7)));
        #if RX_MODE == 1
          float dsh = rxBand(S, 9., 3.6, fs);
          float edgeGuide = rxBand(S, 3., 1.15, fs);
          paintY = max(rxCov(A - .27 + en, .075, fa) * vColor.r, rxCov(A - 7.68 + en, .075, fa) * vColor.g);
          paintW = max(rxCov(A - 10.62 + en, .075, fa) * vColor.g, rxCov(A - 3.9 + en, .075, fa) * dsh);
          float mergeGuide = max(rxCov(A - .27,.075,fa)*(1.-vColor.r), rxCov(A - 7.68,.075,fa)*(1.-vColor.g));
          paintW = max(paintW, mergeGuide * edgeGuide);
          // Two through arrows in each travel lane, 20 and 45 m before a junction.
          float toJoin = vColor.b - S;
          float alongArrow = min(abs(toJoin-20.),abs(toJoin-45.));
          float acrossArrow = min(abs(A-2.05),abs(A-5.75));
          float ahead = toJoin < 32.5 ? 20. - toJoin : 45. - toJoin;
          float shaft = rxCov(acrossArrow,.105,fa)*rxCov(ahead+.52,1.36,fs);
          float pointWidth = max(0., (1.93-ahead)*.41);
          float arrowhead = rxCov(acrossArrow,pointWidth,fa+fs*.41)*rxCov(ahead-1.24,.69,fs);
          paintW=max(paintW,max(shaft,arrowhead)*(1.-smoothstep(65.,135.,rxDist))*step(alongArrow,2.2));
        #else
          // Deck flags retain the two-way bit while opening just the joining edge.
          float flags = floor(vColor.g + .5);
          float twoWay = mod(flags,2.);
          float leftEdge = 1.-mod(floor(flags*.5),2.);
          float rightEdge = 1.-mod(floor(flags*.25),2.);
          paintY = max(rxCov(A - .30 + en, .07, fa)*leftEdge, rxCov(A - (Wd - .30) + en, .07, fa)*rightEdge);
          if (twoWay > .5 && flags < 2.) {
            paintY = max(paintY, max(rxCov(A - (Wd * .5 - .12) + en, .05, fa), rxCov(A - (Wd * .5 + .12) + en, .05, fa)));
          }
          if (nl > 1.5) {
            float dsh = rxBand(S, 9., 3.6, fs);
            float b = mod(A - .4 + lw * .5, lw) - lw * .5;
            float centerMask = twoWay > .5 ? smoothstep(.35, .6, abs(A - Wd * .5)) : 1.;
            paintW = max(paintW, rxCov(b + en, .07, fa) * (flags > 1.5 ? 0. : dsh) * step(.6, A) * step(A, Wd - .6) * centerMask);
          }
        #endif
        wearF = mix(rxN(vec2(A * 3.5, S * .8)), .5, smoothstep(.25, 1., max(fa*3.5,fs*.8)));
        float keep = 1. - smoothstep(.57, .88, wearF) * .34;
        paintW *= keep; paintY *= keep;
        // ---- kerb-side sand & AO (only on at-grade Ganga Path, never pale streaks on flyovers)
        #if RX_MODE == 1
          float dz = rxDrift.w * (1. - smoothstep(rxDrift.z * .6, max(.001,rxDrift.z), length(P - rxDrift.xy)));
          float sw = .15 + (1.6 + dz * .8) * pow(max(0., rxN(vec2(S * .011, 3.)) * 1.4 - .6 + dz * .1), 1.4);
          float fing = rxN(vec2(A * 1.2, S * .2));
          sandA = smoothstep(Wd - sw - .5, Wd - sw + .5, A + (fing - .5) * 1.5) * (1. - trk * .75) * .65;
          dustF = smoothstep(Wd - sw - 2.2, Wd - sw, A) * .3 + (1. - smoothstep(0., .9, A)) * .2;
          ao = mix(.55, 1., smoothstep(0., .5, Wd - A)) * mix(.7, 1., smoothstep(0., .25, A));
        #else
          float edge = min(A, Wd - A);
          ao = mix(.58, 1., smoothstep(0., .45, edge));
        #endif
      #else
        trk = 0.;
      #endif
      // ---- compose cleanly
      // Paired tyre polish and rough tar repairs follow the road's chainage,
      // so a bend or the next streamed batch doesn't restart the pattern.
      #if RX_MODE > 0 && RX_LOW == 0
        float roadDetail=1.-smoothstep(32.,106.,rxDist);
        vec2 crackUV=vec2(A, S);
        float crackWidth=max(.002,fa+.06*fs);
        if(roadDetail>0.){
          float chip=clamp((ad.g-.12)*3.5,-.4,.4);
          float scar=A-Wd*.32+.11*(rxN(crackUV*vec2(1.,.5))-.5)+.045*chip;
          float lengthMask=smoothstep(.39,.72,rxN(vec2(floor(S/32.),2.7)));
          float seal=rxCov(scar,.024,crackWidth)*lengthMask*roadDetail;
          float shoulder=1.-smoothstep(.07,.52+chip*.24,min(A,Wd-A));
          col=mix(col,vec3(.032,.029,.026),seal*.78);
          col=mix(col,vec3(.18,.135,.087),shoulder*(.19+chip*.24)*roadDetail);
          trk*=1.+.25*chip*roadDetail;
        }
      #endif
      col *= 1. - trk * .18;
      col = mix(col, col * .68, oil * .55);
      vec3 dustC = vec3(.22, .19, .15);
      col = mix(col, dustC, dustF * .45);
      vec3 wpaint = mix(vec3(.54, .54, .52), vec3(.78, .79, .77), wearF);
      vec3 ypaint = vec3(.72, .48, .04);
      float paintGrain = clamp((ad.g - .05) * 2.3, -.095, .11)
        * (1. - smoothstep(.025, .14, length(fwidth(P))));
      wpaint *= 1. + paintGrain;
      ypaint *= 1. + paintGrain;
      col = mix(col, wpaint, paintW);
      col = mix(col, ypaint, paintY);
      vec2 sandUV = P / 2.2;
      vec2 sandDx = dFdx(sandUV), sandDy = dFdy(sandUV);
      if (sandA > .001) {
        vec3 sandC = textureGrad(rxSD, sandUV, sandDx, sandDy).rgb / vec3(.225, .171, .108) * vec3(.38, .27, .15);
        col = mix(col, sandC, sandA);
      }
      col *= mix(.76, 1., ao) * (1. - deckJoint * .36);
      // [wet] water darkens tarmac and collects in gutters & ruts
      col *= 1. - rxWet * mix(.38, .25, sandA);
      float wLow = -.08, wPud = 0., wHalo = 0.;
      #if RX_MODE == 1
        wLow = (1. - smoothstep(0., 1.7, Wd - A)) * .5 + (1. - smoothstep(0., .9, A)) * .3 + trk * .2 - max(paintW, paintY) * .12 - .1;
      #elif RX_MODE == 2
        wLow = (1. - smoothstep(0., 1.4, min(A, Wd - A))) * .42 + trk * .2 - .1;
      #endif
      if (uWetP > .02) wetPuddle(P, wLow, wPud, wHalo);
      wPud *= 1. - smoothstep(.2, .9, sandA) * .7;
      col *= 1. - wHalo * .16;
      col = mix(col, col * .35, wPud);
      diffuseColor.rgb = col;
    `,
    rough: /* glsl */`
      { float rr = texture2D(rxAR, tuv).r;
        float r = rr - trk * .12 - oil * .2;
        r = mix(r, .48, max(paintW, paintY)); r = mix(r, .96, max(sandA, dustF * .4));
        roughnessFactor = mix(clamp(r, .32, 1.), mix(.22, .52, sandA), rxWet);
        roughnessFactor = mix(roughnessFactor, roughnessFactor * .58, wHalo);
        roughnessFactor = mix(roughnessFactor, .04, wPud); }
    `,
    normal: /* glsl */`
      { vec3 tn = texture2D(rxAN, tuv).xyz * 2. - 1.;
        float ns = .5 * (1. - trk * .35) * (1. - max(paintW, paintY) * .55) * (1. - sandA * .6) * (1. - smoothstep(40., 160., rxDist) * .6);
        vec3 wn = normalize(vec3(tn.x * ns, 1., -tn.y * ns));
        vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        normal = normalize(normal + (normalize((viewMatrix * vec4(wn, 0.)).xyz) - up));
        if (wPud > 0.) {
          vec2 wS = wetPuddleSlope(P, rxDist);
          normal = normalize(mix(normal, normalize((viewMatrix * vec4(normalize(vec3(wS.x, 1., wS.y)), 0.)).xyz), wPud));
        } }
    `,
    ao: /* glsl */`
      reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao;
    `,
  });
  return lampSurface(mat, 'rxPW');
}

// ---------------------------------------------------------------- concrete
// Clean architectural grey concrete (#8c9096) with subtle formwork panel lines, bevelled appearance,
// and black-and-yellow crash barrier stripes/chevrons along ramps.
export function concreteLook(base = {}, { formwork = 1, tint = 1 } = {}) {
  const pbr = T().concrete;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.84, metalness: 0.02, envMapIntensity: 0.45, ...base });
  inject(mat, 'concrete2', {
    uniforms: { rxCD: { value: pbr.map }, rxCN: { value: pbr.nor }, rxCR: { value: pbr.rough }, uWetW: WU.uWetW },
    decl: `uniform sampler2D rxCD, rxCN, rxCR; uniform float uWetW;`,
    color: /* glsl */`
      vec3 cn = normalize(rxWN), an = abs(cn);
      int ax = an.y > max(an.x, an.z) ? 1 : an.x > an.z ? 0 : 2;
      vec2 cu = ax == 1 ? rxPW.xz : ax == 0 ? rxPW.zy : rxPW.xy;
      float hz = ax == 0 ? rxPW.z : rxPW.x;
      vec2 ctuv = cu / 2.71;
      vec3 cd = texture2D(rxCD, ctuv).rgb;
      float castTone = dot(cd, vec3(.25, .65, .10)) / .235;
      float rxDist = length(vViewPosition);
      // Clean architectural concrete (#8c9096 baseline modulated gently by vertex tint & micro-grain)
      vec3 baseGray = mix(vec3(.263, .279, .305), diffuseColor.rgb, .35) * ${tint.toFixed(3)};
      vec3 col = baseGray * mix(.82, castTone, .86);
      float vert = 1. - smoothstep(.5, .8, an.y);
      // Subtle architectural formwork panel lines & expansion joints
      float fy = fwidth(rxPW.y) + .002, fh = fwidth(hz) + .002;
      float form = max(rxCov(mod(rxPW.y + .6, 1.2) - .6, .005, fy), rxCov(mod(hz + 1.2, 2.4) - 1.2, .005, fh)) * vert * ${formwork.toFixed(2)};
      float soffit = smoothstep(.65, .95, -cn.y);
      vec2 panels = abs(mod(cu + vec2(2.0, 1.2), vec2(4.0, 2.4)) - vec2(2.0, 1.2));
      float seams = rxCov(min(panels.x, panels.y), .035, max(fwidth(cu.x), fwidth(cu.y)) + .001);
      col *= 1. - form * .15 - soffit * seams * .22;
      // Subtle grounded base contact darkening (0..0.38m) without muddy streaks
      float baseG = rxUV.x > .5 && rxUV.x < 1.5 ? 1. - smoothstep(0., .38, rxUV.y) : 0.;
      col *= 1. - baseG * .24;
      float expansion = step(1.8, rxUV.x) * step(rxUV.x, 3.5)
        * rxBand(rxUV.y + .065, 30., .13, fwidth(rxUV.y));
      // Crisp painted black-and-yellow crash barrier stripes (uv.x ~ 2) and ramp chevrons (uv.x ~ 3)
      float paintK = 0.;
      float stripePhase = rxUV.y - (rxUV.x > 2.5 ? rxPW.y * .6 : 0.);
      float stripeWidth = fwidth(stripePhase);
      if (rxUV.x > 1.5 && rxUV.x < 3.5) {
        float period = rxUV.x > 2.5 ? 1.6 : 2.;
        float chevron = rxBand(stripePhase, period, period*.5, stripeWidth+.003);
        vec3 pc = vec3(.72, .48, .04);
        vec3 pk = mix(vec3(.028, .028, .030), pc, chevron);
        paintK = 1.;
        col = mix(col, pk * mix(.66, 1., castTone), .93);
      }
      float cWet = uWetW * (smoothstep(.35, .85, cn.y) + .45 * vert);
      col *= 1. - cWet * .28 * (1. - paintK * .4);
      diffuseColor.rgb = col * (1. - expansion * .36);
    `,
    rough: /* glsl */`
      roughnessFactor = mix(texture2D(rxCR, ctuv).r, .48, paintK);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * .55, cWet);
    `,
    normal: /* glsl */`
      { vec3 tn = texture2D(rxCN, ctuv).xyz * 2. - 1.;
        float ns = .55 * (1. - smoothstep(30., 130., rxDist) * .6);
        vec3 wn = ax == 1 ? vec3(tn.x * ns, 1. * sign(cn.y), -tn.y * ns) : ax == 0 ? vec3(sign(cn.x), tn.y * ns, tn.x * ns) : vec3(tn.x * ns, tn.y * ns, sign(cn.z));
        wn = normalize(wn + cn * .001);
        vec3 gv = normalize((viewMatrix * vec4(cn, 0.)).xyz);
        normal = normalize(normal + (normalize((viewMatrix * vec4(wn, 0.)).xyz) - gv));
        normal = rxBump(-vViewPosition, normal, -form * .003); }
    `,
    ao: /* glsl */`
      reflectedLight.indirectDiffuse *= 1. - baseG * .25 - form * .12;
    `,
  });
  return mat;
}

// ---------------------------------------------------------------- dressed stone and painted render
// For the reconstructed landmarks (maidan-landmarks.js). Unlike concreteLook it keeps the vertex colour (red and buff
// sandstone, white render, green paint) and only adds the scanned grain, ashlar courses (ashlar = 1: 0.6 m courses,
// 1.2 m blocks laid half-bond, each block's tone a little different), rain streaks down the walls and the wet darkening.
export function stoneLook(base = {}, { ashlar = 0, grain = 0.5, streaks = 1 } = {}) {
  const pbr = T().concrete;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, metalness: 0.0, envMapIntensity: 0.45, ...base });
  inject(mat, 'stone' + ashlar + '-' + streaks, {
    uniforms: { rxCD: { value: pbr.map }, rxCN: { value: pbr.nor }, rxCR: { value: pbr.rough }, uWetW: WU.uWetW },
    decl: `uniform sampler2D rxCD, rxCN, rxCR; uniform float uWetW;
      float rxHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }`,
    color: /* glsl */`
      vec3 cn = normalize(rxWN), an = abs(cn);
      int ax = an.y > max(an.x, an.z) ? 1 : an.x > an.z ? 0 : 2;
      vec2 cu = ax == 1 ? rxPW.xz : ax == 0 ? rxPW.zy : rxPW.xy;
      float hz = ax == 0 ? rxPW.z : rxPW.x;
      vec2 ctuv = cu / 2.71;
      float castTone = dot(texture2D(rxCD, ctuv).rgb, vec3(.25, .65, .10)) / .235;
      float rxDist = length(vViewPosition);
      float vert = 1. - smoothstep(.5, .8, an.y);
      vec3 col = diffuseColor.rgb * mix(1., castTone, ${grain.toFixed(2)});
      float course = floor(rxPW.y / .6), shift = mod(course, 2.) * .6;
      float fy = fwidth(rxPW.y) + .002, fh = fwidth(hz) + .002, near = 1. - smoothstep(70., 190., rxDist);
      float joint = max(rxCov(mod(rxPW.y + .3, .6) - .3, .01, fy), rxCov(mod(hz + shift + .6, 1.2) - .6, .01, fh)) * vert * ${ashlar.toFixed(1)} * near;
      col *= (1. - joint * .3) * (1. + (rxHash(vec2(floor((hz + shift) / 1.2), course)) - .5) * .09 * ${ashlar.toFixed(1)} * vert);
      // rain streaks: thin darker runs in some columns, fading along their length
      float sc = floor(hz * 1.7), sh = rxHash(vec2(sc, 3.1));
      float streak = step(.68, sh) * (.55 + .45 * sin(rxPW.y * .23 + sh * 40.)) * vert * ${streaks.toFixed(1)} * (1. - smoothstep(.2, .5, abs(fract(hz * 1.7) - .5)));
      col *= 1. - streak * .07;
      float cWet = uWetW * (smoothstep(.35, .85, cn.y) + .45 * vert);
      diffuseColor.rgb = col * (1. - cWet * .26);
    `,
    rough: /* glsl */`
      roughnessFactor = mix(roughnessFactor, texture2D(rxCR, ctuv).r, .5);
      roughnessFactor = mix(roughnessFactor, roughnessFactor * .55, cWet);
    `,
    normal: /* glsl */`
      { vec3 tn = texture2D(rxCN, ctuv).xyz * 2. - 1.;
        float ns = .35 * (1. - smoothstep(30., 130., rxDist) * .6);
        vec3 wn = ax == 1 ? vec3(tn.x * ns, 1. * sign(cn.y), -tn.y * ns) : ax == 0 ? vec3(sign(cn.x), tn.y * ns, tn.x * ns) : vec3(tn.x * ns, tn.y * ns, sign(cn.z));
        wn = normalize(wn + cn * .001);
        vec3 gv = normalize((viewMatrix * vec4(cn, 0.)).xyz);
        normal = normalize(normal + (normalize((viewMatrix * vec4(wn, 0.)).xyz) - gv));
        normal = rxBump(-vViewPosition, normal, -joint * .004); }
    `,
  });
  return mat;
}

// ---------------------------------------------------------------- median earth with patchy dry grass
export function medianLook(base = {}) {
  const t = T();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, ...base });
  inject(mat, 'median', {
    uniforms: { rxSoD: { value: t.soil.map }, rxSoN: { value: t.soil.nor }, rxGD: { value: A.tex.grass.map }, rxGN: { value: A.tex.grass.nor }, uWetW: WU.uWetW },
    decl: 'uniform sampler2D rxSoD, rxSoN, rxGD, rxGN; uniform float uWetW;',
    color: /* glsl */`
      vec2 P = rxPW.xz, wp = mod(P, 128.);
      vec3 soil = texture2D(rxSoD, wp / 2.).rgb / vec3(.234, .196, .145) * vec3(.26, .19, .12);
      soil *= mix(.85, 1.12, rxF(P * .09));
      vec3 grass = texture2D(rxGD, wp / 1.6).rgb / vec3(.158, .118, .049) * vec3(.1, .115, .045);
      float g = smoothstep(.45, .7, rxF(P * .33 + 2.)) * .85;
      vec3 col = mix(soil, grass, g);
      col = mix(col, vec3(.3, .25, .15), smoothstep(.55, .8, rxN(P * 1.9)) * g * .45);   // straw
      col = mix(col, vec3(.36, .31, .24), (1. - g) * .25 * rxN(P * .5));                // dust
      float gm = g;
      col *= 1. - uWetW * mix(.42, .22, g);   // [wet] soaked earth goes dark brown, grass a little deeper
      diffuseColor.rgb = col;
    `,
    rough: 'roughnessFactor = mix(.97, mix(.6, .8, gm), uWetW);',
    normal: /* glsl */`
      { vec3 tn = mix(texture2D(rxSoN, wp / 2.).xyz, texture2D(rxGN, wp / 1.6).xyz, gm) * 2. - 1.;
        vec3 wn = normalize(vec3(tn.x * .8, 1., -tn.y * .8));
        vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        normal = normalize(normal + (normalize((viewMatrix * vec4(wn, 0.)).xyz) - up)); }
    `,
  });
  return mat;
}

// ---------------------------------------------------------------- promenade pavers
// uv = (s / 2.4, u / 2.4): 60 cm granite slabs, staggered rows, dirt in the joints, rocked slabs, stains
// granite: 60 cm square granite tiles laid along the walk (uv = along / across in 2.4 m units), as on the JP Ganga
// Path promenade (Commons, "Marine drive, Patna, Bihar.jpg", CC0); the scan gives the grain, the tiles their tone
export function paverLook(base = {}, { plaza = false, granite = false } = {}) {
  const pbr = A.tex.pavers;
  const mat = new THREE.MeshStandardMaterial({ roughness: .81, metalness: 0, envMapIntensity: .45, ...base });
  inject(mat, granite ? 'graniteScan' : plaza ? 'plazaScan' : 'paverScan', {
    uniforms: { rxPvD: { value: pbr.map }, rxPvN: { value: pbr.nor }, rxPvR: { value: pbr.rough }, ...WU },
    decl: 'uniform sampler2D rxPvD, rxPvN, rxPvR;\n' + WET_DECL + WET_GLSL,
    last: 'gl_FragColor.a = normalize(rxWN).y > .7 ? 1.75 + wPud * 1.25 : 1.0;',
    color: /* glsl */`
      float rxDist = length(vViewPosition);
      vec2 puv = rxPW.xz / 1.88;
      vec3 pv = texture2D(rxPvD, puv).rgb;
      float stoneTone = dot(pv, vec3(.25, .65, .10));
      vec3 stone = mix(vec3(stoneTone), pv, .53);
      float topMask = smoothstep(.15, .85, rxWN.y);
      vec3 col = mix(diffuseColor.rgb * .65, stone * (1.05 + .65 * diffuseColor.rgb), topMask);
      ${granite ? `{
        vec2 tg = rxUV * 4.;
        vec2 cell = floor(tg), f = abs(fract(tg) - .5);
        float h = fract(sin(dot(cell, vec2(12.9898, 78.233))) * 43758.5453);
        float jw = fwidth(tg.x) + fwidth(tg.y);
        float joint = smoothstep(.5 - .009 - jw, .5 - .009, max(f.x, f.y)) * .8 * (1. - smoothstep(60., 150., rxDist));
        float dust = rxF(rxPW.xz * .31) * .6 + rxF(rxPW.xz * 1.7) * .4;
        vec3 gran = vec3(.215, .215, .22) * (.82 + .3 * h) * (.8 + .4 * stoneTone / .35);
        gran = mix(gran, vec3(.3, .27, .22), smoothstep(.45, .85, dust) * .5);
        col = mix(col, mix(gran, gran * .45 + vec3(.05, .04, .03), joint), topMask);
      }` : ''}
      float wPud = 0., wHalo = 0.;
      if (uWetP > .02 && topMask > .5) wetPuddle(rxPW.xz, -.09, wPud, wHalo);
      col *= 1. - uWetW * .3 - wHalo * .14;
      diffuseColor.rgb = mix(col, col * .48, wPud);
    `,
    rough: 'roughnessFactor = mix(mix(texture2D(rxPvR, puv).r, .84, 1. - topMask), .42, uWetW); roughnessFactor = mix(roughnessFactor, .06, wPud);',
    normal: /* glsl */`
      if (topMask > .5) {
        vec3 tn = texture2D(rxPvN, puv).xyz * 2. - 1.;
        float relief = ${granite ? '.22' : '.82'} * (1. - smoothstep(24., 105., rxDist) * .65);
        vec3 wn = normalize(vec3(tn.x * relief, 1., -tn.y * relief));
        vec3 up = normalize((viewMatrix * vec4(0., 1., 0., 0.)).xyz);
        normal = normalize(normal + (normalize((viewMatrix * vec4(wn, 0.)).xyz) - up));
        if (wPud > 0.) {
          vec2 slope = wetPuddleSlope(rxPW.xz, rxDist);
          vec3 water = normalize((viewMatrix * vec4(slope.x, 1., slope.y, 0.)).xyz);
          normal = normalize(mix(normal, water, wPud));
        }
      }
    `,
  });
  return mat;
}

// dusty, paint-chipped look for painted steel (railings, kerb hardware): vertex/map colour kept, dirt toward the bottom
export function grimeLook(mat, { bottom = 0, height = 1.2 } = {}) {
  return inject(mat, 'grime' + bottom, {
    uniforms: {},
    color: /* glsl */`
      { float hb = clamp((rxPW.y - ${bottom.toFixed(2)}) / ${height.toFixed(2)}, 0., 1.);
        float n = rxF(rxPW.xz * 2.1 + rxPW.y * 3.);
        diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(.72, .66, .58), (1. - hb) * .55 + n * .2);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.32, .27, .2), smoothstep(.72, .85, rxN(rxPW.xz * 9. + rxPW.y * 13.)) * .5); }
    `,
  });
}

// galvanised steel: zinc spangle, dull grey, dust and a few rust-brown drips
export function galvanisedLook(base = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0x9da3a5, metalness: 0.55, roughness: 0.48, ...base });
  return inject(mat, 'galv', {
    uniforms: {},
    color: /* glsl */`
      { vec3 n = abs(normalize(rxWN)); vec2 cu = n.y > .7 ? rxPW.xz : n.x > n.z ? rxPW.zy : rxPW.xy;
        vec2 id; float e = rxCell(cu * 22., id);
        float sp = rxH(id);
        diffuseColor.rgb *= .86 + .2 * sp;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.42, .38, .32), smoothstep(.5, .9, rxF(cu * vec2(1.5, .4))) * .35);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.3, .18, .09), smoothstep(.83, .95, rxN(vec2(cu.x * 14., cu.y * 1.2))) * .4);
        float rxSp = sp; }
    `,
    rough: 'roughnessFactor = clamp(roughnessFactor + (rxH(floor(rxPW.xz * 22.)) - .5) * .25, .25, .9);',
  });
}

// ---------------------------------------------------------------- road studs (cat's eyes)
// pts: [{ x, z, yaw, col }] -> two instanced meshes (aluminium body, reflectors). Collapsed beyond ~260 m.
export function buildStuds(pts, onNight) {
  const body = new THREE.BufferGeometry();
  // a low trapezoid: 12 x 10 cm base, 8 x 6 cm top, 1.8 cm tall
  const b = [[-.06, 0, -.05], [.06, 0, -.05], [.06, 0, .05], [-.06, 0, .05]], tp = [[-.04, .018, -.03], [.04, .018, -.03], [.04, .018, .03], [-.04, .018, .03]];
  const pos = [], idx = [];
  const push = (...v) => { const i = pos.length / 3; v.forEach((p) => pos.push(...p)); return i; };
  { const i = push(...tp); idx.push(i, i + 2, i + 1, i, i + 3, i + 2); }
  for (const [k0, k1] of [[1, 2], [3, 0]]) { const i = push(b[k0], b[k1], tp[k1], tp[k0]); idx.push(i, i + 1, i + 2, i, i + 2, i + 3); }
  body.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); body.setIndex(idx); body.computeVertexNormals();
  const refl = new THREE.BufferGeometry(), rp = [], ri = [];
  for (const s of [-1, 1]) {   // the two sloped faces that look along the road
    const k0 = s < 0 ? 0 : 2, k1 = s < 0 ? 1 : 3, i = rp.length / 3;
    rp.push(...b[k0], ...b[k1], ...tp[k1], ...tp[k0]);
    ri.push(i, i + 1, i + 2, i, i + 2, i + 3);
  }
  refl.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3)); refl.setIndex(ri); refl.computeVertexNormals();
  const far = (m) => inject(m, 'stud', {
    uniforms: {},
    color: 'if (length(vViewPosition) > 260.) discard;',
  });
  const mb = far(new THREE.MeshStandardMaterial({ color: 0x8c8a84, roughness: 0.55, metalness: 0.5 }));
  const mr = far(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.25, metalness: 0, emissive: 0xffffff, emissiveIntensity: 0.08 }));
  // emissive follows the instance colour (retro-reflection), brighter at night
  inject(mr, 'studE', { uniforms: {}, emissive: '#ifdef USE_INSTANCING_COLOR\n totalEmissiveRadiance *= vColor;\n#endif' });
  onNight?.((n) => { mr.emissiveIntensity = 0.08 + n * 1.6; });
  const ib = new THREE.InstancedMesh(body, mb, pts.length), ir = new THREE.InstancedMesh(refl, mr, pts.length);
  const o = new THREE.Object3D(), c = new THREE.Color();
  pts.forEach((p, i) => {
    o.position.set(p.x, p.y ?? 0.02, p.z); o.rotation.set(0, p.yaw, 0); o.updateMatrix();
    ib.setMatrixAt(i, o.matrix); ir.setMatrixAt(i, o.matrix); ir.setColorAt(i, c.setHex(p.col));
  });
  ib.computeBoundingSphere(); ir.computeBoundingSphere();
  ib.name = 'road studs'; ir.name = 'road stud reflectors';
  ib.receiveShadow = true;
  return [ib, ir];
}

// ---------------------------------------------------------------- clipped median shrubs
// leaf clusters from a 3D-ish cell pattern in world space: per-cluster tone and normal tilt, dark gaps between
// clusters, darker and browner toward the base and inside, dusty on top (instance colour = species tint)
export function shrubLook(base = {}) {
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.85, metalness: 0, ...base });
  return inject(mat, 'shrub', {
    uniforms: {},
    color: /* glsl */`
      vec3 sn = normalize(rxWN);
      float rxDist = length(vViewPosition);
      float near = 1. - smoothstep(25., 80., rxDist);
      vec2 sp = abs(sn.y) > .6 ? rxPW.xz : abs(sn.x) > abs(sn.z) ? rxPW.zy : rxPW.xy;
      vec2 lid = vec2(0.); float lh = .5, lh2 = .5, gap = 0.;
      if (rxDist < 130.) {
        float le = rxCell(sp * 34. + (rxN(sp * 6.) - .5) * 2., lid);
        lh = rxH(lid);
        gap = (1. - smoothstep(.0, .12, le)) * (.5 + .5 * rxN(sp * 9.));
        if (near > .001) {
          vec2 lid2; rxCell(sp * 47. + 4.1, lid2);
          lh2 = rxH(lid2);
        }
      }
      vec3 col = diffuseColor.rgb * mix(.7, 1.22, lh) * mix(.88, 1.1, lh2 * near + (1. - near) * .5);
      if (near > .001) col = mix(col, col * vec3(1.15, 1.08, .7), smoothstep(.75, .95, lh2) * .5 * near);   // a few yellowed leaves
      col *= 1. - gap * .45 * near - gap * .2 * (1. - near);
      col *= mix(.7, 1.12, rxF(sp * 2.2));                                                  // clumps in and out of the light
      float hb = smoothstep(.2, 1.1, rxPW.y);
      col *= mix(.45, 1., hb);
      col = mix(col, vec3(.3, .27, .2), smoothstep(.5, .95, sn.y) * .25);                 // dust on the top
      diffuseColor.rgb = col;
    `,
    normal: /* glsl */`
      if (near > .001) {
        vec3 tilt = (vec3(rxH(lid + 1.), rxH(lid + 2.), rxH(lid + 3.)) - .5) * .9 * near;
        normal = normalize(normal + (viewMatrix * vec4(tilt, 0.)).xyz);
      }
    `,
    ao: 'reflectedLight.indirectDiffuse *= mix(.35, 1., hb) * (1. - gap * .5);',
  });
}

// ---------------------------------------------------------------- urban street & footpath tarmac
// Applies crisp anisotropic asphalt micro-grain on dark road layers and stone concrete grain on footpaths,
// replacing the flat featureless dark street strips around Station Road & city blocks (0 extra draw calls).
export function streetLook({ low = false, base = {}, coverage } = {}) {
  const { asphalt: asp, macro } = T(), conc = A.tex.concrete;
  const mat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.86, metalness: 0.03, envMapIntensity: 0.36,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, ...base,
  });
  const maskUniforms = coverage ? {
    rxRoadCoverage: { value: coverage.texture }, rxRoadOrigin: { value: coverage.origin },
    rxRoadExtent: { value: coverage.extent }, rxRoadTile: { value: coverage.size },
  } : {};
  inject(mat, 'street6' + (low ? 'L' : '') + (coverage ? 'Fallback' : ''), {
    last: 'gl_FragColor.a = normalize(rxWN).y > .7 ? 1.85 + wPud : 1.0;',
    uniforms: { rxAD: { value: asp.map }, rxAN: { value: asp.nor }, rxAR: { value: asp.rough }, rxCD: { value: conc.map }, rxCN: { value: conc.nor }, rxMD: { value: macro.map }, ...WU, ...maskUniforms },
    decl: `${BITUMEN}
      uniform sampler2D rxAD, rxAN, rxAR, rxCD, rxCN, rxMD;
      ${coverage ? 'uniform sampler2D rxRoadCoverage; uniform vec2 rxRoadOrigin, rxRoadExtent; uniform float rxRoadTile;' : ''}
      ${WET_DECL}\n${WET_GLSL}`,
    color: /* glsl */`
      float rxDist = length(vViewPosition);
      vec2 P = rxPW.xz, asphaltUV = asphaltCoords(P);
      // Vertical kerbs need a height coordinate. Project along the long
      // axis and keep the phase fixed to the street across tile boundaries.
      bool kerbSide = abs(rxWN.y) < .7;
      bool alongZ = abs(rxWN.x) > abs(rxWN.z);
      vec2 footUV = (kerbSide ? vec2(alongZ ? P.y : P.x, rxPW.y) : P) / 2.6;
      vec2 footDx = dFdx(footUV), footDy = dFdy(footUV);
      vec2 roadDx = dFdx(asphaltUV), roadDy = dFdy(asphaltUV);
      ${coverage ? `vec2 cell = floor(P / rxRoadTile) - rxRoadOrigin;
        if (all(greaterThanEqual(cell, vec2(0.))) && all(lessThan(cell, rxRoadExtent)) &&
            texture2D(rxRoadCoverage, (cell + .5) / rxRoadExtent).r > .5) discard;` : ''}
      float lum = dot(diffuseColor.rgb, vec3(.3, .59, .11));
      // The street bake carries the layer in uv.x. A dusty shoulder is still
      // part of the road, while kerb faces use the same finish as the footpath.
      float isFoot = step(5.5, rxUV.x) * (1. - step(6.5, rxUV.x));
      float isPaint = step(4.5, rxUV.x) * (1. - isFoot);
      float isShoulder = step(3.5, rxUV.x) * (1. - max(isPaint, isFoot));
      float isDirt = step(.095, diffuseColor.r - diffuseColor.b) * (1. - max(isPaint, isFoot));
      vec3 aggregate = texture2D(rxAD, asphaltUV).rgb;
      float macros = dot(texture2D(rxMD, P / 27.).rgb, vec3(.25, .65, .10));
      vec3 roadCol = bitumen(aggregate, macros, P);
      roadCol *= mix(vec3(.89, .91, .94), vec3(1.12, 1.1, 1.07), smoothstep(.021, .056, lum));
      vec3 dust = vec3(.22, .18, .13) * mix(.76, 1.16, smoothstep(.06, .23, macros));
      // The exposed shoulder varies from dark asphalt to packed silt. The
      // macro scan stays continuous where the streamed street tiles meet.
      float silt = mix(.31, .79, smoothstep(.065,.205,macros));
      roadCol = mix(roadCol, dust, max(isShoulder * silt, isDirt * .9));
      vec3 col = roadCol;
      if (isFoot > .5) {
        col = textureGrad(rxCD, footUV, footDx, footDy).rgb * vec3(1.02, .98, .91)
          * mix(.79, 1.11, smoothstep(.06, .23, macros));
      }
      col = mix(col, mix(roadCol, diffuseColor.rgb * .83, mix(.68, .91, smoothstep(.055, .22, macros))), isPaint);
      ${low ? '' : /* glsl */`
      // World-locked repairs and staggered paving. Reuse the sampled aggregate
      // for broken edges, with pixel coverage at grazing angles.
      float detail = 1. - smoothstep(24., 85., rxDist);
      float pixel = max(.002, length(fwidth(P)) * .55);
      float finish = 0.;
      vec2 bevel = vec2(0.);
      if (detail > 0.) {
        float grit = clamp((aggregate.g - .12) * 4., -.5, .5);
        // Compacted shoulders collect pale stone chips and bands of silt.
        // Blend against the same scan as the asphalt to hide straight tile edges.
        if (isShoulder > .5) {
          float fleck = smoothstep(.06,.34,grit) * (1.-smoothstep(.008,.052,pixel));
          float deposits = smoothstep(.27,.71,rxN(P*.82)+.16*grit);
          col = mix(col, dust*(.57+.54*deposits), detail*.55);
          col += vec3(.061,.052,.039)*fleck*deposits;
          finish = .06*deposits;
        } else if (isFoot > .5 && rxWN.y > .7) {
          vec2 block = P / vec2(.36, .18);
          block.x += .5 * mod(floor(block.y), 2.);
          vec2 edge = (.5 - abs(fract(block) - .5)) * vec2(.36, .18);
          // Integrate each joint separately. Rounded lips catch sunlight
          // on opposite sides without introducing triangles at the seams.
          vec2 jointWidth = max((abs(footDx) + abs(footDy)) * 2.6, vec2(.001));
          float joint = max(rxCov(edge.x,.004,jointWidth.x), rxCov(edge.y,.004,jointWidth.y));
          vec2 lip = 1. - smoothstep(vec2(.002),vec2(.011) + jointWidth * .5,edge);
          bevel = sign(fract(block)-.5) * lip * .16 * detail * (1.-smoothstep(.005,.032,jointWidth));
          float fade = detail * (1. - smoothstep(.035, .105, pixel));
          float tint = rxH(floor(block));
          col *= mix(vec3(1.), mix(vec3(.77,.49,.36), vec3(1.09,1.04,.98), smoothstep(.1,.59,tint))
            * (1. - .54 * joint), fade);
          finish = joint * fade * .1;
        } else if (isFoot > .5) {
          // Faded kerb paint on vertical faces only. Keep the worn concrete grain.
          float alongKerb = footUV.x * 2.6;
          float stripe = rxBand(alongKerb + grit * .075, 2., 1., max(.08,pixel*1.8));
          vec3 kerb = mix(vec3(.035),vec3(.62,.43,.095),stripe);
          float chipped = smoothstep(.11,.43,grit+macros-.1);
          col = mix(col,kerb * (.7 + macros + grit * .23),detail * (.84-.48*chipped));
        } else if (isFoot + isDirt + isShoulder < .5) {
          if (isPaint < .5) {
            // Worn local asphalt, settled grit and the cooler tar beneath patches.
            float wear = smoothstep(.03,.23,macros+.023*grit);
            float local = smoothstep(1.,3.,rxUV.x);
            float grain = (1.-smoothstep(.006,.048,pixel))*grit;
            col *= 1. + detail*(grain*.32 + (wear-.5)*.38);
            col = mix(col, dust, local*detail*wear*wear*.18);
          }
          vec2 grid = mat2(.96,.28,-.28,.96) * P / 5.;
          vec2 id = floor(grid);
          float seed = rxH(id);
          vec2 extent = vec2(.38,.54) + vec2(rxH(id + 8.), rxH(id + 21.)) * vec2(.82,1.1);
          vec2 delta = abs((fract(grid) - .5) * 5.) - extent;
          float sd = max(delta.x, delta.y) + grit * .085 + (macros - .12) * .19;
          float mask = detail * smoothstep(.78,.86,seed);
          float repairMask = mask * (1. - smoothstep(-pixel,pixel,sd));
          float seam = mask * rxCov(sd,.022,pixel);
          col = mix(col, roadCol * .65, repairMask * .82);
          col *= 1. - seam * .48;
          finish = -.11 * repairMask - .13 * seam;
          // Fine tar seams follow a distorted contour of the underlying
          // asphalt scan. Fade the subpixel strands before they shimmer.
          if (pixel < .06 && isPaint < .5 && repairMask < .1) {
            float craze = rxN(P*.72) + .14*rxN(P*4.2) + .047*grit;
            float crack = rxCov(craze-.58,.006,pixel*.85) * smoothstep(.14,.22,macros);
            col *= 1. - .58*crack*(1.-smoothstep(.016,.06,pixel));
          }
          // Flush utility covers with an iron rim, diamond tread and two lifting slots.
          // World-space masks keep the cover intact across streamed tile boundaries.
          vec2 cellP = floor(P / 16.);
          vec2 localP = mod(P,16.) - 4. - vec2(rxH(cellP),rxH(cellP+7.)) * 8.;
          float radius = length(localP);
          if (radius < .52 && isPaint < .5) {
            float lid = detail * (1. - smoothstep(.344-pixel,.344+pixel,radius));
            float edgeRing = rxCov(radius-.322,.011,pixel);
            vec2 hatch = abs(fract(vec2(localP.x+localP.y,localP.x-localP.y)*18.)-.5);
            float raised = smoothstep(.32,.42,max(hatch.x,hatch.y))*(1.-smoothstep(.009,.032,pixel));
            float slot = rxCov(abs(localP.x)-.201,.042,pixel)*rxCov(localP.y,.014,pixel);
            vec3 iron = vec3(.078,.069,.061) * (1. + .32*raised + grit*.21 - .69*edgeRing - .86*slot);
            col = mix(col,iron,lid);
            finish = mix(finish,-.19,lid);
          }
          // Expose aggregate through flaking paint only at close range.
          float chips = isPaint * (1. - smoothstep(.008,.045,pixel)) * smoothstep(.18,.46,grit);
          col = mix(col, roadCol, chips * .86);
        }
      }
      `}
      float wPud = 0., wHalo = 0.;
      if (uWetP > .02 && isFoot < .5) wetPuddle(P, -.06 + .08 * rxN(P * .15), wPud, wHalo);
      col *= 1. - uWetW * mix(.36, .24, isFoot) - wHalo * .14;
      col = mix(col, col * .38, wPud);
      diffuseColor.rgb = col;
    `,
    rough: /* glsl */`
      float rr = .86;
      if (isFoot < .5) rr = textureGrad(rxAR, asphaltUV, roadDx, roadDy).r;
      rr = mix(rr, .48, isPaint);
      ${low ? '' : 'rr = clamp(rr + finish, .26, 1.);'}
      roughnessFactor = mix(rr, rr * .56, uWetW);
      roughnessFactor = mix(roughnessFactor, .04, wPud);
    `,
    normal: low ? '' : /* glsl */`
      if (rxDist < 135.) {
        vec2 grainNormal;
        if (isFoot > .5) grainNormal = textureGrad(rxCN, footUV, footDx, footDy).xy;
        else grainNormal = textureGrad(rxAN, asphaltUV, roadDx, roadDy).xy;
        vec2 bump = (grainNormal * 2. - 1.) * .52 * (1. - isPaint * .5) * (1. - smoothstep(30., 135., rxDist));
        vec3 perturb = vec3(bump.x + bevel.x, 0., -bump.y + bevel.y);
        if (kerbSide && isFoot > .5) {
          vec3 along = alongZ ? vec3(0.,0.,1.) : vec3(1.,0.,0.);
          perturb = (along - rxWN * dot(along, rxWN)) * bump.x - vec3(0.,bump.y,0.);
        }
        normal = normalize(normal + mat3(viewMatrix) * perturb);
      }
    `,
  });
  return lampSurface(mat, 'rxPW');
}
