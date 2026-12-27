// Efectos por pista: EQ de 3 bandas, reverb y compresor. Cada pista tiene una "tira" (Strip):
// entrada -> [EQ] -> [Compresor] -> [Reverb en paralelo] -> volumen -> paneo -> salida.
// Funciona igual en tiempo real y en el render offline (exportar WAV).

export const defaultFx = () => ({
  eq: { on: false, low: 0, mid: 0, high: 0 },            // dB
  reverb: { on: false, mix: 0.3, size: 2 },               // mezcla 0..1, cola en segundos
  comp: { on: false, thresh: -24, ratio: 4, makeup: 0 },  // dB, x:1, dB
});

export function mergeFx(fx) {
  const d = defaultFx();
  if (!fx) return d;
  for (const k of Object.keys(d)) d[k] = { ...d[k], ...(fx[k] || {}) };
  return d;
}

export const fxActive = (fx) => !!fx && (fx.eq.on || fx.reverb.on || fx.comp.on);

function makeIR(ctx, seconds) {
  const sr = ctx.sampleRate, len = Math.max(64, Math.floor(sr * seconds));
  const buf = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6) * 0.5;
  }
  return buf;
}

export class Strip {
  constructor(ctx, dest, realtime = true) {
    this.ctx = ctx; this.rt = realtime;
    this.input = ctx.createGain();
    this.low = ctx.createBiquadFilter(); this.low.type = 'lowshelf'; this.low.frequency.value = 250;
    this.mid = ctx.createBiquadFilter(); this.mid.type = 'peaking'; this.mid.frequency.value = 1200; this.mid.Q.value = 0.8;
    this.high = ctx.createBiquadFilter(); this.high.type = 'highshelf'; this.high.frequency.value = 5000;
    this.comp = ctx.createDynamicsCompressor(); this.comp.knee.value = 10; this.comp.attack.value = 0.01; this.comp.release.value = 0.18;
    this.makeup = ctx.createGain();
    this.dry = ctx.createGain(); this.wet = ctx.createGain(); this.conv = ctx.createConvolver();
    this.sum = ctx.createGain();
    this.vol = ctx.createGain(); this.pan = ctx.createStereoPanner();
    this.sum.connect(this.vol); this.vol.connect(this.pan); this.pan.connect(dest);
    this.flags = null; this.irSize = null;
    this.input.connect(this.sum);
  }

  set(param, v) {
    if (this.rt) param.setTargetAtTime(v, this.ctx.currentTime, 0.015); else param.value = v;
  }

  rewire(fx) {
    for (const n of [this.input, this.low, this.mid, this.high, this.comp, this.makeup, this.dry, this.wet, this.conv]) {
      try { n.disconnect(); } catch (e) { /* ya desconectado */ }
    }
    let node = this.input;
    if (fx.eq.on) { node.connect(this.low); this.low.connect(this.mid); this.mid.connect(this.high); node = this.high; }
    if (fx.comp.on) { node.connect(this.comp); this.comp.connect(this.makeup); node = this.makeup; }
    if (fx.reverb.on) {
      node.connect(this.dry); node.connect(this.conv);
      this.conv.connect(this.wet); this.dry.connect(this.sum); this.wet.connect(this.sum);
    } else node.connect(this.sum);
  }

  setFx(fx) {
    const flags = `${+fx.eq.on}${+fx.comp.on}${+fx.reverb.on}`;
    if (flags !== this.flags) { this.rewire(fx); this.flags = flags; }
    this.set(this.low.gain, fx.eq.low); this.set(this.mid.gain, fx.eq.mid); this.set(this.high.gain, fx.eq.high);
    this.set(this.comp.threshold, fx.comp.thresh); this.set(this.comp.ratio, fx.comp.ratio);
    this.set(this.makeup.gain, Math.pow(10, fx.comp.makeup / 20));
    this.set(this.wet.gain, fx.reverb.mix); this.set(this.dry.gain, 1 - fx.reverb.mix * 0.4);
    if (fx.reverb.on && fx.reverb.size !== this.irSize) { this.conv.buffer = makeIR(this.ctx, fx.reverb.size); this.irSize = fx.reverb.size; }
  }

  setMix(vol, pan) { this.set(this.vol.gain, vol); this.set(this.pan.pan, pan); }

  dispose() {
    for (const n of [this.input, this.low, this.mid, this.high, this.comp, this.makeup, this.dry, this.wet, this.conv, this.sum, this.vol, this.pan]) {
      try { n.disconnect(); } catch (e) { /* nada */ }
    }
  }
}
