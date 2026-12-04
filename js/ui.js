

// All DOM work lives here. DOM events become bus events ("ui:*"); game events are rendered.
import { bus } from './eventBus.js';
import { rankFor, nextRank, starsFor } from './rank.js';
import { fishAvatar, COLOURS } from './avatar.js';
import { strength } from './strength.js';
const $ = id => document.getElementById(id);
const el = (tag, cls, text) => Object.assign(document.createElement(tag), { className: cls || '', textContent: text ?? '' });
const screens = [...document.querySelectorAll('main > section')];
const fd = f => Object.fromEntries(new FormData(f));
const fmt = s => Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0');

export function show(name) {
  document.querySelectorAll('.err').forEach(e => e.textContent = '');
  screens.forEach(s => s.hidden = s.id !== name);
  if (name === 'welcome' || name === 'dashboard') {                // do not leave typed passwords on the page
    $('loginForm').reset(); $('registerForm').reset(); $('meterFill').style.width = '0'; $('meterText').textContent = '';
  }
  if (name === 'profile' || name === 'leaderboard') document.documentElement.scrollTop = 0;
  document.body.classList.toggle('on-welcome', name === 'welcome');   // the start screen has no header bar
  bus.emit('screen:' + name);
}

document.addEventListener('click', e => {                         // one delegated click listener
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.go) show(b.dataset.go);
  if (b.dataset.evt) bus.emit('ui:' + b.dataset.evt);
  if (b.dataset.colour) bus.emit('ui:colour', b.dataset.colour);
});
const onSubmit = (id, evt, get) => $(id).addEventListener('submit', e => { e.preventDefault(); bus.emit(evt, get(e.target)); });
onSubmit('loginForm', 'ui:login', fd);
onSubmit('registerForm', 'ui:register', fd);
onSubmit('setupForm', 'ui:start', fd);
onSubmit('answerForm', 'ui:answer', () => [...document.querySelectorAll('#pics select')].map(s => s.value));
bus.on('ui:error', ({ where, msg }) => $(where + 'Err').textContent = msg);
// live password strength meter (input event)
$('registerForm').elements.p.addEventListener('input', e => {
  const r = strength(e.target.value);
  $('meterFill').style.width = r.score * 20 + '%'; $('meterFill').className = 's' + r.score;
  $('meterText').textContent = r.score ? 'Password strength: ' + r.label : '';
});

const TIPS = ['Warm up on Easy: two pictures and a full minute.', 'Multiplying makes big targets, subtracting makes small ones. Division can shrink them too.',
  'Every second left adds to your score, so answer fast but not wildly.', 'Play on different days to grow your daily streak.',
  'A wrong answer resets your streak, so take a breath before you check.', 'Hard mode has four pictures. Count carefully!'];

export function renderTeaser(users) {
  const top = [...users].sort((a, b) => b.points - a.points)[0];
  $('teaser').textContent = top && top.points > 0 ? 'Top player: ' + top.name + ' with ' + top.points + ' pearls' : 'Nobody is on the leaderboard yet. Be the first!';
}

export function renderDashboard(name, u) {
  $('tip').textContent = TIPS[Math.floor(Math.random() * TIPS.length)];
  $('mascotImg').src = fishAvatar(u.colour);
  $('name').textContent = name; $('pts').textContent = u.points; $('streak').textContent = u.streak; $('rank').textContent = rankFor(u.points);
  const n = nextRank(u.points);
  $('nextTxt').textContent = n.name ? n.need + ' pearls to reach ' + n.name : 'You have reached the top rank!';
  $('nextFill').style.width = n.pct + '%';
}

export function renderLeaderboard(users, me) {
  const top = [...users].sort((a, b) => b.points - a.points);
  $('lbRows').replaceChildren(...top.map((p, i) => {
    const tr = el('tr', p.name === me ? 'me' : '');
    [i + 1, p.name, rankFor(p.points), p.points, p.streak].forEach((v, col) => {
      const td = el('td'); if (col === 0 && i < 3) td.append(el('span', 'medal m' + (i + 1), v)); else if (col === 1) { const a = el('img', 'avatar-sm'); a.src = fishAvatar(p.colour); a.alt = ''; td.append(a, ' ' + v); } else td.textContent = v; tr.append(td);
    });
    return tr;
  }));
}

