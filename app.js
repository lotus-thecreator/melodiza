import { Engine, DRUMS, STEPS_PER_BAR } from './audio.js';
import { renderWav, projectToMidi, download } from './export.js';
import * as S from './storage.js';

const $ = (id) => document.getElementById(id);
const engine = new Engine();
let project = { name: '', bpm: 120, bars: 4, tracks: [] };
let currentId = null;              // id del proyecto abierto
let sampleFiles = new Map();       // trackId -> Blob
let selId = null;
let resumeStep = 0;
let pickMode = null;

// ---------- utilidades ----------
const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
const isBlack = (m) => [1, 3, 6, 8, 10].includes(m % 12);
const cssPx = (v) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(v));
const sel = () => project.tracks.find((t) => t.id === selId) || null;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

let toastTimer;
function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.remove('show'), 2800);
}

// Autoguardado del proyecto abierto (con espera de 0.8 s) y guardado inmediato al salir.
let saveTimer, dirty = false;
function changed() {
  if (!currentId) return;
  dirty = true;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 800);
}
async function flush() {
  clearTimeout(saveTimer);
  if (!currentId || !dirty) return;
  dirty = false;
  try { await S.saveProject(currentId, project, sampleFiles); }
  catch (e) { dirty = true; console.warn(e); toast('No se pudo guardar el proyecto'); }
}

// ---------- pistas ----------
function renderTracks() {
  const box = $('tracks');
  const kinds = { synth: 'MIDI', drums: 'Batería', sampler: 'Audio', wam: 'Plugin WAM' };
  box.innerHTML = project.tracks.map((t) => `
    <div class="track ${t.id === selId ? 'sel' : ''}" data-id="${t.id}">
      <div class="top"><span class="dot" style="background:${t.color}"></span>
        <span class="name">${esc(t.name)}</span><span class="kind">${kinds[t.type]}</span></div>
      <div class="ms">
        <button class="mute ${t.mute ? 'on' : ''}" data-act="mute">M</button>
        <button class="solo ${t.solo ? 'on' : ''}" data-act="solo">S</button>
      </div>
      <div class="sliders">
        <input type="range" data-act="vol" min="0" max="1" step="0.01" value="${t.vol}" aria-label="Volumen">
        <input type="range" data-act="pan" min="-1" max="1" step="0.01" value="${t.pan}" aria-label="Paneo">
      </div>
    </div>`).join('') + '<button class="addtrack" id="addTrackBtn" aria-label="Agregar pista">+</button>';
  $('addTrackBtn').onclick = () => $('addMenu').showModal();
}

$('tracks').addEventListener('click', (e) => {
  const card = e.target.closest('.track'); if (!card) return;
  const t = project.tracks.find((x) => x.id === card.dataset.id);
  const act = e.target.dataset.act;
  if (act === 'mute' || act === 'solo') {
    t[act] = !t[act]; engine.applyMix(project.tracks); changed();
    e.target.classList.toggle('on', t[act]); return;
  }
  if (act) return;
  selId = t.id; renderTracks(); renderRoll();
});
$('tracks').addEventListener('input', (e) => {
  const act = e.target.dataset.act; if (act !== 'vol' && act !== 'pan') return;
  const t = project.tracks.find((x) => x.id === e.target.closest('.track').dataset.id);
  t[act] = parseFloat(e.target.value); engine.applyMix(project.tracks); changed();
});

document.querySelectorAll('[data-add]').forEach((b) => b.onclick = () => {
  const t = S.newTrack(b.dataset.add, project.tracks.length);
  project.tracks.push(t); selId = t.id;
  $('addMenu').close(); renderTracks(); renderRoll(); changed();
  $('tracks').scrollLeft = 99999;
  if (t.type !== 'drums') openInstrument();
});

// ---------- piano roll ----------
function rowsFor(t) {
  if (!t) return [];
  if (t.type === 'drums') return [...DRUMS].reverse().map((d) => ({ note: d.note, label: d.name, drum: true }));
  const rows = [];
  for (let m = 84; m >= 36; m--) rows.push({ note: m, label: noteName(m), black: isBlack(m) });
  return rows;
}

