// Motor: reloj/secuenciador (línea de tiempo o bucles), mezcla por pista y host de plugins WAM.
import { STEPS_PER_BAR, playTrackNote, startLive, playDrum } from './audio.js';
import { Strip } from './fx.js';
import { slotClip, songSteps } from './clips.js';
import { applyStepAuto, synthAt, autoNodes, hasAuto } from './auto.js';

export class Engine {
  constructor() {
    this.ctx = null;
    this.buffers = new Map();   // trackId -> AudioBuffer (audios del sampler)
    this.strips = new Map();    // trackId -> {strip, wam}
    this.project = null;
    this.playing = false;
    this.mode = 'arr';          // 'arr' = línea de tiempo, 'session' = bucles
    this.step = 0;
    this.runId = 0;
    this.session = new Map();   // trackId -> {slot, start}   (bucle sonando)
    this.queue = new Map();     // trackId -> {slot|null, at} (cambio pendiente al siguiente compás)
    this.onStep = null;
    this.live = new Set();      // audios sonando (para detenerlos)
    this.first = false;         // primer paso tras dar play
    this.marks = [];            // (tiempo de audio, paso) de los últimos pasos: para saber en qué paso vamos con precisión
    this.metro = false;         // metrónomo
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

  node(track) {
    this.ensure();
    let n = this.strips.get(track.id);
    if (!n) {
      n = { strip: new Strip(this.ctx, this.master, true), wam: null };
      n.strip.setFx(track.fx);
      this.strips.set(track.id, n);
    }
    return n;
  }

  applyMix(tracks) {
    const anySolo = tracks.some((t) => t.solo);
    for (const t of tracks) {
      const audible = !t.mute && (!anySolo || t.solo);
      this.node(t).strip.setMix(audible ? t.vol : 0, t.pan);
    }
  }

  applyFx(track) { this.node(track).strip.setFx(track.fx); }

  removeTrack(id) {
    const n = this.strips.get(id);
    if (n) n.strip.dispose();
    this.strips.delete(id); this.buffers.delete(id);
  }

  async loadSampleFile(trackId, file) {
    this.ensure();
    const buf = await this.ctx.decodeAudioData(await file.arrayBuffer());
    this.buffers.set(trackId, buf);
    return buf;
  }

  // Posición exacta de reproducción en pasos (con decimales), según el reloj de audio.
  position() {
    if (!this.playing || !this.marks.length) return this.step;
    const now = this.ctx.currentTime, stepDur = 60 / this.project.bpm / 4;
    let m = this.marks[0];
    for (const k of this.marks) { if (k.t <= now) m = k; else break; }
    return m.s + Math.max(0, now - m.t) / stepDur;
  }

  click(t, accent) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0.25, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    o.connect(g); g.connect(this.master); o.start(t); o.stop(t + 0.06);
  }

  // ---------- tocar en vivo (piano virtual, teclado MIDI) ----------
  liveOn(track, midi, vel = 0.85, bend = 0) {
    const n = this.node(track);
    if (this.project) this.applyMix(this.project.tracks);
    if (track.type === 'synth') return { track, midi, kind: 'synth', v: startLive(this.ctx, n.strip.input, midi, vel, track.synth || {}, bend) };
    if (track.type === 'drums') { playDrum(this.ctx, n.strip.input, this.ctx.currentTime + 0.003, midi, vel); return { track, midi, kind: 'drum' }; }
    if (track.type === 'wam' && n.wam) { this.wamBytes(n, [0x90, midi, Math.max(1, Math.round(vel * 127))]); return { track, midi, kind: 'wam' }; }
    return { track, midi, kind: 'none' };
  }

  liveOff(h) {
    if (h.kind === 'synth') h.v.off();
    else if (h.kind === 'wam') this.wamBytes(this.node(h.track), [0x80, h.midi, 0]);
  }

  liveBend(h, semis) {
    if (h.kind === 'synth') h.v.bend(semis);
  }

  // Pitch bend a todo el plugin / brillo (CC1) en plugins WAM
  trackBend(track, semis) {
    const n = this.node(track);
    if (track.type !== 'wam' || !n.wam) return;
    const v = Math.max(0, Math.min(16383, Math.round(8192 + (semis / 2) * 8191)));
    this.wamBytes(n, [0xE0, v & 127, v >> 7]);
  }
  trackCC(track, cc, val) {
    const n = this.node(track);
    if (track.type === 'wam' && n.wam) this.wamBytes(n, [0xB0, cc, Math.round(val * 127)]);
  }
  wamBytes(n, bytes) {
    try { n.wam.audioNode.scheduleEvents({ type: 'wam-midi', time: this.ctx.currentTime, data: { bytes } }); } catch (e) { /* plugin sin MIDI */ }
  }

