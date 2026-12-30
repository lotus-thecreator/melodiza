// Editor emergente de un bloque: piano roll (MIDI/audio/plugin) o loop de batería.
// Gestos: 1 dedo = dibujar/mover/alargar notas · 2 dedos = desplazar y pellizcar para zoom.
import { ST, $, on, emit, resolve, changed, pushUndo, dropLastUndo, undo, redo, toast, growProjectTo } from './state.js';
import * as S from './storage.js';
import { DRUMS, STEPS_PER_BAR } from './audio.js';
import { PATS, isFree, findFreeStart, deepCopy, clipEnd } from './clips.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
const isBlack = (m) => [1, 3, 6, 8, 10].includes(m % 12);
const cssPx = (v) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v)) || 0;
const KEY_W = () => cssPx('--keyw') || 44;

let tg = null;            // {trackId, kind, id|idx}
let zoom = 1, rows = [], cell = 28, rowH = 22, steps = 16;
const pts = new Map();    // punteros activos
let g = null;             // gesto de 1 dedo
let two = null;           // gesto de 2 dedos
let selectMode = false;   // modo Selección (botón) · con Shift también se selecciona en computadora
let sel = new Set();      // notas seleccionadas (objetos de clip.notes)
let marquee = null;       // rectángulo de selección {x0,y0,x1,y1} en px del lienzo

const target = () => (tg ? resolve(tg) : null);
export const isOpen = () => $('editor').open;

// ---------- abrir / cerrar ----------
export function openEditor(t) {
  tg = t; zoom = 1; selectMode = false; sel = new Set(); marquee = null;
  const r = target(); if (!r) return;
  fillPatSelect(r.clip);
  $('edLenWrap').hidden = $('edSel').hidden = r.track.type === 'drums';
  syncSel();
  if (!$('editor').open) { $('editor').showModal(); if (document.activeElement) document.activeElement.blur(); }
  updateTitle();
  requestAnimationFrame(() => { render(); scrollToUseful(); });
}

function updateTitle() {
  const r = target(); if (!r) return;
  $('edTitle').textContent = `${r.track.name} · ${r.clip.name}`;
}

function scrollToUseful() {
  const r = target(); if (!r || r.track.type === 'drums') return;
  const roll = $('roll');
  const ns = r.clip.notes;
  const mid = ns.length ? ns.reduce((s, n) => s + n.p, 0) / ns.length : 66;
  roll.scrollTop = Math.max(0, (84 - mid) * rowH - roll.clientHeight / 2);
  roll.scrollLeft = 0;
}

function fillPatSelect(clip) {
  const opts = [...new Set([...PATS, clip.pat])].sort((a, b) => a - b);
  $('edPat').innerHTML = opts.map((p) => `<option value="${p}" ${p === clip.pat ? 'selected' : ''}>${p / STEPS_PER_BAR}</option>`).join('');
}

// ---------- filas ----------
function rowsFor(track) {
  if (track.type === 'drums') return [...DRUMS].reverse().map((d) => ({ note: d.note, label: d.name, drum: true }));
  const out = [];
  for (let m = 84; m >= 36; m--) out.push({ note: m, label: noteName(m), black: isBlack(m) });
  return out;
}

