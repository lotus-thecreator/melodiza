// Tocar en vivo y grabar: piano virtual, teclado MIDI, ruedas de pitch y brillo, grabación en un bloque.
import { ST, $, emit, getTrack, pushUndo, changed, toast } from './state.js';
import * as S from './storage.js';
import { isFree, clipEnd, PATS, freeSlot } from './clips.js';

export const P = { pitch: 0, recording: false, sustain: false, springing: false, learn: false, padBase: 40 };
try { const raw = localStorage.getItem('melodiza-padbase'); const v = raw == null ? NaN : +raw; if (v >= 0 && v < 117) P.padBase = v; } catch (e) { /* sin almacenamiento */ }
export function setPadBase(n) { P.padBase = n; P.learn = false; try { localStorage.setItem('melodiza-padbase', String(n)); } catch (e) { /* sin almacenamiento */ } }
const held = new Map();      // nota -> { track, h }
const pending = new Set();   // notas soltadas con el pedal de sustain apretado
let rec = null;              // { track, clip, created, open: Map(nota -> {t, abs, v}) }

const PLAYABLE = ['synth', 'drums', 'wam'];

// Pista a la que va lo que tocas: la del editor si está abierto; si no, la seleccionada.
export function targetTrack() {
  const id = $('editor').open && ST.edTg ? ST.edTg.trackId : ST.selTrack;
  const t = getTrack(id);
  return t && PLAYABLE.includes(t.type) ? t : null;
}

// ---------- notas en vivo ----------
export function noteOn(n, vel = 0.85) {
  const t = targetTrack();
  if (!t) return false;
  if (held.has(n)) release(n);
  pending.delete(n);
  ST.engine.ensure();
  const h = ST.engine.liveOn(t, n, vel, P.pitch * 2);
  held.set(n, { track: t, h });
  emit('perfNote', n, true);
  if (P.recording) recOn(n, vel, t);
  return true;
}

export function noteOff(n) {
  if (P.recording) recOff(n);
  if (P.sustain && held.has(n)) { pending.add(n); return; }
  release(n);
}

function release(n) {
  const e = held.get(n);
  if (!e) return;
  ST.engine.liveOff(e.h);
  held.delete(n); pending.delete(n);
  emit('perfNote', n, false);
}

export function allOff() { for (const n of [...held.keys()]) { if (P.recording) recOff(n); release(n); } }

export function setSustain(on) {
  P.sustain = on;
  if (!on) for (const n of [...pending]) release(n);
}

// ---------- ruedas ----------
// Pitch: -1..1 = ±2 semitonos. Se suelta y regresa sola (la animación vive en keys.js).
export function setPitch(v) {
  P.pitch = Math.max(-1, Math.min(1, v));
  for (const e of held.values()) ST.engine.liveBend(e.h, P.pitch * 2);
  const t = targetTrack(); if (t) ST.engine.trackBend(t, P.pitch * 2);
  emit('wheel');
}

// Brillo: 0..1 = filtro de 200 Hz a 12 kHz (la misma perilla "Brillo" de la pista). Se queda donde lo dejas.
const CUT0 = 200, CUT1 = 12000;
export const cutToBright = (hz) => Math.max(0, Math.min(1, Math.log(hz / CUT0) / Math.log(CUT1 / CUT0)));
export const brightToCut = (v) => CUT0 * Math.pow(CUT1 / CUT0, v);
let saveTimer = 0;

export function getBright() {
  const t = targetTrack();
  if (!t) return 0.5;
  if (t.type === 'synth') return cutToBright(t.synth.cutoff ?? 6000);
  return t.bright ?? 0.5;
}

export function setBright(v) {
  const t = targetTrack(); if (!t) return;
  v = Math.max(0, Math.min(1, v));
  if (t.type === 'synth') {
    t.synth.cutoff = Math.round(brightToCut(v));
    for (const e of held.values()) if (e.track === t && e.h.kind === 'synth') e.h.v.cutoff(t.synth.cutoff);
  } else if (t.type === 'wam') { t.bright = v; ST.engine.trackCC(t, 1, v); }
  clearTimeout(saveTimer); saveTimer = setTimeout(changed, 400);
  emit('wheel');
}

// ---------- grabación ----------
export function toggleRec() {
  if (P.recording) return stopRec();
  const t = targetTrack();
  if (!t) return toast('Elige una pista de teclado o batería para grabar');
  P.recording = true; rec = null; emit('rec');
  emit('recStart');
}

export function stopRec() {
  if (!P.recording) return;
  finalize();
  P.recording = false; emit('rec');
}

function recStep(pos) { return Math.round(pos); }

function begin(t, pos) {
  const E = ST.engine;
  let clip = null, created = false;
  const edited = $('editor').open && ST.edTg && ST.edTg.trackId === t.id ? t.clips.find((c) => c.id === ST.edTg.id) : null;
  if (edited && !edited.audio) clip = edited;
  else clip = t.clips.find((c) => !c.audio && pos >= c.start && pos < clipEnd(c)) || null;
  pushUndo();
  if (!clip) {
    const start = Math.floor(pos / 16) * 16;
    if (!isFree(t, start, 16)) { toast('Ahí ya hay un bloque: muévete a un espacio libre'); return null; }
    clip = S.newClip(t.type, start, 'Grabación');
    clip.pat = 512; clip.len = 16; clip.slot = freeSlot(t);
    t.clips.push(clip); created = true;
  }
  ST.selTrack = t.id; ST.selClip = clip.id;
  rec = { track: t, clip, created, open: new Map(), E };
  emit('project');
  return rec;
}

function recOn(n, vel, t) {
  const E = ST.engine;
  if (!E.playing || ST.mode !== 'arr') return;
  const pos = E.position();
  if (!rec || rec.track !== t) { if (!begin(t, pos)) return; }
  const abs = recStep(pos);
  if (abs < rec.clip.start) return;                          // antes del bloque: no se graba
  rec.open.set(n, { t: (abs - rec.clip.start) % rec.clip.pat, abs, v: vel });
}

function recOff(n) {
  if (!rec) return;
  const o = rec.open.get(n); if (!o) return;
  rec.open.delete(n);
  const E = ST.engine, c = rec.clip;
  const end = E.playing ? recStep(E.position()) : o.abs + 1;
  const d = Math.max(1, Math.min(end - o.abs, c.pat - o.t));
  c.notes = c.notes.filter((x) => !(x.p === n && x.t === o.t));   // si tocas lo mismo en el mismo paso, reemplaza
  c.notes.push({ t: o.t, d, p: n, v: Math.max(0.2, Math.min(1, o.v)) });
  // el bloque crece con lo que tocas (si hay lugar libre)
  const need = Math.ceil((o.abs + d - c.start) / 16) * 16;
  if (need > c.len && isFree(rec.track, c.start, need, c.id)) c.len = need;
  emit('project'); changed();
}

function finalize() {
  if (!rec) return;
  for (const n of [...rec.open.keys()]) recOff(n);
  const c = rec.clip;
  if (rec.created) {
    if (!c.notes.length) rec.track.clips = rec.track.clips.filter((x) => x !== c);
    else c.pat = PATS.find((p) => p >= c.len) || 512;
  }
  rec = null;
  emit('project'); changed();
}

export function setMetro(on) { ST.engine.metro = on; emit('rec'); }
