// Exportación: WAV (render offline, con efectos) y MIDI (.mid).
import { DRUMS } from './audio.js';
import { applyStepAuto, synthAt, hasAuto } from './auto.js';
import { playTrackNote, STEPS_PER_BAR } from './audio.js';
import { Strip } from './fx.js';
import { flatNotes, songSteps } from './clips.js';

export async function renderWav(project, buffers) {
  const stepDur = 60 / project.bpm / 4;
  const total = songSteps(project) * stepDur;
  let tail = 2; // cola para release y reverb
  for (const t of project.tracks) if (t.fx.reverb.on) tail = Math.max(tail, t.fx.reverb.size + 1);
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil((total + tail) * sr), sr);
  const master = ctx.createGain();
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -3; limiter.ratio.value = 12;
  master.connect(limiter); limiter.connect(ctx.destination);

  const anySolo = project.tracks.some((t) => t.solo);
  let skipped = 0;
  for (const tr of project.tracks) {
    const notes = flatNotes(tr), audios = tr.clips.filter((c) => c.audio);
    if (tr.type === 'wam') { if (notes.length) skipped++; continue; }
    const audible = !tr.mute && (!anySolo || tr.solo);
    if (!audible || (!notes.length && !audios.length)) continue;
    const strip = new Strip(ctx, master, false);
    strip.setFx(tr.fx); strip.setMix(tr.vol, tr.pan);
    if (hasAuto(tr)) for (let s = 0; s < songSteps(project); s++) applyStepAuto(strip, tr, s, s * stepDur, stepDur, true);
    for (const c of audios) {
      const buf = buffers.get(tr.id); if (!buf) continue;
      const off = c.off || 0, dur = Math.min(c.len * stepDur, buf.duration - off);
      if (dur <= 0.01) continue;
      const s = ctx.createBufferSource(); s.buffer = buf; s.connect(strip.input);
      s.start(c.start * stepDur, off, dur);
    }
    for (const n of notes) {
      const trn = tr.type === 'synth' && tr.auto ? { ...tr, synth: synthAt(tr, n.t) } : tr;
      playTrackNote(ctx, strip.input, trn, n.t * stepDur, n.d * stepDur, n.p, n.v ?? 0.8, buffers.get(tr.id));
    }
  }
  const rendered = await ctx.startRendering();
  return { blob: audioBufferToWav(rendered), skipped };
}

export function audioBufferToWav(buf) {
  const ch = buf.numberOfChannels, len = buf.length, sr = buf.sampleRate;
  const bytes = 44 + len * ch * 2;
  const ab = new ArrayBuffer(bytes);
  const v = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, bytes - 8, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, sr, true); v.setUint32(28, sr * ch * 2, true);
  v.setUint16(32, ch * 2, true); v.setUint16(34, 16, true);
  w(36, 'data'); v.setUint32(40, len * ch * 2, true);
  const data = [];
  for (let c = 0; c < ch; c++) data.push(buf.getChannelData(c));
  let o = 44;
  for (let i = 0; i < len; i++) {
    for (let c = 0; c < ch; c++) {
      const s = Math.max(-1, Math.min(1, data[c][i]));
      v.setInt16(o, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      o += 2;
    }
  }
  return new Blob([ab], { type: 'audio/wav' });
}

// ---------- MIDI ----------
function vlq(n) {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}
const u32 = (n) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const u16 = (n) => [(n >>> 8) & 255, n & 255];
const str = (s) => [...s].map((c) => c.charCodeAt(0) & 127);

export function projectToMidi(project) {
  const PPQ = 480, tickPerStep = PPQ / 4;
  const tracks = [];
  const mpqn = Math.round(60000000 / project.bpm);
  tracks.push([0, 0xff, 0x51, 3, (mpqn >> 16) & 255, (mpqn >> 8) & 255, mpqn & 255, 0, 0xff, 0x2f, 0]);
  project.tracks.forEach((tr, i) => {
    const ch = tr.type === 'drums' ? 9 : i % 9;
    const ev = [];
    for (const n of flatNotes(tr)) {
      const on = Math.round(n.t * tickPerStep);
      const off = Math.round((n.t + n.d) * tickPerStep);
      const vel = Math.max(1, Math.min(127, Math.round((n.v ?? 0.8) * 127)));
      const key = tr.type === 'drums' ? (DRUMS.find((d) => d.note === n.p)?.gm ?? n.p) : n.p;   // batería: notas General MIDI
      ev.push({ tick: on, order: 1, bytes: [0x90 | ch, key, vel] });
      ev.push({ tick: off, order: 0, bytes: [0x80 | ch, key, 0] });
    }
    ev.sort((a, b) => a.tick - b.tick || a.order - b.order);
    const name = str(tr.name);
    const bytes = [0, 0xff, 0x03, name.length, ...name];
    let last = 0;
    for (const e of ev) { bytes.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
    bytes.push(0, 0xff, 0x2f, 0);
    tracks.push(bytes);
  });
  const out = [...str('MThd'), ...u32(6), ...u16(1), ...u16(tracks.length), ...u16(PPQ)];
  for (const t of tracks) out.push(...str('MTrk'), ...u32(t.length), ...t);
  return new Blob([new Uint8Array(out)], { type: 'audio/midi' });
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
