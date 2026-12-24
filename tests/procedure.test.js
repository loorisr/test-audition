import test from 'node:test';
import assert from 'node:assert/strict';
import { ThresholdSearch } from '../js/procedure.js';
import { amplitude, maxLevel } from '../js/audio.js';
import { earSummary, findings, reliability } from '../js/analysis.js';

function run(hears, opts) {
  const s = new ThresholdSearch({ min: 0, max: 80, ...opts });
  while (!s.done) s.answer(hears(s.level));
  return s;
}

test('retrouve le seuil exact d’un auditeur constant, quel que soit le départ', () => {
  for (let start = 30; start <= 80; start += 5)
    for (let threshold = 5; threshold <= 80; threshold += 5) {
      const s = run((l) => l >= threshold, { start });
      assert.deepEqual(s.result, { level: threshold, status: 'ok' }, `départ ${start}, seuil ${threshold}`);
    }
});

test('plancher et absence de réponse', () => {
  assert.deepEqual(run(() => true).result, { level: 0, status: 'floor' });
  assert.deepEqual(run(() => false).result, { level: 80, status: 'none' });
});

test('auditeur variable : erreur moyenne faible et toujours une fin', () => {
  let err = 0;
  const n = 2000;
  for (let i = 0; i < n; i++) {
    const s = run((l) => Math.random() < 1 / (1 + Math.exp(-(l - 32) / 2)));
    assert.ok(s.trials <= 30);
    err += s.result.level - 32;
  }
  assert.ok(Math.abs(err / n) < 4, `biais ${err / n}`);
});

test('aucune fréquence ne sature', () => {
  for (const f of [250, 500, 1000, 2000, 3000, 4000, 6000, 8000]) {
    assert.ok(maxLevel(f) >= 70);
    assert.ok(amplitude(f, maxLevel(f)) <= 1);
  }
});

const ear = (o) => Object.fromEntries(Object.entries(o).map(([f, level]) => [f, { level, status: 'ok' }]));
const flat = (v) => ear({ 500: v, 1000: v, 2000: v, 4000: v });

test('classes BIAP aux bornes', () => {
  assert.equal(earSummary(flat(20)).grade, 0);
  assert.equal(earSummary(ear({ 500: 20, 1000: 20, 2000: 20, 4000: 25 })).grade, 1); // 21,25 -> 22
  assert.equal(earSummary(flat(40)).grade, 1);
  assert.equal(earSummary(flat(45)).grade, 2);
  assert.equal(earSummary(flat(75)).grade, 3);
});

test('asymétrie, aigus et fiabilité', () => {
  const base = { catchTrials: 6, falseAlarms: 0, stray: 0, trials: 60, retest: null };
  const rec = { ...base, ears: { R: flat(10), L: flat(30) } };
  assert.ok(findings(rec).messages.some((m) => m.includes('20 dB') && m.includes('gauche')));
  assert.ok(reliability(rec).ok);
  assert.ok(!reliability({ ...rec, falseAlarms: 3 }).ok);
  const steep = ear({ 500: 5, 1000: 10, 2000: 20, 4000: 45 });
  assert.ok(findings({ ...base, ears: { R: steep, L: steep } }).messages.some((m) => m.includes('aigus')));
});

const F = [250, 500, 1000, 2000, 3000, 4000, 6000, 8000];
const full = (...levels) => ear(Object.fromEntries(F.map((f, i) => [f, levels[i]])));
const good = full(5, 5, 5, 5, 5, 5, 5, 5);
const read = (R, L) => findings({ ears: { R, L } });
const says = (r, text) => r.messages.some((m) => m.includes(text));

test('audition normale : un seul message, rassurant', () => {
  const r = read(good, full(10, 10, 5, 15, 20, 20, 25, 20));
  assert.equal(r.messages.length, 1);
  assert.ok(says(r, 'normale, des deux côtés'));
});

test('perte dans les graves d’une seule oreille : pas de faux « normal »', () => {
  const r = read(full(55, 50, 10, 5, 5, 5, 5, 5), good);
  assert.equal(r.summaries.R.grade, 0); // la moyenne seule ne la voit pas
  assert.deepEqual(r.summaries.R.weak, [250, 500]);
  assert.notEqual(r.summaries.R.label, 'Audition normale');
  assert.ok(!says(r, 'des deux côtés.'));
  assert.ok(says(r, '250 et 500 Hz, jusqu’à 55 dB'));
  assert.ok(says(r, 'la droite entend moins bien'));
});

test('creux isolé à 4 000 Hz signalé', () => {
  const notch = full(5, 5, 5, 5, 15, 50, 20, 5);
  const r = read(notch, notch);
  assert.ok(!says(r, 'audition normale, des deux côtés'));
  assert.equal(r.messages.filter((m) => m.includes('jusqu’à 50 dB')).length, 2);
});

test('aigus : profil habituel seulement si les deux oreilles sont touchées de façon semblable', () => {
  const high = full(5, 5, 5, 10, 30, 45, 60, 65);
  assert.ok(says(read(high, high), 'profil habituel'));
  const one = read(good, high);
  assert.ok(!says(one, 'profil habituel'));
  assert.ok(says(one, 'd’un seul côté (oreille gauche)'));
  assert.ok(says(one, 'la gauche entend moins bien'));
  assert.ok(!says(read(high, full(5, 5, 5, 10, 60, 75, 80, 80)), 'profil habituel'));
});

test('écart d’au moins 40 dB : l’oreille opposée a pu répondre', () => {
  assert.ok(says(read(full(50, 50, 55, 55, 55, 60, 60, 60), good), 'à la place de l’autre'));
  assert.ok(!says(read(full(30, 30, 30, 30, 30, 30, 30, 30), good), 'à la place de l’autre'));
});

test('volume insuffisant signalé dans la fiabilité', () => {
  const rec = { catchTrials: 6, falseAlarms: 0, stray: 0, trials: 60, retest: null, ears: { R: good, L: good } };
  assert.ok(reliability({ ...rec, lowVolume: false }).ok);
  assert.ok(!reliability({ ...rec, lowVolume: true }).ok);
});

test('réponses incohérentes : une réponse isolée à bas niveau ne fixe pas le seuil', () => {
  // Générateur déterministe : seuil réel 50 dB, pente douce, 10 % de réponses au hasard.
  let seed = 1;
  const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
  const levels = [];
  for (let i = 0; i < 20000; i++) {
    const s = run((l) => random() < 0.1 + 0.8 / (1 + Math.exp(-(l - 50) / 8)));
    if (s.result.status === 'unstable') levels.push(s.result.level);
  }
  const mean = levels.reduce((a, b) => a + b, 0) / levels.length;
  const low = levels.filter((l) => l <= 30).length / levels.length;
  assert.ok(levels.length > 200, `${levels.length} abandons`);
  assert.ok(Math.abs(mean - 50) < 6, `moyenne ${mean}`);
  assert.ok(low < 0.1, `${low} trop bas`);
});
