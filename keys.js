// Piano virtual: teclas que se tocan y se deslizan, ruedas de pitch y brillo, flechas, grabar, metrónomo y MIDI.
import { ST, $, on, toast } from './state.js';
import { noteOn, noteOff, setPitch, setBright, getBright, P, targetTrack, toggleRec, setMetro } from './perf.js';
import { initMidi, midiState } from './midi.js';
import { DRUMS } from './audio.js';

const WHITE = [0, 2, 4, 5, 7, 9, 11];
let oct = 3, builtFor = '', dock, pk;
let on_ = false;
try { on_ = localStorage.getItem('melodiza-kbd') === '1'; } catch (e) { /* sin almacenamiento */ }

const isTyping = (e) => /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.isContentEditable;
const otherDialog = () => { const d = document.querySelector('dialog[open]'); return d && d.id !== 'editor'; };

function place() {
  const ed = $('editor');
  const host = ed.open ? ed.querySelector('.edwrap') : $('studio');
  if (dock.parentElement !== host) host.append(dock);
}

export function showKeys(v) {
  on_ = v;
  try { localStorage.setItem('melodiza-kbd', v ? '1' : '0'); } catch (e) { /* sin almacenamiento */ }
  dock.hidden = !v;
  for (const id of ['kbdBtn', 'edKbd']) $(id).setAttribute('aria-pressed', String(v));
  if (v) { place(); build(true); initMidi(); sync(); }
}

function build(force) {
  const t = targetTrack(), w = pk.clientWidth;
  const sig = (t ? t.type : 'none') + ':' + oct + ':' + Math.round(w / 8);
  if (!force && sig === builtFor) return;
  builtFor = sig;
  $('kTrack').textContent = t ? t.name : '';
  $('kOct').textContent = 'C' + oct;
  document.querySelectorAll('#kOctDn,#kOctUp,#kOct').forEach((b) => { b.style.visibility = t && t.type !== 'drums' ? 'visible' : 'hidden'; });
  if (!t) { pk.className = 'pkeys msg'; pk.innerHTML = '<p class="muted">Elige una pista de teclado, batería o plugin para tocar.</p>'; return; }
  if (t.type === 'drums') {
    pk.className = 'pkeys pads';
    // en el mismo orden que las teclas de la computadora: 7 8 9 0 / u i o p / j k l ñ
    const order = [8, 9, 10, 11, 0, 1, 2, 3, 4, 5, 6, 7];
    pk.innerHTML = order.map((i) => { const d = DRUMS[i]; return `<div class="pad" data-n="${d.note}"><span>${d.name}</span><kbd>${d.key}</kbd></div>`; }).join('');
    return;
  }
  const W = Math.max(8, Math.min(22, Math.floor(w / 34))), base = 12 * (oct + 1);
  const whites = [];
  for (let m = base; whites.length < W; m++) if (WHITE.includes(m % 12)) whites.push(m);
  let html = whites.map((n) => `<div class="wk" data-n="${n}">${n % 12 === 0 ? `<b>C${n / 12 - 1}</b>` : ''}</div>`).join('');
  whites.forEach((n, i) => { if (i < W - 1 && whites[i + 1] - n === 2) html += `<div class="bk" data-n="${n + 1}" style="left:calc(${(i + 1) / W * 100}% - var(--bw)/2)"></div>`; });
  pk.className = 'pkeys'; pk.style.setProperty('--bw', `calc(${100 / W * 0.62}%)`);
  pk.innerHTML = html;
}

function sync() {
  if (dock.hidden) return;
  place(); build(false);
  const t = targetTrack(), drums = t && t.type === 'drums';
  $('kLearn').hidden = !drums; if (drums) learnLabel();
  const wp = $('wPitch'), wb = $('wBright');
  wp.classList.toggle('off', !t || drums); wb.classList.toggle('off', !t || drums || t.type === 'wam' && false);
  wp.querySelector('.wthumb').style.top = (1 - (P.pitch + 1) / 2) * 100 + '%';
  wb.querySelector('.wthumb').style.top = (1 - getBright()) * 100 + '%';
}

