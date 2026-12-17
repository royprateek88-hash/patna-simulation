// Story audio for chapter 1. Every cue, ambience and music bed is synthesized here (no recordings,
// nothing downloaded) except optional voice-over takes at assets/audio/story/<id>.ogg. Sounds are rendered
// into plain sample arrays on first use (or ahead of time with preload) and only become AudioBuffers once
// the game's Sound has an AudioContext, so the story can run silently and pick up when sound is turned on.
// Routing goes into Sound.master, which sits behind the listener gain: the game's sound on/off, volume
// and pause therefore apply to the story without any extra wiring.
const TAU = Math.PI * 2;

// small deterministic PRNG so a scene sounds the same on every visit (mulberry32)
function rng(seed) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6D2B79F5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const semi = (base, s) => base * 2 ** (s / 12);
const clamp01 = (x) => x < 0 ? 0 : x > 1 ? 1 : x;

// ---------------------------------------------------------------- render primitives
// A take is plain sample data: { rate, L, R? }. Rates stay >= 22050 because older Safari refuses lower ones.
const take = (sec, rate, stereo = false) => {
  const n = Math.max(1, Math.round(sec * rate));
  return { rate, L: new Float32Array(n), R: stereo ? new Float32Array(n) : null };
};
function normalize(t, peak = .9) {
  let m = 0;
  for (const d of [t.L, t.R]) if (d) for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > m) m = v; }
  if (m > 0) { const k = peak / m; for (const d of [t.L, t.R]) if (d) for (let i = 0; i < d.length; i++) d[i] *= k; }
  return t;
}
// mix a mono array into a stereo pair at time t with an equal-power pan
function place(L, R, src, rate, t, gain = 1, pan = 0) {
  const n0 = Math.round(t * rate), a = (clamp01((pan + 1) / 2)) * Math.PI / 2, gl = Math.cos(a) * gain, gr = Math.sin(a) * gain;
  for (let i = 0; i < src.length; i++) { const j = n0 + i; if (j < 0) continue; if (j >= L.length) break; L[j] += src[i] * gl; if (R) R[j] += src[i] * gr; }
}
// events render into a scratch array and are then placed; the scratch is sized to the event
const ev = (sec, rate, draw) => { const d = new Float32Array(Math.max(1, Math.round(sec * rate))); draw(d); return d; };
// fold everything past n back onto the head so events that straddle the seam loop exactly
function fold(d, n) { for (let i = n; i < d.length; i++) d[i - n] += d[i]; return d.subarray(0, n); }
// multi-tap echo of the dry signal (descending order reads only unmodified samples)
function echo(d, rate, taps) {
  const ts = taps.map(([s, g]) => [Math.round(s * rate), g]);
  for (let i = d.length - 1; i >= 0; i--) { const x = d[i]; if (!x) continue; for (const [D, g] of ts) if (i + D < d.length) d[i + D] += x * g; }
  return d;
}

// zero-delay state-variable filter (Simper/TPT): stable at any cutoff, cheap enough to sweep per block
function svf() {
  let ic1 = 0, ic2 = 0, a1 = 0, a2 = 0, a3 = 0, k = 1;
  const s = {
    lp: 0, bp: 0, hp: 0,
    set(fc, q, rate) { const g = Math.tan(Math.PI * Math.min(Math.max(fc, 10), rate * .45) / rate); k = 1 / q; a1 = 1 / (1 + g * (g + k)); a2 = g * a1; a3 = g * a2; return s; },
    run(x) {
      const v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1; ic2 = 2 * v2 - ic2; s.lp = v2; s.bp = v1 * k; s.hp = x - k * v1 - v2; return v2;
    },
  };
  return s;
}
function filterArr(d, rate, type, fc, q = .707) { const f = svf().set(fc, q, rate); for (let i = 0; i < d.length; i++) { f.run(d[i]); d[i] = f[type]; } return d; }

// tonal partial stack with glide, vibrato and an attack / exponential-decay / release envelope
function tone(d, rate, t, dur, f0, f1 = f0, o = {}) {
  const harm = o.harm || [1], att = o.att ?? .01, dec = o.dec || 0, rel = o.rel ?? Math.min(.08, dur * .3), amp = o.amp ?? 1;
  const vib = o.vib || 0, vr = o.vr || 5.5, curve = o.curve ?? 1, n0 = Math.round(t * rate), L = Math.round(dur * rate);
  let ph = 0;
  for (let i = 0; i < L; i++) {
    const j = n0 + i; if (j >= d.length) break;
    const u = i / L, tt = i / rate;
    const f = (f0 + (f1 - f0) * u ** curve) * (1 + vib * Math.sin(TAU * vr * tt) * Math.min(1, tt / .25));
    ph += f / rate; if (ph > 1e4) ph -= 1e4;
    if (j < 0) continue;
    let s = 0; for (let h = 0; h < harm.length; h++) if (harm[h]) s += harm[h] * Math.sin(TAU * ph * (h + 1));
    const e = Math.min(1, tt / att) * (dec ? Math.exp(-tt / dec) : 1) * Math.min(1, (dur - tt) / rel);
    d[j] += amp * s * e;
  }
}
// struck metal: inharmonic partials, each with its own decay, plus a short strike transient
function bell(d, rate, t, f, dur, amp = 1, parts = [[1, 1, 1], [2.0, .5, .55], [2.76, .38, .4], [4.07, .22, .25], [5.43, .12, .16]]) {
  const n0 = Math.round(t * rate), L = Math.round(dur * rate);
  for (const [r, g, df] of parts) {
    const fr = f * r; if (fr > rate * .45) continue;
    const tau = dur * df * .32;
    for (let i = 0; i < L; i++) { const j = n0 + i; if (j < 0) continue; if (j >= d.length) break; const tt = i / rate; d[j] += amp * g * Math.sin(TAU * fr * tt) * Math.exp(-tt / tau) * Math.min(1, tt / .002); }
  }
}
// filtered noise burst with a swept centre and a shaped envelope
function noise(d, rate, R, t, dur, o = {}) {
  const type = o.type || 'bp', f0 = o.f0 ?? 1000, f1 = o.f1 ?? f0, q = o.q ?? 1, amp = o.amp ?? 1, env = o.env || ((u) => Math.sin(Math.PI * u));
  const n0 = Math.round(t * rate), L = Math.round(dur * rate), f = svf();
  for (let i = 0; i < L; i++) {
    const j = n0 + i; if (j >= d.length) break;
    const u = i / L;
    if ((i & 15) === 0) f.set(f0 * (f1 / f0) ** u, q, rate);
    f.run(R() * 2 - 1);
    if (j >= 0) d[j] += amp * f[type] * env(u);
  }
}
// a thud: sine whose pitch drops fast, exponential decay
function thump(d, rate, t, f0, f1, dur, amp = 1) {
  const n0 = Math.round(t * rate), L = Math.round(dur * rate); let ph = 0;
  for (let i = 0; i < L; i++) {
    const j = n0 + i; if (j >= d.length) break; const tt = i / rate;
    ph += (f1 + (f0 - f1) * Math.exp(-tt / (dur * .18))) / rate;
    if (j >= 0) d[j] += amp * Math.sin(TAU * ph) * Math.exp(-tt / (dur * .28)) * Math.min(1, tt / .002);
  }
}
// Karplus-Strong string with fractional delay; `buzz` adds a sitar-like bridge (jawari) rasp
function pluck(d, rate, R, t, f, dur, amp = 1, o = {}) {
  const N = rate / f, M = Math.ceil(N) + 2, ring = new Float32Array(M), damp = o.damp ?? .996, buzz = o.buzz || 0;
  let lp = 0; const bright = o.bright ?? .6;
  for (let i = 0; i < M; i++) { lp += bright * ((R() * 2 - 1) - lp); ring[i] = lp; }
  const n0 = Math.round(t * rate), L = Math.round(dur * rate); let w = 0, prev = 0;
  for (let i = 0; i < L; i++) {
    let rp = w - N; while (rp < 0) rp += M;
    const i0 = Math.floor(rp), fr = rp - i0, y = ring[i0 % M] * (1 - fr) + ring[(i0 + 1) % M] * fr;
    ring[w] = damp * .5 * (y + prev); prev = y; w = (w + 1) % M;
    const j = n0 + i; if (j < 0) continue; if (j >= d.length) break;
    const s = buzz ? y + buzz * (Math.abs(y) * 1.6 - .2 * y) : y;
    d[j] += amp * s * Math.min(1, (L - i) / (rate * .05));
  }
}
// bamboo flute: near-sine with breath noise, slurred glides (meend) between notes and delayed vibrato.
// notes: [[hz | 0 (rest), seconds, slur?]]
function flute(d, rate, R, t, notes, amp = 1) {
  let n0 = Math.round(t * rate), ph = 0, f = notes[0][0] || 440, a = 0, sinceAttack = 0;
  const br = svf();
  for (let k = 0; k < notes.length; k++) {
    const [hz, dur, slur] = notes[k], L = Math.round(dur * rate), next = notes[k + 1];
    if (!slur) sinceAttack = 0;
    for (let i = 0; i < L; i++, n0++) {
      const u = i / L, tt = sinceAttack++ / rate;
      const target = hz ? (hz > 0 ? 1 : 0) * (u > .9 && !(next && next[2] && next[0]) ? (1 - u) * 10 : 1) : 0;
      a += (target - a) * (target > a ? .0016 : .0022) * (48000 / rate);
      if (hz) f += (hz - f) * (slur ? .0012 : .006) * (48000 / rate);
      const vib = 1 + .007 * Math.sin(TAU * 5.1 * tt) * clamp01((tt - .28) / .4);
      ph += f * vib / rate; if (ph > 1e4) ph -= 1e4;
      if ((i & 15) === 0) br.set(f * 2, 4, rate);
      br.run(R() * 2 - 1);
      const s = Math.sin(TAU * ph) + .22 * Math.sin(TAU * 2 * ph) + .07 * Math.sin(TAU * 3 * ph) + br.bp * .18 + (R() * 2 - 1) * .02 * Math.exp(-tt / .06);
      if (n0 >= 0 && n0 < d.length) d[n0] += amp * a * s;
    }
  }
}
// detuned saw pad with a lowpass that can open over the note
function pad(d, rate, t, dur, freqs, amp = 1, o = {}) {
  const att = o.att ?? 1, rel = o.rel ?? 1, c0 = o.cut ?? 900, c1 = o.cut1 ?? c0, det = o.detune ?? [-.004, 0, .005];
  const n0 = Math.round(t * rate), L = Math.round(dur * rate), f = svf(), ph = new Float64Array(freqs.length * det.length);
  const shape = o.shape || ((u) => 1);
  for (let k = 0; k < ph.length; k++) ph[k] = (k * .37) % 1;
  const g = amp / Math.sqrt(ph.length);
  for (let i = 0; i < L; i++) {
    const j = n0 + i; if (j >= d.length) break;
    const tt = i / rate, u = i / L;
    if ((i & 31) === 0) f.set(c0 * (c1 / c0) ** u, .9, rate);
    let s = 0, k = 0;
    for (const fr of freqs) for (const dt of det) { ph[k] += fr * (1 + dt) / rate; ph[k] -= Math.floor(ph[k]); s += 2 * ph[k] - 1; k++; }
    f.run(s);
    if (j >= 0) d[j] += g * f.lp * Math.min(1, tt / att) * Math.min(1, (dur - tt) / rel) * shape(u);
  }
}
// noise colours
function noiseArr(n, R, kind) {
  const d = new Float32Array(n);
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, br = 0;
  for (let i = 0; i < n; i++) {
    const w = R() * 2 - 1;
    if (kind === 'white') d[i] = w;
    else if (kind === 'pink') {
      b0 = .99886 * b0 + w * .0555179; b1 = .99332 * b1 + w * .0750759; b2 = .969 * b2 + w * .153852;
      b3 = .8665 * b3 + w * .3104856; b4 = .55 * b4 + w * .5329522; b5 = -.7616 * b5 - w * .016898;
      d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * .5362) * .11; b6 = w * .115926;
    } else { br = (br + .02 * w) / 1.02; d[i] = br * 3.5; }
  }
  return d;
}
// a seamless loopable bed: render n + x, crossfade the tail into the head
function bed(n, rate, R, kind, filt, gain = 1) {
  const x = Math.round(rate * .5), d = noiseArr(n + x, R, kind);
  if (filt) for (const [type, fc, q] of filt) filterArr(d, rate, type, fc, q);
  for (let i = 0; i < x; i++) { const k = i / x; d[i] = d[i] * k + d[n + i] * (1 - k); }
  const out = d.slice(0, n); for (let i = 0; i < n; i++) out[i] *= gain; return out;
}

