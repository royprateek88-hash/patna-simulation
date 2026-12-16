// Fixed-resolution diagnostic only. Use identical Balanced settings in both
// builds, keep the game clock and controls, hold quality at startup values.
// The original refresh/half-rate logic remains active. No skipped time removed.
export function fullResolution(file,s) {
  if(file!=='src/main.js')return s;
  const begin=s.indexOf('      const cap = pixelLimit();',s.indexOf('function playFrame(now)'));
  const end=s.indexOf('      sampleStart = now; sampleCount = lateFrames',begin);
  if(begin<0 || end<0)throw Error('Unknown adaptive loop');
  return s.slice(0,begin)+s.slice(end);
}
