// Guardado local (IndexedDB): varios proyectos + archivos de proyecto (.melodiza.json).
//   proj:<id>            -> proyecto completo
//   meta:<id>            -> resumen ligero para la lista (nombre, fecha, miniatura)
//   sample:<id>:<track>  -> audios cargados (Blob)
import { defaultFx, mergeFx } from './fx.js';
import { DRUM_BASE, DRUMS, OLD_KIT } from './audio.js';
import { flatNotes, defaultPat, SLOTS, MAX_BARS, clipEnd, freeSlot, audioSteps, findFreeStart, songSteps } from './clips.js';

const DB = 'boceto-daw', STORE = 'kv';

function open() {
  return new Promise((res, rej) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const db = await open();
  return new Promise((res, rej) => {
    const t = db.transaction(STORE, mode);
    const out = fn(t.objectStore(STORE));
    t.oncomplete = () => { db.close(); res(out && out.result); };
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}
export const kvGet = (k) => tx('readonly', (s) => s.get(k));
export const kvSet = (k, v) => tx('readwrite', (s) => s.put(v, k));
export const kvDel = (k) => tx('readwrite', (s) => s.delete(k));
export const kvKeys = () => tx('readonly', (s) => s.getAllKeys());

export const COLORS = ['#5ee0b0', '#ffb454', '#7aa2ff', '#ff7a90', '#c792ea', '#f6e05e', '#4dd0e1', '#a3e635'];
const rnd = () => Math.random().toString(36).slice(2, 6);
export const newId = () => 't' + Date.now().toString(36) + rnd();
export const newPid = () => 'p' + Date.now().toString(36) + rnd();

export function newTrack(type, index) {
  const names = { synth: 'Teclado', drums: 'Batería', sampler: 'Audio', wam: 'Plugin' };
  return {
    id: newId(), type, name: `${names[type]} ${index + 1}`,
    color: COLORS[index % COLORS.length],
    vol: 0.8, pan: 0, mute: false, solo: false,
    clips: [], kit: type === 'drums' ? 2 : undefined,
    fx: defaultFx(),
    synth: { wave: 'sawtooth', cutoff: 6000, attack: 0.01, release: 0.2 },
    root: 60, sampleName: '', wamUrl: '',
  };
}

// Bloque nuevo. En la línea de tiempo usa start/len; en los bucles solo importa el patrón.
export function newClip(type, start = 0, label = 'Bloque') {
  const pat = defaultPat(type);
  return { id: newId(), name: label, start, pat, len: Math.max(pat, 32), notes: [], slot: null };
}

// Bloque de audio: suena el archivo de la pista tal cual (sin notas).
export function newAudioClip(name, start, len) {
  return { id: newId(), name, start, pat: 16, len, notes: [], audio: true, off: 0, slot: null };
}

// Pone el audio de la pista como un bloque (suena tal cual). Devuelve el bloque o null si no hay espacio.
export function addAudioClip(t, buf, bpm) {
  const len = audioSteps(buf, bpm), start = findFreeStart(t, 0, len);
  if (start < 0) return null;
  const c = newAudioClip((t.sampleName || 'Audio').replace(/\.[^.]+$/, ''), start, len);
  c.slot = freeSlot(t); t.clips.push(c);
  return c;
}

// kind: 'audio' | 'drums' | 'midi' | 'wam' | 'empty'
export function newProject(kind = 'empty', name = 'Mi proyecto') {
  const p = { name, bpm: 120, bars: 4, tracks: [] };
  const add = (type) => {
    const t = newTrack(type, p.tracks.length);
    if (type !== 'sampler') { const c = newClip(type, 0, 'Bloque 1'); c.slot = 0; t.clips.push(c); }
    p.tracks.push(t);
  };
  if (kind === 'audio') add('sampler');
  else if (kind === 'drums') add('drums');
  else if (kind === 'midi') add('synth');
  else if (kind === 'wam') add('wam');
  return p;
}

export function makeDemo() {
  const p = { name: 'Demo', bpm: 120, bars: 4, tracks: [newTrack('drums', 0), newTrack('synth', 1)] };
  const [dr, sy] = p.tracks;
  const beat = (fill) => {
    const notes = [];
    [0, 8, 10].forEach((s) => notes.push({ t: s, d: 1, p: 40, v: 0.9 }));
    [4, 12].forEach((s) => notes.push({ t: s, d: 1, p: 41, v: 0.8 }));
    for (let s = 0; s < 16; s += 2) notes.push({ t: s, d: 1, p: 43, v: 0.5 });
    if (fill) [13, 14, 15].forEach((s) => notes.push({ t: s, d: 1, p: 45, v: 0.7 }));
    return notes;
  };
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  const chordNotes = [];
  chords.forEach((c, b) => c.forEach((n) => {
    chordNotes.push({ t: b * 16, d: 6, p: n, v: 0.7 }, { t: b * 16 + 8, d: 6, p: n, v: 0.6 });
  }));
  const arp = [];
  for (let s = 0; s < 32; s++) arp.push({ t: s, d: 1, p: [57, 60, 64, 69][s % 4] + (s >= 16 ? -5 : 0), v: 0.6 });
  dr.clips.push({ id: newId(), name: 'Ritmo', start: 0, pat: 16, len: 64, notes: beat(false) });
  sy.clips.push({ id: newId(), name: 'Acordes', start: 0, pat: 64, len: 64, notes: chordNotes });
  void arp;
  return ensureShape(p);
}

// Lleva proyectos de versiones anteriores (notas sueltas por pista) al formato de bloques. Es idempotente.
export function ensureShape(p) {
  p.bpm = p.bpm || 120; p.bars = p.bars || 4; p.tracks = p.tracks || [];
  for (const t of p.tracks) {
    t.fx = mergeFx(t.fx);
    if (!Array.isArray(t.clips)) {
      t.clips = [];
      if (t.notes && t.notes.length) {
        const pat = Math.max(16, p.bars * 16);
        t.clips.push({ id: newId(), name: 'Bloque 1', start: 0, pat, len: pat, notes: t.notes });
      }
    }
    delete t.notes;
    if (t.type === 'sampler') t.clips = t.clips.filter((c) => c.audio);   // una pista de audio solo tiene bloques de audio
    for (const c of t.clips) {
      c.pat = c.pat || 16; c.len = c.len || c.pat; c.start = c.start || 0; c.notes = c.notes || [];
    }
    // Versión anterior: los bucles eran una lista aparte. Ahora son los mismos bloques (con una fila asignada).
    const old = Array.isArray(t.slots) ? t.slots : [];
    delete t.slots;
    old.forEach((c, i) => {
      if (!c) return;
      c.pat = c.pat || 16; c.notes = c.notes || []; c.len = c.pat;
      const sig = JSON.stringify([c.pat, c.notes]);
      const twin = t.clips.find((x) => x.slot == null && !x.audio && JSON.stringify([x.pat, x.notes]) === sig);
      if (twin) { twin.slot = i; return; }
      const end = t.clips.reduce((m, x) => Math.max(m, clipEnd(x)), 0);
      c.start = Math.ceil(end / 16) * 16; c.slot = i;
      if (c.start + c.len > MAX_BARS * 16) return;
      t.clips.push(c); p.bars = Math.max(p.bars, Math.ceil((c.start + c.len) / 16));
    });
    // Batería: el kit ahora usa notas seguidas (40-51). Los proyectos anteriores se convierten una sola vez.
    if (t.type === 'drums' && t.kit !== 2) {
      for (const c of t.clips) c.notes = c.notes.map((n) => ({ ...n, p: OLD_KIT[n.p] ?? n.p }));
      t.kit = 2;
    }
    // filas únicas (0-7) y asignación automática a los bloques que aún no tienen
    const seen = new Set();
    for (const c of t.clips) {
      if (c.slot != null && (c.slot < 0 || c.slot >= SLOTS || seen.has(c.slot))) c.slot = null;
      if (c.slot != null) seen.add(c.slot);
    }
    for (const c of [...t.clips].sort((a, b) => a.start - b.start)) {
      if (c.slot === undefined) c.slot = freeSlot(t);
    }
  }
  p.bars = Math.min(MAX_BARS, Math.max(p.bars, Math.ceil(songSteps(p) / 16)));
  return p;
}

// ---------- proyectos ----------
const persisted = new WeakMap(); // Blob -> Set de claves donde ya está guardado

function makeMeta(id, p) {
  return {
    id, name: p.name, updated: Date.now(), bpm: p.bpm, bars: p.bars,
    types: p.tracks.map((t) => t.type),
    thumb: p.tracks.map((t) => ({ c: t.color, n: flatNotes(t).slice(0, 220).map((n) => [n.t, n.p, n.d]) })),
  };
}

export async function saveProject(id, project, sampleFiles = null) {
  ensureShape(project);
  await kvSet('proj:' + id, project);
  await kvSet('meta:' + id, makeMeta(id, project));
  if (!sampleFiles) return;
  const prefix = 'sample:' + id + ':';
  const keep = new Set();
  for (const [tid, blob] of sampleFiles) {
    if (!project.tracks.some((t) => t.id === tid)) continue;
    const key = prefix + tid;
    keep.add(key);
    let set = persisted.get(blob);
    if (!set) persisted.set(blob, (set = new Set()));
    if (!set.has(key)) { await kvSet(key, blob); set.add(key); } // no reescribe audios que no cambiaron
  }
  for (const k of await kvKeys()) if (String(k).startsWith(prefix) && !keep.has(k)) await kvDel(k);
}

export async function loadProject(id) {
  const project = await kvGet('proj:' + id);
  if (!project) return null;
  ensureShape(project);
  const samples = new Map();
  for (const t of project.tracks) {
    const key = 'sample:' + id + ':' + t.id;
    const b = await kvGet(key);
    if (b) { samples.set(t.id, b); persisted.set(b, new Set([key])); }
  }
  return { project, samples };
}

export async function listProjects() {
  await migrateLegacy();
  const keys = (await kvKeys()).filter((k) => String(k).startsWith('meta:'));
  const metas = (await Promise.all(keys.map((k) => kvGet(k)))).filter(Boolean);
  return metas.sort((a, b) => b.updated - a.updated);
}

export async function renameProject(id, name) {
  const p = await kvGet('proj:' + id);
  if (!p) return;
  p.name = name;
  await saveProject(id, p);
}

export async function deleteProject(id) {
  await kvDel('proj:' + id); await kvDel('meta:' + id);
  for (const k of await kvKeys()) if (String(k).startsWith('sample:' + id + ':')) await kvDel(k);
}

export async function duplicateProject(id) {
  const rec = await loadProject(id);
  if (!rec) return null;
  const nid = newPid();
  rec.project.name = rec.project.name + ' (copia)';
  const copies = new Map();
  for (const [tid, blob] of rec.samples) copies.set(tid, blob.slice(0, blob.size, blob.type)); // Blob nuevo -> se guarda bajo la nueva clave
  await saveProject(nid, rec.project, copies);
  return nid;
}

// Proyecto de la primera versión (una sola clave 'project') -> primer proyecto de la lista.
let migrating = null;
function migrateLegacy() {
  if (!migrating) migrating = (async () => {
    const legacy = await kvGet('project');
    if (!legacy || !legacy.tracks) return;
    const id = newPid();
    const samples = new Map();
    for (const t of legacy.tracks) {
      const b = await kvGet('sample:' + t.id);
      if (b) samples.set(t.id, b);
    }
    await saveProject(id, legacy, samples);
    await kvDel('project');
    for (const t of legacy.tracks) await kvDel('sample:' + t.id);
  })().catch((e) => console.warn('migración', e));
  return migrating;
}

// ---------- archivos de proyecto ----------
const blobToDataUrl = (b) => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b);
});

export async function projectToFileBlob(project, sampleFiles) {
  const samples = {};
  for (const [id, blob] of sampleFiles) samples[id] = await blobToDataUrl(blob);
  return new Blob([JSON.stringify({ format: 'melodiza', version: 2, project, samples })], { type: 'application/json' });
}

export async function projectFromFile(file) {
  const data = JSON.parse(await file.text());
  if (!['melodiza', 'boceto-daw'].includes(data.format) || !data.project || !Array.isArray(data.project.tracks)) throw new Error('No es un proyecto de Melodiza');
  ensureShape(data.project);
  const samples = new Map();
  for (const [id, url] of Object.entries(data.samples || {})) samples.set(id, await (await fetch(url)).blob());
  return { project: data.project, samples };
}