// ---------------------------------------------------------------- formant voice
// A small source-filter voice: a glottal pulse train through three formant resonators, with noise for
// fricatives and stop bursts. It makes hawker calls and PA murmur sound like speech without any recording.
const FORM = { a: [650, 1250, 2600], aa: [780, 1180, 2550], i: [290, 2250, 2950], e: [460, 1950, 2600], u: [330, 880, 2300], o: [500, 860, 2450],
  m: [260, 1000, 2250], n: [260, 1600, 2550], l: [360, 1250, 2550], r: [430, 1300, 1700], y: [280, 2200, 2900], v: [300, 1100, 2300] };
const FRIC = { ch: [3100, .09, 1], j: [2700, .07, .6], sh: [2500, .1, 1], s: [5200, .1, .8], t: [3800, .014, .9], k: [1900, .02, .9], p: [900, .012, .7], d: [3200, .01, .5], g: [1700, .015, .5], b: [800, .01, .45] };
const VOICED = new Set(['j', 'd', 'g', 'b']);
// "chaa*1.6^3" -> consonant ch, vowel aa, 1.6x long, 3 semitones up
function parse(text, o = {}) {
  const out = [], words = text.trim().split(/\s+/);
  const base = o.syl ?? .15, f0 = o.f0 ?? 140, decl = o.decl ?? .88, last = o.last ?? 1.3, wgap = o.wgap ?? .05;
  const total = words.reduce((n, w) => n + w.split('-').length, 0); let k = 0;
  words.forEach((w, wi) => w.split('-').forEach((sy, si) => {
    const m = /^([a-z]+)((?:[*^][\d.-]+)*)$/.exec(sy) || [sy, sy, ''];
    const p = /^(ch|sh|[bdghjklmnprstvy])?(aa|ee|oo|[aeiou])?([iu])?([mnlr])?$/.exec(m[1]) || [];
    let mul = 1, st = 0;
    for (const mod of m[2].match(/[*^][\d.-]+/g) || []) if (mod[0] === '*') mul = +mod.slice(1); else st = +mod.slice(1);
    const long = p[2] && (p[2].length === 2 || p[3]);
    const isLast = k === total - 1, u = k / Math.max(1, total - 1);
    const pitch = semi(f0 * (1 + (decl - 1) * u), st + (si === 0 ? (o.accent ?? 1) : 0));
    out.push({ c: p[1] || null, v1: p[2] ? (p[2] === 'ee' ? 'i' : p[2] === 'oo' ? 'u' : p[2]) : null, v2: p[3] || null, coda: p[4] || null,
      dur: base * (long ? 1.45 : 1) * mul * (isLast ? last : 1), f0: pitch, f1: isLast ? pitch * (o.fall ?? .82) : pitch * .985,
      gap: si === 0 && wi > 0 ? wgap : 0, amp: 1 });
    k++;
  }));
  return out;
}
// unintelligible speech: random syllables with a natural phrase contour
function babbleSyls(R, words, o = {}) {
  const C = ['k', 't', 'm', 'n', 's', 'r', 'l', 'p', 'd', 'h', 'g', 'b', 'j', 'ch', 'v', 'y', '', ''], V = ['a', 'aa', 'i', 'e', 'o', 'u', 'ai', 'a', 'aa'];
  const parts = [];
  for (let w = 0; w < words; w++) {
    const n = 1 + Math.floor(R() * 3), sy = [];
    for (let s = 0; s < n; s++) sy.push(C[Math.floor(R() * C.length)] + V[Math.floor(R() * V.length)] + (R() < .15 ? 'n' : ''));
    parts.push(sy.join('-'));
  }
  return parse(parts.join(' '), { syl: o.syl ?? (.1 + R() * .05), f0: o.f0 ?? 140, decl: .8, last: 1.4, accent: 1.5, wgap: .03 + R() * .05 });
}
function utter(d, rate, R, t, syls, o = {}) {
  const fm = o.formant || 1, br = o.breath ?? .05, gain = o.gain ?? 1, vd = o.vib ?? .006;
  const fl = [svf(), svf(), svf()], fz = svf(), F = [500, 1500, 2500], tF = [500, 1500, 2500], fg = [1, .55, .28];
  let n = Math.round(t * rate), ph = 0, gp = 0, f0 = syls[0]?.f0 || 140, tf0 = f0, A = 0, tA = 0, Z = 0, tZ = 0, H = 0, tH = 0, zf = 3000;
  const ka = 1 - Math.exp(-1 / (rate * .008)), kf = 1 - Math.exp(-1 / (rate * .03)), kF = 1 - Math.exp(-16 / (rate * .025));
  const setF = (a, b, u) => { const A0 = FORM[a] || FORM.a, B0 = FORM[b || a] || A0; for (let j = 0; j < 3; j++) tF[j] = (A0[j] + (B0[j] - A0[j]) * u) * fm; };
  const run = (sec, ctl) => {
    const L = Math.round(sec * rate);
    for (let i = 0; i < L; i++, n++) {
      if ((i & 15) === 0) {
        ctl(i / L);
        for (let j = 0; j < 3; j++) { F[j] += (tF[j] - F[j]) * kF; fl[j].set(F[j], F[j] / (60 + F[j] * .06), rate); }
        fz.set(zf, 2.2, rate);
      }
      f0 += (tf0 - f0) * kf; A += (tA - A) * ka; Z += (tZ - Z) * ka; H += (tH - H) * ka;
      const vib = 1 + vd * Math.sin(TAU * 5.3 * n / rate);
      ph += f0 * vib / rate; if (ph >= 1) ph -= 1;
      const g = ph < .42 ? .5 - .5 * Math.cos(TAU * ph / .42) : 0, w = R() * 2 - 1;
      const src = (g - gp) * rate / f0 * .3 * A + (br * g + H) * w; gp = g;
      fl[0].run(src); fl[1].run(src); fl[2].run(src);
      const y = fl[0].bp * fg[0] + fl[1].bp * fg[1] + fl[2].bp * fg[2];
      fz.run(w);
      if (n >= 0 && n < d.length) d[n] += gain * (y + fz.bp * Z);
    }
  };
  for (const s of syls) {
    const v1 = s.v1 || s.coda || (s.c === 'm' || s.c === 'n' ? s.c : 'a');
    if (s.gap) run(s.gap, () => { tA = 0; tZ = 0; tH = 0; });
    const c = s.c;
    if (c && FRIC[c]) {
      const [zc, zd, za] = FRIC[c], stop = zd < .03;
      if (stop || c === 'ch' || c === 'j') run(.035, () => { tA = VOICED.has(c) ? .12 : 0; tZ = 0; tH = 0; });
      zf = zc; run(zd, () => { tZ = za; tA = VOICED.has(c) ? .35 : 0; tH = 0; setF(v1, null, 0); });
    } else if (c === 'h') run(.06, () => { tH = .35; tA = 0; tZ = 0; setF(v1, null, 0); tf0 = s.f0; });
    else if (c) run(.055, () => { tA = .5 * s.amp; tZ = 0; tH = 0; setF(c, null, 0); tf0 = s.f0; });
    const body = s.v1 ? s.dur : s.dur * .9;
    run(body, (u) => {
      tA = s.amp; tZ = 0; tH = 0; tf0 = s.f0 + (s.f1 - s.f0) * u;
      if (s.v1) setF(s.v1, s.v2, s.v2 ? clamp01((u - .35) / .6) : 0); else setF(v1, null, 0);
      if (!s.v1) tA = s.amp * .7;
    });
    if (s.coda && s.v1) run(.08, (u) => { tA = .55 * s.amp; setF(s.coda, null, 0); tf0 = s.f1; });
  }
  run(.08, () => { tA = 0; tZ = 0; tH = 0; });
  return n / rate;
}
// a single call with its own voice: { text, f0, ... } -> mono array
function callArr(rate, R, text, o) {
  const syls = parse(text, o), d = new Float32Array(Math.round(rate * (syls.reduce((s, x) => s + x.dur + x.gap + .2, 0) + .4)));
  utter(d, rate, R, 0, syls, o); return d;
}