function renderRoll() {
  const t = sel();
  const rows = rowsFor(t);
  const cell = cssPx('--cell'), rowH = cssPx('--row');
  const steps = project.bars * STEPS_PER_BAR;
  $('rollTitle').textContent = t ? t.name : 'Agrega una pista con +';
  $('keys').innerHTML = rows.map((r) =>
    `<div class="key ${r.drum ? 'drum' : r.black ? 'black' : ''} ${r.note % 12 === 0 && !r.drum ? 'c' : ''}" data-note="${r.note}">${r.drum || r.note % 12 === 0 ? r.label : ''}</div>`).join('');
  $('keys').onclick = (e) => { const k = e.target.closest('.key'); if (k && t) engine.preview(t, +k.dataset.note); };
  const cv = $('canvas'), dpr = window.devicePixelRatio || 1;
  const w = cell * steps, h = rowH * rows.length;
  cv.width = w * dpr; cv.height = h * dpr; cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.fillStyle = '#0d1014'; g.fillRect(0, 0, w, h);
  rows.forEach((r, i) => {
    g.fillStyle = r.black ? '#0a0c0f' : '#12161b'; g.fillRect(0, i * rowH, w, rowH);
    g.fillStyle = '#ffffff0d'; g.fillRect(0, (i + 1) * rowH - 1, w, 1);
  });
  for (let s = 0; s <= steps; s++) {
    g.fillStyle = s % STEPS_PER_BAR === 0 ? '#5a6878' : s % 4 === 0 ? '#2e3a47' : '#1c232b';
    g.fillRect(s * cell, 0, s % STEPS_PER_BAR === 0 ? 2 : 1, h);
  }
  if (t) {
    g.fillStyle = t.color;
    for (const n of t.notes) {
      const ri = rows.findIndex((r) => r.note === n.p);
      if (ri < 0 || n.t >= steps) continue;
      const x = n.t * cell + 1, y = ri * rowH + 1, nw = Math.min(n.d, steps - n.t) * cell - 2, nh = rowH - 2;
      g.beginPath(); g.roundRect(x, y, nw, nh, 4); g.fill();
    }
  }
  $('playhead').style.height = h + 'px';
}

$('canvas').addEventListener('click', (e) => {
  const t = sel(); if (!t) return;
  const rect = $('canvas').getBoundingClientRect();
  const cell = cssPx('--cell'), rowH = cssPx('--row');
  const step = Math.floor((e.clientX - rect.left) / cell);
  const row = rowsFor(t)[Math.floor((e.clientY - rect.top) / rowH)];
  const total = project.bars * STEPS_PER_BAR;
  if (!row || step < 0 || step >= total) return;
  const hit = t.notes.findIndex((n) => n.p === row.note && step >= n.t && step < n.t + n.d);
  if (hit >= 0) t.notes.splice(hit, 1);
  else {
    const len = Math.min(+$('noteLen').value, total - step);
    t.notes.push({ t: step, d: t.type === 'drums' ? 1 : len, p: row.note, v: 0.8 });
    engine.preview(t, row.note);
  }
  renderRoll(); changed();
});

engine.onStep = (s) => {
  const ph = $('playhead');
  if (s < 0) { ph.style.display = 'none'; return; }
  const x = s * cssPx('--cell');
  ph.style.display = 'block'; ph.style.left = x + 'px';
  const r = $('roll'), keyw = cssPx('--keyw');
  if (x < r.scrollLeft || x > r.scrollLeft + r.clientWidth - 40) r.scrollLeft = Math.max(0, x - keyw - 10);
};

// ---------- transporte ----------
async function prepareWam() {
  for (const t of project.tracks) {
    if (t.type === 'wam' && t.wamUrl && !engine.trackNodes(t).wam) {
      try { await engine.loadWam(t, t.wamUrl); } catch (err) { toast(`No se pudo cargar el plugin de "${t.name}"`); console.warn(err); }
    }
  }
}
$('play').onclick = async () => {
  if (engine.playing) { resumeStep = engine.step; engine.stop(); $('play').textContent = '▶'; return; }
  engine.ensure();
  await prepareWam();
  engine.start(project, resumeStep);
  $('play').textContent = '⏸';
};
$('stop').onclick = () => { engine.stop(); resumeStep = 0; $('play').textContent = '▶'; };
$('bpm').onchange = (e) => { project.bpm = Math.max(40, Math.min(240, +e.target.value || 120)); e.target.value = project.bpm; changed(); };
$('bars').onchange = (e) => { project.bars = Math.max(1, Math.min(64, +e.target.value || 4)); e.target.value = project.bars; renderRoll(); changed(); };
document.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) { e.preventDefault(); $('play').click(); }
});

