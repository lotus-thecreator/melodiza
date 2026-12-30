// Ventana de una pista: Sonido (instrumento), Mezcla (volumen, paneo) y Efectos (EQ, Reverb, Compresor).
import { ST, $, esc, on, emit, getTrack, changed, clearUndo, toast, pushUndo, growProjectTo } from './state.js';
import * as S from './storage.js';
import { audioSteps, findFreeStart, clipEnd, freeSlot } from './clips.js';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = (m) => NOTE_NAMES[m % 12] + (Math.floor(m / 12) - 1);
let tid = null, tab = 'sound';

export function openSheet(o) {
  tid = o.trackId; tab = o.tab || 'sound';
  if (!getTrack(tid)) return;
  render();
  if (!$('trackDlg').open) $('trackDlg').showModal();
}

const slider = (id, label, min, max, step, val, fmt, attrs = '') =>
  `<label class="field col"><span class="sl"><span>${label}</span><b id="v-${id}">${fmt(val)}</b></span><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}" ${attrs}></label>`;

const dB = (v) => (v > 0 ? '+' : '') + (+v).toFixed(1).replace(/\.0$/, '') + ' dB';
const pct = (v) => Math.round(v * 100) + '%';
const sec = (v) => (+v).toFixed(1) + ' s';
const pan = (v) => (Math.abs(v) < 0.02 ? 'Centro' : v < 0 ? 'Izq ' + Math.round(-v * 100) : 'Der ' + Math.round(v * 100));