// ---------------------------------------------------------------- birds and small life
function koel(d, rate, t, k = 3, amp = 1, R = Math.random) {
  // Asian koel: "ku-OO" rising, repeated a little higher each time
  for (let i = 0; i < k; i++) { const f = 640 * (1 + i * .06); tone(d, rate, t, .16, f, f * 1.05, { harm: [1, .15], amp: amp * .6, att: .02 }); tone(d, rate, t + .2, .32, f * 1.25, f * 1.5, { harm: [1, .15], amp, att: .03, curve: .6 }); t += .75 + R() * .1; }
}
function bulbul(d, rate, R, t, amp = 1) { for (let i = 0; i < 4; i++) { const a = 1700 + R() * 900, dur = .08 + R() * .08; tone(d, rate, t, dur, a, a * (.8 + R() * .55), { harm: [1, .12], vib: .02, vr: 45, amp }); t += dur + .05 + R() * .05; } }
function sparrows(d, rate, R, t, amp = 1) { for (let i = 0; i < 9; i++) { const f = 3200 + R() * 1400, dur = .04 + R() * .05; tone(d, rate, t, dur, f, f * (.7 + R() * .2), { harm: [1, .25], amp: amp * (.5 + R() * .5), att: .005 }); t += .07 + R() * .2; } }
function crow(d, rate, R, t, amp = 1) { const k = 2 + Math.floor(R() * 2); for (let i = 0; i < k; i++) { const f = 560 + R() * 120, dur = .24 + R() * .08; tone(d, rate, t, dur, f, f * .84, { harm: [.5, 1, .8, .6, .45, .3, .2], amp, att: .05, curve: 1.6, vib: .03, vr: 70 }); t += dur + .15 + R() * .1; } }
function kite(d, rate, t, amp = 1) { tone(d, rate, t, .3, 3100, 3500, { harm: [1, .1], amp: amp * .7, curve: .6 }); tone(d, rate, t + .38, 1.0, 3450, 2450, { harm: [1, .08], amp, vib: .03, vr: 13 }); }

// ---------------------------------------------------------------- vehicles
// the auto's electric "peep peep"
function autoHorn(d, rate) {
  for (const at of [0, .28]) { tone(d, rate, at, .2, 415, 415, { harm: [1, .1, .55, 0, .3, 0, .18], amp: .6, att: .006, rel: .02 }); tone(d, rate, at, .2, 498, 498, { harm: [1, .1, .5, 0, .25], amp: .5, att: .006, rel: .02 }); }
}
// a two-stroke engine: fast irregular firing pulses with a tinny rattle. rpm(t) gives firings per second.
function twoStroke(d, rate, R, t, dur, fire, amp = 1, env = () => 1) {
  const n0 = Math.round(t * rate), L = Math.round(dur * rate), body = svf().set(520, 2.5, rate), tin = svf().set(2600, 4, rate);
  let ph = 0, pulse = 0;
  for (let i = 0; i < L; i++) {
    const tt = i / rate; ph += fire(tt) * (1 + (R() - .5) * .25) / rate;
    if (ph >= 1) { ph -= 1; pulse = .7 + R() * .5; }
    pulse *= .9965;
    const w = R() * 2 - 1; body.run(w * pulse); tin.run(w * pulse);
    const j = n0 + i; if (j >= 0 && j < d.length) d[j] += amp * env(tt) * (body.bp * 1.4 + tin.bp * .35 + pulse * .25 * Math.sin(TAU * 95 * tt));
  }
}
// a big single (the Bullet): slow heavy thumps, each a low exhaust pop
function single(d, rate, R, t, dur, fire, amp = 1, env = () => 1) {
  const n0 = Math.round(t * rate), L = Math.round(dur * rate), lp = svf().set(380, .8, rate);
  let ph = 0, e = 0, k = 0, fph = 0, odd = false;
  for (let i = 0; i < L; i++) {
    const tt = i / rate; ph += fire(tt) / rate;
    if (ph >= 1) { ph -= 1; e = 1; odd = !odd; fph = 0; k = odd ? 1 : .72; }
    e *= .99935; fph += (52 + 30 * e) / rate;
    lp.run((R() * 2 - 1) * e);
    const j = n0 + i; if (j >= 0 && j < d.length) d[j] += amp * env(tt) * k * (Math.sin(TAU * fph) * e * 1.1 + lp.lp * 2.2);
  }
}

