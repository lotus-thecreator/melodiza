// Guardado local (IndexedDB): varios proyectos + archivos de proyecto (.boceto.json).
//   proj:<id>            -> proyecto completo
//   meta:<id>            -> resumen ligero para la lista (nombre, fecha, miniatura)
//   sample:<id>:<track>  -> audios cargados (Blob)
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
    notes: [],
    synth: { wave: 'sawtooth', cutoff: 6000, attack: 0.01, release: 0.2 },
    root: 60, sampleName: '', wamUrl: '',
  };
}

// kind: 'audio' | 'drums' | 'midi' | 'wam' | 'empty'
export function newProject(kind = 'empty', name = 'Mi boceto') {
  const p = { name, bpm: 120, bars: 4, tracks: [] };
  const add = (type) => p.tracks.push(newTrack(type, p.tracks.length));
  if (kind === 'audio') add('sampler');
  else if (kind === 'drums') add('drums');
  else if (kind === 'midi') add('synth');
  else if (kind === 'wam') add('wam');
  return p;
}

export function makeDemo() {
  const p = newProject('empty', 'Demo');
  p.tracks.push(newTrack('drums', 0), newTrack('synth', 1));
  const [dr, sy] = p.tracks;
  for (let b = 0; b < 4; b++) {
    const o = b * 16;
    [0, 8, 10].forEach((s) => dr.notes.push({ t: o + s, d: 1, p: 36, v: 0.9 }));
    [4, 12].forEach((s) => dr.notes.push({ t: o + s, d: 1, p: 38, v: 0.8 }));
    for (let s = 0; s < 16; s += 2) dr.notes.push({ t: o + s, d: 1, p: 42, v: 0.5 });
  }
  const chords = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
  chords.forEach((c, b) => c.forEach((n) => {
    sy.notes.push({ t: b * 16, d: 6, p: n, v: 0.7 });
    sy.notes.push({ t: b * 16 + 8, d: 6, p: n, v: 0.6 });
  }));
  return p;
}

// ---------- proyectos ----------
const persisted = new WeakMap(); // Blob -> Set de claves donde ya está guardado

function makeMeta(id, p) {
  return {
    id, name: p.name, updated: Date.now(), bpm: p.bpm, bars: p.bars,
    types: p.tracks.map((t) => t.type),
    thumb: p.tracks.map((t) => ({ c: t.color, n: t.notes.slice(0, 200).map((n) => [n.t, n.p, n.d]) })),
  };
}

export async function saveProject(id, project, sampleFiles = null) {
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

// Proyecto de la versión anterior (una sola clave 'project') -> primer proyecto de la lista.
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
  return new Blob([JSON.stringify({ format: 'boceto-daw', version: 1, project, samples })], { type: 'application/json' });
}

export async function projectFromFile(file) {
  const data = JSON.parse(await file.text());
  if (data.format !== 'boceto-daw' || !data.project || !Array.isArray(data.project.tracks)) throw new Error('No es un proyecto de Boceto');
  const samples = new Map();
  for (const [id, url] of Object.entries(data.samples || {})) samples.set(id, await (await fetch(url)).blob());
  return { project: data.project, samples };
}
