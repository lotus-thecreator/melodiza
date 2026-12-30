// Vista de Bucles (estilo Ableton): una cuadrícula pista × fila. Cada casilla es un bucle que se lanza
// y se repite; los cambios entran al inicio del siguiente compás.
import { ST, $, esc, on, emit, getTrack, changed, pushUndo, growProjectTo, toast } from './state.js';
import * as S from './storage.js';
import { SLOTS, slotClip, findFreeStart, clipEnd, audioSteps } from './clips.js';
import { drawThumb } from './thumb.js';

const ICON = { synth: '🎹', drums: '🥁', sampler: '🎧', wam: '🔌' };

export function render() {
  const view = $('sessView');
  if (view.hidden) return;
  const P = ST.project, N = P.tracks.length, grid = $('sessGrid');
  if (!N) { grid.innerHTML = '<p class="muted pad">Agrega una pista en la línea de tiempo para tener bucles.</p>'; grid.style.gridTemplateColumns = '1fr'; return; }
  grid.style.gridTemplateColumns = `64px repeat(${N}, minmax(116px, 1fr))`;
  let h = '<div class="scorner"><button data-stopall class="sbtn" aria-label="Detener todo">■</button></div>';
  for (const t of P.tracks) {
    h += `<div class="shead" data-track="${t.id}" style="--c:${t.color}"><button class="snm" data-sheet="${t.id}"><span>${ICON[t.type]}</span> ${esc(t.name)}</button><button class="sbtn small" data-stop="${t.id}" aria-label="Detener ${esc(t.name)}">■</button></div>`;
  }
  for (let i = 0; i < SLOTS; i++) {
    h += `<div class="scene"><button class="sbtn" data-scene="${i}" aria-label="Lanzar fila ${i + 1}">▶ ${i + 1}</button></div>`;
    for (const t of P.tracks) {
      const c = slotClip(t, i);
      if (c) {
        h += `<div class="slot filled" data-t="${t.id}" data-i="${i}" style="--c:${t.color}">
          <canvas class="sthumb"></canvas>
          <button class="slaunch" data-launch aria-label="Lanzar ${esc(c.name)}"><span class="sico">▶</span><span class="sname">${esc(c.name)}</span></button>
          <button class="sedit" data-edit aria-label="Editar">✎</button></div>`;
      } else {
        h += `<button class="slot empty" data-t="${t.id}" data-i="${i}" aria-label="Crear bucle">+</button>`;
      }
    }
  }
  grid.innerHTML = h;
  grid.querySelectorAll('.slot.filled').forEach((el) => {
    const t = getTrack(el.dataset.t), c = t && slotClip(t, +el.dataset.i);
    if (c) {
      const cv = el.querySelector('canvas');
      drawThumb(cv, t, c, c.audio ? c.len : c.pat, Math.max(60, el.clientWidth), Math.max(40, el.clientHeight), false);
      cv.style.width = '100%'; cv.style.height = '100%';
    }
  });
  refreshStates();
}

export function refreshStates() {
  if ($('sessView').hidden) return;
  document.querySelectorAll('#sessGrid .slot.filled').forEach((el) => {
    const st = ST.engine.slotState(el.dataset.t, +el.dataset.i);
    el.classList.toggle('playing', st === 'playing' || st === 'stopping');
    el.classList.toggle('queued', st === 'queued' || st === 'stopping');
    el.querySelector('.sico').textContent = st === 'playing' || st === 'stopping' ? '■' : '▶';
  });
}

function createSlot(trackId, idx) {
  const t = getTrack(trackId); if (!t) return;
  let c;
  if (t.type === 'sampler') {
    const buf = ST.engine.buffers.get(t.id);
    if (!buf) { toast('Primero carga un audio: toca el nombre de la pista'); emit('openSheet', { trackId, tab: 'sound' }); return; }
    c = S.newAudioClip((t.sampleName || 'Audio').replace(/\.[^.]+$/, ''), 0, audioSteps(buf, ST.project.bpm));
  } else { c = S.newClip(t.type, 0, 'Bucle ' + (idx + 1)); c.len = c.pat; }
  // el bucle es un bloque más de la línea de tiempo: se coloca después de los que ya hay
  const last = t.clips.reduce((m, x) => Math.max(m, clipEnd(x)), 0);
  const start = findFreeStart(t, last, c.len);
  if (start < 0) return toast('No hay espacio libre en la línea de tiempo');
  pushUndo();
  c.start = start; c.slot = idx; t.clips.push(c);
  growProjectTo(clipEnd(c));
  emit('project'); changed();
  if (!c.audio) emit('openEditor', { trackId, kind: 'clip', id: c.id });
}

export function initSession() {
  const grid = $('sessGrid');
  grid.addEventListener('click', (e) => {
    const stopAll = e.target.closest('[data-stopall]');
    if (stopAll) { ST.engine.stop(); emit('transport'); refreshStates(); return; }
    const sheet = e.target.closest('[data-sheet]');
    if (sheet) { ST.selTrack = sheet.dataset.sheet; emit('openSheet', { trackId: sheet.dataset.sheet }); return; }
    const stop = e.target.closest('[data-stop]');
    if (stop) { const t = getTrack(stop.dataset.stop); if (t) ST.engine.stopTrackSlots(ST.project, t); refreshStates(); return; }
    const scene = e.target.closest('[data-scene]');
    if (scene) { ST.engine.launchScene(ST.project, +scene.dataset.scene); emit('transport'); refreshStates(); return; }
    const slot = e.target.closest('.slot');
    if (!slot) return;
    const t = getTrack(slot.dataset.t); if (!t) return;
    const idx = +slot.dataset.i;
    ST.selTrack = t.id;
    if (slot.classList.contains('empty')) return createSlot(t.id, idx);
    if (e.target.closest('[data-edit]')) { const c = slotClip(t, idx); return c.audio ? emit('openSheet', { trackId: t.id }) : emit('openEditor', { trackId: t.id, kind: 'clip', id: c.id }); }
    ST.engine.toggleSlot(ST.project, t, idx);
    emit('transport'); refreshStates();
  });
  on('project', render);
  on('step', () => { if (ST.mode === 'session') refreshStates(); });
}