// ---------------------------------------------------------------- cues (mono unless noted)
const CUES = {
  phoneChime() {
    const rate = 32000, t = take(1.6, rate), d = t.L, R = rng(31);
    // a buzz against the pocket, then a soft two-note marimba ping
    for (let k = 0; k < 2; k++) tone(d, rate, k * .16, .12, 172, 172, { harm: [1, 0, .5, 0, .3], amp: .12, att: .005 });
    const mar = [[1, 1, 1], [4, .22, .3], [9.2, .05, .12]];
    bell(d, rate, .38, 1318.5, .9, .5, mar); bell(d, rate, .52, 1975.5, 1.1, .45, mar);
    noise(d, rate, R, .38, .01, { f0: 5000, amp: .05 });
    echo(d, rate, [[.09, .18], [.17, .08]]);
    return normalize(t, .7);
  },
  paChime() {
    // three-tone station chime, rising, with the hall's long echo
    const rate = 24000, t = take(4.4, rate), d = t.L;
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((f, i) => bell(d, rate, .02 + i * .52, f, 2.4, 1, [[1, 1, 1], [2, .3, .5], [3, .12, .3], [4.2, .05, .2]]));
    filterArr(d, rate, 'hp', 320, .7); filterArr(d, rate, 'lp', 3400, .7);
    echo(d, rate, [[.21, .32], [.43, .2], [.71, .12], [1.05, .06]]);
    return normalize(t, .75);
  },
  paAnnouncement() {
    // a woman's voice through a tannoy: unintelligible but speech-shaped, band-limited, clipped, echoing
    const rate = 24000, t = take(8, rate), d = t.L, R = rng(407);
    let at = .1;
    for (let p = 0; p < 3; p++) { at = utter(d, rate, R, at, babbleSyls(R, 5 + Math.floor(R() * 4), { f0: 215 - p * 8, syl: .12 }), { formant: 1.14, gain: .8 }) + .25; }
    filterArr(d, rate, 'hp', 380, .8); filterArr(d, rate, 'lp', 3000, .9);
    for (let i = 0; i < d.length; i++) d[i] = Math.tanh(d[i] * 2.2);
    echo(d, rate, [[.19, .38], [.37, .24], [.61, .15], [.9, .08], [1.3, .04]]);
    return normalize(t, .7);
  },
  hawker() {
    const rate = 24000, R = rng(91), c = callArr(rate, R, 'chaa*1.2-i chaa*1.2-i ga-ram chaa*2.2-i', { f0: 190, syl: .16, decl: .85, last: 1.6, fall: .7, accent: 2, formant: 1.02 });
    const t = take(c.length / rate + .8, rate); t.L.set(c); echo(t.L, rate, [[.15, .25], [.33, .12]]); return normalize(t, .7);
  },
  trainHorn() {
    // electric loco two-tone horn, slightly drooping, with the yard echo
    const rate = 24000, t = take(4.2, rate), d = t.L;
    const harm = [1, .7, .5, .35, .25, .15, .1, .06];
    tone(d, rate, 0, 2.1, 311, 303, { harm, att: .07, rel: .25, amp: .6 });
    tone(d, rate, 0, 2.1, 370, 361, { harm, att: .09, rel: .25, amp: .5 });
    filterArr(d, rate, 'lp', 2200, .8);
    echo(d, rate, [[.32, .3], [.7, .14]]);
    return normalize(t, .8);
  },
  trainBrake() {
    const rate = 24000, t = take(4.2, rate), d = t.L, R = rng(5);
    // wheel squeal: a whistling pair of partials that flutter, then an air release
    const n = Math.round(2.6 * rate);
    for (let i = 0; i < n; i++) {
      const tt = i / rate, u = i / n, fl = .6 + .4 * Math.sin(TAU * 3.3 * tt + Math.sin(TAU * .7 * tt) * 2);
      const e = Math.min(1, tt / .3) * Math.min(1, (1 - u) * 4) * fl;
      d[i] += e * (.5 * Math.sin(TAU * (3020 - 140 * u) * tt) + .25 * Math.sin(TAU * (4410 - 200 * u) * tt));
    }
    noise(d, rate, R, 0, 2.6, { type: 'lp', f0: 160, q: .7, amp: 1.6, env: (u) => (1 - u) * Math.min(1, u * 6) });
    noise(d, rate, R, 2.5, 1.5, { type: 'hp', f0: 2400, q: .7, amp: .7, env: (u) => Math.min(1, u * 30) * Math.exp(-u * 3.5) });
    return normalize(t, .7);
  },
  doorSlide() {
    const rate = 24000, t = take(1, rate), d = t.L, R = rng(8);
    noise(d, rate, R, 0, .55, { f0: 380, f1: 520, q: 1.5, amp: 1, env: (u) => Math.sin(Math.PI * u) * (.7 + .3 * Math.sin(u * 90)) });
    thump(d, rate, .55, 160, 90, .2, .9); noise(d, rate, R, .55, .03, { f0: 2400, q: 1, amp: .6 });
    return normalize(t, .75);
  },
  luggageThud() {
    const rate = 24000, t = take(.7, rate), d = t.L, R = rng(9);
    thump(d, rate, 0, 120, 55, .28, 1); noise(d, rate, R, 0, .12, { type: 'lp', f0: 700, amp: 1.2, env: (u) => Math.exp(-u * 5) });
    for (let k = 0; k < 3; k++) bell(d, rate, .05 + k * .05, 2700 + k * 410, .12, .05);
    return normalize(t, .8);
  },
  snatch() {
    // fabric rustle and a fast whoosh past the ear
    const rate = 24000, t = take(.8, rate), d = t.L, R = rng(12);
    noise(d, rate, R, 0, .12, { f0: 3500, q: .8, amp: .5, env: (u) => Math.exp(-u * 4) });
    noise(d, rate, R, .05, .45, { f0: 500, f1: 2600, q: 1.8, amp: 1, env: (u) => Math.sin(Math.PI * u) ** 2 });
    return normalize(t, .8);
  },
  runSteps() {
    // sandals slapping away into the crowd
    const rate = 24000, t = take(3, rate), d = t.L, R = rng(14);
    let at = 0;
    for (let k = 0; k < 11; k++) { const a = .9 * Math.exp(-k / 4.5); thump(d, rate, at, 140, 80, .08, a * .6); noise(d, rate, R, at, .04, { f0: 1600, q: .9, amp: a, env: (u) => Math.exp(-u * 6) }); at += .2 + k * .006; }
    return normalize(t, .75);
  },
  lighter() {
    const rate = 32000, t = take(1.3, rate), d = t.L, R = rng(15);
    for (let k = 0; k < 4; k++) noise(d, rate, R, k * .018, .012, { f0: 4500, q: 1.4, amp: .6 + R() * .4, env: (u) => Math.exp(-u * 5) });
    noise(d, rate, R, .1, .006, { f0: 6000, q: 1, amp: .8 });
    noise(d, rate, R, .1, 1.1, { type: 'lp', f0: 500, q: .8, amp: 1.2, env: (u) => Math.min(1, u * 14) * Math.exp(-u * 2.2) });
    return normalize(t, .7);
  },
  puff() {
    // a slow drag that makes the tip crackle, a pause, then a long relaxed exhale
    const rate = 24000, t = take(3.2, rate), d = t.L, R = rng(16);
    noise(d, rate, R, 0, .9, { f0: 1700, q: .9, amp: .35, env: (u) => Math.sin(Math.PI * u) });
    for (let k = 0; k < 14; k++) noise(d, rate, R, .1 + R() * .7, .004, { f0: 3000 + R() * 2500, q: 2, amp: .4 + R() * .4 });
    noise(d, rate, R, 1.3, 1.7, { f0: 900, f1: 600, q: .7, amp: .8, env: (u) => Math.min(1, u * 6) * (1 - u) ** 1.5 });
    return normalize(t, .6);
  },
  hum() {
    // Raghu's own tune: an original, cocky little phrase hummed through closed lips and "na-na"s
    const rate = 24000, t = take(6.6, rate), d = t.L, R = rng(17), Sa = 130.81;
    const tune = [['hm', 7, .3], ['hm', 9, .3], ['hm', 12, .6], ['na', 11, .2], ['na', 9, .2], ['naa', 7, .5], ['ra', 4, .25], ['ra', 5, .25], ['raa', 7, .7],
      ['hm', 5, .25], ['hm', 4, .25], ['hm', 2, .4], ['mm', 0, .9]];
    const syls = tune.map(([s, st, dur], i) => {
      const p = parse(s)[0], f = semi(Sa, st);
      return { ...p, dur, f0: f, f1: i === tune.length - 1 ? f * .97 : f, gap: 0, amp: s.startsWith('h') || s === 'mm' ? .8 : 1 };
    });
    utter(d, rate, R, .05, syls, { formant: .95, breath: .08, vib: .012 });
    echo(d, rate, [[.07, .12]]);
    return normalize(t, .65);
  },
  autoStart() {
    // pull-starter yanks, then the two-stroke catches, revs once and settles into its rattling idle
    const rate = 24000, t = take(4.2, rate), d = t.L, R = rng(18);
    for (let k = 0; k < 2; k++) { noise(d, rate, R, k * .45, .22, { f0: 900, f1: 1400, q: 2, amp: .7, env: (u) => Math.sin(u * 60) ** 2 * (1 - u) }); thump(d, rate, k * .45 + .2, 110, 70, .12, .4); }
    twoStroke(d, rate, R, .95, 3.2, (tt) => tt < .25 ? 18 + tt * 120 : tt < 1.1 ? 48 + 38 * Math.sin(Math.PI * clamp01((tt - .3) / .8)) : 46, .9, (tt) => Math.min(1, tt / .05) * Math.min(1, (3.2 - tt) / .4));
    return normalize(t, .8);
  },
  bulletStart() {
    // starter whirr, the catch, a throttle blip, then the slow thump of a 350 cc single
    const rate = 24000, t = take(4.6, rate), d = t.L, R = rng(19);
    tone(d, rate, 0, .7, 160, 205, { harm: [1, .6, .4, .3, .2], amp: .25, att: .03, vib: .04, vr: 30 });
    noise(d, rate, R, 0, .7, { f0: 1500, q: 1.2, amp: .15 });
    single(d, rate, R, .62, 3.9, (tt) => tt < .2 ? 9 : tt < 1.3 ? 11 + 16 * Math.sin(Math.PI * clamp01((tt - .3) / 1)) : 11.5, 1, (tt) => Math.min(1, (3.9 - tt) / .5));
    return normalize(t, .85);
  },
  chaiPour() {
    // kettle lid clink, then a pour whose resonance rises as the glass fills
    const rate = 24000, t = take(2.6, rate), d = t.L, R = rng(21);
    bell(d, rate, 0, 2650, .3, .25);
    const n0 = Math.round(.2 * rate), L = Math.round(2 * rate), body = svf(), stream = svf().set(1800, .7, rate);
    for (let i = 0; i < L; i++) {
      const u = i / L; if ((i & 15) === 0) body.set(520 + 1300 * u ** .8, 9, rate);
      const w = R() * 2 - 1, gurgle = .7 + .3 * Math.sin(i / rate * TAU * (7 + 5 * Math.sin(i / rate * 3)));
      body.run(w); stream.run(w);
      d[n0 + i] += (body.bp * .9 * gurgle + stream.lp * .25) * Math.min(1, u * 12) * Math.min(1, (1 - u) * 8);
    }
    return normalize(t, .6);
  },
  memoryIn() {
    // a reversed swell that blooms into a soft bell chord
    const rate = 24000, t = take(3.2, rate, true), R = rng(23), m = new Float32Array(t.L.length);
    noise(m, rate, R, 0, 1.8, { type: 'hp', f0: 1200, f1: 3500, q: .7, amp: .55, env: (u) => u ** 3 });
    tone(m, rate, 0, 1.8, 45, 60, { amp: .5, att: 1.5, rel: .1 });
    [293.66, 369.99, 440, 587.33].forEach((f, i) => bell(m, rate, 1.75 + i * .04, f * 2, 1.4, .18));
    place(t.L, t.R, m, rate, 0, 1, -.15); echo(t.R, rate, [[.11, .5], [.27, .25]]); echo(t.L, rate, [[.19, .35]]);
    return normalize(t, .6);
  },
  memoryOut() {
    // the reverse: a bell sigh and a whoosh falling back to the present
    const rate = 24000, t = take(2.4, rate, true), R = rng(24), m = new Float32Array(t.L.length);
    [587.33, 440, 369.99].forEach((f, i) => bell(m, rate, i * .06, f * 2, .9, .14));
    noise(m, rate, R, .05, 1.4, { f0: 3800, f1: 300, q: 1.1, amp: .8, env: (u) => Math.min(1, u * 8) * (1 - u) ** 2 });
    place(t.L, t.R, m, rate, 0, 1, .15); echo(t.L, rate, [[.13, .4]]);
    return normalize(t, .6);
  },
  stinger() {
    // the irony beat: a whip of air, a tabla "dha" and a brassy stab, then a deflating two-note "wah-wah"
    const rate = 24000, t = take(2.4, rate), d = t.L, R = rng(25);
    noise(d, rate, R, 0, .14, { f0: 700, f1: 4200, q: 1.4, amp: .6, env: (u) => u ** 2 });
    thump(d, rate, .14, 210, 85, .5, 1); thump(d, rate, .14, 90, 48, .8, .8);
    noise(d, rate, R, .14, .05, { f0: 2200, q: 1.2, amp: .6, env: (u) => Math.exp(-u * 4) });
    pad(d, rate, .14, .5, [311.13, 329.63, 466.16], 1.1, { att: .005, rel: .4, cut: 3200, cut1: 700 });
    const wah = svf(), n0 = Math.round(.75 * rate);
    [[233.08, .45], [207.65, .85]].reduce((at, [f, dur]) => {
      const L = Math.round(dur * rate); let ph = 0;
      for (let i = 0; i < L; i++) {
        const tt = i / rate, u = i / L; ph += f * (1 - .03 * u * (dur > .5)) / rate; ph -= Math.floor(ph);
        if ((i & 15) === 0) wah.set(400 + 1400 * Math.sin(Math.PI * Math.min(1, u * 1.3)) ** 2, 3, rate);
        wah.run(2 * ph - 1); d[at + i] += .45 * wah.bp * Math.min(1, tt / .02) * Math.min(1, (1 - u) * 6);
      }
      return at + L + Math.round(.04 * rate);
    }, n0);
    return normalize(t, .85);
  },
  autoHorn() {
    const rate = 24000, t = take(.75, rate), d = t.L;
    autoHorn(d, rate);
    return normalize(t, .7);
  },
  gate() {
    // a rusty iron gate: stick-slip creak, then the latch clank
    const rate = 24000, t = take(1.8, rate), d = t.L, R = rng(26);
    const L = Math.round(1.1 * rate), f = svf().set(900, 6, rate); let ph = 0;
    for (let i = 0; i < L; i++) { const tt = i / rate; ph += (14 + 9 * Math.sin(tt * 2.3)) * (1 + (R() - .5) * .4) / rate; const k = ph - Math.floor(ph) < .08 ? 1 : 0; f.run(k * (R() + .5)); d[i] += f.bp * .8 * Math.sin(Math.PI * tt / 1.1); }
    bell(d, rate, 1.15, 410, .6, .7, [[1, 1, 1], [2.43, .6, .6], [3.7, .4, .4], [5.2, .2, .25]]); noise(d, rate, R, 1.15, .02, { f0: 3000, amp: .7 });
    return normalize(t, .75);
  },
  fareCoins() {
    const rate = 32000, t = take(1.1, rate), d = t.L, R = rng(27);
    for (let k = 0; k < 6; k++) bell(d, rate, .05 + R() * .35, 3200 + R() * 2600, .25, .4 + R() * .4, [[1, 1, 1], [1.53, .6, .6], [2.3, .3, .4]]);
    noise(d, rate, R, 0, .3, { f0: 3500, q: .8, amp: .15 });
    return normalize(t, .6);
  },
  cupClink() {
    const rate = 32000, t = take(.7, rate), d = t.L;
    bell(d, rate, 0, 2380, .5, .8, [[1, 1, 1], [2.7, .4, .4], [5.1, .15, .2]]); bell(d, rate, .09, 2620, .4, .45, [[1, 1, 1], [2.7, .4, .4]]);
    return normalize(t, .55);
  },
  whoosh() {
    const rate = 24000, t = take(1.2, rate), d = t.L, R = rng(28);
    noise(d, rate, R, 0, 1, { f0: 400, f1: 2200, q: 1.6, amp: 1, env: (u) => Math.sin(Math.PI * u) ** 2 });
    return normalize(t, .7);
  },
  bicycleBell() {
    const rate = 32000, t = take(.9, rate), d = t.L;
    for (let k = 0; k < 4; k++) bell(d, rate, k * .055, k % 2 ? 3350 : 2640, .5, .5, [[1, 1, 1], [1.48, .5, .7], [2.6, .2, .3]]);
    return normalize(t, .5);
  },
};
CUES.horn = CUES.trainHorn; CUES.brakes = CUES.trainBrake;

