// All instruments and ambience are synthesized. The 120 BPM grid puts each act
// transition on a beat. Cues follow the shot clock, including waits for scenery.
export function introAudio(bpm, muted, offline = null) {
  const Audio = window.AudioContext || window.webkitAudioContext;
  if ((!Audio && !offline) || muted) return { unlock() {}, update() {}, stop() {}, pause() {} };
  let ctx, mix, compressor, noise, bed, beat = -1, shotId, thunderPlayed = false;
  const seconds = 60 / bpm;
  let randomSeed = 8191;
  function random() {
    randomSeed = (Math.imul(1664525, randomSeed) + 1013904223) >>> 0;
    return randomSeed / 4294967296;
  }
  function unlock() {
    try {
      ctx ||= offline || new Audio();
      if (!offline) ctx.resume().catch(() => {});
      if (mix) return;
      mix = ctx.createGain();
      compressor = ctx.createDynamicsCompressor();
      mix.gain.value = .66;
      mix.connect(compressor).connect(ctx.destination);
      noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const data = noise.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
      const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
      source.buffer = noise; source.loop = true; filter.type = 'lowpass'; filter.frequency.value = 280;
      gain.gain.value = 0;
      source.connect(filter).connect(gain).connect(mix);
      source.start();
      bed = { filter, gain };
    } catch { /* Playback can continue silently if the browser denies audio. */ }
  }
  function tone(at, options) {
    const { hz, endHz = hz, length, volume, wave = 'sine', attack = .014, cutoff, vibrato = 0 } = options;
    const osc = ctx.createOscillator(), gain = ctx.createGain();
    osc.type = wave;
    osc.frequency.setValueAtTime(hz, at);
    osc.frequency.exponentialRampToValueAtTime(endHz, at + length);
    gain.gain.setValueAtTime(.0001, at);
    gain.gain.exponentialRampToValueAtTime(volume, at + attack);
    gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    if (cutoff) {
      const filter = ctx.createBiquadFilter();
      filter.frequency.value = cutoff;
      osc.connect(filter).connect(gain);
    } else osc.connect(gain);
    if (vibrato) {
      const lfo = ctx.createOscillator(), depth = ctx.createGain();
      lfo.frequency.value = 5.2; depth.gain.value = vibrato;
      lfo.connect(depth).connect(osc.detune); lfo.start(at); lfo.stop(at + length);
    }
    gain.connect(mix); osc.start(at); osc.stop(at + length + .01);
  }
  function burst(at, length, frequency, volume) {
    const source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain();
    source.buffer = noise; source.loop = true;
    filter.type = 'bandpass'; filter.frequency.value = frequency; filter.Q.value = .8;
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(.0001, at + length);
    source.connect(filter).connect(gain).connect(mix);
    source.start(at, random()); source.stop(at + length);
  }
  function update(shot, elapsed) {
    if (!mix || (!offline && ctx.state !== 'running')) return;
    const at = (offline ? elapsed : ctx.currentTime) + .015;
    if (shot.id !== shotId) {
      shotId = shot.id;
      thunderPlayed = false;
      bed.filter.frequency.setTargetAtTime(shot.act === 5 ? 2500 : shot.act === 1 ? 580 : 340, at, .32);
      bed.gain.gain.setTargetAtTime(shot.act === 5 ? .11 : shot.act === 1 ? .075 : shot.act === 7 ? .012 : .035, at, .3);
      if (shot.id === 'bailey') for (const hz of [285, 387]) tone(at, { hz, length: .52, volume: .045, wave: 'triangle', cutoff: 1500 });
      if (shot.id === 'platform') {
        tone(at, { hz: 740, endHz: 480, length: .8, volume: .026, wave: 'triangle', attack: .09, cutoff: 1000 });
        for (const [delay, hz] of [[.45, 440], [.78, 660], [1.01, 465], [1.4, 560]]) burst(at + delay, .24, hz, .04);
      }
      if (shot.id === 'bailey') {
        tone(at + .2, { hz: 74, endHz: 122, length: 1.8, volume: .045, wave: 'sawtooth', attack: .35, cutoff: 420 });
        burst(at + .73, 1.2, 400, .07);
      }
      if (shot.id === 'splash') burst(at + .45, 1.35, 690, .19);
      if (shot.act === 7) {
        for (const hz of [49, 98, 147, 196, 293.66]) tone(at + .28, { hz, endHz: hz * .97, length: 2.7, volume: hz < 100 ? .15 : .045, attack: .075 });
        burst(at + .28, 1.5, 137, .23);
      }
    }
    const nextBeat = Math.floor(elapsed / seconds + .008);
    if (shot.strike && !thunderPlayed && elapsed >= shot.start + shot.strike + .22) {
      thunderPlayed = true;
      burst(at, 1.45, 95, .39);
    }
    if (beat === nextBeat || shot.act === 7) return;
    beat = nextBeat;
    // The three-second landmark cuts each start a six-beat phrase.
    const bar = shot.act === 4 ? (beat - Math.round(shot.start / seconds)) % 6 : beat % 8;
    if (shot.act !== 1 || beat === 0) {
      tone(at, { hz: bar % 4 === 0 ? 170 : 315, endHz: bar % 4 === 0 ? 51 : 140, length: .27, volume: bar % 4 === 0 ? .24 : .11 });
      if (shot.act >= 3) burst(at + (bar % 2 ? .14 : .22), .095, 2100, .11);
    }
    if (shot.act === 1 && bar === 3) {
      for (const ratio of [1, 2.02, 2.95]) tone(at, { hz: 510 * ratio, length: 1.45 / Math.sqrt(ratio), volume: .038 / ratio, attack: .02 });
    }
    if (shot.act >= 2 && bar % 2 === 0) {
      const degree = [0, 3, 7, 10, 12, 7, 3, 2][(beat >> 1) % 8];
      const hz = 293.66 * 2 ** (degree / 12);
      tone(at, { hz: hz * .983, endHz: hz, length: .9, volume: .07, wave: 'triangle', attack: .095, cutoff: 1800, vibrato: 17 });
      if (shot.act >= 5) tone(at, { hz: hz / 4, length: .68, volume: .11, attack: .045, wave: 'triangle', cutoff: 470 });
    }
  }
  return {
    unlock, update,
    pause(value) { if (mix && ctx?.state === 'running') mix.gain.setTargetAtTime(value ? 0 : .66, ctx.currentTime, .08); },
    stop() {
      if (!ctx || offline) return;
      if (mix) mix.gain.setTargetAtTime(0, ctx.currentTime, .06);
      const audio = ctx;
      ctx = null;
      setTimeout(() => audio.close().catch(() => {}), 280);
    },
  };
}
