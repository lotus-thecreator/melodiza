// Ventanita de automatización bajo cada pista: curva de puntos para volumen, paneo, efectos y parámetros del sintetizador.
import { ST, pushUndo, changed, toast, getTrack, esc } from './state.js';
import { PARAMS, paramsFor, autoAt } from './auto.js';

const H = 96, PAD = 8;
const open = new Map();                          // pistaId -> parámetro elegido (solo interfaz)
export const isOpen = (id) => open.has(id);
export const toggle = (id) => { if (open.has(id)) open.delete(id); else open.set(id, 'vol'); };
const pts = (t, p) => (t.auto && t.auto[p]) || [];
const yOf = (v) => PAD + (1 - v) * (H - PAD * 2);
const vOf = (y) => Math.max(0, Math.min(1, 1 - (y - PAD) / (H - PAD * 2)));

export function buildRow(track, bodyW, bw) {
  const row = document.createElement('div');
  row.className = 'autorow'; row.dataset.track = track.id; row.style.setProperty('--c', track.color);
  row.innerHTML = `<div class="autohead"><b>∿ Automatización</b><select aria-label="Parámetro"></select>
      <span class="aval"></span><button class="aclear" type="button">Borrar curva</button></div>
    <div class="autobody" style="width:${bodyW}px"><svg width="${bodyW}" height="${H}"></svg></div>`;
  fill(row, track, bw);
  wire(row, track.id, bw);
  return row;
}

function fill(row, track, bw) {
  const sel = row.querySelector('select'), cur = open.get(track.id);
  sel.innerHTML = paramsFor(track).map((id) => `<option value="${id}"${id === cur ? ' selected' : ''}>${pts(track, id).length ? '● ' : ''}${esc(PARAMS[id].label)}</option>`).join('');
  draw(row, track, bw);
}

function draw(row, track, bw) {
  const id = open.get(track.id), d = PARAMS[id], p = pts(track, id), svg = row.querySelector('svg'), sw = bw / 16;
  const W = +svg.getAttribute('width');
  let g = '';
  for (let b = 0; b * bw < W; b++) g += `<line x1="${b * bw}" x2="${b * bw}" y1="0" y2="${H}" class="ag"/>`;
  const base = Math.max(0, Math.min(1, d.toN(d.base(track))));
  if (!p.length) g += `<line x1="0" x2="${W}" y1="${yOf(base)}" y2="${yOf(base)}" class="abase"/><text x="${bw / 2}" y="${H / 2}" class="ahint">Toca aquí para crear un punto</text>`;
  else {
    let l = `0,${yOf(p[0].v)} ` + p.map((q) => `${q.t * sw},${yOf(q.v)}`).join(' ') + ` ${W},${yOf(p[p.length - 1].v)}`;
    g += `<polyline points="${l}" class="aline"/>`;
    g += p.map((q, i) => `<circle cx="${q.t * sw}" cy="${yOf(q.v)}" r="7" data-i="${i}" class="apt"/>`).join('');
  }
  svg.innerHTML = g;
  row.querySelector('.aval').textContent = p.length ? '' : 'Ahora: ' + d.fmt(d.base(track));
  row.querySelector('.aclear').disabled = !p.length;
}

function enableFx(track, d) {
  if (!d.fx) return;
  const f = track.fx[d.fx];
  if (!f.on) { f.on = true; ST.engine.applyFx(track); toast('Activé el efecto para que la curva se escuche'); }
}

function wire(row, trackId, bw) {
  const svg = row.querySelector('svg'), sw = bw / 16, sel = row.querySelector('select');
  const track = () => getTrack(trackId);
  const rd = () => row.querySelector('.aval');
  sel.onchange = () => { open.set(trackId, sel.value); fill(row, track(), bw); };
  row.querySelector('.aclear').onclick = () => {
    const t = track(), id = open.get(trackId);
    pushUndo(); delete t.auto[id]; if (!Object.keys(t.auto).length) delete t.auto;
    fill(row, t, bw); changed();
    document.querySelector(`.lane[data-track="${trackId}"] [data-act="auto"]`)?.classList.toggle('has', !!t.auto);
  };
  const pos = (e) => { const r = svg.getBoundingClientRect(); return { t: Math.max(0, Math.round((e.clientX - r.left) / sw)), v: vOf(e.clientY - r.top) }; };
  const sort = (a) => a.sort((x, y) => x.t - y.t);
  let drag = null, lastTap = { t: 0, i: -1 };

  const addPoint = (t, v) => {
    const tr = track(), id = open.get(trackId), d = PARAMS[id];
    pushUndo(); enableFx(tr, d);
    tr.auto = tr.auto || {}; const a = (tr.auto[id] = tr.auto[id] || []);
    let q = a.find((x) => x.t === t);
    if (q) q.v = v; else { q = { t, v }; a.push(q); sort(a); }
    return q;
  };
  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const id = open.get(trackId), d = PARAMS[id], tr = track();
    const c = e.target.closest('.apt');
    svg.setPointerCapture(e.pointerId);
    if (c) {
      const q = pts(tr, id)[+c.dataset.i], now = Date.now();
      if (lastTap.i === +c.dataset.i && now - lastTap.t < 350) {      // doble toque: borrar
        pushUndo(); const a = tr.auto[id]; a.splice(a.indexOf(q), 1);
        if (!a.length) { delete tr.auto[id]; if (!Object.keys(tr.auto).length) delete tr.auto; }
        lastTap = { t: 0, i: -1 }; fill(row, tr, bw); changed(); return;
      }
      lastTap = { t: now, i: +c.dataset.i };
      pushUndo(); drag = { q, pid: e.pointerId, moved: false };
    } else if (e.pointerType === 'mouse') {
      const p = pos(e); drag = { q: addPoint(p.t, p.v), pid: e.pointerId, moved: true }; fill(row, tr, bw);
    } else drag = { q: null, pid: e.pointerId, x: e.clientX, y: e.clientY };
    e.preventDefault();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.pid || !drag.q) return;
    const tr = track(), id = open.get(trackId), d = PARAMS[id], p = pos(e);
    drag.q.t = p.t; drag.q.v = p.v; drag.moved = true;
    sort(tr.auto[id]); draw(row, tr, bw); rd().textContent = d.fmt(d.toV(p.v)) + ' · compás ' + (1 + p.t / 16).toFixed(2);
  });
  const end = (e) => {
    if (!drag || e.pointerId !== drag.pid) return;
    const d0 = drag; drag = null;
    if (!d0.q && e.type === 'pointerup' && Math.hypot(e.clientX - d0.x, e.clientY - d0.y) < 8) {   // toque en vacío: crear punto
      const p = pos(e); addPoint(p.t, p.v);
    } else if (!d0.q) return;
    const tr = track(); fill(row, tr, bw); changed();
    document.querySelector(`.lane[data-track="${trackId}"] [data-act="auto"]`)?.classList.toggle('has', !!tr.auto);
  };
  svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
  svg.addEventListener('contextmenu', (e) => {
    e.preventDefault(); const c = e.target.closest('.apt'); if (!c) return;
    const tr = track(), id = open.get(trackId), a = tr.auto[id]; pushUndo(); a.splice(+c.dataset.i, 1);
    if (!a.length) { delete tr.auto[id]; if (!Object.keys(tr.auto).length) delete tr.auto; }
    fill(row, tr, bw); changed();
  });
}