// ---------------------------------------------------------------- ambiences (stereo loops)
// Each builds `sec` seconds of loop. Beds are crossfaded loops; events render 3 s past the end and fold
// back onto the head, so nothing clicks at the seam.
function loop(sec, rate, seed, build) {
  const n = Math.round(sec * rate), X = Math.round(3 * rate), R = rng(seed);
  const L = new Float32Array(n + X), Rt = new Float32Array(n + X), beds = { L: new Float32Array(n), R: new Float32Array(n) };
  build({ L, beds, n, rate, R, sec, put: (src, t, g = 1, p = 0) => place(L, Rt, src, rate, t, g, p) });
  const outL = fold(L, n), outR = fold(Rt, n);
  for (let i = 0; i < n; i++) { outL[i] += beds.L[i]; outR[i] += beds.R[i]; }
  return normalize({ rate, L: outL.slice(), R: outR.slice() }, .75);
}
const addBed = (b, rate, n, R, kind, filt, gl, gr = gl) => { const l = bed(n, rate, R, kind, filt, gl), r = bed(n, rate, R, kind, filt, gr); for (let i = 0; i < n; i++) { b.L[i] += l[i]; b.R[i] += r[i]; } };

const AMBIENCES = {
  trainCabin: () => loop(4.8, 22050, 101, ({ beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'brown', [['lp', 170, .7]], .9);
    addBed(beds, rate, n, R, 'pink', [['lp', 1300, .7], ['hp', 250, .7]], .18);
    for (let i = 0; i < n; i++) { const tt = i / rate, sway = 1 + .14 * Math.sin(TAU * tt / 4.8), hum = .025 * Math.sin(TAU * 100 * tt) + .012 * Math.sin(TAU * 200 * tt); beds.L[i] = beds.L[i] * sway + hum; beds.R[i] = beds.R[i] * (2 - sway) + hum; }
    // rail joints: "di-dum" from this bogie, a softer one from the next coach's
    for (const base of [0, 2.4]) for (const [dt, a, p] of [[.05, 1, -.2], [.18, .85, -.2], [1.12, .55, .3], [1.25, .5, .3]]) {
      const hit = ev(.25, rate, (d) => { thump(d, rate, 0, 95, 58, .18, .8); noise(d, rate, R, 0, .03, { f0: 2600, q: 3, amp: .3 }); noise(d, rate, R, 0, .07, { f0: 850, q: 1, amp: .35 }); });
      put(hit, base + dt + (R() - .5) * .01, a * (.9 + R() * .2), p);
    }
    for (let k = 0; k < 10; k++) put(ev(.03, rate, (d) => noise(d, rate, R, 0, .02, { f0: 3000 + R() * 2000, q: 4, amp: 1 })), R() * 4.8, .05, R() * 2 - 1);
  }),
  station: () => loop(14, 22050, 202, ({ L, R: Rt, beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'pink', [['lp', 700, .7]], .22);
    addBed(beds, rate, n, R, 'brown', [['lp', 120, .7]], .45);
    // an idling loco on the next line: compressor thrum
    for (let i = 0; i < n; i++) { const tt = i / rate, a = .05 * (1 + .3 * Math.sin(TAU * tt * 2 / 14)); const s = a * (Math.sin(TAU * 60 * tt) + .5 * Math.sin(TAU * 120 * tt) + .2 * Math.sin(TAU * 180 * tt)); beds.L[i] += s * .6; beds.R[i] += s; }
    // the crowd: overlapping talkers at different distances
    for (let k = 0; k < 5; k++) {
      const near = k < 2, d = new Float32Array(Math.round(17 * rate)); let at = R() * 2;
      const f0 = R() < .5 ? 105 + R() * 40 : 190 + R() * 50, form = f0 > 170 ? 1.13 : 1;
      while (at < 15.5) at = utter(d, rate, R, at, babbleSyls(R, 3 + Math.floor(R() * 5), { f0 }), { formant: form, gain: .5 }) + .4 + R() * 1.5;
      filterArr(d, rate, 'lp', near ? 3200 : 1500, .7);
      put(d, 0, near ? .45 : .3, R() * 1.6 - .8);
    }
    // hawkers working the platform
    for (const [text, at, f0, p] of [['chaa*1.2-i chaa*1.2-i ga-ram chaa*2-i', 1.5, 185, -.55], ['ga-ram sa-mo*1.6-saa', 6.8, 165, .45], ['paa-ni bo-tal paa*1.8-ni', 10.3, 200, .15]]) {
      const c = callArr(rate, R, text, { f0, syl: .16, last: 1.6, fall: .72, accent: 2 }); echo(c, rate, [[.17, .3], [.38, .15]]); put(c, at, .55, p);
    }
    // a luggage trolley rattling past, footsteps
    put(ev(3, rate, (d) => noise(d, rate, R, 0, 3, { f0: 1700, q: 2, amp: .7, env: (u) => Math.sin(Math.PI * u) * (.6 + .4 * Math.sin(u * 160 + Math.sin(u * 37) * 3)) })), 4, .35, -.6);
    for (let k = 0; k < 40; k++) put(ev(.06, rate, (d) => noise(d, rate, R, 0, .05, { f0: 900 + R() * 800, q: .9, amp: 1, env: (u) => Math.exp(-u * 6) })), R() * 14, .06 + R() * .08, R() * 2 - 1);
    // the hall: two feedback combs smear everything into one big room
    for (const d of [L, Rt]) for (const [s, g] of [[.137, .28], [.211, .2]]) { const D = Math.round(s * rate); for (let i = 0; i + D < d.length; i++) d[i + D] += d[i] * g; }
  }),
  street: () => loop(12, 22050, 303, ({ beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'brown', [['lp', 320, .7]], .6);
    addBed(beds, rate, n, R, 'pink', [['lp', 900, .7]], .18);
    // autos and bikes passing: a swell with a slight pitch rise then fall
    for (const [at, dur, f, p0, p1] of [[.5, 4, 46, -.8, .8], [5, 3.5, 52, .8, -.6], [8.5, 4, 40, -.6, .5]]) {
      const d = ev(dur, rate, (d) => twoStroke(d, rate, R, 0, dur, (tt) => f * (1.04 - .08 * tt / dur), .9, (tt) => Math.exp(-((((tt / dur) - .5) * 4) ** 2))));
      const half = Math.floor(d.length / 2); put(d.subarray(0, half), at, .5, p0); put(d.subarray(half), at + half / rate, .5, p1);
    }
    put(ev(.75, rate, (d) => autoHorn(d, rate)), 1.6, .25, -.4);
    put(ev(.5, rate, (d) => { for (const at of [0, .22]) tone(d, rate, at, .16, 560, 560, { harm: [1, .2, .5, .1, .3], amp: .5, rel: .02 }); }), 6.1, .2, .5);
    put(ev(1.6, rate, (d) => { tone(d, rate, 0, 1.2, 233, 228, { harm: [1, .8, .6, .4, .3, .2], amp: .4, att: .05 }); tone(d, rate, 0, 1.2, 294, 290, { harm: [1, .8, .6, .4, .3], amp: .35, att: .05 }); filterArr(d, rate, 'lp', 900, .7); }), 9.4, .18, -.2);
    put(ev(.9, rate, (d) => { for (let k = 0; k < 4; k++) bell(d, rate, k * .055, k % 2 ? 3350 : 2640, .5, .5, [[1, 1, 1], [1.48, .5, .7]]); }), 3.7, .12, .3);
    for (let k = 0; k < 2; k++) { const d = new Float32Array(Math.round(14 * rate)); let at = R() * 3; while (at < 12) at = utter(d, rate, R, at, babbleSyls(R, 4, { f0: 120 + R() * 90 }), { gain: .4 }) + 1 + R() * 2; filterArr(d, rate, 'lp', 1400, .7); put(d, 0, .22, R() - .5); }
    const veg = callArr(rate, R, 'aa-lu le-lo to-maa*1.6-tar', { f0: 175, syl: .15, last: 1.5, fall: .75 }); filterArr(veg, rate, 'lp', 1800, .7); put(veg, 7.4, .25, .6);
  }),
  village: () => loop(14, 22050, 404, ({ beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'pink', [['bp', 420, .6]], .5);
    for (let i = 0; i < n; i++) { const g = .55 + .45 * Math.sin(TAU * i / rate * 2 / 14) ** 2; beds.L[i] *= g; beds.R[i] *= .55 + .45 * Math.sin(TAU * i / rate * 2 / 14 + .6) ** 2; }
    put(ev(14, rate, (d) => noise(d, rate, R, 0, 14, { type: 'hp', f0: 3500, q: .7, amp: .25, env: (u) => .3 + .7 * Math.sin(Math.PI * u * 4) ** 4 })), 0, .5, .2);
    put(ev(3, rate, (d) => koel(d, rate, 0, 3, .5, R)), 2.6, .35, -.6);
    put(ev(1.2, rate, (d) => bulbul(d, rate, R, 0, .6)), 1.1, .3, .5);
    put(ev(1.2, rate, (d) => bulbul(d, rate, R, 0, .6)), 8.2, .25, -.3);
    put(ev(2.4, rate, (d) => sparrows(d, rate, R, 0, .5)), 5.5, .2, .7);
    put(ev(2.4, rate, (d) => sparrows(d, rate, R, 0, .5)), 11.3, .2, -.7);
    const moo = new Float32Array(Math.round(2.6 * rate)); utter(moo, rate, R, 0, [{ c: 'm', v1: 'u', v2: null, coda: null, dur: 1.6, f0: 118, f1: 96, gap: 0, amp: 1 }], { formant: .78, breath: .1 }); filterArr(moo, rate, 'lp', 900, .7); put(moo, 9.3, .2, .45);
  }),
  house: () => loop(12, 22050, 505, ({ beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'pink', [['lp', 520, .7]], .28);
    for (let i = 0; i < n; i++) { const a = 1 + .14 * Math.sin(TAU * 3.5 * i / rate); beds.L[i] *= a; beds.R[i] *= a; }
    addBed(beds, rate, n, R, 'brown', [['lp', 230, .7]], .22);
    put(ev(2, rate, (d) => crow(d, rate, R, 0, .6)), 2.3, .18, -.5);
    put(ev(2, rate, (d) => crow(d, rate, R, 0, .6)), 8.6, .14, .6);
    put(ev(2.4, rate, (d) => sparrows(d, rate, R, 0, .5)), 5, .12, .3);
    put(ev(4, rate, (d) => { bell(d, rate, 0, 620, 3.5, .5); bell(d, rate, 1.4, 620, 3, .35); filterArr(d, rate, 'lp', 1500, .7); }), 9.8, .1, -.2);
  }),
  riverMorning: () => loop(14, 22050, 606, ({ beds, n, rate, R, put }) => {
    addBed(beds, rate, n, R, 'pink', [['bp', 650, .6]], .28);
    addBed(beds, rate, n, R, 'brown', [['lp', 200, .7]], .18);
    // wavelets slapping the bank
    const lap = new Float32Array(Math.round(16 * rate));
    { const f = svf(), f2 = svf(); for (let t = R() * .5; t < 15; t += .45 + R() * 1) { const n0 = Math.round(t * rate), L = Math.round((.25 + R() * .35) * rate), a = .3 + R() * .7; f.set(200 + R() * 500, .8, rate); f2.set(900, .7, rate);
      for (let i = 0; i < L; i++) { const u = i / L; f.run(R() * 2 - 1); f2.run(f.bp); lap[n0 + i] += a * f2.lp * (u < .08 ? u / .08 : Math.exp(-(u - .08) * 5)) * 3; }
      if (R() < .5) tone(lap, rate, t + .1 + R() * .2, .04, 400 + R() * 300, 900 + R() * 500, { amp: a * .2 }); } }
    put(lap, 0, .7, -.25);
    put(ev(2, rate, (d) => kite(d, rate, 0, .6)), 4, .2, .4);
    put(ev(2, rate, (d) => crow(d, rate, R, 0, .6)), 1.4, .14, -.6);
    put(ev(2, rate, (d) => crow(d, rate, R, 0, .6)), 9.6, .12, .5);
    put(ev(8, rate, (d) => { single(d, rate, R, 0, 8, () => 8.5, .7, (tt) => Math.sin(Math.PI * tt / 8)); filterArr(d, rate, 'lp', 500, .7); }), 5.5, .12, .7);
  }),
};

