// Génération des sons. Aucun fichier audio : tout est synthétisé.
//
// Échelle : l'utilisateur règle son volume pour que le bruit de référence
// (NOISE_DBFS efficaces) sonne comme ses mains frottées devant le nez, soit
// environ 65 dB SPL. Toute l'échelle en découle.
export const NOISE_DBFS = -30;
const NOISE_SPL = 65;
const SPL_AT_0DBFS = NOISE_SPL - NOISE_DBFS;

// Niveau (dB SPL) qui correspond à 0 dB HL, casque circum-aural (ISO 389-8).
const RETSPL = { 250: 18, 500: 11, 1000: 5.5, 2000: 4.5, 3000: 2.5, 4000: 9.5, 6000: 17, 8000: 17.5 };

export const MIN_LEVEL = 0;
const SAFE_LEVEL = 80;

export const TONE = { pulses: 3, on: 0.24, off: 0.16, ramp: 0.03 };
export const TONE_DURATION = TONE.pulses * TONE.on + (TONE.pulses - 1) * TONE.off;

export function amplitude(freq, level) {
  return Math.SQRT2 * 10 ** ((level + RETSPL[freq] - SPL_AT_0DBFS) / 20);
}

// Plus haut niveau, par pas de 5 dB, sans saturation ni volume excessif.
export function maxLevel(freq) {
  let level = SAFE_LEVEL;
  while (amplitude(freq, level) > 1) level -= 5;
  return level;
}

function earInput(ctx, ear) {
  const merger = ctx.createChannelMerger(2);
  const gain = ctx.createGain();
  gain.connect(merger, 0, ear === 'L' ? 0 : 1);
  merger.connect(ctx.destination);
  return { gain, merger };
}

const CURVE = Float32Array.from({ length: 65 }, (_, i) => (1 - Math.cos((Math.PI * i) / 64)) / 2);

export function scheduleTone(ctx, { freq, level, ear, when }) {
  const { gain, merger } = earInput(ctx, ear);
  const osc = ctx.createOscillator();
  osc.frequency.value = freq;
  const amp = amplitude(freq, level);
  const up = CURVE.map((v) => v * amp);
  const down = up.slice().reverse();
  gain.gain.setValueAtTime(0, 0);
  for (let i = 0; i < TONE.pulses; i++) {
    const t = when + i * (TONE.on + TONE.off);
    gain.gain.setValueCurveAtTime(up, t, TONE.ramp);
    gain.gain.setValueCurveAtTime(down, t + TONE.on - TONE.ramp, TONE.ramp);
  }
  osc.connect(gain);
  osc.start(when);
  osc.stop(when + TONE_DURATION + 0.05);
  osc.onended = () => merger.disconnect();
  return () => {
    try { osc.stop(); } catch { /* déjà arrêté */ }
    merger.disconnect();
  };
}

// Bruit large bande modulé, proche de deux paumes frottées vivement.
export function rubbingNoise(ctx) {
  const seconds = 3;
  const strokes = 5; // allers simples par seconde
  const n = Math.round(ctx.sampleRate * seconds);
  const buffer = ctx.createBuffer(1, n, ctx.sampleRate);
  const d = buffer.getChannelData(0);
  const lowpass = 1 - Math.exp((-2 * Math.PI * 6000) / ctx.sampleRate);
  const highpass = 1 - Math.exp((-2 * Math.PI * 600) / ctx.sampleRate);
  let a = 0, b = 0, sum = 0;
  for (let i = 0; i < n; i++) {
    a += lowpass * (Math.random() * 2 - 1 - a);
    b += highpass * (a - b);
    const stroke = Math.abs(Math.sin((Math.PI * strokes * i) / ctx.sampleRate));
    d[i] = (a - b) * (0.15 + 0.85 * stroke);
    sum += d[i] * d[i];
  }
  const k = 10 ** (NOISE_DBFS / 20) / Math.sqrt(sum / n);
  for (let i = 0; i < n; i++) d[i] *= k;
  return buffer;
}

export class Player {
  ctx = null;
  swapped = false; // casque porté à l'envers
  #stop = null;

  // À appeler depuis un geste de l'utilisateur (règle des navigateurs).
  async unlock() {
    if (navigator.audioSession) navigator.audioSession.type = 'playback'; // iOS : ignore le mode silencieux
    this.ctx ??= new (window.AudioContext || window.webkitAudioContext)();
    if (this.ctx.state !== 'running') await this.ctx.resume();
  }

  stop() {
    this.#stop?.();
    this.#stop = null;
  }

  tone(freq, level, ear) {
    this.stop();
    if (this.swapped) ear = ear === 'L' ? 'R' : 'L';
    this.#stop = scheduleTone(this.ctx, { freq, level, ear, when: this.ctx.currentTime + 0.03 });
  }

  // ear : 'L', 'R' ou null pour les deux
  noise(ear = null, seconds = null) {
    this.stop();
    const src = this.ctx.createBufferSource();
    src.buffer = this.#noiseBuffer ??= rubbingNoise(this.ctx);
    src.loop = true;
    const out = ear ? earInput(this.ctx, ear) : null;
    src.connect(out ? out.gain : this.ctx.destination);
    src.start();
    if (seconds) src.stop(this.ctx.currentTime + seconds);
    this.#stop = () => {
      try { src.stop(); } catch { /* déjà arrêté */ }
      src.disconnect();
      out?.merger.disconnect();
    };
  }
  #noiseBuffer = null;
}