// ---------- dibujo ----------
function render() {
  const r = target();
  if (!r) { if ($('editor').open) $('editor').close(); return; }
  const { track, clip } = r;
  rows = rowsFor(track); steps = clip.pat;
  const drums = track.type === 'drums';
  rowH = drums ? 40 : (cssPx('--row') || 22);
  const avail = Math.max(120, $('roll').clientWidth - KEY_W() - 2);
  const base = Math.max(cssPx('--cell') || 28, Math.floor(avail / steps));
  cell = Math.max(10, Math.round(base * zoom));
  const sig = (drums ? 'd' : 'm') + rowH;
  if ($('keys').dataset.sig !== sig) { $('keys').dataset.sig = sig;
  $('keys').innerHTML = rows.map((rw) =>
    `<div class="key ${rw.drum ? 'drum' : rw.black ? 'black' : ''} ${!rw.drum && rw.note % 12 === 0 ? 'c' : ''}" data-note="${rw.note}" style="height:${rowH}px">${rw.drum || rw.note % 12 === 0 ? rw.label : ''}</div>`).join('');
  }
  const cv = $('canvas'), dpr = Math.min(window.devicePixelRatio || 1, 2);
  const w = cell * steps, h = rowH * rows.length;
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const c = cv.getContext('2d'); c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = '#0d1014'; c.fillRect(0, 0, w, h);
  rows.forEach((rw, i) => {
    c.fillStyle = rw.black ? '#0a0c0f' : '#12161b'; c.fillRect(0, i * rowH, w, rowH);
    c.fillStyle = '#ffffff0d'; c.fillRect(0, (i + 1) * rowH - 1, w, 1);
  });
  for (let s = 0; s <= steps; s++) {
    c.fillStyle = s % STEPS_PER_BAR === 0 ? '#5a6878' : s % 4 === 0 ? '#2e3a47' : '#1c232b';
    c.fillRect(s * cell, 0, s % STEPS_PER_BAR === 0 ? 2 : 1, h);
  }
  for (const n of clip.notes) {
    const ri = rows.findIndex((rw) => rw.note === n.p);
    if (ri < 0 || n.t >= steps) continue;
    const x = n.t * cell + 1, y = ri * rowH + 1, nw = Math.min(n.d, steps - n.t) * cell - 2, nh = rowH - 2;
    c.fillStyle = track.color; c.beginPath(); c.roundRect(x, y, nw, nh, 4); c.fill();
    if (!drums) { c.fillStyle = 'rgba(0,0,0,.28)'; c.fillRect(x + nw - 4, y + 3, 2, nh - 6); } // agarradera para alargar
    if (sel.has(n)) { c.strokeStyle = '#fff'; c.lineWidth = 2; c.beginPath(); c.roundRect(x, y, nw, nh, 4); c.stroke(); }
  }
  if (marquee) {
    const mx = Math.min(marquee.x0, marquee.x1), my = Math.min(marquee.y0, marquee.y1);
    const mw = Math.abs(marquee.x1 - marquee.x0), mh = Math.abs(marquee.y1 - marquee.y0);
    c.fillStyle = 'rgba(255,255,255,.12)'; c.fillRect(mx, my, mw, mh);
    c.strokeStyle = '#fff'; c.lineWidth = 1; c.setLineDash([5, 4]); c.strokeRect(mx + .5, my + .5, mw, mh); c.setLineDash([]);
  }
  $('edHead').style.height = h + 'px';
  updateHead(ST.lastStep);
}

function updateHead(s) {
  const r = target(), head = $('edHead');
  if (!r || !ST.engine.playing || s < 0) { head.style.display = 'none'; return; }
  let rel = -1;
  if (tg.kind === 'clip' && ST.mode === 'arr') {
    if (s >= r.clip.start && s < r.clip.start + r.clip.len) rel = (s - r.clip.start) % r.clip.pat;
  } else if (tg.kind === 'slot' && ST.mode === 'session') {
    const a = ST.engine.session.get(r.track.id);
    if (a && a.slot === tg.idx) rel = (s - a.start) % r.clip.pat;
  }
  if (rel < 0) { head.style.display = 'none'; return; }
  head.style.display = 'block'; head.style.left = rel * cell + 'px';
}

