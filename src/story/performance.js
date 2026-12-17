// No recorded takes ship with Chapter 1. Pace mouth shapes from the subtitle,
// leaving room for closures, breath and punctuation. Never animate inner thoughts.
import { MathUtils } from 'three';
const { damp, smoothstep } = MathUtils;
export function speak(body, words, duration, kind) {
  const line = (body.line = { start: body.time, duration, words: words.toLowerCase(), shout: kind === 'shout' });
  return () => {
    if (body.line === line) body.line = null;
  };
}

export function perform(body, dt) {
  const { line, bones: b, avatar, time, weights: w } = body;
  const elapsed = line ? time - line.start : 0;
  const phase = line ? elapsed / line.duration : 1;
  const pos = line ? phase * line.words.length : 0;
  const c = line?.words[Math.floor(pos)] || ' ';
  const sound = /[a-z]/.test(c);
  const open = !sound || /[bmp]/.test(c) ? 0 : /a/.test(c) ? 0.9 : /[eiou]/.test(c) ? 0.62 : 0.26;
  const beat = phase < 1 ? smoothstep(elapsed, 0, 0.35) * (1 - smoothstep(phase, 0.76, 1)) : 0;
  const emphasis = beat * (0.65 + 0.35 * Math.sin(elapsed * 5.2));
  const shock = w.shock;
  const warm = w.warm + 0.6 * w.hug;
  const face = avatar.acting;
  if (face) {
    face.x = damp(face.x, Math.max(body.bite || 0, open * (line?.shout ? 1.15 : 0.82), shock * 0.46), 26, dt);
    face.y = damp(face.y, Math.min(1, warm) - shock * 0.6, 7, dt);
    face.z = damp(face.z, shock + 0.35 * emphasis + 0.25 * warm - 0.7 * w.frown, 10, dt);
    face.w = damp(face.w, /[ou]/.test(c) ? 1 : 0, 18, dt);
  }
  const sway = Math.sin(time * 1.65 + avatar.seed);
  b.Head?.rotateX(0.058 * emphasis - 0.14 * shock + 0.038 * w.frown + 0.024 * warm * sway);
  b.Head?.rotateZ(0.05 * w.frown * Math.sin(time * 7) + 0.052 * warm);
  b.Neck?.rotateY(0.12 * w.frown * Math.sin(time * 6));
  b.Spine2?.rotateX(-0.102 * shock + 0.03 * emphasis);
  if (body.name === 'ride') {
    b.Spine1?.rotateX(0.017 * sway);
    b.Head?.rotateY(0.046 * Math.sin(0.94 * time + avatar.seed));
  }
  // Preserve luggage, handlebar and two-hand contact constraints.
  body.gestureSide = body.held?.userData.prop === 'chaiCup' ? 'Left' : 'Right';
  const free =
    body.name === 'idle' &&
    (!body.attached.size || body.gestureSide === 'Left') &&
    !body.reaches[body.gestureSide];
  body.gesture = damp(body.gesture || 0, free ? emphasis * 0.72 : 0, 9, dt);
}
