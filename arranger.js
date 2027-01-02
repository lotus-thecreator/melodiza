// Línea de tiempo (estilo BandLab): un carril por pista con bloques que se mueven, se alargan y se repiten.
import { ST, $, esc, on, emit, getTrack, changed, pushUndo, growProjectTo, seek, toast, fmtTime } from './state.js';
import * as S from './storage.js';
import { isFree, findFreeStart, deepCopy, clipEnd, MAX_BARS, freeSlot, audioSteps } from './clips.js';
import { drawThumb } from './thumb.js';
import { fxActive } from './fx.js';

import { isOpen, toggle as toggleAuto, buildRow } from './autopanel.js';
import { hasAuto } from './auto.js';
const ICON = { synth: '🎹', drums: '🥁', sampler: '🎧', wam: '🔌' };
const SNAPS = [{ steps: 16, label: 'Compás' }, { steps: 4, label: 'Negra' }, { steps: 1, label: 'Paso' }];
const wide = () => window.matchMedia('(min-width: 800px)').matches;
const HW = () => (wide() ? 132 : 104);         // ancho de la columna de nombres
const LANE_H = () => (wide() ? 96 : 80);
let bw = null;                                  // píxeles por compás
let snapIdx = 0;
let lastTap = { t: 0, id: '', x: 0 };
let drag = null;

const sw = () => bw / 16;
const clipById = (track, id) => track.clips.find((c) => c.id === id) || null;
const selectedClip = () => { const t = getTrack(ST.selTrack); return t ? clipById(t, ST.selClip) : null; };

function totalBars() {
  // siempre hay espacio de sobra: 64 compases como mínimo y 16 más allá del último bloque
  let m = 64;
  for (const t of ST.project.tracks) for (const c of t.clips) m = Math.max(m, Math.ceil(clipEnd(c) / 16) + 16);
  return Math.min(MAX_BARS, m);
}

// ---------- dibujo ----------
export function render() {
  if (bw == null) bw = wide() ? 130 : 88;
  const grid = $('arrGrid'), P = ST.project, bars = totalBars();
  grid.style.setProperty('--hw', HW() + 'px');
  grid.style.setProperty('--lh', LANE_H() + 'px');
  grid.style.setProperty('--bw', bw + 'px');
  const bodyW = bars * bw + 52;
  // regla
  let rl = '';
  for (let b = 0; b < bars; b++) rl += `<div class="rtick" style="left:${b * bw}px">${b + 1}</div>`;
  $('ruler').style.width = bodyW + 'px';
  $('ruler').innerHTML = rl;
  // carriles
  const lanes = $('lanes');
  lanes.replaceChildren();
  for (const t of P.tracks) {
    const lane = document.createElement('div');
    lane.className = 'lane' + (t.id === ST.selTrack ? ' sel' : '');
    lane.dataset.track = t.id; lane.style.setProperty('--c', t.color);
    lane.innerHTML = `<div class="lanehead" data-act="sheet">
        <span class="lname"><span class="ico">${ICON[t.type]}</span><span class="nm">${esc(t.name)}</span>${fxActive(t.fx) ? '<i class="fxdot" title="Efectos activos"></i>' : ''}</span>
        <span class="lms"><button data-act="mute" class="${t.mute ? 'on mute' : ''}" aria-label="Silenciar">M</button><button data-act="solo" class="${t.solo ? 'on' : ''}" aria-label="Solo">S</button><button data-act="auto" class="${hasAuto(t) ? 'has' : ''}${isOpen(t.id) ? ' on' : ''}" aria-label="Automatización" title="Automatización">∿</button></span>
      </div>
      <div class="lanebody" style="width:${bodyW}px"></div>`;
    const body = lane.querySelector('.lanebody');
    if (!t.clips.length) body.innerHTML = t.type === 'sampler' ? '<button class="importbtn" data-import>＋ Importar audio</button>' : '<span class="lanehint">Toca dos veces para crear un bloque</span>';
    for (const c of t.clips) body.appendChild(clipEl(t, c));
    lanes.appendChild(lane);
    if (isOpen(t.id)) lanes.appendChild(buildRow(t, bodyW, bw));
  }
  updateBar();
  placeHead(ST.engine.playing && ST.mode === 'arr' ? ST.lastStep : ST.resumeStep);
}

function clipEl(track, c) {
  const el = document.createElement('div');
  el.className = 'clip' + (c.audio ? ' audio' : '') + (c.id === ST.selClip ? ' sel' : '');
  el.dataset.id = c.id; el.dataset.track = track.id;
  el.style.left = c.start * sw() + 'px'; el.style.width = c.len * sw() + 'px';
  el.innerHTML = `<canvas class="cthumb"></canvas><span class="cname">${esc(c.name)}</span><span class="chandle" aria-label="Alargar"></span>`;
  drawThumb(el.querySelector('canvas'), track, c, c.len, c.len * sw(), LANE_H() - 12, true);
  return el;
}