// ---------- pads: teclas de la computadora y controlador MIDI ----------
const NN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const padName = (m) => NN[m % 12] + (Math.floor(m / 12) - 2);     // 40 = E1 ... 51 = D#2
function learnLabel() {
  $('kLearn').textContent = P.learn ? 'Toca tu primer pad…' : `Pads ${padName(P.padBase)}–${padName(P.padBase + DRUMS.length - 1)}`;
  $('kLearn').classList.toggle('on', P.learn);
}
const padKeys = new Map();   // e.code -> nota
function initPadKeys() {
  document.addEventListener('keydown', (e) => {
    if (dock.hidden || $('studio').hidden || e.repeat || isTyping(e) || otherDialog() || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = targetTrack(); if (!t || t.type !== 'drums') return;
    const k = e.key.toLowerCase();
    const d = DRUMS.find((x) => x.key === k || (x.key === 'ñ' && e.code === 'Semicolon'));
    if (!d) return;
    e.preventDefault(); padKeys.set(e.code, d.note); noteOn(d.note, 0.9);
  });
  document.addEventListener('keyup', (e) => { const n = padKeys.get(e.code); if (n != null) { padKeys.delete(e.code); noteOff(n); } });
}

// ---------- teclas / pads ----------
const ptr = new Map();
function keyAt(e) {
  const el = document.elementFromPoint(e.clientX, e.clientY);
  return el && pk.contains(el) ? el.closest('[data-n]') : null;
}
function velAt(k, e) { const r = k.getBoundingClientRect(); return 0.45 + 0.55 * Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)); }

function initPointers() {
  pk.addEventListener('pointerdown', (e) => {
    const k = e.target.closest('[data-n]'); if (!k) return;
    e.preventDefault(); pk.setPointerCapture(e.pointerId);
    const n = +k.dataset.n; ptr.set(e.pointerId, n); noteOn(n, velAt(k, e));
  });
  pk.addEventListener('pointermove', (e) => {
    if (!ptr.has(e.pointerId)) return;
    const k = keyAt(e); if (!k) return;
    const n = +k.dataset.n, cur = ptr.get(e.pointerId);
    if (n !== cur) { noteOff(cur); ptr.set(e.pointerId, n); noteOn(n, velAt(k, e)); }   // deslizar: cada tecla nueva suena
  });
  const up = (e) => { if (!ptr.has(e.pointerId)) return; noteOff(ptr.get(e.pointerId)); ptr.delete(e.pointerId); };
  pk.addEventListener('pointerup', up); pk.addEventListener('pointercancel', up);
  pk.addEventListener('contextmenu', (e) => e.preventDefault());
  on('perfNote', (n, v) => { const k = pk.querySelector(`[data-n="${n}"]`); if (k) k.classList.toggle('on', v); });
}

// ---------- ruedas ----------
const down = new Set();
let raf = 0, last = 0, dragPitch = false;

function kick() { if (!raf) { last = performance.now(); raf = requestAnimationFrame(loop); } }

function loop(ts) {
  const dt = Math.min(0.05, (ts - last) / 1000 || 0.016); last = ts;
  let busy = false;
  const up = down.has('ArrowUp'), dn = down.has('ArrowDown');
  if (up !== dn) {                                   // flecha arriba/abajo: sube o baja el pitch mientras se sostiene
    P.springing = true;
    setPitch(Math.max(-1, Math.min(1, P.pitch + (up ? 1 : -1) * dt * 5))); busy = true;
  } else if (P.springing && !dragPitch) {            // al soltar, la rueda regresa sola al centro
    let v = P.pitch * (1 - Math.min(1, dt * 12));
    if (Math.abs(v) < 0.012) { v = 0; P.springing = false; }
    setPitch(v); busy = P.springing;
  }
  const l = down.has('ArrowLeft'), r = down.has('ArrowRight');
  if (l !== r) { setBright(getBright() + (r ? 1 : -1) * dt * 0.6); busy = true; }   // izquierda/derecha: brillo, se queda donde lo dejes
  raf = busy ? requestAnimationFrame(loop) : 0;
}

