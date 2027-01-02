// Automatización: curvas de puntos por pista (volumen, paneo, efectos y parámetros del sintetizador).
// track.auto = { idParametro: [{ t: paso, v: 0..1 }, ...] }  (v normalizado; cada parámetro lo convierte a su rango real)

const lin = (min, max) => ({ min, max, toV: (n) => min + (max - min) * n, toN: (v) => (v - min) / (max - min) });
const log = (min, max) => ({ min, max, toV: (n) => min * Math.pow(max / min, n), toN: (v) => Math.log(v / min) / Math.log(max / min) });
const dB = (v) => (v > 0 ? '+' : '') + (+v).toFixed(1).replace(/\.0$/, '') + ' dB';

// node: AudioParam(s) de la tira (Strip) que se mueven con la curva. synth: se lee al tocar cada nota.
export const PARAMS = {
  vol: { label: 'Volumen', ...lin(0, 1), fmt: (v) => Math.round(v * 100) + '%', base: (t) => t.vol, nodes: (s) => [s.vol.gain] },
  pan: { label: 'Paneo', ...lin(-1, 1), fmt: (v) => (Math.abs(v) < 0.02 ? 'Centro' : (v < 0 ? 'I ' : 'D ') + Math.round(Math.abs(v) * 100)), base: (t) => t.pan, nodes: (s) => [s.pan.pan] },
  eqLow: { label: 'EQ graves', fx: 'eq', ...lin(-12, 12), fmt: dB, base: (t) => t.fx.eq.low, nodes: (s) => [s.low.gain] },
  eqMid: { label: 'EQ medios', fx: 'eq', ...lin(-12, 12), fmt: dB, base: (t) => t.fx.eq.mid, nodes: (s) => [s.mid.gain] },
  eqHigh: { label: 'EQ agudos', fx: 'eq', ...lin(-12, 12), fmt: dB, base: (t) => t.fx.eq.high, nodes: (s) => [s.high.gain] },
  comp: { label: 'Compresor (umbral)', fx: 'comp', ...lin(-60, 0), fmt: dB, base: (t) => t.fx.comp.thresh, nodes: (s) => [s.comp.threshold] },
  reverb: { label: 'Reverb (cantidad)', fx: 'reverb', ...lin(0, 1), fmt: (v) => Math.round(v * 100) + '%', base: (t) => t.fx.reverb.mix, nodes: (s) => [s.wet.gain] },
  cutoff: { label: 'Brillo (filtro)', synth: true, ...log(200, 12000), fmt: (v) => Math.round(v) + ' Hz', base: (t) => t.synth.cutoff },
  attack: { label: 'Ataque', synth: true, ...log(0.001, 1), fmt: (v) => (+v).toFixed(2) + ' s', base: (t) => t.synth.attack },
  release: { label: 'Release', synth: true, ...log(0.02, 2), fmt: (v) => (+v).toFixed(2) + ' s', base: (t) => t.synth.release },
};

// Parámetros disponibles según el tipo de pista
export function paramsFor(track) {
  const common = ['vol', 'pan', 'eqLow', 'eqMid', 'eqHigh', 'comp', 'reverb'];
  return track.type === 'synth' ? [...common, 'cutoff', 'attack', 'release'] : common;
}

export const hasAuto = (track) => !!track.auto && Object.values(track.auto).some((p) => p && p.length);

// Valor normalizado (0..1) de una curva en un paso (con decimales). null si no hay puntos.
export function autoAt(pts, s) {
  if (!pts || !pts.length) return null;
  if (s <= pts[0].t) return pts[0].v;
  const last = pts[pts.length - 1];
  if (s >= last.t) return last.v;
  for (let i = 1; i < pts.length; i++) {
    if (s <= pts[i].t) {
      const a = pts[i - 1], b = pts[i];
      return b.t === a.t ? b.v : a.v + (b.v - a.v) * (s - a.t) / (b.t - a.t);
    }
  }
  return last.v;
}

// Programa las rampas de un paso (y hasta el siguiente) en las tiras de audio. Sirve en vivo y al exportar.
export function applyStepAuto(strip, track, s, when, stepDur, audible = true) {
  if (!track.auto) return;
  for (const [id, pts] of Object.entries(track.auto)) {
    const d = PARAMS[id];
    if (!d || d.synth || !pts || !pts.length) continue;
    let v0 = d.toV(autoAt(pts, s)), v1 = d.toV(autoAt(pts, s + 1));
    if (id === 'vol' && !audible) v0 = v1 = 0;
    for (const p of d.nodes(strip)) {
      p.cancelScheduledValues(when); p.setValueAtTime(v0, when); p.linearRampToValueAtTime(v1, when + stepDur);
    }
    if (id === 'reverb') {     // el sonido seco baja un poco con la reverb (igual que el control normal)
      strip.dry.gain.cancelScheduledValues(when);
      strip.dry.gain.setValueAtTime(1 - v0 * 0.4, when); strip.dry.gain.linearRampToValueAtTime(1 - v1 * 0.4, when + stepDur);
    }
  }
}

// Parámetros del sintetizador para una nota que empieza en "step" (cutoff / ataque / release automatizados)
export function synthAt(track, step) {
  const a = track.auto;
  if (!a || track.type !== 'synth') return track.synth;
  let out = null;
  for (const id of ['cutoff', 'attack', 'release']) {
    const n = autoAt(a[id], step);
    if (n == null) continue;
    out = out || { ...track.synth };
    out[id] = PARAMS[id].toV(n);
  }
  return out || track.synth;
}

// Devuelve los AudioParam que tienen curva (para devolverlos a su valor al parar)
export function autoNodes(strip, track) {
  const out = [];
  for (const [id, pts] of Object.entries(track.auto || {})) {
    const d = PARAMS[id];
    if (d && !d.synth && pts && pts.length) { out.push(...d.nodes(strip)); if (id === 'reverb') out.push(strip.dry.gain); }
  }
  return out;
}
