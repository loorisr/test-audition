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

export function earSummary(ear) {
  const avg = Math.ceil(mean(ear, PTA_FREQS));
  return {
    avg,
    atLeast: PTA_FREQS.some((f) => ear[f].status === 'none'),
    grade: GRADES.findIndex((g) => avg <= g.max),
  };
}

export function reliability(rec) {
  const reasons = [];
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
  const diff = Math.abs(s.R.avg - s.L.avg);

  if (worst === 0)
    out.push('Vos seuils moyens restent dans la zone d’une audition normale, des deux côtés.');
  else if (worst === 1)
    out.push('Le test suggère une perte légère. À ce stade, on suit souvent mal une conversation dans le bruit ou une voix basse. Un bilan chez un médecin ORL permettrait de le confirmer.');
  else
    out.push('Le test suggère une perte qui peut gêner les conversations courantes. Prenez rendez-vous avec un médecin ORL pour un bilan auditif complet.');

  if (diff >= 15)
    out.push(`Vos deux oreilles diffèrent de ${diff} dB en moyenne : la ${s.R.avg > s.L.avg ? 'droite' : 'gauche'} entend moins bien. Une différence nette entre les deux côtés mérite un avis médical, même si elle ne vous gêne pas.`);

  const drop = EARS.filter((e) => {
    const low = mean(rec.ears[e], [500, 1000]);
    const high = mean(rec.ears[e], [3000, 4000, 6000, 8000]);
    return high > 25 && high - low >= 20;
  });
  if (drop.length)
    out.push(`Les sons aigus sont moins bien perçus que les graves (${drop.map((e) => EAR_NAME[e].toLowerCase()).join(' et ')}). C’est le profil habituel de l’âge ou de l’exposition au bruit ; il touche surtout les consonnes comme s, f ou ch.`);
  return { summaries: s, messages: out };
}
