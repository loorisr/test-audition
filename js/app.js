import { Player } from './audio.js';
import { Session, Aborted } from './session.js';
import { drawAudiogram, hz, levelText } from './audiogram.js';
import { EARS, EAR_NAME, findings, reliability } from './analysis.js';

const $ = (id) => document.getElementById(id);
const player = new Player();
let session = null;
let current = null; // résultat affiché

/* ---------- Navigation ---------- */

function show(id) {
  player.stop();
  setNoise(false);
  if (id === 'home') renderHistory();
  if (id === 'prepare') resetVolume();
  if (id === 'sides') resetSides();
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  scrollTo(0, 0);
  $(id).querySelector('h1').focus({ preventScroll: true });
}
for (const b of document.querySelectorAll('[data-go]')) b.addEventListener('click', () => show(b.dataset.go));

/* ---------- Volume ---------- */

function setNoise(on) {
  $('noise').setAttribute('aria-pressed', on);
  $('noise').textContent = on ? 'Arrêter le bruit' : 'Écouter le bruit de référence';
}
$('noise').addEventListener('click', async () => {
  const on = $('noise').getAttribute('aria-pressed') !== 'true';
  if (on) {
    await player.unlock();
    player.noise();
    for (const b of ['volume-ok', 'volume-low']) $(b).disabled = false;
    $('volume-hint').hidden = true;
  } else player.stop();
  setNoise(on);
});

// Sans écoute du bruit de référence, les niveaux mesurés n'ont aucun sens.
let lowVolume = false;
function resetVolume() {
  lowVolume = false;
  for (const b of ['volume-ok', 'volume-low']) $(b).disabled = true;
  $('volume-hint').hidden = false;
  $('volume-help').replaceChildren();
}
$('volume-ok').addEventListener('click', () => {
  lowVolume = false;
  show('sides');
});
$('volume-low').addEventListener('click', () => {
  const go = node('button', 'Continuer quand même');
  go.addEventListener('click', () => {
    lowVolume = true;
    show('sides');
  });
  $('volume-help').replaceChildren(
    node('p', 'Vérifiez que la limite de volume de votre appareil est désactivée et que le volume du casque lui-même est au maximum, ou essayez un autre casque. Sinon, le test exagérera la perte ; le résultat le signalera.'),
    go,
  );
});

/* ---------- Vérification des côtés ---------- */

let side = 'L';
function resetSides() {
  player.swapped = false;
  side = Math.random() < 0.5 ? 'L' : 'R';
  $('side-play').textContent = 'Écouter';
  $('side-answers').hidden = true;
  $('side-message').textContent = '';
  $('start').disabled = true;
}
$('side-play').addEventListener('click', async () => {
  await player.unlock();
  player.noise(side, 2);
  $('side-play').textContent = 'Réécouter';
  $('side-answers').hidden = false;
});
$('side-answers').addEventListener('click', (e) => {
  const answer = e.target.dataset.side;
  if (!answer) return;
  player.stop();
  let ok = false;
  let text;
  if (answer === 'both') {
    text = 'Le son ne devrait arriver que d’un côté. Désactivez l’audio mono ou spatial dans les réglages de votre appareil, puis réécoutez.';
  } else if (answer === 'none') {
    side = side === 'L' ? 'R' : 'L';
    text = 'Vérifiez le branchement, puis réécoutez : le bruit passera cette fois dans l’autre oreille.';
  } else {
    ok = true;
    player.swapped = answer !== side;
    text = player.swapped
      ? 'Votre casque semble porté à l’envers. Gardez-le ainsi : nous avons inversé les côtés pour le test.'
      : 'C’est bien ce côté. Tout est prêt.';
  }
  $('side-message').textContent = text;
  $('start').disabled = !ok;
  if (ok) {
    $('side-answers').hidden = true;
    $('start').focus();
  }
});

/* ---------- Test ---------- */

function stage(name) {
  for (const s of ['intro', 'press', 'pause']) $(`stage-${s}`).hidden = s !== name;
  $('pause').hidden = name !== 'press';
}

