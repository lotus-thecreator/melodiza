// Teclado MIDI (Web MIDI): notas, pitch bend, rueda de modulación (CC1 = brillo) y pedal de sustain.
import { emit } from './state.js';
import { noteOn, noteOff, setPitch, setBright, setSustain, setPadBase, targetTrack, P } from './perf.js';
import { DRUM_BASE, DRUMS } from './audio.js';

let access = null;
export const midiState = { supported: !!navigator.requestMIDIAccess, names: [], error: '' };

// En una pista de batería, tus pads (desde la nota "primer pad") se reparten en los 12 sonidos del kit.
function mapNote(n) {
  const t = targetTrack();
  if (!t || t.type !== 'drums') return n;
  const i = n - P.padBase;
  return i >= 0 && i < DRUMS.length ? DRUM_BASE + i : -1;
}

function onMessage(e) {
  const [st, a = 0, b = 0] = e.data, cmd = st & 0xf0;
  if (cmd === 0x90 && b > 0 && P.learn) { setPadBase(a); emit('midi'); return; }   // "aprender": el siguiente pad es el primero
  if (cmd === 0x90 && b > 0) { const n = mapNote(a); if (n >= 0) noteOn(n, b / 127); }
  else if (cmd === 0x80 || cmd === 0x90) { const n = mapNote(a); if (n >= 0) noteOff(n); }
  else if (cmd === 0xe0) { const v = ((b << 7) | a) - 8192; P.springing = false; setPitch(v < 0 ? v / 8192 : v / 8191); }
  else if (cmd === 0xb0 && a === 1) setBright(b / 127);
  else if (cmd === 0xb0 && a === 64) setSustain(b >= 64);
}

function refresh() {
  midiState.names = [];
  for (const inp of access.inputs.values()) { inp.onmidimessage = onMessage; if (inp.state === 'connected') midiState.names.push(inp.name || 'MIDI'); }
  emit('midi');
}

export async function initMidi() {
  if (access) return refresh();
  if (!navigator.requestMIDIAccess) { midiState.error = 'Este navegador no permite MIDI (usa Chrome o Edge)'; emit('midi'); return; }
  try {
    access = await navigator.requestMIDIAccess();
    access.onstatechange = refresh;
    midiState.error = ''; refresh();
  } catch (err) { midiState.error = 'Permiso de MIDI denegado'; emit('midi'); }
}