  // Suena una nota suelta (al tocar las teclas o al poner una nota).
  preview(track, midi) {
    const n = this.node(track);
    if (this.project) this.applyMix(this.project.tracks);
    this.fire(track, n, midi, 0.9, this.ctx.currentTime + 0.005, 0.4);
  }

  fire(track, n, midi, vel, t, dur, step) {
    if (track.type === 'wam') this.wamNote(n, midi, vel, t, dur);
    else {
      const tr = step != null && track.auto && track.type === 'synth' ? { ...track, synth: synthAt(track, step) } : track;   // brillo/ataque/release automatizados
      playTrackNote(this.ctx, n.strip.input, tr, t, dur, midi, vel, this.buffers.get(track.id));
    }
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
    const inst = await mod.default.createInstance(this.wamGroupId, this.ctx);
    const n = this.node(track);
    if (n.wam) { try { n.wam.audioNode.disconnect(); } catch (e) { /* nada */ } }
    inst.audioNode.connect(n.strip.input);
    n.wam = inst;
    return inst;
  }

  wamNote(n, midi, vel, t, dur) {
    if (!n.wam) return;
    const v = Math.max(1, Math.min(127, Math.round(vel * 127)));
    n.wam.audioNode.scheduleEvents({ type: 'wam-midi', time: t, data: { bytes: [0x90, midi, v] } });
    n.wam.audioNode.scheduleEvents({ type: 'wam-midi', time: t + dur, data: { bytes: [0x80, midi, 0] } });
  }

  // ---------- reloj ----------
  start(project, fromStep = 0, mode = 'arr') {
    this.ensure();
    this.halt();
    this.project = project; this.mode = mode;
    this.applyMix(project.tracks);
    this.playing = true; this.runId++;
    this.step = fromStep; this.first = true; this.marks = [];
    this.nextTime = this.ctx.currentTime + 0.06;
    this.timer = setInterval(() => this.tick(), 25);
  }

  halt() {
    clearInterval(this.timer);
    this.playing = false;
    this.session.clear(); this.queue.clear();
    for (const s of this.live) { try { s.stop(); } catch (e) { /* ya terminó */ } }
    this.live.clear();
    this.restoreAuto();
    for (const n of this.strips.values()) {
      if (!n.wam) continue;
      for (let m = 0; m < 128; m++) {
        try { n.wam.audioNode.scheduleEvents({ type: 'wam-midi', time: this.ctx.currentTime, data: { bytes: [0x80, m, 0] } }); } catch (e) { break; }
      }
    }
  }

  stop() { this.halt(); if (this.onStep) this.onStep(-1); }

  tick() {
    const p = this.project, stepDur = 60 / p.bpm / 4, run = this.runId;
    while (this.nextTime < this.ctx.currentTime + 0.12) {
      const s = this.step, when = this.nextTime;
      if (this.mode === 'arr') { this.scheduleAuto(s, when, stepDur); this.scheduleArr(s, when, stepDur); } else this.scheduleSession(s, when, stepDur);
      setTimeout(() => { if (this.playing && this.runId === run && this.onStep) this.onStep(s); },
        Math.max(0, (when - this.ctx.currentTime) * 1000));
      this.marks.push({ t: when, s }); if (this.marks.length > 48) this.marks.shift();
      if (this.metro && s % 4 === 0) this.click(when, s % 16 === 0);
      this.first = false;
      this.nextTime += stepDur;
      this.step++;
      if (this.mode === 'arr' && this.step >= songSteps(p)) this.step = 0;
    }
  }

  // Automatización: las curvas mueven volumen, paneo y efectos paso a paso (con rampas suaves).
  scheduleAuto(step, t, stepDur) {
    const tracks = this.project.tracks, anySolo = tracks.some((x) => x.solo);
    for (const tr of tracks) {
      if (!hasAuto(tr)) continue;
      applyStepAuto(this.node(tr).strip, tr, step, t, stepDur, !tr.mute && (!anySolo || tr.solo));
    }
  }

