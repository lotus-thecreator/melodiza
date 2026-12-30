// Pantalla de inicio: "Tus proyectos" + menú de nuevo proyecto.
import * as S from './storage.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const TYPE_LABEL = { synth: 'MIDI', drums: 'Batería', sampler: 'Audio', wam: 'WAM' };
const rtf = new Intl.RelativeTimeFormat('es', { numeric: 'auto' });

let projects = [];
let actionId = null;

function ago(ts) {
  const s = (ts - Date.now()) / 1000, a = Math.abs(s);
  if (a < 60) return 'ahora';
  if (a < 3600) return rtf.format(Math.round(s / 60), 'minute');
  if (a < 86400) return rtf.format(Math.round(s / 3600), 'hour');
  if (a < 86400 * 60) return rtf.format(Math.round(s / 86400), 'day');
  return new Date(ts).toLocaleDateString('es');
}

function drawThumb(cv, m) {
  const g = cv.getContext('2d'), W = cv.width, H = cv.height, total = m.bars * 16;
  g.fillStyle = '#0d1014'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#ffffff12';
  for (let b = 1; b < m.bars; b++) g.fillRect(Math.round((b / m.bars) * W), 0, 1, H);
  g.globalAlpha = 0.9;
  for (const tr of m.thumb) {
    if (!tr.n.length) continue;
    let lo = 127, hi = 0;
    for (const n of tr.n) { lo = Math.min(lo, n[1]); hi = Math.max(hi, n[1]); }
    const span = Math.max(hi - lo, 7);
    g.fillStyle = tr.c;
    for (const [t, p, d] of tr.n) {
      const x = (t / total) * W, w = Math.max(4, (d / total) * W - 1);
      const y = H - 12 - ((p - lo) / span) * (H - 24);
      g.fillRect(x, y, w, 5);
    }
  }
  g.globalAlpha = 1;
}

function card(m) {
  const el = document.createElement('div');
  el.className = 'pcard'; el.tabIndex = 0; el.setAttribute('role', 'button'); el.dataset.id = m.id;
  const kinds = [...new Set(m.types)].map((t) => `<span class="chip">${TYPE_LABEL[t] || t}</span>`).join('');
  const n = m.types.length;
  el.innerHTML = `<canvas class="thumb" width="320" height="120"></canvas>
    <div class="pbody">
      <span class="pname">${esc(m.name)}</span>
      <span class="pmeta">${n} ${n === 1 ? 'pista' : 'pistas'} · ${m.bpm} BPM · ${ago(m.updated)}</span>
      <div class="chips">${kinds}</div>
    </div>
    <button class="more" data-more aria-label="Opciones de ${esc(m.name)}">⋯</button>`;
  drawThumb(el.querySelector('canvas'), m);
  return el;
}

export async function render() {
  try { projects = await S.listProjects(); } catch (e) { console.warn(e); projects = []; }
  const grid = $('projGrid');
  grid.replaceChildren();
  const add = document.createElement('button');
  add.className = 'pcard new'; add.dataset.new = '1';
  add.innerHTML = '<span class="plus">+</span><span>Nuevo proyecto</span>';
  grid.append(add, ...projects.map(card));
  $('homeHint').hidden = projects.length > 0;
}

function open(id, kind) { location.hash = `#/p/${id}` + (kind ? `?new=${kind}` : ''); }

function openNewDialog() {
  $('newName').value = '';
  $('newName').placeholder = `Mi proyecto ${projects.length + 1}`;
  $('newDlg').showModal();
}

async function create(kind) {
  const name = $('newName').value.trim() || `Mi proyecto ${projects.length + 1}`;
  const id = S.newPid();
  await S.saveProject(id, S.newProject(kind, name), new Map());
  $('newDlg').close();
  open(id, kind);
}

async function createDemo() {
  const id = S.newPid();
  await S.saveProject(id, S.makeDemo(), new Map());
  open(id);
}

function openActions(id) {
  const m = projects.find((p) => p.id === id); if (!m) return;
  actionId = id;
  $('renameInput').value = m.name;
  $('projDlg').showModal();
}

export function toast(msg) {
  const el = $('toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('show'), 2800);
}

export function initHome() {
  $('newBtn').onclick = openNewDialog;
  $('demoBtn').onclick = createDemo;
  $('importBtn').onclick = () => $('homeFile').click();

  $('projGrid').addEventListener('click', (e) => {
    if (e.target.closest('[data-new]')) return openNewDialog();
    const c = e.target.closest('.pcard'); if (!c || !c.dataset.id) return;
    if (e.target.closest('[data-more]')) return openActions(c.dataset.id);
    open(c.dataset.id);
  });
  $('projGrid').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const c = e.target.closest('.pcard'); if (!c || e.target.closest('[data-more]')) return;
    e.preventDefault(); c.click();
  });

  document.querySelectorAll('#newDlg [data-kind]').forEach((b) => { b.onclick = () => create(b.dataset.kind); });
  $('newName').addEventListener('keydown', (e) => { if (e.key === 'Enter') e.preventDefault(); });

  $('renameBtn').onclick = async () => {
    const name = $('renameInput').value.trim(); if (!name || !actionId) return;
    await S.renameProject(actionId, name);
    $('projDlg').close(); await render(); toast('Nombre guardado');
  };
  $('dupBtn').onclick = async () => {
    if (!actionId) return;
    await S.duplicateProject(actionId);
    $('projDlg').close(); await render(); toast('Proyecto duplicado');
  };
  $('exportBtn').onclick = async () => {
    const rec = await S.loadProject(actionId); if (!rec) return;
    const blob = await S.projectToFileBlob(rec.project, rec.samples);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${rec.project.name.replace(/[^\w\- ]+/g, '') || 'proyecto'}.melodiza.json`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  $('deleteBtn').onclick = async () => {
    const m = projects.find((p) => p.id === actionId); if (!m) return;
    if (!confirm(`¿Eliminar "${m.name}"? No se puede deshacer.`)) return;
    await S.deleteProject(actionId);
    $('projDlg').close(); await render(); toast('Proyecto eliminado');
  };

  $('homeFile').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = ''; if (!file) return;
    try {
      const { project, samples } = await S.projectFromFile(file);
      const id = S.newPid();
      await S.saveProject(id, project, samples);
      await render(); toast('Proyecto importado');
    } catch (err) { console.warn(err); toast('No se pudo importar: ' + (err.message || 'archivo no válido')); }
  };
}
