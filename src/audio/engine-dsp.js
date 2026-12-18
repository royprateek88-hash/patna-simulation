import { FortunerEngine } from './fortuner-engine.js';

const TAU = 2 * Math.PI;
const GRAIN = .135;

function loopSample(samples, start, length, phase) {
  const position = phase * length, i = Math.floor(position);
  const a = samples[start + i], b = samples[start + (i + 1 < length ? i + 1 : 0)];
  return a + (b - a) * (position - i);
}

// Shared sample renderer for the audio thread and the LAN HTTP fallback.
export class EngineDSP {
  constructor(rate) {
    this.rate = rate;
    this.smooth = 1 - Math.exp(-1 / (.055 * rate));
    this.loadSmooth = 1 - Math.exp(-1 / (.037 * rate));
    this.turboSmooth = 1 - Math.exp(-1 / (.22 * rate));
    this.pressure = 0;
    this.attack = 1 - Math.exp(-TAU * 1850 / rate);
    this.phase = this.motor = this.whine = this.tirePhase = 0;
    this.wet = this.rough = this.brake = 0;
    this.rpm = this.load = this.speed = this.gain = this.skid = this.boost = 0;
    this.seed = 0x2351c79;
    this.pulse = this.exhaust = this.intake = this.pink = this.dirt = this.lastWhite = 0;
    this.grain = .5;
    this.grainA = this.grainB = 0;
    this.recordGain = 0;
    this.target = { rpm: 0, load: 0, speed: 0, gain: 0, skid: 0, brake: 0, wet: 0, rough: 0, doppler: 1 };
    this.profile({ cylinders: 4, exhaust: .5, grit: .5, turbo: 0, idle: 750, limit: 4500 });
  }
  profile(p) {
    if (p.recording !== this.p?.recording) this.samples = null;
    this.p = p;
    if (p.recording === 'fortuner-diesel') {
      this.fortuner ??= new FortunerEngine(this.rate);
      return;
    }
    this.fortuner = null;
    this.bodyCoeff = 1 - Math.exp(-TAU * (115 + (1 - p.exhaust) * 260) / this.rate);
    this.intakeCoeff = 1 - Math.exp(-TAU * (900 + p.grit * 1700) / this.rate);
    this.decay = Math.exp(-1 / ((.0019 + p.exhaust * .0026) * this.rate));
  }
  recording(samples, rate) {
    if (this.fortuner) { this.fortuner.recording(samples, rate); return; }
    // Swift: two crossfaded loops in one mono buffer, 1 s at ~32 Hz
    // firing frequency and .4 s at ~90 Hz. Keep both phase clocks running.
    this.swift = this.p?.recording === 'swift-petrol' && samples?.length > rate;
    this.idlePhase = this.revPhase = 0;
    // The Esteem take has 48 firing cycles between these matching
    // waveform sections at 24 kHz (~1867 RPM for a four-cylinder).
    // Decoded AudioBuffers can have a different sample rate.
    this.suzuki = this.p?.recording === 'esteem-petrol' && samples?.length >= rate * 2;
    this.loopStart = rate;
    this.loopSpan = rate * 18514 / 24000;
    this.cursor = this.loopStart;
    this.samples = samples;
    this.sampleRate = rate;
    this.grainA = 0; this.grainB = 0; this.grain = .5;
    this.recordGain = 0;
  }
  random() {
    this.seed = (Math.imul(1664525, this.seed) + 1013904223) | 0;
    return this.seed / 2147483648;
  }
  render(out) {
    if (this.fortuner) { this.fortuner.render(out, this.target); return; }
    const t = this.target, p = this.p, sr = this.rate, smooth = this.smooth;
    if (!t.gain && this.gain < .00015) { out.fill(0); return; }
    const sample = this.samples, release = p.turbo && Math.max(0, this.boost - t.load * .9);
    const grainStep = 1 / (GRAIN * sr);
    const grainLength = GRAIN * this.sampleRate * 1.65;
    const available = sample ? sample.length - grainLength - 2 : 0;
    for (let i = 0; i < out.length; i++) {
      this.rpm += (t.rpm * t.doppler - this.rpm) * smooth;
      this.wet += (t.wet - this.wet) * smooth;
      this.rough += (t.rough - this.rough) * smooth;
      this.brake += (t.brake - this.brake) * smooth;
      this.load += (t.load - this.load) * this.loadSmooth;
      this.speed += (t.speed - this.speed) * smooth;
      this.skid += (t.skid - this.skid) * this.loadSmooth;
      this.gain += (t.gain - this.gain) * smooth;
      this.boost += (this.load * this.rpm / Math.max(1, p.limit) - this.boost) * this.turboSmooth;
      const white = this.random(), air = white - this.lastWhite;
      this.lastWhite = white;
      this.pink += (white - this.pink) * .052;
      this.dirt += (white - this.dirt) * .011;
      let engine;
      if (p.cylinders > 0) {
        // One firing per cylinder per two crank revolutions. Pressure decays through
        // separate exhaust and intake resonances, with uneven load between firings.
        this.phase += Math.max(1, this.rpm * p.cylinders / 120) / sr;
        this.pulse *= this.decay;
        if (this.phase >= 1) {
          this.phase -= 1;
          this.pulse += (.81 + white * (.08 + p.grit * .12)) * (.6 + this.load * .75);
        }
        this.exhaust += (this.pulse - this.exhaust) * this.bodyCoeff;
        this.intake += (this.pulse - this.intake) * this.intakeCoeff;
        engine = (this.intake - this.exhaust) * (.44 + p.exhaust * .42) +
          (this.pulse - this.intake) * (.14 + .18 * p.grit) + this.pink * this.pulse * p.grit * .18;
        // The intake pressure cannot jump instantaneously at ignition.
        // Round the synthetic attack without filtering the recorded exhaust.
        this.pressure += (engine - this.pressure) * this.attack;
        engine = this.pressure;
        if (p.turbo) {
          this.whine = (this.whine + (680 + 2600 * this.boost) * t.doppler / sr) % 1;
          engine += Math.sin(TAU * this.whine) * this.boost * p.turbo * .12 + air * release * .06;
        }
      } else {
        // Motor commutation and inverter whine. No combustion or fake EV idle.
        this.motor = (this.motor + this.rpm * 6 / (60 * sr)) % 1;
        engine = (Math.sin(TAU * this.motor) * .15 + Math.sin(TAU * this.motor * 3) * .035) * p.exhaust *
          Math.min(1, this.speed * .55) * (.3 + this.load * .7 + this.brake * .35);
      }
      if (available > 0 && this.swift) {
        const cycles = this.rpm / (30 * sr);
        this.idlePhase = (this.idlePhase + cycles / 32) % 1;
        this.revPhase = (this.revPhase + cycles / 36) % 1;
        const idle = loopSample(sample, 0, this.sampleRate, this.idlePhase);
        const rev = loopSample(sample, this.sampleRate, sample.length - this.sampleRate, this.revPhase);
        const demand = Math.min(1, Math.max(0, (this.rpm - 1100) / 1250 + this.load * .26));
        const blend = demand * demand * (3 - 2 * demand);
        const take = idle + (rev - idle) * blend;
        this.recordGain += (1 - this.recordGain) * smooth;
        engine += (take * (.84 + this.load * 1.2) - engine * .83) * this.recordGain;
      } else if (available > 0 && this.suzuki) {
        // Keep the recorded engine in tune with crank speed instead of
        // retriggering random pieces of a decelerating engine at idle.
        const index = Math.floor(this.cursor);
        let take = sample[index] + (sample[index + 1] - sample[index]) * (this.cursor - index);
        const remaining = this.loopStart + this.loopSpan - this.cursor;
        const blend = 1 - remaining / (.012 * this.sampleRate);
        if (blend > 0) {
          const before = this.cursor - this.loopSpan, j = Math.floor(before);
          const next = sample[j] + (sample[j + 1] - sample[j]) * (before - j);
          take += (next - take) * blend * blend * (3 - 2 * blend);
        }
        this.cursor += this.loopSpan * this.rpm / (1440 * sr);
        if (this.cursor >= this.loopStart + this.loopSpan) this.cursor -= this.loopSpan;
        this.recordGain += (1 - this.recordGain) * smooth;
        engine += (take * (.95 + this.load * 1.35) - engine * .76) * this.recordGain;
      } else if (available > 0) {
        // Two half-overlapped Hann grains with independently scrambled starts.
        const old = this.grain;
        this.grain += grainStep;
        if (old < .5 && this.grain >= .5) this.grainB = (this.random() + 1) * .5 * available;
        if (this.grain >= 1) {
          this.grain -= 1;
          this.grainA = (this.random() + 1) * .5 * available;
        }
        // Integrate pitch. Multiplying the entire grain age by the latest
        // RPM caused audible pitch jumps on acceleration and gear changes.
        const step = this.sampleRate / sr * Math.min(1.65, .72 + this.rpm / (p.limit * 1.2));
        const mix = .5 - .5 * Math.cos(TAU * this.grain);
        this.recordGain += (1 - this.recordGain) * smooth;
        const level = p.cylinders ? .20 + this.load * .29 : Math.min(1, this.speed * .22) * (.025 + this.load * .09);
        const a = Math.floor(this.grainA), b = Math.floor(this.grainB);
        const left = sample[a] + (sample[a + 1] - sample[a]) * (this.grainA - a);
        const right = sample[b] + (sample[b + 1] - sample[b]) * (this.grainB - b);
        this.grainA += step;
        this.grainB += step;
        if (p.cylinders >= 3) engine *= 1 - .35 * this.recordGain;
        engine += (left * mix + right * (1 - mix)) * level * this.recordGain;
      }
      const velocity = Math.min(1, this.speed / 26);
      const roll = velocity * (this.pink * (.11 + this.wet * .13) + this.dirt * (.25 + this.rough * .5));
      const scrub = Math.max(0, this.skid - .2) * velocity * (this.pink * .25 + this.dirt * .18);
      out[i] = (engine + roll + scrub) * this.gain;
    }
  }
}
