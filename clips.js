// Bloques (clips): cada bloque tiene un patrón de notas (pat pasos) que se repite hasta cubrir len pasos.
// Los pasos son semicorcheas: 16 pasos = 1 compás.
export const STEPS = 16;
export const PATS = [16, 32, 64, 128, 256, 512];   // 1, 2, 4, 8, 16, 32 compases
export const SLOTS = 8;                  // filas de la vista de Bucles
export const MAX_BARS = 1000;

export const clipEnd = (c) => c.start + c.len;
export const overlaps = (a0, a1, b0, b1) => a0 < b1 && b0 < a1;

// Todas las notas de una pista en la línea de tiempo, con tiempo absoluto (repite los patrones).
export function flatNotes(track) {
  const out = [];
  for (const c of track.clips || []) {
    for (let off = 0; off < c.len; off += c.pat) {
      for (const n of c.notes) {
        if (off + n.t >= c.len) continue;
        out.push({ t: c.start + off + n.t, d: Math.min(n.d, c.pat - n.t), p: n.p, v: n.v });
      }
    }
  }
  return out;
}

export function isFree(track, start, len, ignoreId) {
  return !track.clips.some((c) => c.id !== ignoreId && overlaps(start, start + len, c.start, c.start + c.len));
}

// Primer hueco libre (alineado a compás) a partir de "want".
export function findFreeStart(track, want, len) {
  let s = Math.max(0, Math.round(want / STEPS) * STEPS);
  while (s + len <= MAX_BARS * STEPS) {
    if (isFree(track, s, len)) return s;
    s += STEPS;
  }
  return -1;
}

// Bucles = los mismos bloques: cada bloque puede tener una fila (slot 0-7) en la vista de Bucles.
export const slotClip = (track, i) => track.clips.find((c) => c.slot === i) || null;
export function freeSlot(track) {
  for (let i = 0; i < SLOTS; i++) if (!slotClip(track, i)) return i;
  return null;
}
// Audio: un bloque de audio reproduce el archivo cargado tal cual (off = segundos recortados al inicio).
export const stepSec = (bpm) => 60 / bpm / 4;
export const audioSteps = (buf, bpm, off = 0) => Math.max(1, Math.ceil((buf.duration - off) / stepSec(bpm) - 1e-6));

// Dónde termina la canción: el final del último bloque (mínimo 1 compás).
export function songSteps(project) {
  let m = 16;
  for (const t of project.tracks) for (const c of t.clips) m = Math.max(m, clipEnd(c));
  return Math.ceil(m / STEPS) * STEPS;
}

export const defaultPat = (type) => (type === 'drums' ? 16 : 32);
export const deepCopy = (o) => JSON.parse(JSON.stringify(o));