// ---------------------------------------------------------------- music
const MUSIC = {
  // Soft original theme for the flashback: bansuri-like flute over a pad, sitar-ish plucks and a tanpura
  // drone. Bhupali-flavoured pentatonic (S R G P D), 60 BPM, a 16 s loop with its tail folded onto the head.
  flashback() {
    const rate = 24000, sec = 16, n = sec * rate, R = rng(707), Sa = 293.66;
    const L = new Float32Array(n + 5 * rate), Rt = new Float32Array(n + 5 * rate);
    const S = (st, base = Sa) => semi(base, st);
    const mel = [[0, .5], [S(4), 1.5], [S(2), .5, 1], [S(0), 1, 1], [S(2), .5, 1], [S(4), 1], [S(7), 1, 1], [S(9), 1.5, 1], [S(7), .5, 1],
      [S(12), 2], [S(9), .5, 1], [S(7), .5, 1], [S(4), 1, 1], [S(2), 1.5], [S(4), .5, 1], [S(0), 1.5, 1], [0, .5]];
    const fl = new Float32Array(L.length); flute(fl, rate, R, 0, mel, .32); echo(fl, rate, [[.375, .22], [.75, .1]]);
    place(L, Rt, fl, rate, 0, 1, .05);
    const plucks = [[0, 7, 12, 7], [4, 7, 9, 7], [12, 9, 7, 4], [2, 4, 0, -5]];
    plucks.forEach((bar, b) => bar.forEach((st, k) => {
      const d = ev(2.2, rate, (d) => pluck(d, rate, R, 0, S(st, Sa / 2), 2.2, .5, { damp: .997, buzz: .35, bright: .7 }));
      place(L, Rt, d, rate, b * 4 + k, .55, -.45); place(L, Rt, d, rate, b * 4 + k + .375, .2, .5);
    }));
    const chords = [[146.83, 185, 220, 293.66], [123.47, 146.83, 185, 246.94], [98, 123.47, 146.83, 196], [110, 138.59, 164.81, 220]];
    chords.forEach((c, b) => { const l = ev(5.5, rate, (d) => pad(d, rate, 0, 5.5, c, .5, { att: 1.4, rel: 1.6, cut: 800, detune: [-.005, .003] }));
      const r = ev(5.5, rate, (d) => pad(d, rate, 0, 5.5, c, .5, { att: 1.4, rel: 1.6, cut: 820, detune: [-.002, .006] })); place(L, null, l, rate, b * 4, .55); place(Rt, null, r, rate, b * 4, .55); });
    for (let c = 0; c < 8; c++) [[7, 0], [12, .5], [12, 1], [0, 1.5]].forEach(([st, dt]) => {
      const d = ev(3, rate, (d) => pluck(d, rate, R, 0, S(st, Sa / 4), 3, .35, { damp: .9985, buzz: .5, bright: .45 }));
      place(L, Rt, d, rate, c * 2 + dt, .5, .25);
    });
    return normalize({ rate, L: fold(L, n).slice(), R: fold(Rt, n).slice() }, .7);
  },
  // City reveal: strings open up over a dhol roll, then a bright chord with bells and a flute flourish
  patnaReveal() {
    const rate = 24000, t = take(11.5, rate, true), R = rng(808), Sa = 293.66;
    const str = [73.42, 110, 146.83, 220, 293.66], swell = (u) => u < .57 ? (u / .57) ** 2 : 1 - .85 * ((u - .57) / .43);
    for (const [d, det] of [[t.L, [-.005, .002]], [t.R, [-.002, .006]]]) {
      pad(d, rate, 0, 11, str, .9, { att: .2, rel: 3, cut: 250, cut1: 3800, detune: det, shape: swell });
      pad(d, rate, 2.8, 8, [184.99, 369.99], .4, { att: 2.5, rel: 3, cut: 600, cut1: 3000, detune: det });
    }
    const m = new Float32Array(t.L.length);
    for (const at of [3.5, 4.5, 5, 5.5, 5.75, 6, 6.125]) { thump(m, rate, at, 150, 70, .35, .45); noise(m, rate, R, at, .04, { f0: 900, q: 1, amp: .3, env: (u) => Math.exp(-u * 5) }); }
    thump(m, rate, 6.3, 120, 45, 2.4, 1.1); noise(m, rate, R, 6.3, .08, { f0: 700, q: .8, amp: .6, env: (u) => Math.exp(-u * 4) });
    pad(m, rate, 6.3, 3.2, [293.66, 369.99, 440, 587.33], .9, { att: .01, rel: 2.6, cut: 2600, cut1: 900 });
    [1174.66, 1479.98, 1760, 2349.32].forEach((f, i) => bell(m, rate, 6.3 + i * .12, f, 3, .14));
    flute(m, rate, R, 6.3, [[Sa * 2, .09], [semi(Sa * 2, 2), .09, 1], [semi(Sa * 2, 4), .09, 1], [semi(Sa * 2, 7), .09, 1], [semi(Sa * 2, 9), .1, 1], [Sa * 4, 2.2, 1], [0, .4]], .3);
    echo(m, rate, [[.3, .25], [.62, .12]]);
    place(t.L, t.R, m, rate, 0, 1, 0);
    return normalize(t, .8);
  },
};
const LOOPED_MUSIC = new Set(['flashback']);