function render() {
  const t = getTrack(tid); if (!t) return;
  $('tsName').value = t.name;
  document.querySelectorAll('#trackDlg [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  const b = $('tsBody');
  if (tab === 'sound') sound(b, t); else if (tab === 'mix') mix(b, t); else fx(b, t);
}

// ---------- Sonido ----------
function sound(b, t) {
  if (t.type === 'synth') {
    b.innerHTML = `<label class="field col">Onda <select id="iWave">${['sawtooth', 'square', 'triangle', 'sine'].map((w) =>
      `<option ${t.synth.wave === w ? 'selected' : ''}>${w}</option>`).join('')}</select></label>` +
      slider('iCut', 'Brillo (filtro)', 200, 12000, 10, t.synth.cutoff, (v) => Math.round(v) + ' Hz') +
      slider('iAtk', 'Ataque', 0.001, 1, 0.001, t.synth.attack, (v) => (+v).toFixed(2) + ' s') +
      slider('iRel', 'Release', 0.02, 2, 0.01, t.synth.release, (v) => (+v).toFixed(2) + ' s');
    $('iWave').onchange = (e) => { t.synth.wave = e.target.value; changed(); };
    for (const [id, key] of [['iCut', 'cutoff'], ['iAtk', 'attack'], ['iRel', 'release']]) {
      $(id).oninput = (e) => { t.synth[key] = +e.target.value; $('v-' + id).textContent = id === 'iCut' ? Math.round(e.target.value) + ' Hz' : (+e.target.value).toFixed(2) + ' s'; changed(); };
    }
  } else if (t.type === 'drums') {
    b.innerHTML = '<p class="muted">Batería sintetizada: bombo, caja, clap, hi-hats, tom, rim y crash. Cada fila del editor es un sonido; toca los nombres de la izquierda para escucharlos.</p>';
  } else if (t.type === 'sampler') {
    b.innerHTML = `<p class="muted">Carga un audio (WAV, MP3, OGG…). Aparece como un bloque con su onda en la línea de tiempo y suena tal cual, sin notas. Puedes moverlo, recortarlo, dividirlo y duplicarlo.</p>
      <button type="button" class="btn primary" id="iLoad">${t.sampleName ? 'Cambiar audio' : 'Cargar audio'}</button>
      <p class="muted" id="iSampleName">${t.sampleName ? esc(t.sampleName) : 'Ningún audio cargado'}</p>`;
    $('iLoad').onclick = () => { pickTid = t.id; const f = $('filePick'); f.accept = 'audio/*'; f.click(); };
  } else {
    b.innerHTML = `<p class="muted">Pega la URL del <code>index.js</code> de un plugin WAM (instrumento). El servidor del plugin debe permitir CORS.</p>
      <label class="field col">URL del plugin <input type="url" id="iWamUrl" placeholder="https://…/index.js" spellcheck="false" value="${esc(t.wamUrl)}"></label>
      <button type="button" class="btn primary" id="iWamLoad">Cargar plugin</button>
      <p class="muted" id="iWamMsg"></p><div id="iWamGui"></div>`;
    $('iWamLoad').onclick = async () => {
      const url = $('iWamUrl').value.trim(); if (!url) return;
      $('iWamMsg').textContent = 'Cargando…';
      try {
        const inst = await ST.engine.loadWam(t, url);
        t.wamUrl = url; changed();
        $('iWamMsg').textContent = 'Plugin cargado: ' + (inst.descriptor?.name || 'WAM');
        if (inst.createGui) { const gui = await inst.createGui(); $('iWamGui').className = 'wamgui'; $('iWamGui').replaceChildren(gui); }
      } catch (err) { console.warn(err); $('iWamMsg').textContent = 'Error: ' + (err.message || err); }
    };
  }
}

// ---------- Mezcla ----------
function mix(b, t) {
  b.innerHTML = slider('mVol', 'Volumen', 0, 1, 0.01, t.vol, pct) + slider('mPan', 'Paneo', -1, 1, 0.01, t.pan, pan) +
    `<div class="grid2"><button type="button" class="btn ${t.mute ? 'on danger' : ''}" id="mMute">Silenciar (M)</button>
     <button type="button" class="btn ${t.solo ? 'on' : ''}" id="mSolo">Solo (S)</button></div>`;
  $('mVol').oninput = (e) => { t.vol = +e.target.value; $('v-mVol').textContent = pct(t.vol); ST.engine.applyMix(ST.project.tracks); changed(); };
  $('mPan').oninput = (e) => { t.pan = +e.target.value; $('v-mPan').textContent = pan(t.pan); ST.engine.applyMix(ST.project.tracks); changed(); };
  $('mMute').onclick = () => { t.mute = !t.mute; ST.engine.applyMix(ST.project.tracks); changed(); emit('project'); render(); };
  $('mSolo').onclick = () => { t.solo = !t.solo; ST.engine.applyMix(ST.project.tracks); changed(); emit('project'); render(); };
}

// ---------- Efectos ----------
function fxCard(key, title, desc, fx, sliders) {
  return `<div class="fxcard ${fx.on ? 'on' : ''}">
    <label class="fxhead"><span><b>${title}</b><small>${desc}</small></span>
      <input type="checkbox" class="switch" data-fx="${key}" ${fx.on ? 'checked' : ''} aria-label="Activar ${title}"></label>
    <div class="fxbody">${sliders}</div></div>`;
}
const fxs = (key, p, label, min, max, step, val, fmt) =>
  slider(`fx-${key}-${p}`, label, min, max, step, val, fmt, `data-fx="${key}" data-p="${p}"`);

function fx(b, t) {
  const f = t.fx;
  b.innerHTML =
    fxCard('eq', 'EQ', 'Graves, medios y agudos', f.eq,
      fxs('eq', 'low', 'Graves', -12, 12, 0.5, f.eq.low, dB) + fxs('eq', 'mid', 'Medios', -12, 12, 0.5, f.eq.mid, dB) + fxs('eq', 'high', 'Agudos', -12, 12, 0.5, f.eq.high, dB)) +
    fxCard('comp', 'Compresor', 'Controla los picos y da cuerpo', f.comp,
      fxs('comp', 'thresh', 'Umbral', -60, 0, 1, f.comp.thresh, dB) + fxs('comp', 'ratio', 'Ratio', 1, 20, 0.5, f.comp.ratio, (v) => (+v).toFixed(1).replace(/\.0$/, '') + ':1') + fxs('comp', 'makeup', 'Ganancia', 0, 18, 0.5, f.comp.makeup, dB)) +
    fxCard('reverb', 'Reverb', 'Espacio y eco suave', f.reverb,
      fxs('reverb', 'mix', 'Cantidad', 0, 1, 0.01, f.reverb.mix, pct) + fxs('reverb', 'size', 'Tamaño de la sala', 0.4, 5, 0.1, f.reverb.size, sec));
  const fmts = { eq: dB, comp: null, reverb: null };
  void fmts;
  b.querySelectorAll('input.switch').forEach((sw) => {
    sw.onchange = () => { f[sw.dataset.fx].on = sw.checked; ST.engine.applyFx(t); changed(); emit('project'); render(); };
  });
  b.querySelectorAll('input[type=range]').forEach((r) => {
    const key = r.dataset.fx, p = r.dataset.p;
    const apply = () => { f[key][p] = +r.value; ST.engine.applyFx(t); changed(); };
    const label = () => {
      const v = +r.value, el = $('v-' + r.id);
      el.textContent = p === 'mix' ? pct(v) : p === 'size' ? sec(v) : p === 'ratio' ? v.toFixed(1).replace(/\.0$/, '') + ':1' : dB(v);
    };
    if (p === 'size') { r.oninput = label; r.onchange = apply; }   // regenerar la sala solo al soltar
    else r.oninput = () => { label(); apply(); };
  });
}

// Carga un archivo de audio en una pista de audio: queda como un bloque que suena tal cual.
async function loadAudioInto(t, file) {
  const buf = await ST.engine.loadSampleFile(t.id, file);
  ST.sampleFiles.set(t.id, file); t.sampleName = file.name;
  pushUndo();
  const old = t.clips.filter((c) => c.audio);
  if (old.length) {                         // se cambió el archivo: cada bloque empieza de nuevo y se limita a la duración nueva
    const full = audioSteps(buf, ST.project.bpm);
    for (const c of old) { c.off = 0; c.len = Math.min(c.len, full); c.name = file.name.replace(/\.[^.]+$/, ''); }
  } else {
    const c = S.addAudioClip(t, buf, ST.project.bpm);
    if (!c) { toast('No hay espacio libre en la línea de tiempo'); return buf; }
    growProjectTo(clipEnd(c));
    ST.selTrack = t.id; ST.selClip = c.id;
  }
  emit('project'); changed();
  return buf;
}

let pickTid = null;

// ---------- inicio ----------
export function initSheet() {
  document.querySelectorAll('#trackDlg [data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(); }; });
  $('tsClose').onclick = () => $('trackDlg').close();
  $('tsName').oninput = (e) => { const t = getTrack(tid); if (t) { t.name = e.target.value || 'Pista'; changed(); emit('project'); } };
  $('tsDelete').onclick = () => {
    const t = getTrack(tid); if (!t) return;
    if (!confirm(`¿Eliminar la pista "${t.name}" y todos sus bloques?`)) return;
    ST.engine.removeTrack(t.id); ST.sampleFiles.delete(t.id);
    ST.project.tracks = ST.project.tracks.filter((x) => x.id !== t.id);
    if (ST.selTrack === t.id) { ST.selTrack = ST.project.tracks[0]?.id || null; ST.selClip = null; }
    clearUndo();
    $('trackDlg').close(); emit('project'); changed();
  };
  $('filePick').onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    const t = getTrack(pickTid || tid); pickTid = null;
    if (!file || !t) return;
    try {
      const buf = await loadAudioInto(t, file);
      const el = $('iSampleName'); if (el) el.textContent = file.name;
      toast('Audio importado: ' + buf.duration.toFixed(1) + ' s');
    } catch (err) { console.warn(err); toast('No se pudo leer el audio: ' + (err.message || 'formato no válido')); }
  };
  on('pickAudio', ({ trackId }) => { pickTid = trackId; const f = $('filePick'); f.accept = 'audio/*'; f.click(); });
  // arrastrar y soltar archivos (PC): el primero va a la pista de audio vacía sobre la que sueltas; el resto, a pistas nuevas
  on('importAudio', async ({ files, trackId }) => {
    let target = getTrack(trackId);
    if (!target || target.type !== 'sampler' || ST.engine.buffers.has(target.id)) target = null;
    for (const file of files) {
      let t = target; target = null;
      if (!t) { t = S.newTrack('sampler', ST.project.tracks.length); ST.project.tracks.push(t); }
      try { await loadAudioInto(t, file); } catch (err) {
        console.warn(err); ST.project.tracks = ST.project.tracks.filter((x) => x !== t);
        toast('No se pudo leer ' + file.name); emit('project');
      }
    }
  });
  on('openSheet', openSheet);
}
