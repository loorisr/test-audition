// Interprétation des seuils : moyenne tonale, classes du BIAP, fiabilité.
import { STEP_UP } from './procedure.js';

export const EARS = ['R', 'L'];
export const EAR_NAME = { R: 'Oreille droite', L: 'Oreille gauche' };
const PTA_FREQS = [500, 1000, 2000, 4000];

// Bornes supérieures (dB HL) de la recommandation BIAP 02/1.
export const GRADES = [
  { max: 20, zone: 'Normale', label: 'Audition normale' },
  { max: 40, zone: 'Légère', label: 'Perte légère' },
  { max: 70, zone: 'Moyenne', label: 'Perte moyenne' },
  { max: 90, zone: 'Sévère', label: 'Perte sévère' },
  { max: Infinity, zone: 'Profonde', label: 'Perte profonde' },
];

// Un son non entendu au niveau maximal compte pour un pas de plus :
// la moyenne n'est alors qu'un minimum (atLeast).
const value = (t) => (t.status === 'none' ? t.level + STEP_UP : t.level);

function mean(ear, freqs) {
  const found = freqs.map((f) => ear[f]).filter(Boolean);
  if (!found.length) return null;
  return found.reduce((s, t) => s + value(t), 0) / found.length;
}

// Une moyenne normale peut cacher une perte limitée à quelques fréquences.
const WEAK = 30;

// Écarts entre oreilles, fréquence par fréquence.
const GAP_AVERAGE = 15; // sur la moyenne
const GAP_ADJACENT = 20; // sur deux fréquences voisines
const GAP_SINGLE = 30; // sur une seule fréquence
const GAP_CROSSOVER = 40; // la bonne oreille peut entendre à la place de l'autre

const freqsOf = (ear) => Object.keys(ear).map(Number).sort((a, b) => a - b);
const listFormat = new Intl.ListFormat('fr', { type: 'conjunction' });
const freqList = (freqs) => `${listFormat.format(freqs.map((f) => f.toLocaleString('fr-FR')))} Hz`;

export function earSummary(ear) {
  const avg = Math.ceil(mean(ear, PTA_FREQS));
  const grade = GRADES.findIndex((g) => avg <= g.max);
  const weak = grade === 0 ? freqsOf(ear).filter((f) => value(ear[f]) >= WEAK) : [];
  return {
    avg,
    atLeast: PTA_FREQS.some((f) => ear[f].status === 'none'),
    grade,
    weak, // fréquences nettement altérées malgré une moyenne normale
    label: weak.length ? 'Moyenne normale, mais perte sur certains sons' : GRADES[grade].label,
  };
}

function asymmetry(rec, s) {
  const freqs = freqsOf(rec.ears.R).filter((f) => rec.ears.L[f]);
  const gap = (f) => value(rec.ears.R[f]) - value(rec.ears.L[f]); // > 0 : la droite entend moins bien
  const wide = freqs.filter((f) => Math.abs(gap(f)) >= GAP_ADJACENT);
  const max = Math.max(...freqs.map((f) => Math.abs(gap(f))));
  const average = Math.abs(s.R.avg - s.L.avg);
  const adjacent = freqs.some((f, i) => i && Math.min(gap(f), gap(freqs[i - 1])) >= GAP_ADJACENT)
    || freqs.some((f, i) => i && Math.max(gap(f), gap(freqs[i - 1])) <= -GAP_ADJACENT);
  const sides = new Set(wide.map((f) => (gap(f) > 0 ? 'droite' : 'gauche')));
  return {
    average,
    wide,
    max,
    worse: sides.size === 1 ? [...sides][0] : null,
    crossover: freqs.filter((f) => Math.abs(gap(f)) >= GAP_CROSSOVER),
    present: average >= GAP_AVERAGE || adjacent || max >= GAP_SINGLE,
  };
}