let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on) wakeLock = await navigator.wakeLock?.request('screen');
    else { await wakeLock?.release(); wakeLock = null; }
  } catch { /* facultatif */ }
}

let introResolve = null;
const hooks = {
  earStart(ear, isFirst) {
    $('test').dataset.ear = ear;
    $('test-ear').textContent = EAR_NAME[ear];
    $('test-count').textContent = '';
    $('intro-text').textContent = isFirst
      ? 'Vous allez entendre des séries de trois bips, de plus en plus faibles. Il y a de longs silences : c’est normal.'
      : 'Première oreille terminée. Faites une courte pause si vous le souhaitez, sans toucher au volume.';
    stage('intro');
    $('go').focus();
    return new Promise((r) => { introResolve = r; });
  },
  progress({ index, count, done, total }) {
    $('test-count').textContent = `Son ${index + 1} sur ${count}`;
    $('bar').value = done / total;
  },
};

async function startTest() {
  await player.unlock();
  const options = new FormData($('options'));
  $('bar').value = 0;
  show('test');
  keepAwake(true);
  session = new Session({ player, mode: options.get('mode'), firstEar: options.get('ear'), hooks });
  try {
    const record = { ...(await session.run()), lowVolume };
    save(record);
    showResult(record);
  } catch (e) {
    if (!(e instanceof Aborted)) throw e;
    show('home');
  } finally {
    session = null;
    keepAwake(false);
  }
}
$('start').addEventListener('click', startTest);
$('side-skip').addEventListener('click', startTest);
$('go').addEventListener('click', async () => {
  await player.unlock();
  stage('press');
  $('heard').focus();
  introResolve();
});

const testing = () => session && !$('stage-press').hidden;

// pointerdown plutôt que click : la réponse compte dès l'appui.
$('heard').addEventListener('pointerdown', () => session?.press());
$('heard').addEventListener('click', (e) => { if (e.detail === 0) session?.press(); }); // lecteurs d'écran
$('heard').addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('keydown', (e) => {
  // Entrée maintenue : le navigateur répéterait le clic, donc la réponse.
  if (session && e.key === 'Enter' && e.repeat) e.preventDefault();
  if (e.code !== 'Space' || !testing() || $('test').querySelector('header').contains(e.target)) return;
  e.preventDefault();
  if (e.repeat) return;
  $('heard').classList.add('down');
  session.press();
});
addEventListener('keyup', (e) => {
  if (e.code !== 'Space') return;
  $('heard').classList.remove('down');
  if (testing() && e.target === $('heard')) e.preventDefault();
});

function pauseTest(text) {
  if (!testing()) return;
  session.pause();
  $('pause-text').textContent = text;
  stage('pause');
  $('resume').focus();
}
$('pause').addEventListener('click', () => pauseTest('Test en pause. Ne modifiez pas le volume.'));
$('resume').addEventListener('click', async () => {
  await player.unlock();
  keepAwake(true);
  stage('press');
  $('heard').focus();
  session.resume();
});
$('quit').addEventListener('click', () => {
  pauseTest('Test en pause.');
  if (!confirm('Arrêter le test ? Les mesures en cours seront perdues.')) return;
  session.abort();
  introResolve?.();
});
addEventListener('beforeunload', (e) => {
  if (!session) return;
  e.preventDefault();
  e.returnValue = ''; // anciens navigateurs
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    pauseTest('Test mis en pause parce que la page n’était plus affichée.');
    if (!$('volume').hidden) { player.stop(); setNoise(false); }
  }
});
navigator.mediaDevices?.addEventListener?.('devicechange', () =>
  pauseTest('Un appareil audio a changé. Vérifiez votre casque ; si le volume a bougé, recommencez le test.'));

/* ---------- Résultat ---------- */

const formatDate = (iso) => new Date(iso).toLocaleString('fr-FR', { dateStyle: 'long', timeStyle: 'short' });
const avgText = (s) => (s.atLeast ? `≥ ${s.avg}` : `${s.avg}`);