function placeHead(step) {
  $('playhead').style.left = HW() + step * sw() + 'px';
  $('timeDisp').textContent = fmtTime(step);
}

function updateBar() {
  const c = selectedClip(), t = getTrack(ST.selTrack);
  $('arrEdit').hidden = !c || !!c.audio;
  $('arrSplit').hidden = $('arrDup').hidden = $('arrDel').hidden = !c;
  $('arrNew').hidden = $('arrSheet').hidden = !!c || !t;
  $('arrSnap').textContent = '🧲 ' + SNAPS[snapIdx].label;
}

// ---------- selección ----------
function select(trackId, clipId) {
  ST.selTrack = trackId; ST.selClip = clipId || null; emit('trackSel');
  document.querySelectorAll('#lanes .lane').forEach((l) => l.classList.toggle('sel', l.dataset.track === trackId));
  document.querySelectorAll('#lanes .clip').forEach((c) => c.classList.toggle('sel', c.dataset.id === ST.selClip));
  updateBar();
}

// ---------- acciones sobre bloques ----------
export function addClip(track, wantStart, label) {
  let c;
  if (track.type === 'sampler') {                 // pista de audio: el bloque es el audio cargado
    const buf = ST.engine.buffers.get(track.id);
    if (!buf) { emit('pickAudio', { trackId: track.id }); return null; }
    c = S.newAudioClip((track.sampleName || 'Audio').replace(/\.[^.]+$/, ''), 0, audioSteps(buf, ST.project.bpm));
  } else c = S.newClip(track.type, 0, label || `Bloque ${track.clips.length + 1}`);
  const start = findFreeStart(track, wantStart, c.len);
  if (start < 0) { toast('No hay espacio libre en esta pista'); return null; }
  pushUndo();
  c.start = start; c.slot = freeSlot(track);
  track.clips.push(c);
  growProjectTo(clipEnd(c));
  select(track.id, c.id);
  emit('project'); changed();
  return c;
}

export function deleteSelectedClip() {
  const t = getTrack(ST.selTrack), c = selectedClip();
  if (!t || !c) return;
  pushUndo();
  t.clips = t.clips.filter((x) => x.id !== c.id);
  ST.selClip = null;
  emit('project'); changed();
}

export function duplicateSelectedClip() {
  const t = getTrack(ST.selTrack), c = selectedClip();
  if (!t || !c) return;
  const copy = deepCopy(c); copy.id = S.newId(); copy.slot = freeSlot(t);
  const start = findFreeStart(t, c.start + c.len, c.len);
  if (start < 0) { toast('No hay espacio libre para duplicar'); return; }
  pushUndo();
  copy.start = start; t.clips.push(copy);
  growProjectTo(clipEnd(copy));
  select(t.id, copy.id);
  emit('project'); changed();
}

// Divide el bloque seleccionado en dos. Corta en el cursor si está dentro del bloque;
// si no, por la mitad (ajustada a la cuadrícula). El sonido no cambia.
export function splitSelectedClip() {
  const t = getTrack(ST.selTrack), c = selectedClip();
  if (!t || !c) return toast('Toca un bloque para dividirlo');
  const head = ST.engine.playing ? ST.lastStep : ST.resumeStep;
  const end = clipEnd(c);
  let x = head > c.start && head < end ? head : -1;
  if (x < 0) {
    const step = SNAPS[snapIdx].steps;
    x = c.start + Math.round(c.len / 2 / step) * step;
    if (x <= c.start || x >= end) x = c.start + Math.floor(c.len / 2);
  }
  if (x <= c.start || x >= end) return toast('El bloque es muy corto para dividirlo');
  pushUndo();
  const p0 = (x - c.start) % c.pat;
  const right = deepCopy(c); right.id = S.newId(); right.start = x; right.len = end - x;
  right.name = c.name; right.slot = freeSlot(t);
  if (c.audio) right.off = (c.off || 0) + (x - c.start) * (60 / ST.project.bpm / 4);   // el audio continúa donde se cortó
  else if (p0) right.notes = right.notes.map((n) => {
    const t2 = n.t >= p0 ? n.t - p0 : n.t - p0 + c.pat;
    return { ...n, t: t2, d: Math.min(n.d, c.pat - t2) };
  });
  c.len = x - c.start;
  t.clips.push(right);
  select(t.id, right.id);
  emit('project'); changed();
  toast('Bloque dividido en el compás ' + (Math.floor(x / 16) + 1) + (x % 16 ? '.' + (x % 16 + 1) : ''));
}

