// Estudio: une la línea de tiempo, los bucles, el editor emergente, la hoja de pista y la ayuda.
import { initKeys } from './keys.js';
import { stopRec, allOff } from './perf.js';
import { ST, $, on, emit, getTrack, selectedTrack, changed, flush, markClean, undo, redo, clearUndo, toast, seek } from './state.js';
import * as S from './storage.js';
import { renderWav, projectToMidi, download } from './export.js';
import { initArranger, render as renderArr, deleteSelectedClip, duplicateSelectedClip, splitSelectedClip } from './arranger.js';
import { initSession, render as renderSession, refreshStates } from './session.js';
import { initEditor, openEditor } from './editor.js';
import { initSheet } from './tracksheet.js';
import { initHelp } from './help.js';
import { clipEnd, freeSlot } from './clips.js';

const safeName = () => ST.project.name.replace(/[^\w\- ]+/g, '').trim() || 'proyecto';

// ---------- transporte ----------
function updatePlay() { $('play').textContent = ST.engine.playing ? '⏸' : '▶'; }

async function prepareWam() {
  for (const t of ST.project.tracks) {
    if (t.type === 'wam' && t.wamUrl && !ST.engine.node(t).wam) {
      try { await ST.engine.loadWam(t, t.wamUrl); } catch (err) { toast(`No se pudo cargar el plugin de "${t.name}"`); console.warn(err); }
    }
  }
}

async function togglePlay() {
  const E = ST.engine;
  if (E.playing) { stopRec(); if (ST.mode === 'arr') ST.resumeStep = ST.lastStep; E.stop(); updatePlay(); refreshStates(); return; }
  E.ensure(); await prepareWam();
  E.start(ST.project, ST.mode === 'arr' ? ST.resumeStep : 0, ST.mode);
  updatePlay();
}

function stopAll() {
  stopRec(); allOff();
  ST.engine.stop(); ST.resumeStep = 0; ST.lastStep = 0;
  emit('step', -1); updatePlay(); refreshStates();
}

function setMode(m) {
  stopRec();
  ST.engine.stop(); updatePlay();
  ST.mode = m; document.body.dataset.mode = m;
  $('arrView').hidden = m !== 'arr'; $('sessView').hidden = m !== 'session';
  $('viewArr').classList.toggle('on', m === 'arr'); $('viewSess').classList.toggle('on', m === 'session');
  if (m === 'arr') renderArr(); else renderSession();
}

async function editorPlay(tg) {
  const E = ST.engine, track = tg && getTrack(tg.trackId);
  if (!track) return;
  const clip = track.clips.find((c) => c.id === tg.id);
  if (ST.mode === 'session') {
    if (!clip || clip.slot == null) return toast('Este bloque no tiene fila en Bucles (máximo 8 por pista)');
    E.ensure(); await prepareWam();
    E.toggleSlot(ST.project, track, clip.slot);
  } else {
    if (E.playing) { stopRec(); E.stop(); updatePlay(); return; }
    if (ST.mode !== 'arr') setMode('arr');
    E.ensure(); await prepareWam();
    ST.resumeStep = clip ? clip.start : 0;
    E.start(ST.project, ST.resumeStep, 'arr');
  }
  updatePlay();
}

// ---------- pistas ----------
function addTrack(type) {
  const t = S.newTrack(type, ST.project.tracks.length);
  if (type !== 'sampler') { const c = S.newClip(type, 0, 'Bloque 1'); c.slot = freeSlot(t); t.clips.push(c); }
  ST.project.tracks.push(t);
  ST.selTrack = t.id; ST.selClip = null;
  clearUndo();
  $('addMenu').close(); emit('project'); changed();
  $('arrScroll').scrollTop = 1e6;
  if (type === 'sampler') emit('pickAudio', { trackId: t.id });
  else if (type === 'wam') emit('openSheet', { trackId: t.id, tab: 'sound' });
}

// ---------- cargar / cerrar proyecto ----------
async function adopt(p, samples) {
  ST.engine.stop(); updatePlay();
  for (const t of ST.project.tracks) ST.engine.removeTrack(t.id);
  S.ensureShape(p);
  ST.project = p; ST.sampleFiles = new Map(samples); ST.engine.project = p;
  for (const [id, blob] of ST.sampleFiles) { try { await ST.engine.loadSampleFile(id, blob); } catch (e) { console.warn(e); } }
  for (const t of p.tracks) {                // audio cargado pero sin bloque (proyectos anteriores): se coloca solo
    const buf = ST.engine.buffers.get(t.id);
    if (t.type === 'sampler' && buf && !t.clips.some((c) => c.audio)) { const c = S.addAudioClip(t, buf, p.bpm); if (c) p.bars = Math.max(p.bars, Math.ceil(clipEnd(c) / 16)); }
  }
  ST.selTrack = p.tracks[0]?.id || null; ST.selClip = null;
  ST.resumeStep = 0; ST.lastStep = 0;
  clearUndo();
  $('bpm').value = p.bpm;
  setMode('arr');
}

// Carga el proyecto en el estudio. Devuelve false si no existe.
export async function openStudio(id) {
  await flush();
  const rec = await S.loadProject(id);
  if (!rec) return false;
  ST.currentId = null;            // evita guardados mientras se reemplaza el contenido
  await adopt(rec.project, rec.samples);
  ST.currentId = id; markClean();
  $('arrScroll').scrollTop = 0; $('arrScroll').scrollLeft = 0;
  return true;
}

