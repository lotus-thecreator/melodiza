// Motor de audio: sintetizador, batería, sampler, mezcla y secuenciador.
// Todo usa Web Audio API. Las funciones de instrumento aceptan cualquier
// BaseAudioContext, así sirven tanto en tiempo real como para exportar (offline).

export const STEPS_PER_BAR = 16;
export const DRUMS = [
  { name: 'Kick', note: 36 },
  { name: 'Snare', note: 38 },
  { name: 'Clap', note: 39 },
  { name: 'Hat', note: 42 },
  { name: 'Open hat', note: 46 },
  { name: 'Tom', note: 45 },
  { name: 'Rim', note: 37 },
  { name: 'Crash', note: 49 },
];

export const midiToFreq = (m) => 440 * Math.pow(2, (m - 69) / 12);

let noiseCache = new WeakMap();
function noiseBuffer(ctx) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    noiseCache.set(ctx, b);
  }
  return b;
}

function noiseBurst(ctx, out, t, dur, type, freq, gain) {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx);
  const f = ctx.createBiquadFilter();
  f.type = type; f.frequency.value = freq;
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f); f.connect(g); g.connect(out);
  src.start(t, Math.random()); src.stop(t + dur + 0.02);
}

function tone(ctx, out, t, dur, type, f0, f1, gain) {
  const o = ctx.createOscillator();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
  const g = ctx.createGain();
  g.gain.setValueAtTime(gain, t);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  o.connect(g); g.connect(out);
  o.start(t); o.stop(t + dur + 0.02);
}

export function playDrum(ctx, out, t, note, vel = 1) {
  const v = 0.9 * vel;
  switch (note) {
    case 36: tone(ctx, out, t, 0.35, 'sine', 150, 40, v); break;
    case 38: tone(ctx, out, t, 0.12, 'triangle', 220, 120, v * 0.6);
             noiseBurst(ctx, out, t, 0.18, 'highpass', 1800, v * 0.7); break;
    case 39: for (let i = 0; i < 3; i++) noiseBurst(ctx, out, t + i * 0.012, 0.09, 'bandpass', 1500, v * 0.6);
             noiseBurst(ctx, out, t + 0.036, 0.2, 'bandpass', 1500, v * 0.5); break;
    case 42: noiseBurst(ctx, out, t, 0.05, 'highpass', 7000, v * 0.5); break;
    case 46: noiseBurst(ctx, out, t, 0.3, 'highpass', 7000, v * 0.5); break;
    case 45: tone(ctx, out, t, 0.3, 'sine', 160, 70, v); break;
    case 37: tone(ctx, out, t, 0.04, 'square', 800, 600, v * 0.3); break;
    case 49: noiseBurst(ctx, out, t, 1.1, 'highpass', 5000, v * 0.5); break;
    default: tone(ctx, out, t, 0.2, 'sine', midiToFreq(note), midiToFreq(note) * 0.8, v * 0.5);
  }
}

export function playSynth(ctx, out, t, dur, midi, vel, p) {
  const a = p.attack ?? 0.01, r = p.release ?? 0.2;
  const g = ctx.createGain();
  const f = ctx.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = p.cutoff ?? 6000;
  f.Q.value = 0.7;
  const peak = 0.3 * vel;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(peak, t + a);
  g.gain.setValueAtTime(peak, t + Math.max(dur, a));
  g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(dur, a) + r);
  const end = t + Math.max(dur, a) + r + 0.05;
  const freq = midiToFreq(midi);
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator();
    o.type = p.wave || 'sawtooth';
    o.frequency.value = freq;
    o.detune.value = det;
    o.connect(f);
    o.start(t); o.stop(end);
  }
  f.connect(g); g.connect(out);
}

// Nota que se mantiene sonando mientras la tecla está pulsada (piano virtual / teclado MIDI).
// Devuelve controles para soltarla, doblar el tono (pitch) y cambiar el brillo (filtro) en vivo.
export function startLive(ctx, out, midi, vel, p, bend = 0) {
  const t = ctx.currentTime + 0.003, a = p.attack ?? 0.01, r = p.release ?? 0.2;
  const g = ctx.createGain(), f = ctx.createBiquadFilter();
  f.type = 'lowpass'; f.frequency.value = p.cutoff ?? 6000; f.Q.value = 0.7;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.linearRampToValueAtTime(0.3 * vel, t + a);
  const oscs = [];
  for (const det of [-6, 6]) {
    const o = ctx.createOscillator();
    o.type = p.wave || 'sawtooth';
    o.frequency.value = midiToFreq(midi);
    o.detune.value = det + bend * 100;
    o.connect(f); o.start(t);
    oscs.push([o, det]);
  }
  f.connect(g); g.connect(out);
  let done = false;
  return {
    bend(semis) { const n = ctx.currentTime; for (const [o, det] of oscs) o.detune.setTargetAtTime(det + semis * 100, n, 0.012); },
    cutoff(hz) { f.frequency.setTargetAtTime(hz, ctx.currentTime, 0.02); },
    off() {
      if (done) return; done = true;
      const n = ctx.currentTime;
      if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(n); else g.gain.cancelScheduledValues(n);
      g.gain.setTargetAtTime(0, n, Math.max(0.01, r / 4));
      for (const [o] of oscs) o.stop(n + r + 0.1);
    },
  };
}

export function playSample(ctx, out, t, dur, midi, vel, buffer, root = 60, release = 0.1) {
  if (!buffer) return;
  const s = ctx.createBufferSource();
  s.buffer = buffer;
  s.playbackRate.value = Math.pow(2, (midi - root) / 12);
  const g = ctx.createGain();
  g.gain.setValueAtTime(vel, t);
  g.gain.setValueAtTime(vel, t + dur);
  g.gain.linearRampToValueAtTime(0.0001, t + dur + release);
  s.connect(g); g.connect(out);
  s.start(t); s.stop(t + dur + release + 0.02);
}

// Reproduce una nota de una pista (no WAM) en cualquier contexto.
export function playTrackNote(ctx, out, track, t, dur, midi, vel, buffer) {
  if (track.type === 'drums') playDrum(ctx, out, t, midi, vel);
  else if (track.type === 'sampler') playSample(ctx, out, t, dur, midi, vel, buffer, track.root ?? 60);
  else if (track.type === 'synth') playSynth(ctx, out, t, dur, midi, vel, track.synth || {});
}

