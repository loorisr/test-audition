// Déroulé du test : enchaîne oreilles, fréquences et présentations.
import { ThresholdSearch } from './procedure.js';
import { MIN_LEVEL, maxLevel, TONE_DURATION } from './audio.js';

export const MODES = {
  quick: { freqs: [1000, 2000, 4000, 500], retest: false },
  // 1 000 Hz est mesuré deux fois pour contrôler la constance des réponses.
  full: { freqs: [1000, 2000, 3000, 4000, 6000, 8000, 1000, 500, 250], retest: true },
};

export const TIMING = {
  gapMin: 1000, // silence aléatoire entre deux sons
  gapMax: 2600,
  window: TONE_DURATION * 1000 + 1200, // délai pour répondre
  tooFast: 120, // une réaction plus rapide est une anticipation
  debounce: 350,
  catchRate: 0.12, // part de présentations silencieuses
};

export class Aborted extends Error {}

const now = () => performance.now();

export class Session {
  #wake = null;
  #lastPress = -Infinity;
  #paused = false;
  #aborted = false;
  #resume = null;

  // hooks : earStart(ear, isFirst) -> Promise, progress({ ear, index, count, done, total })
  constructor({ player, mode, firstEar = 'R', hooks }) {
    Object.assign(this, { player, mode, hooks });
    this.order = firstEar === 'L' ? ['L', 'R'] : ['R', 'L'];
    this.stats = { trials: 0, catchTrials: 0, falseAlarms: 0, stray: 0 };
  }

  press() {
    if (this.#paused || now() - this.#lastPress < TIMING.debounce) return;
    this.#lastPress = now();
    this.#wake?.('press');
  }

  pause() {
    if (this.#paused || this.#aborted) return;
    this.#paused = true;
    this.player.stop();
    this.#wake?.('pause');
  }

  resume() {
    this.#paused = false;
    this.#resume?.();
  }

  abort() {
    this.#aborted = true;
    this.player.stop();
    this.#wake?.('abort');
    this.#resume?.();
  }

  // Attend ms millisecondes, ou moins si un événement survient.
  async #sleep(ms) {
    if (!this.#paused && !this.#aborted) {
      const why = await new Promise((resolve) => {
        const timer = setTimeout(resolve, ms, 'timeout');
        this.#wake = (reason) => { clearTimeout(timer); resolve(reason); };
      });
      this.#wake = null;
      if (why === 'press' || why === 'timeout') return why;
    }
    while (this.#paused && !this.#aborted) await new Promise((r) => { this.#resume = r; });
    if (this.#aborted) throw new Aborted();
    return 'pause';
  }

  // Une présentation. level === null : silence de contrôle. Renvoie « entendu ? ».
  async #present(freq, level, ear) {
    for (;;) {
      const gap = TIMING.gapMin + Math.random() * (TIMING.gapMax - TIMING.gapMin);
      const before = await this.#sleep(gap);
      if (before === 'press') this.stats.stray++;
      if (before !== 'timeout') continue;

      if (level !== null) this.player.tone(freq, level, ear);
      const start = now();
      const during = await this.#sleep(TIMING.window);
      if (during === 'pause') continue; // présentation annulée, on la rejoue
      if (during === 'press' && now() - start < TIMING.tooFast) {
        this.player.stop();
        this.stats.stray++;
        continue;
      }
      return during === 'press';
    }
  }

  async run() {
    const { freqs, retest } = MODES[this.mode];
    const ears = { R: {}, L: {} };
    const diffs = {};
    const total = freqs.length * 2;
    let done = 0;
    let sinceCatch = 0;

    for (const ear of this.order) {
      await this.hooks.earStart(ear, ear === this.order[0]);
      if (this.#aborted) throw new Aborted();
      let start = 40;
      for (const [index, freq] of freqs.entries()) {
        this.hooks.progress({ ear, index, count: freqs.length, done, total });
        const search = new ThresholdSearch({ start, min: MIN_LEVEL, max: maxLevel(freq) });
        while (!search.done) {
          if (sinceCatch >= 3 && Math.random() < TIMING.catchRate) {
            sinceCatch = 0;
            this.stats.catchTrials++;
            if (await this.#present(freq, null, ear)) this.stats.falseAlarms++;
          }
          sinceCatch++;
          this.stats.trials++;
          search.answer(await this.#present(freq, search.level, ear));
        }
        const previous = ears[ear][freq];
        if (previous) diffs[ear] = Math.abs(previous.level - search.result.level);
        // Seconde mesure : on garde la plus sûre, sinon la meilleure.
        const unsure = (t) => t.status === 'unstable';
        const better = previous && (unsure(previous) === unsure(search.result)
          ? search.result.level < previous.level
          : unsure(previous));
        if (!previous || better) ears[ear][freq] = search.result;
        start = Math.max(30, search.result.level + 15);
        done++;
      }
    }
    return { date: new Date().toISOString(), mode: this.mode, ears, ...this.stats, retest: retest ? diffs : null };
  }
}