// ---------- gestos de 1 dedo / mouse ----------
const local = (e) => { const r = $('canvas').getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
const cellAt = (e) => { const p = local(e); return { col: Math.floor(p.x / cell), ri: Math.floor(p.y / rowH), x: p.x }; };
const findNote = (clip, col, note) => clip.notes.find((n) => n.p === note && col >= n.t && col < n.t + n.d) || null;

function startGesture(e) {
  const r = target(); if (!r) return;
  const { col, ri, x } = cellAt(e);
  g = null;
  if (ri < 0 || ri >= rows.length || col < 0 || col >= steps) return;
  const { track, clip } = r, row = rows[ri], n = findNote(clip, col, row.note);
  const base = { pid: e.pointerId, x0: e.clientX, y0: e.clientY, col0: col, ri0: ri, moved: false, pushed: false };
  if (track.type === 'drums') {
    g = { ...base, kind: 'paint', mode: n ? 'erase' : 'add', seen: new Set(), started: false };
  } else if (selectMode || e.shiftKey) {            // selección múltiple
    if (n) {
      const wasSel = sel.has(n);
      if (!wasSel) sel.add(n);
      const wpx = n.d * cell, edgeW = Math.min(Math.max(14, wpx * 0.35), 30);
      const edge = x >= (n.t + n.d) * cell - edgeW;
      g = { ...base, kind: edge ? 'gresize' : 'gmove', note: n, wasSel, origs: [...sel].map((m) => [m, { t: m.t, d: m.d, p: m.p }]) };
      syncSel(); render();
    } else {
      const p = local(e);
      g = { ...base, kind: 'marquee', p0: p, prev: new Set(sel), keep: e.shiftKey ? new Set(sel) : new Set() };
    }
  } else if (n) {
    if (sel.size) { sel.clear(); syncSel(); }
    const wpx = n.d * cell, edgeW = Math.min(Math.max(14, wpx * 0.35), 30);
    const edge = x >= (n.t + n.d) * cell - edgeW;
    g = { ...base, kind: edge ? 'resize' : 'move', note: n, orig: { t: n.t, d: n.d, p: n.p } };
  } else {
    if (sel.size) { sel.clear(); syncSel(); render(); }
    g = { ...base, kind: 'create', row };
  }
}

function paintCell(col, ri) {
  const r = target(); if (!r || ri < 0 || ri >= rows.length || col < 0 || col >= steps) return;
  const key = col + ':' + ri; if (g.seen.has(key)) return;
  g.seen.add(key);
  const note = rows[ri].note, ex = findNote(r.clip, col, note);
  if (g.mode === 'add' && !ex) { r.clip.notes.push({ t: col, d: 1, p: note, v: 0.8 }); ST.engine.preview(r.track, note); }
  else if (g.mode === 'erase' && ex) r.clip.notes.splice(r.clip.notes.indexOf(ex), 1);
}

function moveGesture(e) {
  const r = target(); if (!r || !g) return;
  const { col, ri } = cellAt(e);
  const dist = Math.hypot(e.clientX - g.x0, e.clientY - g.y0);
  const { clip, track } = r;
  if (g.kind === 'paint') {
    if (!g.started) {
      if (col === g.col0 && ri === g.ri0) return;
      g.started = true; g.moved = true; pushUndo(); g.pushed = true;
      paintCell(g.col0, g.ri0);
    }
    paintCell(col, ri); render(); return;
  }
  if (!g.moved && dist < 6) return;
  if (g.kind === 'marquee') {
    g.moved = true;
    const p = local(e), W = cell * steps, H = rowH * rows.length;
    marquee = { x0: g.p0.x, y0: g.p0.y, x1: Math.max(0, Math.min(W, p.x)), y1: Math.max(0, Math.min(H, p.y)) };
    const lx = Math.min(marquee.x0, marquee.x1), hx = Math.max(marquee.x0, marquee.x1);
    const ly = Math.min(marquee.y0, marquee.y1), hy = Math.max(marquee.y0, marquee.y1);
    sel = new Set(g.keep);
    for (const n of clip.notes) {
      const rI = rows.findIndex((rw) => rw.note === n.p); if (rI < 0) continue;
      if (n.t * cell < hx && (n.t + n.d) * cell > lx && rI * rowH < hy && (rI + 1) * rowH > ly) sel.add(n);
    }
    syncSel(); render(); return;
  }
  if (!g.moved) { g.moved = true; pushUndo(); g.pushed = true; }
  if (g.kind === 'gmove') {
    const idx = (p) => rows.findIndex((x) => x.note === p);
    let dt = col - g.col0, dr = ri - g.ri0;
    const mt = Math.min(...g.origs.map(([, o]) => o.t)), me = Math.max(...g.origs.map(([, o]) => o.t + o.d));
    dt = Math.max(-mt, Math.min(steps - me, dt));
    const mi = Math.min(...g.origs.map(([, o]) => idx(o.p))), ma = Math.max(...g.origs.map(([, o]) => idx(o.p)));
    dr = Math.max(-mi, Math.min(rows.length - 1 - ma, dr));
    for (const [m, o] of g.origs) { m.t = o.t + dt; m.p = rows[idx(o.p) + dr].note; }
    if (g.lastDr !== dr) { g.lastDr = dr; ST.engine.preview(track, g.note.p); }
  } else if (g.kind === 'gresize') {
    let dd = col - g.col0;
    dd = Math.max(1 - Math.min(...g.origs.map(([, o]) => o.d)), Math.min(Math.min(...g.origs.map(([, o]) => steps - o.t - o.d)), dd));
    for (const [m, o] of g.origs) m.d = o.d + dd;
  } else if (g.kind === 'create') {
    if (!g.note) {
      g.note = { t: g.col0, d: 1, p: g.row.note, v: 0.8 };
      clip.notes.push(g.note); ST.engine.preview(track, g.note.p);
    }
    g.note.d = Math.max(1, Math.min(steps - g.note.t, col - g.note.t + 1));
  } else if (g.kind === 'resize') {
    g.note.d = Math.max(1, Math.min(steps - g.note.t, col - g.note.t + 1));
  } else if (g.kind === 'move') {
    const nt = Math.max(0, Math.min(steps - g.note.d, g.orig.t + (col - g.col0)));
    const nri = Math.max(0, Math.min(rows.length - 1, ri));
    const np = rows[Math.max(0, Math.min(rows.length - 1, rows.findIndex((x) => x.note === g.orig.p) + (nri - g.ri0)))].note;
    if (np !== g.note.p) ST.engine.preview(track, np);
    g.note.t = nt; g.note.p = np;
  }
  render();
}

function finishGesture(e, cancelled) {
  const r = target(); const gg = g; g = null;
  if (!r || !gg) return;
  const { clip, track } = r;
  if (cancelled) { revert(gg, clip); return; }
  if (gg.kind === 'marquee') {
    marquee = null;
    if (!gg.moved && !e.shiftKey) sel = new Set();       // tocar vacío: limpiar selección
    syncSel(); render(); return;
  }
  if ((gg.kind === 'gmove' || gg.kind === 'gresize') && !gg.moved) {
    if (gg.wasSel) sel.delete(gg.note);                  // tocar una nota ya elegida: quitarla
    else ST.engine.preview(track, gg.note.p);
    syncSel(); render(); return;
  }
  if (gg.kind === 'paint' && !gg.started) {      // toque simple: poner/quitar un golpe
    pushUndo();
    gg.seen = new Set(); g = gg; paintCell(gg.col0, gg.ri0); g = null;
  } else if (!gg.moved) {
    if (gg.kind === 'create') {
      pushUndo();
      const len = Math.max(1, Math.min(+$('noteLen').value, steps - gg.col0));
      clip.notes.push({ t: gg.col0, d: len, p: gg.row.note, v: 0.8 });
      ST.engine.preview(track, gg.row.note);
    } else {                                      // toque sobre una nota: borrarla (se puede deshacer)
      pushUndo();
      clip.notes.splice(clip.notes.indexOf(gg.note), 1);
    }
  }
  render(); emit('project'); changed();
}

function revert(gg, clip) {
  if (gg.kind === 'marquee') { marquee = null; sel = gg.prev; syncSel(); render(); return; }
  if (gg.origs) for (const [m, o] of gg.origs) Object.assign(m, o);
  else if (gg.kind === 'move' || gg.kind === 'resize') Object.assign(gg.note, gg.orig);
  else if (gg.kind === 'create' && gg.note) clip.notes.splice(clip.notes.indexOf(gg.note), 1);
  if (gg.pushed) dropLastUndo();
  render();
}

// ---------- gestos de 2 dedos ----------
function startTwo() {
  const [a, b] = [...pts.values()];
  const roll = $('roll'), rr = roll.getBoundingClientRect();
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  two = {
    mx0: mx, my0: my, dist0: Math.max(10, Math.hypot(a.x - b.x, a.y - b.y)), zoom0: zoom,
    top0: roll.scrollTop, stepUnder: (roll.scrollLeft + (mx - rr.left) - KEY_W()) / cell,
  };
}

function moveTwo() {
  const [a, b] = [...pts.values()]; if (!a || !b || !two) return;
  const roll = $('roll'), rr = roll.getBoundingClientRect();
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  const nz = Math.max(0.4, Math.min(4, two.zoom0 * (dist / two.dist0)));
  if (Math.abs(nz - zoom) > 0.01) { zoom = nz; render(); }
  roll.scrollLeft = Math.max(0, two.stepUnder * cell - (mx - rr.left - KEY_W()));
  roll.scrollTop = two.top0 - (my - two.my0);
}

function abortGesture() { if (g) { const gg = g; g = null; const r = target(); if (r) revert(gg, r.clip); } }

function zoomBy(f, clientX) {
  const roll = $('roll'), rr = roll.getBoundingClientRect();
  const mx = clientX ?? rr.left + KEY_W() + (rr.width - KEY_W()) / 2;
  const under = (roll.scrollLeft + (mx - rr.left) - KEY_W()) / cell;
  zoom = Math.max(0.4, Math.min(4, zoom * f)); render();
  roll.scrollLeft = Math.max(0, under * cell - (mx - rr.left - KEY_W()));
}

// ---------- selección múltiple ----------
function syncSel() {
  const r = target(), drums = r && r.track.type === 'drums';
  $('edSel').classList.toggle('primary', selectMode);
  $('edSel').setAttribute('aria-pressed', String(selectMode));
  $('edSelBar').hidden = !selectMode || !!drums;
  $('edSelCount').textContent = sel.size === 1 ? '1 nota' : sel.size + ' notas';
  $('edSelDup').disabled = $('edSelDel').disabled = !sel.size;
}

function setSelectMode(on_) {
  selectMode = on_; if (!on_) sel = new Set();
  marquee = null; syncSel(); render();
}

function selectAll() {
  const r = target(); if (!r || r.track.type === 'drums') return;
  selectMode = true; sel = new Set(r.clip.notes); syncSel(); render();
}

function deleteSel() {
  const r = target(); if (!r || !sel.size) return;
  pushUndo();
  r.clip.notes = r.clip.notes.filter((n) => !sel.has(n));
  sel = new Set(); syncSel(); render(); emit('project'); changed();
}

function duplicateSel() {
  const r = target(); if (!r || !sel.size) return;
  const ns = [...sel];
  const mt = Math.min(...ns.map((n) => n.t)), me = Math.max(...ns.map((n) => n.t + n.d));
  const off = me - mt;
  if (me + off > steps) return toast('No cabe: aumenta los compases del bloque');
  pushUndo();
  const copies = ns.map((n) => ({ ...n, t: n.t + off }));
  r.clip.notes.push(...copies);
  sel = new Set(copies); syncSel(); render(); emit('project'); changed();
}

// ---------- menú ⋯ ----------
function openMenu() {
  const r = target(); if (!r) return;
  $('edName').value = r.clip.name;
  $('edToTimeline').hidden = tg.kind !== 'slot';
  $('edDouble').hidden = r.clip.pat * 2 > PATS[PATS.length - 1];
  $('edMenuDlg').showModal();
}

function doubleLoop() {
  const r = target(); if (!r) return;
  pushUndo();
  const add = r.clip.notes.map((n) => ({ ...n, t: n.t + r.clip.pat }));
  r.clip.notes.push(...add); r.clip.pat *= 2;
  extendLen(r);
  $('edMenuDlg').close(); fillPatSelect(r.clip); render(); emit('project'); changed();
}

function extendLen(r) {
  if (tg.kind === 'clip' && r.clip.len < r.clip.pat && isFree(r.track, r.clip.start, r.clip.pat, r.clip.id)) {
    r.clip.len = r.clip.pat; growProjectTo(clipEnd(r.clip));
  }
}

function toTimeline() {
  const r = target(); if (!r) return;
  const copy = deepCopy(r.clip); copy.id = S.newId();
  copy.len = Math.max(32, r.clip.pat * 2);
  const last = r.track.clips.reduce((m, c) => Math.max(m, clipEnd(c)), 0);
  const start = findFreeStart(r.track, last, copy.len);
  if (start < 0) return toast('No hay espacio en la línea de tiempo');
  pushUndo();
  copy.start = start; r.track.clips.push(copy); growProjectTo(clipEnd(copy));
  $('edMenuDlg').close(); emit('project'); changed();
  toast('Copiado a la línea de tiempo (compás ' + (start / 16 + 1) + ')');
}

function deleteClip() {
  const r = target(); if (!r) return;
  if (!confirm(`¿Eliminar "${r.clip.name}"?`)) return;
  pushUndo();
  if (tg.kind === 'slot') r.track.slots[tg.idx] = null;
  else { r.track.clips = r.track.clips.filter((c) => c.id !== r.clip.id); if (ST.selClip === r.clip.id) ST.selClip = null; }
  $('edMenuDlg').close(); $('editor').close(); emit('project'); changed();
}

// ---------- inicio ----------
export function initEditor() {
  const cv = $('canvas');
  cv.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    cv.setPointerCapture(e.pointerId);
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size >= 2) { abortGesture(); if (!two) startTwo(); return; }
    startGesture(e);
  });
  cv.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (two) { if (pts.size >= 2) moveTwo(); return; }
    if (g && e.pointerId === g.pid) moveGesture(e);
  });
  const end = (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId);
    if (two) { if (pts.size < 2) two = null; return; }
    if (g && e.pointerId === g.pid) finishGesture(e, e.type === 'pointercancel');
  };
  cv.addEventListener('pointerup', end);
  cv.addEventListener('pointercancel', end);
  cv.addEventListener('contextmenu', (e) => {       // clic derecho: borrar nota
    e.preventDefault();
    const r = target(); if (!r) return;
    const { col, ri } = cellAt(e); if (ri < 0 || ri >= rows.length) return;
    const n = findNote(r.clip, col, rows[ri].note);
    if (n) { pushUndo(); r.clip.notes.splice(r.clip.notes.indexOf(n), 1); render(); emit('project'); changed(); }
  });
  $('roll').addEventListener('wheel', (e) => { if (e.ctrlKey) { e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX); } }, { passive: false });
  $('keys').addEventListener('click', (e) => {
    const k = e.target.closest('.key'), r = target();
    if (k && r) ST.engine.preview(r.track, +k.dataset.note);
  });

  $('edZoomIn').onclick = () => zoomBy(1.25);
  $('edZoomOut').onclick = () => zoomBy(1 / 1.25);
  $('edClose').onclick = () => $('editor').close();
  $('edUndo').onclick = undo; $('edRedo').onclick = redo;
  $('edHelp').onclick = () => emit('openHelp', 'editor');
  $('edPlay').onclick = () => emit('editorPlay', tg);
  $('edMore').onclick = openMenu;
  $('edSel').onclick = () => setSelectMode(!selectMode);
  $('edSelAll').onclick = selectAll;
  $('edSelDup').onclick = duplicateSel;
  $('edSelDel').onclick = deleteSel;
  document.addEventListener('keydown', (e) => {
    if (!$('editor').open || $('edMenuDlg').open || !tg) return;
    if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (mod && k === 'a') { e.preventDefault(); selectAll(); }
    else if (mod && k === 'd' && sel.size) { e.preventDefault(); duplicateSel(); }
    else if ((k === 'delete' || k === 'backspace') && sel.size) { e.preventDefault(); deleteSel(); }
  });
  $('edDouble').onclick = doubleLoop;
  $('edToTimeline').onclick = toTimeline;
  $('edDelClip').onclick = deleteClip;
  $('edClear').onclick = () => {
    const r = target(); if (!r || !r.clip.notes.length) return;
    pushUndo(); r.clip.notes = []; $('edMenuDlg').close(); render(); emit('project'); changed();
  };
  $('edName').oninput = (e) => {
    const r = target(); if (!r) return;
    r.clip.name = e.target.value.trim() || 'Bloque'; updateTitle(); changed();
  };
  $('edName').onchange = () => emit('project');
  $('edPat').onchange = (e) => {
    const r = target(); if (!r) return;
    const np = +e.target.value;
    pushUndo();
    if (np < r.clip.pat) {
      r.clip.notes = r.clip.notes.filter((n) => n.t < np);
      for (const n of r.clip.notes) n.d = Math.min(n.d, np - n.t);
    }
    r.clip.pat = np; extendLen(r);
    zoom = 1; render(); emit('project'); changed();
  };
  $('editor').addEventListener('close', () => { tg = null; pts.clear(); g = null; two = null; selectMode = false; sel = new Set(); marquee = null; emit('project'); });
  on('project', () => {
    if (!$('editor').open) return;
    const r = target();
    if (r && sel.size) { sel = new Set([...sel].filter((n) => r.clip.notes.includes(n))); syncSel(); }
    render();
  });
  on('step', (s) => { if ($('editor').open) updateHead(s); });
  on('undo', (u, r) => { $('edUndo').disabled = !u; $('edRedo').disabled = !r; });
  window.addEventListener('resize', () => { if ($('editor').open) render(); });
}