// ---------- instrumento ----------
const range = (id, label, min, max, step, val) =>
  `<label class="field col">${label}<input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}"></label>`;

function openInstrument() {
  const t = sel(); if (!t) return;
  $('instTitle').textContent = 'Instrumento';
  $('trkName').value = t.name;
  const b = $('instBody');
  if (t.type === 'synth') {
    b.innerHTML = `<label class="field col">Onda <select id="iWave">${['sawtooth', 'square', 'triangle', 'sine'].map((w) =>
      `<option ${t.synth.wave === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>` +
      range('iCut', 'Brillo (filtro)', 200, 12000, 10, t.synth.cutoff) +
      range('iAtk', 'Ataque (s)', 0.001, 1, 0.001, t.synth.attack) +
      range('iRel', 'Release (s)', 0.02, 2, 0.01, t.synth.release);
    $('iWave').onchange = (e) => { t.synth.wave = e.target.value; changed(); };
    $('iCut').oninput = (e) => { t.synth.cutoff = +e.target.value; changed(); };
    $('iAtk').oninput = (e) => { t.synth.attack = +e.target.value; changed(); };
    $('iRel').oninput = (e) => { t.synth.release = +e.target.value; changed(); };
  } else if (t.type === 'drums') {
    b.innerHTML = '<p class="muted">Cada fila del piano roll es un sonido de batería sintetizado. Toca una fila de la izquierda para escucharla.</p>';
  } else if (t.type === 'sampler') {
    b.innerHTML = `<p class="muted">Carga un audio (WAV, MP3, OGG…). Las notas lo suben o bajan de tono respecto a la nota base.</p>
      <button type="button" class="btn" id="iLoad">Cargar audio</button>
      <p class="muted" id="iSampleName">${t.sampleName ? esc(t.sampleName) : 'Ningún audio cargado'}</p>
      <label class="field col">Nota base del audio
        <select id="iRoot">${Array.from({ length: 49 }, (_, i) => 36 + i).map((m) =>
          `<option value="${m}" ${t.root === m ? 'selected' : ''}>${noteName(m)}</option>`).join('')}</select></label>`;
    $('iLoad').onclick = () => { pickMode = 'sample'; const f = $('filePick'); f.accept = 'audio/*'; f.click(); };
    $('iRoot').onchange = (e) => { t.root = +e.target.value; changed(); };
  } else if (t.type === 'wam') {
    b.innerHTML = `<p class="muted">Pega la URL del <code>index.js</code> de un plugin WAM (instrumento). El servidor del plugin debe permitir CORS.</p>
      <label class="field col">URL del plugin <input type="url" id="iWamUrl" placeholder="https://…/index.js" spellcheck="false" value="${esc(t.wamUrl)}"></label>
      <button type="button" class="btn primary" id="iWamLoad">Cargar plugin</button>
      <p class="muted" id="iWamMsg"></p><div id="iWamGui"></div>`;
    $('iWamLoad').onclick = async () => {
      const url = $('iWamUrl').value.trim(); if (!url) return;
      $('iWamMsg').textContent = 'Cargando…';
      try {
        const inst = await engine.loadWam(t, url);
        t.wamUrl = url; changed();
        $('iWamMsg').textContent = 'Plugin cargado: ' + (inst.descriptor?.name || 'WAM');
        if (inst.createGui) { const gui = await inst.createGui(); $('iWamGui').className = 'wamgui'; $('iWamGui').replaceChildren(gui); }
      } catch (err) { console.warn(err); $('iWamMsg').textContent = 'Error: ' + (err.message || err); }
    };
  }
  $('inst').showModal();
}
$('instBtn').onclick = openInstrument;
$('trkName').oninput = (e) => { const t = sel(); if (t) { t.name = e.target.value || 'Pista'; renderTracks(); $('rollTitle').textContent = t.name; changed(); } };
$('clearNotes').onclick = () => { const t = sel(); if (t && confirm('¿Borrar todas las notas de esta pista?')) { t.notes = []; renderRoll(); changed(); } };
$('delTrack').onclick = () => {
  const t = sel(); if (!t || !confirm(`¿Eliminar "${t.name}"?`)) return;
  engine.removeTrack(t.id); sampleFiles.delete(t.id);
  project.tracks = project.tracks.filter((x) => x.id !== t.id);
  selId = project.tracks[0]?.id || null;
  $('inst').close(); renderTracks(); renderRoll(); changed();
};

// ---------- archivos (samples y proyectos) ----------
$('filePick').onchange = async (e) => {
  const file = e.target.files[0]; e.target.value = ''; if (!file) return;
  const t = sel();
  try {
    if (pickMode === 'sample' && t) {
      await engine.loadSampleFile(t.id, file);
      sampleFiles.set(t.id, file); t.sampleName = file.name; changed();
      const el = $('iSampleName'); if (el) el.textContent = file.name;
      toast('Audio cargado');
    }
  } catch (err) { console.warn(err); toast('No se pudo leer el archivo: ' + (err.message || 'formato no válido')); }
};

async function adopt(p, samples) {
  engine.stop(); $('play').textContent = '▶'; resumeStep = 0;
  for (const t of project.tracks) engine.removeTrack(t.id);
  project = p; sampleFiles = new Map(samples);
  for (const [id, blob] of sampleFiles) { try { await engine.loadSampleFile(id, blob); } catch (e) { console.warn(e); } }
  selId = project.tracks[0]?.id || null;
  $('bpm').value = project.bpm; $('bars').value = project.bars; $('projName').value = project.name;
  renderTracks(); renderRoll();
}

// ---------- menú ----------
$('menuBtn').onclick = () => { $('projName').value = project.name; $('sdkUrl').value = engine.sdkUrl; $('menuMsg').textContent = ''; $('menu').showModal(); };
$('projName').oninput = (e) => { project.name = e.target.value || 'Mi boceto'; changed(); };
$('sdkUrl').onchange = (e) => { engine.sdkUrl = e.target.value.trim(); localStorage.setItem('wamSdkUrl', engine.sdkUrl); engine.wamHostPromise = null; };
$('saveFileBtn').onclick = async () => {
  download(await S.projectToFileBlob(project, sampleFiles), `${project.name.replace(/[^\w\- ]+/g, '')}.boceto.json`);
};
$('wavBtn').onclick = async () => {
  $('menuMsg').textContent = 'Renderizando…';
  try {
    const { blob, skipped } = await renderWav(project, engine.buffers);
    download(blob, `${project.name.replace(/[^\w\- ]+/g, '')}.wav`);
    $('menuMsg').textContent = skipped ? `WAV listo. ${skipped} pista(s) de plugin WAM no se incluyen (se exportan solo en MIDI).` : 'WAV listo.';
  } catch (err) { console.warn(err); $('menuMsg').textContent = 'No se pudo exportar: ' + err.message; }
};
$('midBtn').onclick = () => { download(projectToMidi(project), `${project.name.replace(/[^\w\- ]+/g, '')}.mid`); $('menuMsg').textContent = 'MIDI listo.'; };

window.addEventListener('resize', renderRoll);

// ---------- conexión con la pantalla de inicio ----------
export function initStudio() {
  const goHome = () => { $('menu').open && $('menu').close(); location.hash = '#/'; };
  $('backBtn').onclick = goHome;
  $('homeBtn').onclick = goHome;
  // En el teléfono la pestaña puede cerrarse sin avisar: guardar al ocultarse.
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
}

// Carga el proyecto en el estudio. Devuelve false si no existe.
export async function openStudio(id) {
  await flush();
  const rec = await S.loadProject(id);
  if (!rec) return false;
  currentId = null;            // evita guardados mientras se reemplaza el contenido
  await adopt(rec.project, rec.samples);
  currentId = id; dirty = false;
  $('tracks').scrollLeft = 0; $('roll').scrollTop = 0; $('roll').scrollLeft = 0;
  return true;
}

// Se llama cuando el estudio ya es visible. "fresh" = tipo con el que se creó el proyecto.
export function afterOpen(fresh) {
  const t = sel();
  if (fresh && t && (t.type === 'sampler' || t.type === 'wam')) openInstrument();
  // Teclado y batería: llevar la vista a una zona útil del piano roll
  if (t && t.type !== 'drums') {
    const r = $('roll'), mid = (84 - 72) * cssPx('--row');
    r.scrollTop = mid;
  }
}

export async function closeStudio() {
  engine.stop(); $('play').textContent = '▶'; resumeStep = 0;
  for (const d of ['menu', 'inst', 'addMenu']) { const el = $(d); if (el.open) el.close(); }
  await flush();
  currentId = null;
}
