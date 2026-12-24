// Recherche du seuil auditif, d'après la méthode de Hughson-Westlake :
// on descend de 10 dB après un son entendu, on remonte de 5 dB après un son
// manqué. Le seuil est le plus petit niveau entendu deux fois en remontant.
// Module pur : ni son, ni DOM, ni minuterie.

export const STEP_DOWN = 10;
export const STEP_UP = 5;
const STEP_SEARCH = 20; // tant que rien n'a été entendu
const MAX_TRIALS = 30;

export class ThresholdSearch {
  constructor({ start = 40, min = 0, max = 80 } = {}) {
    this.min = min;
    this.max = max;
    this.level = Math.min(max, Math.max(min, start));
    this.trials = 0;
    this.everHeard = false;
    this.ascending = false; // le niveau courant a-t-il été atteint en remontant ?
    this.hits = new Map(); // niveau -> réponses comptant pour le seuil
    this.missesAtMax = 0;
    this.result = null; // { level, status: 'ok' | 'floor' | 'none' | 'unstable' }
  }

  get done() {
    return this.result !== null;
  }

  answer(heard) {
    if (this.done) return;
    this.trials++;
    if (heard) this.#heard();
    else this.#missed();
    if (!this.done && this.trials >= MAX_TRIALS) this.#giveUp();
  }

  #heard() {
    this.everHeard = true;
    const { level, min } = this;
    if (this.ascending || level === min) {
      const n = (this.hits.get(level) || 0) + 1;
      this.hits.set(level, n);
      if (n >= 2) {
        this.result = { level, status: level === min ? 'floor' : 'ok' };
        return;
      }
    }
    this.level = Math.max(min, level - STEP_DOWN);
    this.ascending = false;
  }

  #missed() {
    if (this.level === this.max && ++this.missesAtMax >= 2) {
      this.result = { level: this.max, status: 'none' };
      return;
    }
    this.level = Math.min(this.max, this.level + (this.everHeard ? STEP_UP : STEP_SEARCH));
    this.ascending = this.everHeard;
  }

  // Réponses trop incohérentes pour converger : meilleur candidat, signalé comme tel.
  #giveUp() {
    const levels = [...this.hits.keys()].sort((a, b) => a - b);
    this.result = { level: levels[0] ?? this.level, status: 'unstable' };
  }
}
