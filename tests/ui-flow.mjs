// AI-assisted: written with Claude (Anthropic), Nov 2026.
// Clicks through every screen in a simulated browser (jsdom), with the REAL server and a login cookie.
// Run once: npm install      Then: npm run test:ui
import { JSDOM, VirtualConsole } from 'jsdom';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);

process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brainboost-ui-')), 'brainboost.db');
process.env.LOGIN_LIMIT = '100000';
const fishMock = http.createServer((q, r) => { r.writeHead(200); r.end('iVBORmock,3'); });   // every picture has 3 fish
await new Promise(r => fishMock.listen(0, r));
process.env.UPSTREAM = 'http://127.0.0.1:' + fishMock.address().port + '/api.php?out=csv&base64=yes';
const app = require('../server/server.js').createServer();
await new Promise(r => app.listen(0, r));
const base = 'http://127.0.0.1:' + app.address().port;

// A fetch that keeps cookies, like a browser does (the HttpOnly login cookie is handled here, not by the page code).
const jar = {}, realFetch = globalThis.fetch;
globalThis.fetch = async (url, opts = {}) => {
  const headers = { ...(opts.headers || {}) }, c = Object.entries(jar).map(([k, v]) => k + '=' + v).join('; ');
  if (c) headers.cookie = c;
  const res = await realFetch(String(url).startsWith('http') ? url : base + url, { ...opts, headers });
  for (const sc of res.headers.getSetCookie()) { const [k, ...v] = sc.split(';')[0].split('='); if (/Max-Age=0/i.test(sc)) delete jar[k]; else jar[k] = v.join('='); }
  return res;
};

const errors = [], vc = new VirtualConsole(); vc.on('jsdomError', e => errors.push(String(e.message).slice(0, 100)));
const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').replace('<script type="module" src="js/main.js"></script>', '');
const w = new JSDOM(html, { url: base + '/', pretendToBeVisual: true, virtualConsole: vc }).window;
w.scrollTo = () => {};
Object.assign(globalThis, { window: w, document: w.document, Image: w.Image, Option: w.Option, FormData: w.FormData });

let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { cond ? ok++ : bad++; console.log((cond ? '  ok   ' : '  FAIL ') + name + (cond ? '' : '  -> ' + extra)); };
const $ = id => document.getElementById(id), wait = ms => new Promise(r => setTimeout(r, ms));
const until = async (fn, ms = 4000) => { const t = Date.now(); while (!fn()) { if (Date.now() - t > ms) return false; await wait(20); } return true; };
const visible = () => [...document.querySelectorAll('main>section')].filter(s => !s.hidden).map(s => s.id).join(',');
const click = el => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
const submit = f => f.dispatchEvent(new w.Event('submit', { bubbles: true, cancelable: true }));
const type = (f, name, v) => { const i = f.elements[name]; i.value = v; i.dispatchEvent(new w.Event('input', { bubbles: true })); };
const go = sel => click(document.querySelector(sel + ':not([hidden])'));

await import(new URL('../js/main.js', import.meta.url).href);
await until(() => $('teaser').textContent !== '');
check('start page first, header hidden, nobody on the leaderboard yet', visible() === 'welcome' && document.body.classList.contains('on-welcome') && $('teaser').textContent.includes('Be the first'), $('teaser').textContent);
click(document.querySelector('#welcome [data-go="login"]')); click(document.querySelector('#login [data-go="register"]'));
check('Create account opens the register screen', visible() === 'register');
type($('registerForm'), 'p', 'Abcdefgh1!xyz');
check('password strength bar reacts', $('meterText').textContent.includes('Excellent') && $('meterFill').style.width === '100%');
type($('registerForm'), 'u', 'ab'); type($('registerForm'), 'e', 't@x.com'); type($('registerForm'), 'p2', 'different');
submit($('registerForm')); await until(() => $('registerErr').textContent);
check('passwords that do not match are refused', $('registerErr').textContent.includes('do not match'), $('registerErr').textContent);
type($('registerForm'), 'p2', 'Abcdefgh1!xyz'); submit($('registerForm')); await until(() => $('registerErr').textContent.includes('3-20'));
check('the SERVER refuses a short username and the message shows on screen', $('registerErr').textContent.includes('3-20'), $('registerErr').textContent);
type($('registerForm'), 'u', 'tester'); submit($('registerForm')); await until(() => visible() === 'login');
check('registration works, back on the login screen with a message', visible() === 'login' && $('loginErr').textContent.includes('Account created'), visible());
type($('loginForm'), 'u', 'tester'); type($('loginForm'), 'p', 'wrongpassword'); submit($('loginForm')); await until(() => $('loginErr').textContent.includes('Wrong'));
check('wrong password: the same message as the server sends', $('loginErr').textContent === 'Wrong username or password.', $('loginErr').textContent);
type($('loginForm'), 'p', 'Abcdefgh1!xyz'); submit($('loginForm')); await until(() => $('name').textContent === 'tester');
check('login: dashboard with name and rank', visible() === 'dashboard' && $('rank').textContent === 'Plankton', visible() + ' ' + $('name').textContent);
check('the login cookie is kept by the browser side (not by page code)', Object.keys(jar).join() === 'bb_sid');