export function editSelectedClip() {
  const t = getTrack(ST.selTrack), c = selectedClip();
  if (!t || !c) return;
  if (c.audio) emit('openSheet', { trackId: t.id, tab: 'sound' });   // el audio no tiene notas: se abren los ajustes de la pista
  else emit('openEditor', { trackId: t.id, kind: 'clip', id: c.id });
}

// ---------- arrastre de bloques ----------
const snapTo = (v) => Math.round(v / SNAPS[snapIdx].steps) * SNAPS[snapIdx].steps;

function laneIndexAt(y) {
  const lanes = [...document.querySelectorAll('#lanes .lane')];
  for (let i = 0; i < lanes.length; i++) {
    const r = lanes[i].getBoundingClientRect();
    if (y >= r.top && y < r.bottom) return i;
  }
  return y < lanes[0]?.getBoundingClientRect().top ? 0 : lanes.length - 1;
}

function onDown(e) {
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  const el = e.target.closest('.clip');
  if (!el || drag) return;
  const track = getTrack(el.dataset.track), clip = track && clipById(track, el.dataset.id);
  if (!clip) return;
  select(track.id, clip.id);
  const mode = e.target.closest('.chandle') ? 'resize' : 'move';
  const lanes = [...document.querySelectorAll('#lanes .lane')];
  drag = {
    el, track, clip, mode, pid: e.pointerId, x0: e.clientX, y0: e.clientY, moved: false,
    laneIdx: lanes.findIndex((l) => l.dataset.track === track.id),
    start: clip.start, len: clip.len, targetIdx: -1,
  };
  el.setPointerCapture(e.pointerId);
  e.preventDefault();
}

function onMove(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const dx = e.clientX - drag.x0, dy = e.clientY - drag.y0;
  if (!drag.moved && Math.hypot(dx, dy) < 5) return;
  if (!drag.moved) { drag.moved = true; drag.el.classList.add('dragging'); }
  const { clip, track, el } = drag, stepsMoved = dx / sw();
  if (drag.mode === 'move') {
    drag.start = Math.max(0, Math.min(MAX_BARS * 16 - clip.len, snapTo(clip.start + stepsMoved)));
    const idx = laneIndexAt(e.clientY), target = ST.project.tracks[idx];
    drag.targetIdx = target && target.type === track.type && !clip.audio ? idx : drag.laneIdx;
    el.style.left = drag.start * sw() + 'px';
    const ls = document.querySelectorAll('#lanes .lane');
    el.style.transform = `translateY(${ls[drag.targetIdx].getBoundingClientRect().top - ls[drag.laneIdx].getBoundingClientRect().top}px)`;
  } else {
    const next = track.clips.filter((c) => c.id !== clip.id && c.start >= clip.start).reduce((m, c) => Math.min(m, c.start), MAX_BARS * 16);
    const step = SNAPS[snapIdx].steps;
    const abuf = clip.audio && ST.engine.buffers.get(track.id);
    const cap = abuf ? audioSteps(abuf, ST.project.bpm, clip.off || 0) : Infinity;   // un audio no se puede alargar más que su duración
    drag.len = Math.max(step, Math.min(cap, next - clip.start, MAX_BARS * 16 - clip.start, snapTo(clip.len + stepsMoved)));
    el.style.width = drag.len * sw() + 'px';
    drawThumb(el.querySelector('canvas'), track, clip, drag.len, drag.len * sw(), LANE_H() - 12, true);
  }
  // acercarse al borde de la pantalla desplaza la línea de tiempo
  const sc = $('arrScroll'), r = sc.getBoundingClientRect();
  if (e.clientX > r.right - 36) sc.scrollLeft += 14; else if (e.clientX < r.left + HW() + 28) sc.scrollLeft -= 14;
}

function onUp(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  const d = drag; drag = null;
  d.el.classList.remove('dragging');
  if (!d.moved) {
    const now = Date.now();
    if (lastTap.id === d.clip.id && now - lastTap.t < 380) { lastTap.t = 0; editSelectedClip(); }
    else lastTap = { t: now, id: d.clip.id, x: e.clientX };
    return;
  }
  if (d.mode === 'move') {
    const target = ST.project.tracks[d.targetIdx] || d.track;
    if (!isFree(target, d.start, d.clip.len, d.clip.id)) { toast('Ahí ya hay otro bloque'); render(); return; }
    if (d.start === d.clip.start && target.id === d.track.id) { render(); return; }
    pushUndo();
    if (target.id !== d.track.id) { d.track.clips = d.track.clips.filter((c) => c.id !== d.clip.id); target.clips.push(d.clip); ST.selTrack = target.id; }
    d.clip.start = d.start;
    growProjectTo(clipEnd(d.clip));
  } else {
    if (d.len === d.clip.len) { render(); return; }
    pushUndo();
    d.clip.len = d.len;
    growProjectTo(clipEnd(d.clip));
  }
  emit('project'); changed();
}

