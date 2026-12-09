import { FortunerEngine } from './fortuner-engine.js';

const TAU = 2 * Math.PI;
const GRAIN = .135;

// Shared sample renderer for the audio thread and the LAN HTTP fallback.
export class EngineDSP {
  constructor(rate) {
    this.rate = rate;
    this.smooth = 1 - Math.exp(-1 / (.055 * rate));
    this.loadSmooth = 1 - Math.exp(-1 / (.037 * rate));
    this.turboSmooth = 1 - Math.exp(-1 / (.22 * rate));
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
        if (p.turbo) {
          this.whine = (this.whine + (680 + 2600 * this.boost) * t.doppler / sr) % 1;
          engine += Math.sin(TAU * this.whine) * this.boost * p.turbo * .12 + air * release * .06;
        }
      } else {
        // Motor commutation and inverter whine. No combustion or fake EV idle.
        this.motor = (this.motor + this.rpm * 6 / (60 * sr)) % 1;
        engine = (Math.sin(TAU * this.motor) * .15 + Math.sin(TAU * this.motor * 3) * .035) *
          Math.min(1, this.speed * .55) * (.3 + this.load * .7 + this.brake * .35);
      }
      if (sample?.length && p.cylinders) {
        // Two half-overlapped Hann grains with independently scrambled starts.
        // Only use the recorded mechanical texture under the synthesized pulses.
        const old = this.grain;
        this.grain += grainStep;
        const length = GRAIN * this.sampleRate * 1.65;
        if (old < .5 && this.grain >= .5) this.grainB = (this.random() + 1) * .5 * (sample.length - length - 2);
        if (this.grain >= 1) {
          this.grain -= 1;
          this.grainA = (this.random() + 1) * .5 * (sample.length - length - 2);
        }
        const phaseB = (this.grain + .5) % 1;
        const ratio = GRAIN * this.sampleRate * Math.min(1.65, .72 + this.rpm / (p.limit * 1.2));
        const mix = .5 - .5 * Math.cos(TAU * this.grain);
        this.recordGain += (1 - this.recordGain) * smooth;
        engine += (sample[(this.grainA + this.grain * ratio) | 0] * mix +
          sample[(this.grainB + phaseB * ratio) | 0] * (1 - mix)) *
          (.16 + this.load * .24) * this.recordGain;
      }
      const velocity = Math.min(1, this.speed / 26);
      this.tirePhase = (this.tirePhase + (850 + this.skid * 540 + this.speed * 8) / sr) % 1;
      const roll = velocity * (this.pink * (.11 + this.wet * .13) + this.dirt * (.25 + this.rough * .5));
      const scrub = this.skid * velocity * (this.pink * .45 + Math.sin(this.tirePhase * TAU + this.dirt * 4) * .12);
      out[i] = (engine + roll + scrub) * this.gain;
    }
  }
}
