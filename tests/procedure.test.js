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
