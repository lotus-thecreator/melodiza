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

export class Engine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();   // trackId -> AudioBuffer (samplers)
    this.nodes = new Map();     // trackId -> {gain, pan, wam}
    this.playing = false;
    this.onStep = null;         // callback(stepPosition)
    this.wamGroupId = null;
    this.wamHostPromise = null;
    this.sdkUrl = localStorage.getItem('wamSdkUrl') ||
      'https://cdn.jsdelivr.net/npm/@webaudiomodules/sdk@0.0.12/src/initializeWamHost.js';
  }

  ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.master = this.ctx.createGain();
      this.limiter = this.ctx.createDynamicsCompressor();
      this.limiter.threshold.value = -3; this.limiter.ratio.value = 12;
      this.limiter.attack.value = 0.003; this.limiter.release.value = 0.1;
      this.master.connect(this.limiter); this.limiter.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  trackNodes(track) {
    this.ensure();
    let n = this.nodes.get(track.id);
    if (!n) {
      const gain = this.ctx.createGain();
      const pan = this.ctx.createStereoPanner();
      gain.connect(pan); pan.connect(this.master);
      n = { gain, pan, wam: null };
      this.nodes.set(track.id, n);
    }
    return n;
  }

  applyMix(tracks) {
    const anySolo = tracks.some((t) => t.solo);
    for (const t of tracks) {
      const n = this.trackNodes(t);
      const audible = !t.mute && (!anySolo || t.solo);
      n.gain.gain.setTargetAtTime(audible ? t.vol : 0, this.ctx.currentTime, 0.01);
      n.pan.pan.setTargetAtTime(t.pan, this.ctx.currentTime, 0.01);
    }
  }

  removeTrack(id) {
    const n = this.nodes.get(id);
    if (n) { try { n.gain.disconnect(); n.pan.disconnect(); } catch (e) {} }
    this.nodes.delete(id); this.buffers.delete(id);
  }

  async loadSampleFile(trackId, file) {
    this.ensure();
    const data = await file.arrayBuffer();
    const buf = await this.ctx.decodeAudioData(data);
    this.buffers.set(trackId, buf);
    return buf;
  }

  // Previsualiza una nota al tocar el piano roll.
  preview(track, midi) {
    const n = this.trackNodes(track);
    this.applyMix([track]);
    this.playNow(track, n, midi, 0.4, 0.9);
  }

  playNow(track, n, midi, dur, vel) {
    const t = this.ctx.currentTime + 0.005;
    if (track.type === 'wam') this.wamNote(n, midi, vel, t, dur);
    else playTrackNote(this.ctx, n.gain, track, t, dur, midi, vel, this.buffers.get(track.id));
  }

  // ---------- WAM (plugins del navegador) ----------
  async ensureWamHost() {
    this.ensure();
    if (!this.wamHostPromise) {
      this.wamHostPromise = (async () => {
        const mod = await import(/* @vite-ignore */ this.sdkUrl);
        const init = mod.default || mod.initializeWamHost;
        const res = await init(this.ctx);
        this.wamGroupId = Array.isArray(res) ? res[0] : res;
      })().catch((e) => { this.wamHostPromise = null; throw e; });
    }
    return this.wamHostPromise;
  }

  async loadWam(track, url) {
    await this.ensureWamHost();
    const mod = await import(/* @vite-ignore */ url);
    const WAM = mod.default;
    const inst = await WAM.createInstance(this.wamGroupId, this.ctx);
    const n = this.trackNodes(track);
    if (n.wam) { try { n.wam.audioNode.disconnect(); } catch (e) {} }
    inst.audioNode.connect(n.gain);
    n.wam = inst;
    return inst;
  }

  wamNote(n, midi, vel, t, dur) {
    if (!n.wam) return;
    const node = n.wam.audioNode;
    const v = Math.max(1, Math.min(127, Math.round(vel * 127)));
    const now = this.ctx.currentTime;
    const on = t, off = t + dur;
    node.scheduleEvents({ type: 'wam-midi', time: on, data: { bytes: [0x90, midi, v] } });
    node.scheduleEvents({ type: 'wam-midi', time: off, data: { bytes: [0x80, midi, 0] } });
    void now;
  }

  // ---------- Secuenciador ----------
  start(project, fromStep = 0) {
    this.ensure();
    this.stop();
    this.project = project;
    this.applyMix(project.tracks);
    this.playing = true;
    this.step = fromStep;
    this.nextTime = this.ctx.currentTime + 0.06;
    this.timer = setInterval(() => this.tick(), 25);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
    // silencia WAM colgados
    for (const n of this.nodes.values()) {
      if (n.wam) for (let m = 0; m < 128; m++) {
        try { n.wam.audioNode.scheduleEvents({ type: 'wam-midi', time: this.ctx.currentTime, data: { bytes: [0x80, m, 0] } }); } catch (e) { break; }
      }
    }
    if (this.onStep) this.onStep(-1);
  }

  tick() {
    const p = this.project;
    const total = p.bars * STEPS_PER_BAR;
    const stepDur = 60 / p.bpm / 4;
    while (this.nextTime < this.ctx.currentTime + 0.12) {
      this.scheduleStep(this.step, this.nextTime, stepDur);
      const shown = this.step, when = this.nextTime;
      setTimeout(() => { if (this.playing && this.onStep) this.onStep(shown); },
        Math.max(0, (when - this.ctx.currentTime) * 1000));
      this.nextTime += stepDur;
      this.step++;
      if (this.step >= total) this.step = 0;
    }
  }

  scheduleStep(step, t, stepDur) {
    for (const tr of this.project.tracks) {
      const n = this.trackNodes(tr);
      for (const nt of tr.notes) {
        if (nt.t !== step) continue;
        const dur = nt.d * stepDur;
        if (tr.type === 'wam') this.wamNote(n, nt.p, nt.v ?? 0.8, t, dur);
        else playTrackNote(this.ctx, n.gain, tr, t, dur, nt.p, nt.v ?? 0.8, this.buffers.get(tr.id));
      }
    }
  }
}