Math.random = () => 0;                                            // the server picks "+" for every gap, so the default menus are right
go('[data-go="setup"]'); submit($('setupForm')); await until(() => $('round').textContent === '1 / 5' && document.querySelectorAll('#pics img').length);
check('game screen: round 1 / 5, 2 pictures, 1 menu with 4 signs, target shown',
  visible() === 'game' && document.querySelectorAll('#pics img').length === 2 && document.querySelectorAll('#pics select').length === 1 && document.querySelector('#pics select').options.length === 4 && $('target').textContent === '6',
  [visible(), document.querySelectorAll('#pics img').length, $('target').textContent].join('|'));
check('clock starts at 1:00', $('timer').textContent === '1:00', $('timer').textContent);

const verdicts = [];
for (let r = 1; r <= 5; r++) {
  if (r > 1) { click($('nextBtn')); await until(() => visible() === 'game' && $('round').textContent === r + ' / 5' && document.querySelectorAll('#pics img').length); }
  if (r === 3) document.querySelector('#pics select').value = '×';  // 3 x 3 = 9, not 6: a wrong answer
  const before = $('verdict').textContent; submit($('answerForm')); await until(() => visible() === 'result' && $('verdict').textContent !== before);
  verdicts.push($('verdict').textContent);
}
check('5 rounds: round 3 is wrong, the others are correct', verdicts.join('|') === 'Correct!|Correct!|Not quite|Correct!|Correct!', verdicts.join('|'));
check('mission summary shows stars and 4 of 5', !$('summary').hidden && $('summary').textContent === '★★☆  Mission complete: 4 of 5 correct', $('summary').textContent);
check('after round 5: Next hidden, Play again visible', $('nextBtn').hidden && !$('againBtn').hidden);
await wait(900); check('pearls shown on the result screen', Number($('rPts').textContent) > 0, $('rPts').textContent);

go('[data-go="dashboard"]'); await until(() => Number($('pts').textContent) > 0);
check('dashboard pearls come from the server', Number($('pts').textContent) === 70 + 72 + 0 + 70 + 72, $('pts').textContent);
click(document.querySelector('#dashboard [data-go="profile"]')); await until(() => $('pMissions').textContent === '1');
check('profile: 6 colours, 1 mission, place #1', document.querySelectorAll('.swatch').length === 6 && $('pPlace').textContent === '#1', $('pMissions').textContent + '|' + $('pPlace').textContent);
click(document.querySelectorAll('.swatch')[1]); await until(() => decodeURIComponent($('avatarImg').src).includes('#35b6c9'));
check('choosing a colour is saved by the server and shown', decodeURIComponent($('avatarImg').src).includes('#35b6c9') && document.querySelectorAll('.swatch')[1].classList.contains('on'));
click(document.querySelector('#profile [data-go="dashboard"]'));
click(document.querySelector('#dashboard [data-go="leaderboard"]')); await until(() => document.querySelectorAll('#lbRows tr').length);
check('leaderboard: one row with a gold medal and the fish', document.querySelectorAll('#lbRows tr').length === 1 && !!document.querySelector('#lbRows .medal.m1') && !!document.querySelector('#lbRows .avatar-sm'));
click(document.querySelector('#leaderboard [data-go="dashboard"]'));
click(document.querySelector('#dashboard [data-go="progress"]')); await until(() => document.querySelectorAll('#pRows tr').length);
check('progress: 5 dots and 5 rows, one wrong', document.querySelectorAll('#dots .dot').length === 5 && document.querySelectorAll('#pRows tr').length === 5 && document.querySelectorAll('.pill.wrong').length === 1);
click(document.querySelector('#progress [data-go="dashboard"]'));

go('[data-go="setup"]'); submit($('setupForm')); await until(() => document.querySelectorAll('#pics img').length);
click(document.querySelector('[data-evt="exit"]'));
check('Exit during a round goes back to the dashboard', visible() === 'dashboard', visible());
click(document.querySelector('[data-evt="logout"]')); await until(() => visible() === 'welcome' && $('teaser').textContent.includes('Top player'));
check('log out: start page, cookie gone, top player shown', visible() === 'welcome' && !Object.keys(jar).length && $('teaser').textContent.includes('Top player: tester'), $('teaser').textContent);
// ---------- leaving early and session end ----------
click(document.querySelector('#welcome [data-go="login"]'));
check('the login form is empty after logging out', $('loginForm').elements.p.value === '');
type($('loginForm'), 'u', 'tester'); type($('loginForm'), 'p', 'Abcdefgh1!xyz'); submit($('loginForm')); await until(() => visible() === 'dashboard');
go('[data-go="setup"]'); submit($('setupForm')); click(document.querySelector('[data-evt="exit"]'));      // leave while loading
await wait(1500);
check('leaving while a round loads stays on the dashboard', visible() === 'dashboard', visible());
for (const k of Object.keys(jar)) delete jar[k];                                                        // the login ends
go('[data-go="progress"]'); await until(() => visible() === 'login');
check('an ended session goes to login with a message', visible() === 'login' && $('loginErr').textContent.includes('session has ended'), visible() + ' ' + $('loginErr').textContent);
check('no JavaScript errors during the whole flow', errors.length === 0, errors.join(' ; '));
console.log('\n' + ok + ' checks passed, ' + bad + ' failed'); process.exit(bad ? 1 : 0);