// ---------------------------------------------------------------- runtime
export const STORY_CUES = Object.keys(CUES);
export const STORY_AMBIENCES = Object.keys(AMBIENCES);
export const STORY_MUSIC = Object.keys(MUSIC);


// Offline access for tools and tests: render one sound to plain samples ({ rate, L, R? }) without a context.
export function renderStoryTake(kind, name) {
  const table = kind === 'cue' ? CUES : kind === 'amb' ? AMBIENCES : kind === 'mus' ? MUSIC : null;
  if (!table?.[name]) throw new Error('unknown story sound ' + kind + ':' + name);
  return table[name]();
}

// This same file runs as a module worker: rendering a 14 s ambience costs hundreds of milliseconds on a
// phone, which must not land on the frame loop. The page falls back to rendering in place if workers fail.
if (typeof document === 'undefined' && typeof self !== 'undefined' && typeof self.postMessage === 'function') {
  self.onmessage = (e) => {
    const { id, kind, name } = e.data;
    try {
      const t = renderStoryTake(kind, name);
      self.postMessage({ id, t }, t.R ? [t.L.buffer, t.R.buffer] : [t.L.buffer]);
    } catch (error) { self.postMessage({ id, error: String(error) }); }
  };
}

let worker = null, workerJobs = 0;
const jobs = new Map();
function getWorker() {
  if (worker !== null) return worker;
  try {
    worker = new Worker(new URL(import.meta.url), { type: 'module' });
    worker.onmessage = (e) => { const job = jobs.get(e.data.id); if (!job) return; jobs.delete(e.data.id); job.resolve(e.data.t || job.fallback()); };
    worker.onerror = () => { worker.terminate(); worker = false; for (const job of jobs.values()) job.resolve(job.fallback()); jobs.clear(); };
  } catch { worker = false; }
  return worker;
}
const pendingTakes = new Map();
function renderLater(key) {
  if (pendingTakes.has(key)) return pendingTakes.get(key);
  const [kind, name] = key.split(':');
  const fallback = () => { try { return renderStoryTake(kind, name); } catch (error) { console.warn('[story-audio] render failed', key, error); return null; } };
  const p = new Promise((resolve) => {
    const w = getWorker();
    if (!w) { setTimeout(() => resolve(fallback()), 0); return; }
    const id = ++workerJobs; jobs.set(id, { resolve, fallback });
    w.postMessage({ id, kind, name });
  });
  pendingTakes.set(key, p);
  p.then(() => pendingTakes.delete(key));
  return p;
}