function node(tag, text, className) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  if (className) n.className = className;
  return n;
}

function showResult(record) {
  current = record;
  const { summaries, messages } = findings(record);
  $('result-meta').textContent = `Test ${record.mode === 'quick' ? 'rapide' : 'complet'} du ${formatDate(record.date)}`;

  $('ears').replaceChildren(...EARS.map((e) => {
    const s = summaries[e];
    const box = node('div', null, e);
    const avg = node('p', avgText(s), 'avg');
    avg.append(node('small', ' dB'));
    box.append(node('p', `${EAR_NAME[e]}, seuil moyen`), avg, node('p', s.label + (s.atLeast ? ' au moins' : ''), 'grade'));
    return box;
  }));

  $('messages').replaceChildren(...messages.map((m) => node('p', m)));

  const rel = reliability(record);
  if (rel.ok) $('reliability').replaceChildren(node('p', 'Vos réponses ont été cohérentes tout au long du test.'));
  else {
    const list = node('ul');
    list.append(...rel.reasons.map((r) => node('li', r)));
    $('reliability').replaceChildren(node('p', 'À interpréter avec prudence. Refaites le test au calme si possible :'), list);
  }

  $('table').replaceChildren(...measuredFreqs(record).map((f) => {
    const tr = node('tr');
    const th = node('th', hz(f));
    th.scope = 'row';
    tr.append(th, ...EARS.map((e) => node('td', levelText(record.ears[e][f]))));
    return tr;
  }));

  show('result');
  draw();
}

const measuredFreqs = (record) => Object.keys(record.ears.R).map(Number).sort((a, b) => a - b);
const draw = () => { if (current && !$('result').hidden) drawAudiogram($('audiogram'), $('tip'), current.ears); };

let drawnWidth = 0;
new ResizeObserver(([entry]) => {
  if (entry.contentRect.width === drawnWidth) return;
  drawnWidth = entry.contentRect.width;
  draw();
}).observe($('audiogram').parentElement);

$('print').addEventListener('click', () => print());
$('csv').addEventListener('click', () => {
  const rows = [['frequence_hz', 'oreille', 'seuil_db_hl', 'statut']];
  const status = { ok: 'mesuré', floor: 'seuil inférieur ou égal', none: 'non entendu', unstable: 'incertain' };
  for (const e of EARS)
    for (const f of measuredFreqs(current)) {
      const t = current.ears[e][f];
      rows.push([f, e === 'R' ? 'droite' : 'gauche', t.level, status[t.status]]);
    }
  const a = document.createElement('a');
  const blob = new Blob(['\ufeff' + rows.map((r) => r.join(';')).join('\r\n')], { type: 'text/csv' });
  a.href = URL.createObjectURL(blob);
  a.download = `audiogramme-${current.date.slice(0, 10)}.csv`;
  a.click();
  setTimeout(URL.revokeObjectURL, 1000, a.href);
});

/* ---------- Historique (local uniquement) ---------- */

const KEY = 'test-audition.v1';
function load() {
  try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; }
}
function store(list) {
  try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* navigation privée */ }
}
const save = (record) => store([record, ...load()].slice(0, 50));

function renderHistory() {
  const list = load();
  $('history').hidden = !list.length;
  $('history-list').replaceChildren(...list.map((r) => {
    const { summaries: s } = findings(r);
    const li = node('li');
    const open = node('button', 'Voir');
    open.addEventListener('click', () => showResult(r));
    const del = node('button', 'Supprimer', 'link');
    del.addEventListener('click', () => {
      if (!confirm(`Supprimer le test du ${formatDate(r.date)} ?`)) return;
      store(load().filter((x) => x.date !== r.date));
      renderHistory();
    });
    li.append(
      node('b', formatDate(r.date)),
      ...EARS.map((e) => node('span', `${e === 'R' ? 'Droite' : 'Gauche'} ${avgText(s[e])} dB`, `key key-${e}`)),
      open, del,
    );
    return li;
  }));
}

renderHistory();