function onCancel(e) {
  if (!drag || e.pointerId !== drag.pid) return;
  drag = null; render();
}

// ---------- toques en carriles vacíos, encabezados y regla ----------
function onLaneClick(e) {
  const imp = e.target.closest('[data-import]');
  if (imp) { const l = imp.closest('.lane'); if (l) emit('pickAudio', { trackId: l.dataset.track }); return; }
  const act = e.target.closest('[data-act]');
  const lane = e.target.closest('.lane');
  if (!lane) return;
  const track = getTrack(lane.dataset.track);
  if (!track) return;
  if (act && act.closest('.lanehead')) {
    const a = act.dataset.act;
    if (a === 'auto') { e.stopPropagation(); toggleAuto(track.id); render(); return; }
    if (a === 'mute' || a === 'solo') {
      e.stopPropagation(); track[a] = !track[a];
      ST.engine.applyMix(ST.project.tracks); changed(); render(); return;
    }
    select(track.id, null);
    emit('openSheet', { trackId: track.id });
    return;
  }
  if (e.target.closest('.clip')) return;
  const body = lane.querySelector('.lanebody');
  const x = e.clientX - body.getBoundingClientRect().left;
  const now = Date.now();
  if (now - lastTap.t < 380 && lastTap.id === track.id && Math.abs(lastTap.x - e.clientX) < 30) {
    lastTap.t = 0;
    addClip(track, Math.floor(x / bw) * 16);
    return;
  }
  lastTap = { t: now, id: track.id, x: e.clientX };
  select(track.id, null);
}

function onRulerClick(e) {
  const x = e.clientX - $('ruler').getBoundingClientRect().left;
  seek(Math.max(0, Math.round(x / sw())));
}

export function zoom(f) {
  const scroll = $('arrScroll'), ph = ST.engine.playing ? ST.lastStep : ST.resumeStep;
  const anchor = ph * sw();
  bw = Math.max(36, Math.min(320, bw * f));
  render();
  scroll.scrollLeft = Math.max(0, anchor + HW() - scroll.clientWidth / 2);
}

export function initArranger() {
  const grid = $('arrGrid');
  grid.addEventListener('pointerdown', onDown);
  grid.addEventListener('pointermove', onMove);
  grid.addEventListener('pointerup', onUp);
  grid.addEventListener('pointercancel', onCancel);
  $('lanes').addEventListener('click', onLaneClick);
  // arrastrar archivos de audio desde el explorador a la línea de tiempo (PC)
  grid.addEventListener('dragover', (e) => { if ([...(e.dataTransfer?.types || [])].includes('Files')) e.preventDefault(); });
  grid.addEventListener('drop', (e) => {
    const files = [...(e.dataTransfer?.files || [])].filter((f) => f.type.startsWith('audio/') || /\.(wav|mp3|ogg|m4a|aac|flac|opus|webm)$/i.test(f.name));
    if (!files.length) return;
    e.preventDefault();
    const lane = e.target.closest?.('.lane');
    emit('importAudio', { files, trackId: lane ? lane.dataset.track : null });
  });
  $('ruler').addEventListener('click', onRulerClick);
  $('arrZoomIn').onclick = () => zoom(1.3);
  $('arrZoomOut').onclick = () => zoom(1 / 1.3);
  $('arrSnap').onclick = () => { snapIdx = (snapIdx + 1) % SNAPS.length; updateBar(); toast('Ajuste: ' + SNAPS[snapIdx].label); };
  $('arrEdit').onclick = editSelectedClip;
  $('arrSplit').onclick = splitSelectedClip;
  $('arrDup').onclick = duplicateSelectedClip;
  $('arrDel').onclick = deleteSelectedClip;
  $('arrNew').onclick = () => {
    const t = getTrack(ST.selTrack); if (!t) return;
    const last = t.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
    const c = addClip(t, last);
    if (c && !c.audio) emit('openEditor', { trackId: t.id, kind: 'clip', id: c.id });
  };
  $('arrSheet').onclick = () => { if (ST.selTrack) emit('openSheet', { trackId: ST.selTrack }); };
  on('project', render);
  on('step', (s) => {
    if (ST.mode !== 'arr') return;
    placeHead(s >= 0 ? s : ST.resumeStep);
    if (s >= 0) {
      const sc = $('arrScroll'), x = s * sw();
      if (x > sc.scrollLeft + sc.clientWidth - HW() - 30 || x < sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 20);
    }
  });
  window.addEventListener('resize', () => { if (!$('studio').hidden) render(); });
}