export function createStoryAudio(sound) {
  const takes = new Map(), buffers = new Map(), decoded = new Map(), voiceData = new Map();
  const wantAmb = new Map(), liveAmb = new Map(), liveMusic = new Map(), shots = new Set(), voices = new Set(), waiting = new Set();
  let ctx = null, bus, sfx, amb, mus, vox, ambTone, wantMusic = null, poll = 0, disposed = false, memoryOn = false;
  const warned = new Set();

  // The Sound creates its context lazily (first time sound is turned on) and closes it on pagehide;
  // rebuild our buses whenever it changes.
  function bind() {
    const c = sound?.ctx;
    if (disposed || !c || c.state === 'closed') return null;
    if (c !== ctx) {
      ctx = c; buffers.clear(); decoded.clear(); liveAmb.clear(); liveMusic.clear(); shots.clear(); voices.clear();
      bus = c.createGain(); bus.gain.value = .9;
      sfx = c.createGain(); amb = c.createGain(); mus = c.createGain(); vox = c.createGain();
      ambTone = c.createBiquadFilter(); ambTone.type = 'lowpass'; ambTone.frequency.value = memoryOn ? 1600 : 20000;
      mus.gain.value = .8;
      sfx.connect(bus); amb.connect(ambTone).connect(bus); mus.connect(bus); vox.connect(bus);
      bus.connect(sound.master || c.destination);
    }
    return ctx;
  }
  const audible = () => Boolean(sound?.on && !sound.paused && !sound.disposed && ctx && ctx.state === 'running');
  const ready = (key) => buffers.has(key) || takes.has(key);
  // start rendering a sound (off the main thread); resolves once it can become a buffer
  function want(key) {
    if (ready(key)) return Promise.resolve(true);
    return renderLater(key).then((t) => { if (t && !disposed && !buffers.has(key)) takes.set(key, t); return Boolean(t); });
  }
  function buffer(key) {
    let b = buffers.get(key);
    if (b) return b;
    const t = takes.get(key);
    b = ctx.createBuffer(t.R ? 2 : 1, t.L.length, t.rate);
    b.getChannelData(0).set(t.L); if (t.R) b.getChannelData(1).set(t.R);
    buffers.set(key, b);
    // the AudioBuffer now owns the samples; long loops would otherwise sit in memory twice
    if (!key.startsWith('cue:')) takes.delete(key);
    return b;
  }
  const ramp = (param, to, sec) => { const now = ctx.currentTime; param.cancelScheduledValues(now); param.setValueAtTime(param.value, now); param.linearRampToValueAtTime(to, now + Math.max(.01, sec)); };
  const known = (table, name, what) => { if (table[name]) return true; if (!warned.has(name)) { warned.add(name); console.warn('[story-audio] unknown ' + what, name); } return false; };

  function sourceFor(key, out, gain, pan, loopIt) {
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = buffer(key); src.loop = loopIt;
    g.gain.value = gain;
    let node = src.connect(g);
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); node = node.connect(p); }
    node.connect(out);
    return { src, g };
  }

  function duck() {
    if (!ctx) return;
    const on = voices.size > 0;
    ramp(mus.gain, on ? .35 : .8, on ? .15 : .6); ramp(amb.gain, on ? .6 : 1, on ? .15 : .6);
  }

  // Bring live ambiences and music in line with what the story wants. Also runs on a timer while
  // something is wanted, so loops start as soon as the player turns sound on or a render finishes.
  function sync(fade = 1.5) {
    if (!bind()) return schedulePoll();
    for (const [name, { src, g }] of liveAmb) if (!wantAmb.has(name)) {
      ramp(g.gain, 0, fade); src.stop(ctx.currentTime + fade + .05); liveAmb.delete(name);
    }
    for (const [name, w] of wantAmb) {
      const live = liveAmb.get(name);
      if (live) { if (live.level !== w.gain) { ramp(live.g.gain, w.gain, w.fade ?? fade); live.level = w.gain; } continue; }
      const key = 'amb:' + name;
      if (!ready(key)) { want(key).then(() => { if (wantAmb.has(name)) sync(); }); continue; }
      if (ctx.state !== 'running') continue;
      const s = sourceFor(key, amb, 0, 0, true);
      s.src.start(ctx.currentTime, Math.random() * s.src.buffer.duration);
      ramp(s.g.gain, w.gain, w.fade ?? fade); s.level = w.gain;
      liveAmb.set(name, s);
    }
    for (const [name, s] of liveMusic) if (name !== wantMusic) { ramp(s.g.gain, 0, fade); s.src.stop(ctx.currentTime + fade + .05); liveMusic.delete(name); }
    const name = wantMusic, key = 'mus:' + name;
    if (name && !liveMusic.has(name)) {
      if (!ready(key)) want(key).then(() => { if (wantMusic === name) sync(); });
      else if (ctx.state === 'running') {
        const looped = LOOPED_MUSIC.has(name), s = sourceFor(key, mus, 0, 0, looped);
        s.src.start(ctx.currentTime);
        ramp(s.g.gain, 1, looped ? 2.5 : .05);
        s.src.onended = () => { if (liveMusic.get(name) === s) { liveMusic.delete(name); if (wantMusic === name) wantMusic = null; } };
        liveMusic.set(name, s);
      }
    }
    schedulePoll();
  }
  function schedulePoll() {
    const need = !disposed && (wantAmb.size > 0 || (wantMusic && LOOPED_MUSIC.has(wantMusic)));
    if (need && !poll) poll = setInterval(() => sync(), 500);
    else if (!need && poll) { clearInterval(poll); poll = 0; }
  }

  // Register IDs here when the corresponding recorded .ogg takes ship.
  const recordedVoices = new Set();
  function fetchVoice(id) {
    if (!recordedVoices.has(id)) return Promise.resolve(null);
    if (!voiceData.has(id)) {
      const url = new URL('../../assets/audio/story/' + encodeURIComponent(id) + '.ogg', import.meta.url);
      // a missing take is the normal case (subtitles only); remember the 404 so it is asked once
      voiceData.set(id, fetch(url).then((r) => r.ok && !/text\/html/.test(r.headers.get('content-type') || '') ? r.arrayBuffer() : null).catch(() => null));
    }
    return voiceData.get(id);
  }

  function play(key, gain, pan, at) {
    const s = sourceFor(key, sfx, gain, pan, false);
    s.src.start(ctx.currentTime + Math.max(0, at));
    shots.add(s); s.src.onended = () => { shots.delete(s); s.g.disconnect(); };
    return s;
  }

  // cue sounds are small: render them in the background straight away so the first use is instant
  setTimeout(() => { if (!disposed) for (const n of STORY_CUES) want('cue:' + n); }, 600);

  const api = {
    // one-shot; `at` is a delay in seconds from now. Returns { stop() } or null when silent.
    cue(name, { gain = 1, pan = 0, at = 0 } = {}) {
      if (!known(CUES, name, 'cue') || !bind() || !audible()) return null;
      const key = 'cue:' + name;
      try {
        if (ready(key)) { const s = play(key, gain, pan, at); return { stop: () => { try { s.src.stop(); } catch {} } }; }
        // still rendering: play it when ready if that is soon enough to read as the same moment
        const asked = performance.now(), h = { stopped: false, s: null, stop() { h.stopped = true; try { h.s?.src.stop(); } catch {} } };
        waiting.add(h);
        want(key).then((ok) => {
          waiting.delete(h);
          const late = (performance.now() - asked) / 1000;
          if (ok && !h.stopped && bind() && audible() && late < .8 + at) h.s = play(key, gain, pan, Math.max(0, at - late));
        });
        return h;
      } catch (error) { console.warn('[story-audio] cue failed', name, error); return null; }
    },
    ambience(name, on = true, { gain = 1, fade = 1.5 } = {}) {
      if (!known(AMBIENCES, name, 'ambience')) return;
      if (on) wantAmb.set(name, { gain, fade }); else wantAmb.delete(name);
      sync(fade);
    },
    music(name, on = true) {
      if (!name || name === 'off' || on === false) { if (!name || name === 'off' || wantMusic === name) wantMusic = null; }
      else if (known(MUSIC, name, 'music')) {
        // a one-shot (the reveal) only makes sense right now; don't start it late when sound comes on
        if (!LOOPED_MUSIC.has(name) && !(bind() && audible())) return;
        const old = liveMusic.get(name);
        if (old && !LOOPED_MUSIC.has(name)) { liveMusic.delete(name); ramp(old.g.gain, 0, .3); old.src.stop(ctx.currentTime + .35); }
        wantMusic = name;
      }
      sync(2);
    },
    // plays assets/audio/story/<id>.ogg when it exists and resolves when it ends; otherwise resolves at once
    async voice(id) {
      if (!id || disposed) return;
      const data = await fetchVoice(id);
      if (!data || !bind() || !audible()) return;
      let b = decoded.get(id);
      if (!b) { try { b = await ctx.decodeAudioData(data.slice(0)); } catch { voiceData.set(id, Promise.resolve(null)); return; } decoded.set(id, b); }
      if (!audible()) return;
      await new Promise((resolve) => {
        const src = ctx.createBufferSource(); src.buffer = b; src.connect(vox);
        const v = { src, resolve };
        src.onended = () => { voices.delete(v); src.disconnect(); duck(); resolve(); };
        voices.add(v); duck(); src.start();
      });
    },
    prefetchVoice(id) { if (id) fetchVoice(id); },
    // muffle the ambience bed during a flashback so the present feels far away
    memory(on) { memoryOn = Boolean(on); if (bind()) ramp(ambTone.frequency, memoryOn ? 1600 : 20000, 1.2); },
    // render sounds ahead of a scene (off the main thread) so they start on time;
    // names may be 'cue:x', 'amb:x', 'mus:x' or bare names of any kind
    async preload(list) {
      const all = [...STORY_CUES.map((n) => 'cue:' + n), ...STORY_AMBIENCES.map((n) => 'amb:' + n), ...STORY_MUSIC.map((n) => 'mus:' + n)];
      const keys = (list || all).map((k) => k.includes(':') ? k : all.find((a) => a.endsWith(':' + k))).filter(Boolean);
      await Promise.all(keys.map(want));
    },
    stopAll(fade = .3) {
      wantAmb.clear(); wantMusic = null;
      for (const h of waiting) h.stopped = true;
      waiting.clear();
      if (ctx && ctx.state !== 'closed') {
        for (const s of shots) { try { ramp(s.g.gain, 0, .05); s.src.stop(ctx.currentTime + .06); } catch {} }
        for (const v of voices) { try { v.src.stop(); } catch {} v.resolve(); }
        sync(fade);
      }
      shots.clear(); voices.clear(); schedulePoll();
    },
    dispose() {
      api.stopAll(.05);
      disposed = true; schedulePoll();
      const b = bus; setTimeout(() => { try { b?.disconnect(); } catch {} }, 150);
      takes.clear(); buffers.clear(); decoded.clear();
    },
    get stats() { return { bound: Boolean(ctx), audible: audible(), ambiences: [...liveAmb.keys()], music: [...liveMusic.keys()], shots: shots.size, voices: voices.size, rendered: takes.size + buffers.size }; },
  };
  return api;
}