export function renderProfile(name, u, place) {
  $('avatarImg').src = fishAvatar(u.colour); $('pName').textContent = name; $('pRank').textContent = rankFor(u.points) + ' · ' + u.points + ' pearls';
  $('pMissions').textContent = u.missions || 0; $('pPlace').textContent = '#' + place;
  $('swatches').replaceChildren(...COLOURS.map(c => {
    const b = el('button', 'swatch' + (c === (u.colour || COLOURS[0]) ? ' on' : '')); b.type = 'button'; b.style.background = c; b.dataset.colour = c;
    b.setAttribute('aria-label', 'Fish colour ' + c); return b;
  }));
}

export function renderProgress(hist, u) {
  const ok = hist.filter(h => h.result === 'correct').length;
  const acc = hist.length ? Math.round(100 * ok / hist.length) : 0;
  $('pStats').replaceChildren(...[['Pearls', u.points], ['Rounds', hist.length], ['Correct', ok], ['Accuracy', acc + '%'], ['Streak', u.streak]]
    .map(([k, v]) => { const d = el('div'); d.append(el('b', '', v), el('span', '', k)); return d; }));
  $('dots').replaceChildren(...hist.slice(0, 10).reverse().map(h => Object.assign(el('span', 'dot ' + h.result), { title: h.result })));
  $('pRows').replaceChildren(...hist.slice(0, 30).map(h => {
    const tr = el('tr');
    [h.date, h.level, null, h.points].forEach((v, col) => {
      const td = el('td');
      if (col === 2) td.append(el('span', 'pill ' + h.result, h.result === 'timeup' ? 'time up' : h.result)); else td.textContent = v;
      tr.append(td);
    });
    return tr;
  }));
}

function countUp(node, to) {                                        // small reward animation
  node.textContent = 0; if (!to) return;
  let n = 0; const step = Math.max(1, Math.ceil(to / 25));
  const id = setInterval(() => { n = Math.min(to, n + step); node.textContent = n; if (n === to) clearInterval(id); }, 30);
}

bus.on('round:loading', () => { $('prompt').textContent = 'Loading puzzle…'; $('pics').replaceChildren(el('div', 'spinner')); });
let total = 1;
bus.on('round:ready', r => {
  total = r.left; $('barFill').style.width = '100%'; $('offline').hidden = !r.offline;
  $('prompt').textContent = r.prompt; $('target').textContent = r.target; $('round').textContent = r.n + ' / ' + r.total; $('score').textContent = r.score;
  $('timer').textContent = fmt(r.left); $('timer').classList.remove('warn');
  const kids = [];                                                  // picture, operator menu, picture, ...
  r.images.forEach((src, i) => {
    kids.push(Object.assign(new Image(), { src, alt: 'Fish picture ' + (i + 1) }));
    if (i < r.gaps) { const sel = document.createElement('select'); sel.setAttribute('aria-label', 'Operator ' + (i + 1));
      r.ops.forEach(o => sel.add(new Option(o, o))); kids.push(sel); }
  });
  $('pics').replaceChildren(...kids);
});
bus.on('timer:tick', s => { $('barFill').style.width = Math.max(0, 100 * s / total) + '%'; $('timer').textContent = fmt(s); $('timer').classList.toggle('warn', s <= 5); });
bus.on('round:ended', r => {
  const won = r.result === 'correct';
  $('result').className = 'panel ' + (won ? 'win' : 'lose');
  $('verdict').textContent = won ? 'Correct!' : r.result === 'timeup' ? "Time's up!" : 'Not quite';
  $('solution').textContent = won ? 'Nice counting. Keep that streak going!' : 'One solution was ' + r.answer;
  countUp($('rPts'), r.points); $('rStreak').textContent = r.streak; $('rScore').textContent = r.score;
  $('nextBtn').hidden = r.last; $('againBtn').hidden = !r.last; $('summary').hidden = !r.last;
  if (r.last) { const st = starsFor(r.correct, r.rounds); $('summary').textContent = '★'.repeat(st) + '☆'.repeat(3 - st) + '  Mission complete: ' + r.correct + ' of ' + r.rounds + ' correct'; }
  show('result');
});
