// audio.js — tiny WebAudio synth: engine hum that follows speed, skid
// noise, countdown beeps and a finish fanfare. No audio files, no
// network. Silent until the first user gesture (browser policy).

export function makeAudio() {
  const audio = {
    ctx: null,
    engineOsc: null,
    engineGain: null,
    skidGain: null,
    muted: false,
    started: false,
  };

  audio.ensure = function () {
    if (audio.ctx || typeof window === 'undefined') return;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audio.ctx = new AC();
      // Engine: sawtooth through a low-pass, pitch follows speed.
      audio.engineOsc = audio.ctx.createOscillator();
      audio.engineOsc.type = 'sawtooth';
      audio.engineOsc.frequency.value = 60;
      const filter = audio.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 700;
      audio.engineGain = audio.ctx.createGain();
      audio.engineGain.gain.value = 0;
      audio.engineOsc.connect(filter);
      filter.connect(audio.engineGain);
      audio.engineGain.connect(audio.ctx.destination);
      audio.engineOsc.start();
      // Skid: looped noise buffer, gain follows sliding.
      const len = audio.ctx.sampleRate * 1;
      const buf = audio.ctx.createBuffer(1, len, audio.ctx.sampleRate);
      const data = buf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
      const noise = audio.ctx.createBufferSource();
      noise.buffer = buf;
      noise.loop = true;
      const noiseFilter = audio.ctx.createBiquadFilter();
      noiseFilter.type = 'bandpass';
      noiseFilter.frequency.value = 900;
      audio.skidGain = audio.ctx.createGain();
      audio.skidGain.gain.value = 0;
      noise.connect(noiseFilter);
      noiseFilter.connect(audio.skidGain);
      audio.skidGain.connect(audio.ctx.destination);
      noise.start();
      audio.started = true;
    } catch (e) {
      audio.ctx = null;
    }
  };

  audio.resume = function () {
    audio.ensure();
    if (audio.ctx && audio.ctx.state === 'suspended') audio.ctx.resume();
  };

  // Called every frame while racing: engine pitch + skid level.
  audio.update = function (speed01, skidding) {
    if (!audio.ctx || audio.muted) return;
    const t = audio.ctx.currentTime;
    audio.engineOsc.frequency.setTargetAtTime(55 + speed01 * 165, t, 0.08);
    audio.engineGain.gain.setTargetAtTime(0.05 + speed01 * 0.06, t, 0.1);
    audio.skidGain.gain.setTargetAtTime(skidding ? 0.12 : 0, t, 0.05);
  };

  audio.beep = function (freq) {
    if (!audio.ctx || audio.muted) return;
    const t = audio.ctx.currentTime;
    const osc = audio.ctx.createOscillator();
    const gain = audio.ctx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.12, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
    osc.connect(gain);
    gain.connect(audio.ctx.destination);
    osc.start(t);
    osc.stop(t + 0.25);
  };

  audio.fanfare = function () {
    if (!audio.ctx || audio.muted) return;
    const notes = [523, 659, 784, 1047];
    notes.forEach((freq, i) => {
      setTimeout(() => audio.beep(freq), i * 140);
    });
  };

  audio.toggleMute = function () {
    audio.muted = !audio.muted;
    if (audio.ctx) {
      const t = audio.ctx.currentTime;
      if (audio.engineGain) audio.engineGain.gain.setTargetAtTime(audio.muted ? 0 : 0.08, t, 0.05);
      if (audio.skidGain) audio.skidGain.gain.setTargetAtTime(0, t, 0.05);
    }
    return audio.muted;
  };

  return audio;
}