  // Al parar, los controles vuelven a los valores de sus perillas
  restoreAuto() {
    if (!this.project || !this.ctx) return;
    const now = this.ctx.currentTime;
    for (const tr of this.project.tracks) {
      if (!hasAuto(tr)) continue;
      for (const p of autoNodes(this.node(tr).strip, tr)) { p.cancelScheduledValues(now); p.setValueAtTime(p.value, now); }
      this.applyFx(tr);
    }
    this.applyMix(this.project.tracks);
  }

  scheduleArr(step, t, stepDur) {
    for (const tr of this.project.tracks) {
      let n = null;
      for (const c of tr.clips) {
        if (step < c.start || step >= c.start + c.len) continue;
        if (c.audio) {                       // audio: suena tal cual desde el inicio del bloque (o desde donde diste play)
          if (step === c.start || this.first) this.playAudio(tr, c, t, step - c.start, c.start + c.len - step);
          continue;
        }
        const rel = (step - c.start) % c.pat;
        for (const nt of c.notes) {
          if (nt.t !== rel) continue;
          n = n || this.node(tr);
          this.fire(tr, n, nt.p, nt.v ?? 0.8, t, nt.d * stepDur, step);
        }
      }
    }
  }

  // Audio importado: se reproduce el archivo tal cual (sin notas ni cambio de tono).
  playAudio(tr, c, t, offSteps, durSteps) {
    const buf = this.buffers.get(tr.id);
    if (!buf) return;
    const stepDur = 60 / this.project.bpm / 4;
    const off = (c.off || 0) + offSteps * stepDur;
    const dur = Math.min(durSteps * stepDur, buf.duration - off);
    if (dur <= 0.01) return;
    const s = this.ctx.createBufferSource(); s.buffer = buf;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(1, t); g.gain.setValueAtTime(1, t + Math.max(0, dur - 0.008)); g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(g); g.connect(this.node(tr).strip.input);
    s.start(t, off, dur + 0.01);
    this.live.add(s); s.onended = () => this.live.delete(s);
  }

  scheduleSession(step, t, stepDur) {
    for (const [tid, q] of this.queue) {
      if (step < q.at) continue;
      if (q.slot == null) this.session.delete(tid); else this.session.set(tid, { slot: q.slot, start: q.at });
      this.queue.delete(tid);
    }
    for (const tr of this.project.tracks) {
      const a = this.session.get(tr.id);
      if (!a) continue;
      const clip = slotClip(tr, a.slot);
      if (!clip) { this.session.delete(tr.id); continue; }
      if (clip.audio) { if ((step - a.start) % clip.len === 0) this.playAudio(tr, clip, t, 0, clip.len); continue; }
      const rel = (step - a.start) % clip.pat;
      for (const nt of clip.notes) {
        if (nt.t === rel) this.fire(tr, this.node(tr), nt.p, nt.v ?? 0.8, t, nt.d * stepDur);
      }
    }
  }

  // ---------- bucles (vista de sesión) ----------
  nextBar() { return Math.ceil(this.step / STEPS_PER_BAR) * STEPS_PER_BAR; }

  // Estado de un slot para pintar la interfaz: 'playing' | 'queued' | 'stopping' | 'idle'
  slotState(trackId, idx) {
    const a = this.session.get(trackId), q = this.queue.get(trackId);
    if (q && q.slot === idx) return 'queued';
    if (a && a.slot === idx) return q && q.slot == null ? 'stopping' : 'playing';
    return 'idle';
  }

  ensureSession(project) {
    if (!this.playing || this.mode !== 'session') this.start(project, 0, 'session');
  }

  toggleSlot(project, track, idx) {
    this.ensureSession(project);
    const st = this.slotState(track.id, idx);
    if (st === 'playing') this.queue.set(track.id, { slot: null, at: this.nextBar() });
    else if (st === 'queued') this.queue.delete(track.id);
    else this.queue.set(track.id, { slot: idx, at: this.nextBar() });
  }

  stopTrackSlots(project, track) {
    if (this.playing && this.mode === 'session' && this.session.has(track.id)) this.queue.set(track.id, { slot: null, at: this.nextBar() });
    else this.queue.delete(track.id);
  }

  launchScene(project, idx) {
    this.ensureSession(project);
    for (const tr of project.tracks) {
      if (slotClip(tr, idx)) this.queue.set(tr.id, { slot: idx, at: this.nextBar() });
      else if (this.session.has(tr.id)) this.queue.set(tr.id, { slot: null, at: this.nextBar() });
    }
  }
}
