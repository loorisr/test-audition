// Audiogramme SVG, aux conventions cliniques : graves à gauche, sons faibles
// en haut, rond rouge pour l'oreille droite, croix bleue pour la gauche.
import { GRADES, EARS, EAR_NAME } from './analysis.js';

const NS = 'http://www.w3.org/2000/svg';
const FREQS = [250, 500, 1000, 2000, 3000, 4000, 6000, 8000];
const TOP = -10;
const BOTTOM = 90;

export const hz = (f) => `${f.toLocaleString('fr-FR')} Hz`;

export function levelText(t) {
  if (!t) return '–';
  if (t.status === 'none') return `> ${t.level} dB`;
  if (t.status === 'floor') return `≤ ${t.level} dB`;
  if (t.status === 'unstable') return `${t.level} dB, incertain`;
  return `${t.level} dB`;
}

function el(parent, name, attrs, text) {
  const n = document.createElementNS(NS, name);
  for (const k in attrs) n.setAttribute(k, attrs[k]);
  if (text != null) n.textContent = text;
  parent.append(n);
  return n;
}

export function drawAudiogram(svg, tip, ears) {
  const W = svg.clientWidth;
  if (!W) return;
  const narrow = W < 560;
  const H = narrow ? 400 : 480;
  const m = { t: 44, r: narrow ? 68 : 84, b: 12, l: 40 };
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.style.height = `${H}px`;
  svg.replaceChildren();

  const lo = Math.log2(250) - 0.35;
  const hi = Math.log2(8000) + 0.35;
  const x = (f) => m.l + ((Math.log2(f) - lo) / (hi - lo)) * (W - m.l - m.r);
  const y = (db) => m.t + ((db - TOP) / (BOTTOM - TOP)) * (H - m.t - m.b);
  const right = W - m.r;

  let from = TOP;
  GRADES.forEach((g, i) => {
    if (from >= BOTTOM) return;
    const to = Math.min(g.max, BOTTOM);
    el(svg, 'rect', { x: m.l, y: y(from), width: right - m.l, height: y(to) - y(from), class: `zone zone-${i}` });
    el(svg, 'text', { x: right + 10, y: (y(from) + y(to)) / 2 + 4, class: 'zone-name' }, g.zone);
    from = to;
  });
  for (let db = 0; db <= BOTTOM; db += 10) {
    el(svg, 'line', { x1: m.l, x2: right, y1: y(db), y2: y(db), class: 'grid' });
    if (db % 20 === 0) el(svg, 'text', { x: m.l - 8, y: y(db) + 4, 'text-anchor': 'end' }, db);
  }
  el(svg, 'text', { x: m.l - 8, y: 14, 'text-anchor': 'end' }, 'dB');
  el(svg, 'text', { x: right + 10, y: m.t - 12 }, 'Hz');
  for (const f of FREQS) {
    el(svg, 'line', { x1: x(f), x2: x(f), y1: m.t, y2: H - m.b, class: 'grid' });
    if (narrow && (f === 3000 || f === 6000)) continue;
    const label = W < 900 && f >= 1000 ? `${f / 1000}k` : f.toLocaleString('fr-FR');
    el(svg, 'text', { x: x(f), y: m.t - 12, 'text-anchor': 'middle' }, label);
  }

  const cross = el(svg, 'line', { y1: m.t, y2: H - m.b, class: 'cross', visibility: 'hidden' });

  for (const ear of EARS) {
    const g = el(svg, 'g', { class: `ear-${ear}` });
    const measured = FREQS.filter((f) => ears[ear][f]);
    let d = '';
    let pen = false;
    for (const f of measured) {
      const t = ears[ear][f];
      if (t.status === 'none') { pen = false; continue; } // pas de seuil : ligne interrompue
      d += `${pen ? 'L' : 'M'}${x(f)} ${y(t.level)}`;
      pen = true;
    }
    if (d) el(g, 'path', { d, class: 'curve' });
    for (const f of measured) {
      const t = ears[ear][f];
      const cx = x(f), cy = y(t.level), r = 7;
      if (ear === 'R') el(g, 'circle', { cx, cy, r, class: 'mark' });
      else el(g, 'path', { d: `M${cx - r} ${cy - r}l${2 * r} ${2 * r}m0 ${-2 * r}l${-2 * r} ${2 * r}`, class: 'mark' });
      if (t.status === 'none') {
        const s = ear === 'R' ? -1 : 1; // flèche : non entendu à ce niveau
        el(g, 'path', { d: `M${cx + s * 6} ${cy + 6}l${s * 10} ${10}m0 -7v7h${-s * 7}`, class: 'mark' });
      }
    }
  }

  const freqs = FREQS.filter((f) => EARS.some((e) => ears[e][f]));
  const hide = () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); };
  const show = (ev) => {
    const px = ev.clientX - svg.getBoundingClientRect().left;
    const f = freqs.reduce((a, b) => (Math.abs(x(b) - px) < Math.abs(x(a) - px) ? b : a));
    cross.setAttribute('x1', x(f));
    cross.setAttribute('x2', x(f));
    cross.setAttribute('visibility', 'visible');
    const title = document.createElement('strong');
    title.textContent = hz(f);
    tip.replaceChildren(title, ...EARS.map((e) => {
      const row = document.createElement('span');
      row.className = `key key-${e}`;
      row.textContent = `${EAR_NAME[e]} : ${levelText(ears[e][f])}`;
      return row;
    }));
    tip.hidden = false;
    const w = tip.offsetWidth;
    const left = x(f) + 14 + w > W ? x(f) - 14 - w : x(f) + 14;
    tip.style.left = `${Math.max(0, left)}px`;
    tip.style.top = `${m.t + 8}px`;
  };
  svg.onpointermove = show;
  svg.onpointerdown = show;
  svg.onpointerleave = hide;
}
