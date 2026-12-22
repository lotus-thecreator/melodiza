// Guardado local (IndexedDB) y archivos de proyecto (.boceto.json).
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
    t.oncomplete = () => res(out && out.result);
    t.onerror = () => rej(t.error);
  });
}
export const kvGet = (k) => tx('readonly', (s) => s.get(k));
export const kvSet = (k, v) => tx('readwrite', (s) => s.put(v, k));
export const kvDel = (k) => tx('readwrite', (s) => s.delete(k));
export const kvKeys = () => tx('readonly', (s) => s.getAllKeys());

export const COLORS = ['#5ee0b0', '#ffb454', '#7aa2ff', '#ff7a90', '#c792ea', '#f6e05e', '#4dd0e1', '#a3e635'];

let uid = 0;
export const newId = () => 't' + Date.now().toString(36) + (uid++).toString(36);

export function newTrack(type, index) {
  const names = { synth: 'Synth', drums: 'Batería', sampler: 'Sampler', wam: 'Plugin' };
  return {
    id: newId(), type, name: `${names[type]} ${index + 1}`,
    color: COLORS[index % COLORS.length],
    vol: 0.8, pan: 0, mute: false, solo: false,
    notes: [],
    synth: { wave: 'sawtooth', cutoff: 6000, attack: 0.01, release: 0.2 },
    root: 60, sampleName: '', wamUrl: '',
  };
}

export function newProject() {
  return { name: 'Mi boceto', bpm: 120, bars: 4, tracks: [newTrack('drums', 0), newTrack('synth', 1)] };
}

// Guarda proyecto + muestras (Blob) en IndexedDB.
export async function saveLocal(project, sampleFiles) {
  await kvSet('project', project);
  for (const [id, blob] of sampleFiles) await kvSet('sample:' + id, blob);
  const keep = new Set(project.tracks.map((t) => 'sample:' + t.id));
  for (const k of await kvKeys()) if (String(k).startsWith('sample:') && !keep.has(k)) await kvDel(k);
}

export async function loadLocal() {
  const project = await kvGet('project');
  if (!project) return null;
  const samples = new Map();
  for (const t of project.tracks) {
    const b = await kvGet('sample:' + t.id);
    if (b) samples.set(t.id, b);
  }
  return { project, samples };
}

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
  if (data.format !== 'boceto-daw') throw new Error('No es un proyecto de Boceto');
  const samples = new Map();
  for (const [id, url] of Object.entries(data.samples || {})) samples.set(id, await (await fetch(url)).blob());
  return { project: data.project, samples };
}
