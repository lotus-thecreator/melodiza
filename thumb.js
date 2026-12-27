// Miniatura de un bloque: dibuja el patrón de notas repetido hasta cubrir spanSteps.
import { DRUMS } from './audio.js';

export function drawThumb(cv, track, clip, spanSteps, w, h, showLoops) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2, 8000 / Math.max(w, 1));
  cv.width = Math.max(1, Math.round(w * dpr)); cv.height = Math.max(1, Math.round(h * dpr));
  cv.style.width = w + 'px'; cv.style.height = h + 'px';
  const g = cv.getContext('2d');
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, w, h);
  const sw = w / spanSteps;
  if (showLoops) {
    g.strokeStyle = 'rgba(255,255,255,.3)'; g.lineWidth = 1; g.setLineDash([3, 3]);
    for (let o = clip.pat; o < spanSteps; o += clip.pat) {
      const x = Math.round(o * sw) + 0.5;
      g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke();
    }
    g.setLineDash([]);
  }
  if (!clip.notes.length) return;
  let rows, rowOf;
  if (track.type === 'drums') {
    rows = DRUMS.length;
    rowOf = (p) => Math.max(0, DRUMS.findIndex((d) => d.note === p));
  } else {
    let lo = 127, hi = 0;
    for (const n of clip.notes) { lo = Math.min(lo, n.p); hi = Math.max(hi, n.p); }
    hi = Math.max(hi, lo + 11);
    rows = hi - lo + 1;
    rowOf = (p) => p - lo;
  }
  const top = 14, usable = Math.max(10, h - top - 6), rh = usable / rows, nh = Math.max(2, Math.min(6, rh));
  g.fillStyle = track.color; g.globalAlpha = 0.95;
  for (let off = 0; off < spanSteps; off += clip.pat) {
    for (const n of clip.notes) {
      const t = off + n.t;
      if (t >= spanSteps) continue;
      const x = t * sw, nw = Math.max(1.5, Math.min(n.d, clip.pat - n.t) * sw - 1);
      const y = top + (rows - 1 - rowOf(n.p)) * rh + (rh - nh) / 2;
      g.fillRect(x, y, nw, nh);
    }
  }
  g.globalAlpha = 1;
}