function wheelDrag(el, set, fromY, onUp) {
  const tr = el.querySelector('.wtrack');
  const move = (e) => { const r = tr.getBoundingClientRect(); set(fromY(Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)))); };
  el.addEventListener('pointerdown', (e) => { if (el.classList.contains('off')) return; e.preventDefault(); el.setPointerCapture(e.pointerId); el.dataset.drag = '1'; move(e); });
  el.addEventListener('pointermove', (e) => { if (el.dataset.drag) move(e); });
  const end = () => { if (!el.dataset.drag) return; delete el.dataset.drag; onUp(); };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
}

function initWheels() {
  wheelDrag($('wPitch'), (v) => { dragPitch = true; P.springing = false; setPitch(v); }, (y) => 1 - 2 * y, () => { dragPitch = false; P.springing = true; kick(); });
  wheelDrag($('wBright'), (v) => setBright(v), (y) => 1 - y, () => {});
  document.addEventListener('keydown', (e) => {
    if (dock.hidden || $('studio').hidden || isTyping(e) || otherDialog() || e.ctrlKey || e.metaKey || e.altKey) return;
    if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    e.preventDefault(); down.add(e.key); kick();
  });
  document.addEventListener('keyup', (e) => { if (down.delete(e.key)) kick(); });
  window.addEventListener('blur', () => { down.clear(); kick(); });
  on('wheel', sync);
}

// ---------- inicio ----------
export function initKeys() {
  dock = $('kbd'); pk = $('pKeys');
  initPointers(); initWheels(); initPadKeys();
  $('kLearn').onclick = () => { P.learn = !P.learn; learnLabel(); if (P.learn) toast('Toca el primer pad de tu controlador (el de la nota más baja)'); };
  $('kbdBtn').onclick = () => showKeys(dock.hidden);
  $('edKbd').onclick = () => showKeys(dock.hidden);
  $('kHide').onclick = () => showKeys(false);
  $('kOctDn').onclick = () => { oct = Math.max(0, oct - 1); build(true); };
  $('kOctUp').onclick = () => { oct = Math.min(7, oct + 1); build(true); };
  $('kRec').onclick = toggleRec; $('recBtn').onclick = toggleRec;
  $('kMetro').onclick = () => { const v = !ST.engine.metro; setMetro(v); };
  $('kMidi').onclick = async () => { await initMidi(); toast(midiState.error || (midiState.names.length ? 'Teclado MIDI: ' + midiState.names.join(', ') : 'No hay teclado MIDI conectado')); };
  on('rec', () => {
    for (const id of ['kRec', 'recBtn']) { $(id).classList.toggle('on', P.recording); $(id).setAttribute('aria-pressed', String(P.recording)); }
    $('kMetro').classList.toggle('on', ST.engine.metro); $('kMetro').setAttribute('aria-pressed', String(ST.engine.metro));
  });
  on('midi', () => {
    const b = $('kMidi');
    b.classList.toggle('on', midiState.names.length > 0);
    b.textContent = midiState.names.length ? '🎹 ' + (midiState.names[0].length > 14 ? midiState.names[0].slice(0, 13) + '…' : midiState.names[0]) : 'MIDI';
    b.title = midiState.error || ''; if (!dock.hidden) learnLabel();
  });
  on('edOpen', () => { if (!dock.hidden) { place(); build(true); sync(); } });
  on('edClose', () => { place(); if (!dock.hidden) { build(true); sync(); } });
  on('project', sync);
  on('trackSel', sync);
  window.addEventListener('resize', () => { if (!dock.hidden) build(false); });
  if (on_) showKeys(true);
}
