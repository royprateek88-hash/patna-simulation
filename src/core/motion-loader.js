import * as THREE from 'three';

const ROOT = new URL('../../', import.meta.url).href;
export async function loadMotion(url = ROOT + 'assets/anims/crowd-motion.bin.gz') {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Could not load crowd animations');
  const data = await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const headerLength = new DataView(data).getUint32(0, true);
  const head = JSON.parse(new TextDecoder().decode(new Uint8Array(data, 4, headerLength)));
  const body = 4 + Math.ceil(headerLength / 4) * 4;
  let manifest = head,
    samples;
  if (head.format === 2) {
    // packed by tools/assets/pack-motion.mjs: shared key times, then 16-bit steps from the previous key
    manifest = head.people;
    samples = new Float32Array(head.total);
    const keyTimes = [];
    let at = body;
    for (const count of head.times) {
      keyTimes.push(new Float32Array(data, at, count));
      at += count * 4;
    }
    const steps = head.bytePlanes ? new Int16Array((data.byteLength - at) / 2) : new Int16Array(data, at);
    if (head.bytePlanes) {
      const bytes = new Uint8Array(data, at);
      for (let i = 0; i < steps.length; i++) steps[i] = bytes[i] | (bytes[i + steps.length] << 8);
    }
    let step = 0;
    for (const [offset, count, width, timeIndex, scale] of head.tracks) {
      samples.set(keyTimes[timeIndex], offset);
      const unit = scale / 32767,
        n = count * width,
        start = offset + count;
      for (let i = 0; i < n; i++) {
        if (i >= width) steps[step + i] += steps[step + i - width];
        samples[start + i] = steps[step + i] * unit;
      }
      step += n;
    }
  } else samples = new Float32Array(data, body);
  for (const person of Object.values(manifest)) {
    for (const [name, clip] of Object.entries(person.clips)) {
      const tracks = clip.tracks.map(([binding, offset, count]) => {
        const rotation = binding.endsWith('.quaternion');
        const Track = rotation ? THREE.QuaternionKeyframeTrack : THREE.VectorKeyframeTrack;
        const times = samples.subarray(offset, offset + count);
        const start = offset + count;
        return new Track(binding, times, samples.subarray(start, start + count * (rotation ? 4 : 3)));
      });
      person.clips[name] = new THREE.AnimationClip(name, clip.duration, tracks);
    }
    for (const [name, move] of Object.entries(person.combat)) {
      move.tracks = move.tracks.map(([bone, index]) => [
        bone,
        person.clips[name].tracks[index].createInterpolant(),
      ]);
    }
  }
  return manifest;
}
