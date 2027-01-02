// Estado compartido del estudio + eventos + autoguardado + deshacer/rehacer.
// Los módulos de vista (línea de tiempo, bucles, editor, hoja de pista) solo se hablan por eventos:
//   'project' (cambió el contenido)  'step' (posición de reproducción)  'undo' (estado de los botones)
//   'openEditor' {trackId, kind, id|idx}   'openSheet' {trackId, tab}   'openHelp' sección
import { Engine } from './engine.js';
import * as S from './storage.js';
import { MAX_BARS } from './clips.js';

export const $ = (id) => document.getElementById(id);
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export const ST = {
  project: { name: '', bpm: 120, bars: 4, tracks: [] },
  currentId: null,
  sampleFiles: new Map(),     // trackId -> Blob
  engine: new Engine(),
  selTrack: null,             // id de la pista seleccionada
  selClip: null,              // id del bloque seleccionado (línea de tiempo)
  mode: 'arr',                // 'arr' | 'session'
  resumeStep: 0,              // desde dónde empieza a sonar la línea de tiempo
  lastStep: 0,
  edTg: null,                 // {trackId, kind, id} del bloque abierto en el editor
};

// ---------- eventos ----------
const L = {};
export const on = (ev, fn) => { (L[ev] = L[ev] || []).push(fn); };
export const emit = (ev, ...a) => { for (const f of L[ev] || []) { try { f(...a); } catch (e) { console.error(e); } } };

ST.engine.onStep = (s) => { if (s >= 0) ST.lastStep = s; emit('step', s); };

// ---------- atajos ----------
export const getTrack = (id) => ST.project.tracks.find((t) => t.id === id) || null;
export const selectedTrack = () => getTrack(ST.selTrack);

// {trackId, kind:'clip', id} -> {track, clip}
export function resolve(tg) {
  const track = tg && getTrack(tg.trackId);
  if (!track) return null;
  const clip = track.clips.find((c) => c.id === tg.id);
  return clip ? { track, clip } : null;
}

let toastTimer;
export function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// ---------- autoguardado ----------
let saveTimer, dirty = false;
export function changed() {
  if (!ST.currentId) return;
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 800);
}
export async function flush() {
  clearTimeout(saveTimer);
  if (!ST.currentId || !dirty) return;
  dirty = false;
  try { await S.saveProject(ST.currentId, ST.project, ST.sampleFiles); }
  catch (e) { dirty = true; console.warn(e); toast('No se pudo guardar el proyecto'); }
}
export function markClean() { dirty = false; clearTimeout(saveTimer); }

// ---------- deshacer / rehacer (bloques y notas) ----------
const undos = [], redos = [];
const snap = () => JSON.stringify({
  bars: ST.project.bars,
  t: ST.project.tracks.map((t) => ({ id: t.id, clips: t.clips, auto: t.auto || null })),
});
function restore(s) {
  const o = JSON.parse(s);
  ST.project.bars = o.bars;
  for (const x of o.t) { const t = getTrack(x.id); if (t) { t.clips = x.clips; if (x.auto) t.auto = x.auto; else delete t.auto; } }
  emit('project'); changed();
}
const notifyUndo = () => emit('undo', undos.length, redos.length);

export function pushUndo() {
  undos.push(snap()); if (undos.length > 60) undos.shift();
  redos.length = 0; notifyUndo();
}
export function undo() { if (!undos.length) return; redos.push(snap()); restore(undos.pop()); notifyUndo(); }
export function redo() { if (!redos.length) return; undos.push(snap()); restore(redos.pop()); notifyUndo(); }
export function clearUndo() { undos.length = 0; redos.length = 0; notifyUndo(); }

// Si el contenido pasa del largo del proyecto, el proyecto crece (hasta MAX_BARS compases).
export function growProjectTo(steps) {
  const bars = Math.min(MAX_BARS, Math.ceil(steps / 16));
  if (bars > ST.project.bars) { ST.project.bars = bars; return true; }
  return false;
}

export function fmtTime(step) {
  const sec = Math.max(0, step) * (60 / ST.project.bpm / 4);
  const m = Math.floor(sec / 60), s = sec - m * 60;
  return String(m).padStart(2, '0') + ':' + s.toFixed(1).padStart(4, '0');
}

// Mueve el cursor de la línea de tiempo (y reinicia desde ahí si está sonando).
export function seek(step) {
  ST.resumeStep = step; ST.lastStep = step;
  if (ST.engine.playing && ST.mode === 'arr') ST.engine.start(ST.project, step, 'arr');
  emit('step', ST.engine.playing ? step : -1);
}

// Si un gesto se cancela después de haber guardado el estado previo, ese paso se descarta.
export function dropLastUndo() { undos.pop(); notifyUndo(); }
