import { vehicleVariants } from '../src/vehicles/catalog.js';
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { EngineDSP } from '../src/audio/engine-dsp.js';
import { powertrain } from '../src/audio/powertrains.js';

// Decode the shipped mono PCM assets without a browser audio device.
function take(name) {
  const wav = readFileSync(new URL('../assets/audio/' + name + '.wav', import.meta.url));
  const data = wav.indexOf('data');
  assert.ok(data > 0 && wav.readUInt16LE(22) === 1 && wav.readUInt16LE(34) === 16);
  const pcm = new Int16Array(wav.buffer, wav.byteOffset + data + 8, wav.readUInt32LE(data + 4) / 2);
  return [Float32Array.from(pcm, x => x / 32768), wav.readUInt32LE(24)];
}

for (const variant of vehicleVariants()) {
  const p = powertrain({ variant });
  const dsp = new EngineDSP(48000);
  dsp.profile(p);
  dsp.recording(...take(p.recording));
  const block = new Float32Array(128);
  let peak = 0, energy = 0, previous = 0, jump = 0;
  for (let i = 0; i < 1500; i++) {
    const load = i < 375 ? 0 : (i % 375) / 375;
    Object.assign(dsp.target, { rpm: p.idle + load * (p.limit - p.idle), load, speed: load * 20, gain: 1 });
    dsp.render(block);
    for (const sample of block) {
      peak = Math.max(peak, Math.abs(sample));
      jump = Math.max(jump, Math.abs(previous - sample));
      energy += sample * sample;
      previous = sample;
    }
  }
  const rms = Math.sqrt(energy / (1500 * block.length));
  console.log(variant, { rms, peak, jump });
  assert.ok(rms > .01 && peak < 1, variant);
  if (variant === 'Swift') {
    assert.equal(p.recording, 'swift-petrol');
    assert.ok(dsp.swift && dsp.idlePhase > 0 && dsp.revPhase > 0);
  }
  if (p.recording === 'esteem-petrol') {
    assert.ok(dsp.suzuki && jump < .1, variant);
    assert.ok(dsp.cursor >= dsp.loopStart && dsp.cursor < dsp.loopStart + dsp.loopSpan);
  }
}