// Se llama cuando el estudio ya es visible. "fresh" = tipo con el que se creó el proyecto.
export function afterOpen(fresh) {
  renderArr();
  const t = selectedTrack();
  if (!fresh || !t) return;
  if ((fresh === 'drums' || fresh === 'midi') && t.clips[0]) {
    ST.selClip = t.clips[0].id; renderArr();
    emit('openEditor', { trackId: t.id, kind: 'clip', id: t.clips[0].id });
  } else if (fresh === 'wam') emit('openSheet', { trackId: t.id, tab: 'sound' });
}

export async function closeStudio() {
  stopRec(); allOff();
  ST.engine.stop(); updatePlay();
  document.querySelectorAll('dialog[open]').forEach((d) => d.close());
  await flush();
  ST.currentId = null;
}

// ---------- inicio ----------
export function initStudio() {
  initArranger(); initSession(); initEditor(); initSheet(); initHelp(); initKeys();
  // al grabar: si no está sonando, arranca (en el editor, toca el bloque en bucle)
  on('recStart', async () => {
    if (ST.engine.playing) return;
    if (ST.mode !== 'arr') setMode('arr');
    if ($('editor').open && ST.edTg) return editorPlay(ST.edTg);
    await togglePlay();
  });

  const goHome = () => { if ($('menu').open) $('menu').close(); location.hash = '#/'; };
  $('backBtn').onclick = goHome;
  $('homeBtn').onclick = goHome;
  $('play').onclick = togglePlay;
  $('stop').onclick = stopAll;
  $('undoBtn').onclick = undo; $('redoBtn').onclick = redo;
  $('viewArr').onclick = () => setMode('arr');
  $('viewSess').onclick = () => setMode('session');
  $('bpm').onchange = (e) => { ST.project.bpm = Math.max(40, Math.min(240, +e.target.value || 120)); e.target.value = ST.project.bpm; changed(); };

  document.querySelectorAll('[data-add]').forEach((b) => { b.onclick = () => addTrack(b.dataset.add); });
  $('addTrackBtn').onclick = () => $('addMenu').showModal();

  // menú del proyecto
  $('menuBtn').onclick = () => {
    $('projName').value = ST.project.name; $('sdkUrl').value = ST.engine.sdkUrl;
    $('menuMsg').textContent = ''; $('menu').showModal();
  };
  $('projName').oninput = (e) => { ST.project.name = e.target.value || 'Mi proyecto'; changed(); };
  $('sdkUrl').onchange = (e) => { ST.engine.sdkUrl = e.target.value.trim(); localStorage.setItem('wamSdkUrl', ST.engine.sdkUrl); ST.engine.wamHostPromise = null; };
  $('saveFileBtn').onclick = async () => download(await S.projectToFileBlob(ST.project, ST.sampleFiles), `${safeName()}.melodiza.json`);
  $('wavBtn').onclick = async () => {
    $('menuMsg').textContent = 'Renderizando…';
    try {
      const { blob, skipped } = await renderWav(ST.project, ST.engine.buffers);
      download(blob, `${safeName()}.wav`);
      $('menuMsg').textContent = skipped ? `WAV listo. ${skipped} pista(s) de plugin WAM no se incluyen (se exportan solo en MIDI).` : 'WAV listo.';
    } catch (err) { console.warn(err); $('menuMsg').textContent = 'No se pudo exportar: ' + err.message; }
  };
  $('midBtn').onclick = () => { download(projectToMidi(ST.project), `${safeName()}.mid`); $('menuMsg').textContent = 'MIDI listo.'; };

  on('openEditor', openEditor);
  on('editorPlay', editorPlay);
  on('transport', updatePlay);
  on('undo', (u, r) => { $('undoBtn').disabled = !u; $('redoBtn').disabled = !r; });
  on('step', (s) => { if (s < 0) updatePlay(); });

  // atajos de computadora (funcionan aunque el último clic haya sido en un botón)
  const rewind = () => {
    if (ST.mode === 'arr') { seek(0); $('arrScroll').scrollLeft = 0; }
    else stopAll();
  };
  document.addEventListener('keydown', (e) => {
    if ($('studio').hidden || e.altKey || e.repeat && e.code !== 'Backspace' && e.code !== 'Delete') return;
    const tag = e.target.tagName, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
    if (/INPUT|SELECT|TEXTAREA/.test(tag) || e.target.isContentEditable) return;
    const modal = document.querySelector('dialog[open]');
    if (modal && modal.id !== 'editor') return;          // en ventanas de ajustes las teclas son de la ventana
    const run = (fn) => {
      e.preventDefault();
      const a = document.activeElement;
      if (a && /BUTTON|^A$/.test(a.tagName)) a.blur();   // evita que Espacio/Enter "pulsen" el último botón
      fn();
    };
    if (e.code === 'Space' && !mod) return run(togglePlay);
    if (!mod && (k === 'enter' || k === 'home' || k === 'w')) return run(rewind);   // volver al inicio
    if (mod && k === 'z') return run(e.shiftKey ? redo : undo);
    if (mod && k === 'y') return run(redo);
    if (modal || ST.mode !== 'arr') return;
    if (mod && k === 'd') return run(duplicateSelectedClip);
    if (!mod && k === 's') return run(splitSelectedClip);
    if (k === 'delete' || k === 'backspace') return run(deleteSelectedClip);
  });
  // Espacio sobre un botón no debe activarlo al soltar la tecla
  document.addEventListener('keyup', (e) => {
    if (e.code === 'Space' && !$('studio').hidden && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && (!document.querySelector('dialog[open]') || document.querySelector('dialog[open]').id === 'editor')) e.preventDefault();
  });

  // en el teléfono la pestaña puede cerrarse sin avisar: guardar al ocultarse
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.addEventListener('pagehide', flush);
}