export function reliability(rec) {
  const reasons = [];
  if (rec.lowVolume)
    reasons.push('le bruit de référence est resté trop faible malgré le volume au maximum : les pertes affichées sont probablement exagérées');
  if (rec.catchTrials && rec.falseAlarms / rec.catchTrials > 0.25 && rec.falseAlarms > 1)
    reasons.push(`vous avez répondu ${rec.falseAlarms} fois sur ${rec.catchTrials} alors qu’aucun son n’était joué`);
  if (rec.stray > Math.max(4, rec.trials * 0.1))
    reasons.push(`${rec.stray} appuis ont eu lieu en dehors des sons`);
  for (const e of EARS)
    if (rec.retest?.[e] > 10)
      reasons.push(`le son de contrôle à 1 000 Hz a donné ${rec.retest[e]} dB d’écart (${EAR_NAME[e].toLowerCase()})`);
  if (EARS.some((e) => Object.values(rec.ears[e]).some((t) => t.status === 'unstable')))
    reasons.push('certaines réponses étaient trop variables pour fixer un seuil net');
  return { ok: reasons.length === 0, reasons };
}

export function findings(rec) {
  const s = { R: earSummary(rec.ears.R), L: earSummary(rec.ears.L) };
  const out = [];
  const worst = Math.max(s.R.grade, s.L.grade);
  const asym = asymmetry(rec, s);
  const weakEars = EARS.filter((e) => s[e].weak.length);

  if (worst === 0 && !weakEars.length)
    out.push('Vos seuils moyens restent dans la zone d’une audition normale, des deux côtés.');
  else if (worst === 1)
    out.push('Le test suggère une perte légère. À ce stade, on suit souvent mal une conversation dans le bruit ou une voix basse. Un bilan chez un médecin ORL permettrait de le confirmer.');
  else if (worst > 1)
    out.push('Le test suggère une perte qui peut gêner les conversations courantes. Prenez rendez-vous avec un médecin ORL pour un bilan auditif complet.');

  for (const e of weakEars) {
    const { weak } = s[e];
    const level = Math.max(...weak.map((f) => rec.ears[e][f].level));
    out.push(`${EAR_NAME[e]} : la moyenne est normale, mais certains sons sont nettement moins bien perçus (${freqList(weak)}, jusqu’à ${level} dB). La moyenne ne reflète pas cette perte : demandez l’avis d’un médecin ORL.`);
  }

  if (asym.present) {
    const advice = 'Une différence nette entre les deux côtés mérite un avis médical, même si elle ne vous gêne pas.';
    if (asym.average >= GAP_AVERAGE)
      out.push(`Vos deux oreilles diffèrent de ${asym.average} dB en moyenne : la ${s.R.avg > s.L.avg ? 'droite' : 'gauche'} entend moins bien. ${advice}`);
    else
      out.push(`Vos deux oreilles diffèrent à ${freqList(asym.wide)}, jusqu’à ${asym.max} dB d’écart${asym.worse ? ` : la ${asym.worse} entend moins bien` : ''}. ${advice}`);
  }

  if (asym.crossover.length)
    out.push(`À ${asym.crossover.length === freqsOf(rec.ears.R).length ? 'toutes les fréquences' : freqList(asym.crossover)}, l’écart est si grand que la meilleure oreille a pu entendre le son à la place de l’autre. La perte réelle de l’oreille la plus faible peut donc être plus forte que celle affichée ; seul un professionnel peut la mesurer, en masquant la bonne oreille.`);

  const drop = EARS.filter((e) => {
    const low = mean(rec.ears[e], [500, 1000]);
    const high = mean(rec.ears[e], [3000, 4000, 6000, 8000]);
    return high > 25 && high - low >= 20;
  });
  if (drop.length) {
    const consonants = 'Cela touche surtout les consonnes comme s, f ou ch.';
    if (drop.length === 2)
      out.push(`Les sons aigus sont moins bien perçus que les graves, des deux côtés. ${consonants}${asym.present ? '' : ' C’est le profil habituel de l’âge ou de l’exposition au bruit.'}`);
    else if (asym.present)
      out.push(`Les sons aigus sont moins bien perçus d’un seul côté (${EAR_NAME[drop[0]].toLowerCase()}). L’âge et le bruit touchent en général les deux oreilles : faites rechercher la cause par un médecin ORL.`);
    else
      out.push(`Les sons aigus sont moins bien perçus que les graves (${EAR_NAME[drop[0]].toLowerCase()}). ${consonants}`);
  }
  return { summaries: s, messages: out };
}
