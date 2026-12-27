// Vista de Bucles (estilo Ableton): una cuadrícula pista × fila. Cada casilla es un bucle que se lanza
// y se repite; los cambios entran al inicio del siguiente compás.
import { ST, $, esc, on, emit, getTrack, changed, pushUndo } from './state.js';
import * as S from './storage.js';
import { SLOTS } from './clips.js';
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
      const c = t.slots[i];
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
    const t = getTrack(el.dataset.t), c = t && t.slots[+el.dataset.i];
    if (c) {
      const cv = el.querySelector('canvas');
      drawThumb(cv, t, c, c.pat, Math.max(60, el.clientWidth), Math.max(40, el.clientHeight), false);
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
  pushUndo();
  const c = S.newClip(t.type, 0, 'Bucle ' + (idx + 1));
  c.len = c.pat; t.slots[idx] = c;
  emit('project'); changed();
  emit('openEditor', { trackId, kind: 'slot', idx });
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
    if (e.target.closest('[data-edit]')) return emit('openEditor', { trackId: t.id, kind: 'slot', idx });
    ST.engine.toggleSlot(ST.project, t, idx);
    emit('transport'); refreshStates();
  });
  on('project', render);
  on('step', () => { if (ST.mode === 'session') refreshStates(); });
}
