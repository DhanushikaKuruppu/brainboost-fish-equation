// AI-assisted: written with Claude (Anthropic), Nov 2026.
// Automatic tests (run: npm test). They start the real server in this process, with a pretend Fish API.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
const require = createRequire(import.meta.url);

// Settings must be ready BEFORE the server code is used: a temporary database file and no login limit.
process.env.DB_FILE = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'brainboost-')), 'brainboost.db');
process.env.LOGIN_LIMIT = '100000';

// A pretend Fish API. It always answers "<picture>,<fishCount>".
let fishCount = 3;
const fishMock = http.createServer((q, r) => { r.writeHead(200); r.end('iVBORmock,' + fishCount); });
await new Promise(r => fishMock.listen(0, r));
const MOCK_URL = 'http://127.0.0.1:' + fishMock.address().port + '/api.php?out=csv&base64=yes';
process.env.UPSTREAM = MOCK_URL;

const rules = require('../server/rules.js'), fish = require('../server/fish.js'), accounts = require('../server/accounts.js');
const { createServer } = require('../server/server.js');
const { rankFor, nextRank, starsFor } = await import('../js/rank.js');
const { strength } = await import('../js/strength.js');
const { fishAvatar, COLOURS } = await import('../js/avatar.js');

const app = createServer();
await new Promise(r => app.listen(0, r));
const base = 'http://127.0.0.1:' + app.address().port;

// A small helper: call the API and return status, JSON and cookies.
async function call(method, url, body, cookie) {
  const res = await fetch(base + url, {
    method, body: body === undefined ? undefined : JSON.stringify(body),
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) }
  });
  const text = await res.text();
  let json = null; try { json = JSON.parse(text); } catch { /* not JSON */ }
  return { status: res.status, json, text, setCookie: res.headers.getSetCookie() };
}
const cookieOf = r => r.setCookie[0].split(';')[0];
let n = 0;
async function newPlayer(prefix = 'player') {              // register + log in, returns the cookie
  const name = prefix + (++n);
  assert.equal((await call('POST', '/api/register', { username: name, email: name + '@x.com', password: 'password1' })).status, 200);
  const r = await call('POST', '/api/login', { username: name, password: 'password1' });
  return { name, cookie: cookieOf(r) };
}
async function playRound(cookie, ops) {                     // one round with the pretend Fish API: "+" is always right
  const realRandom = Math.random; Math.random = () => 0;
  const round = await call('POST', '/api/game/round', {}, cookie);
  Math.random = realRandom;
  return { round, answer: ops === undefined ? undefined : await call('POST', '/api/game/answer', { ops }, cookie) };
}

let passed = 0;
const test = async (name, fn) => { await fn(); passed++; console.log('  ok  ' + name); };

// ---------- pure functions (browser side) ----------
await test('Rank titles change at 0/50/150/400/800 points', () => {
  assert.deepEqual([0, 49, 50, 150, 400, 800].map(rankFor), ['Plankton', 'Plankton', 'Minnow', 'Trout', 'Barracuda', 'Kraken']);
});
await test('Rank progress: pearls needed and percentage to the next rank', () => {
  assert.deepEqual(nextRank(0), { name: 'Minnow', need: 50, pct: 0 }); assert.equal(nextRank(25).pct, 50); assert.equal(nextRank(900).name, null);
});
await test('Password strength meter: empty < short < long mixed', () => {
  assert.equal(strength('').score, 0); assert.ok(strength('abc').score < strength('Abcdefgh1!xyz').score); assert.equal(strength('Abcdefgh1!xyz').score, 5);
});
await test('Mission stars: 5/5 = 3, 3-4 = 2, 1-2 = 1, 0 = 0', () => {
  assert.deepEqual([5, 4, 3, 2, 1, 0].map(c => starsFor(c, 5)), [3, 2, 2, 1, 1, 0]);
});
await test('Avatar: only listed colours are accepted', () => {
  assert.equal(fishAvatar('"><script>'), fishAvatar(COLOURS[0])); assert.notEqual(fishAvatar(COLOURS[1]), fishAvatar(COLOURS[0]));
});

// ---------- game rules (server side) ----------
await test('Rules: sums are worked from left to right; scoring formula', () => {
  assert.equal(rules.evaluate([2, 3, 4], ['+', '×']), 20);            // (2+3) x 4, not 2 + 12
  assert.equal(rules.pointsFor(25, 0), 35); assert.equal(rules.pointsFor(20, 1), 32); assert.equal(rules.pointsFor(10, 7), 30);   // streak bonus stops at 5
});
await test('Rules: 300 random rounds always have a whole-number target from 0 to 999 and exact divisions', () => {
  for (let i = 0; i < 300; i++) {
    const nums = Array.from({ length: 2 + (i % 3) }, () => Math.floor(Math.random() * 13));
    const r = rules.build(nums.map(x => ({ image: 'x', solution: x })));
    const [sum, target] = r.solution.split(' = '), parts = sum.split(' ');
    let v = Number(parts[0]);
    for (let k = 1; k < parts.length; k += 2) {
      const next = Number(parts[k + 1]);
      if (parts[k] === '÷') assert.ok(next !== 0 && v % next === 0);
      v = rules.evaluate([v, next], [parts[k]]);
    }
    assert.equal(v + 0, r.target); assert.equal(Number(target), r.target); assert.ok(Number.isInteger(r.target) && r.target >= 0 && r.target <= 999);
  }
});
await test('Rules: operators are checked (right count, known signs only)', () => {
  assert.ok(rules.validOps(['+', '÷'], 2)); assert.ok(!rules.validOps(['+'], 2)); assert.ok(!rules.validOps(['+', '%'], 2)); assert.ok(!rules.validOps('+', 1));
});

// ---------- the Fish API client ----------
await test('Fish API: "base64,number" is read and the image type is found', () => {
  const p = fish.parse('iVBORabc,7'); assert.equal(p.solution, 7); assert.ok(p.image.startsWith('data:image/png;base64,')); assert.equal(p.offline, false);
  assert.ok(fish.parse('/9j/abc,2').image.startsWith('data:image/jpeg'));
  assert.throws(() => fish.parse('no comma here'), /format/);
});
await test('Fish API: a puzzle is fetched from the (pretend) service', async () => {
  fishCount = 9; const p = await fish.fetchPuzzle(); fishCount = 3;
  assert.equal(p.solution, 9); assert.equal(p.offline, false);
});
await test('Fish API: if the service is down, the server draws its own puzzle (offline: true)', async () => {
  process.env.UPSTREAM = 'http://127.0.0.1:1/api.php?out=csv'; const warn = console.warn; console.warn = () => {};
  const p = await fish.fetchPuzzle(); console.warn = warn; process.env.UPSTREAM = MOCK_URL;
  assert.equal(p.offline, true); assert.ok(p.solution >= 1 && p.solution <= 12); assert.ok(p.image.startsWith('data:image/svg+xml'));
});

// ---------- passwords ----------
await test('Passwords: salted and hashed, never kept in plain text', async () => {
  const a = await accounts.hashPassword('password1'), b = await accounts.hashPassword('password1');
  assert.ok(!a.includes('password1')); assert.notEqual(a, b);                      // same password, different salt, different result
  assert.ok(await accounts.verifyPassword('password1', a)); assert.ok(!(await accounts.verifyPassword('password2', a)));
});

// ---------- accounts and login (the API) ----------
await test('Register: the server checks username, email and password', async () => {
  const ok = { username: 'valid_name', email: 'a@b.co', password: 'password1' };
  assert.equal((await call('POST', '/api/register', { ...ok, username: 'ab' })).status, 400);
  assert.equal((await call('POST', '/api/register', { ...ok, email: 'nope' })).status, 400);
  assert.equal((await call('POST', '/api/register', { ...ok, password: 'short' })).status, 400);
  assert.equal((await call('POST', '/api/register', ok)).status, 200);
  const dup = await call('POST', '/api/register', { ...ok, username: 'VALID_NAME' });   // same name, different capitals
  assert.equal(dup.status, 409); assert.match(dup.json.error, /taken/);
});
await test('Login: the same message for a wrong user and a wrong password', async () => {
  const a = await call('POST', '/api/login', { username: 'nobody_here', password: 'password1' });
  const b = await call('POST', '/api/login', { username: 'valid_name', password: 'wrongwrong' });
  assert.equal(a.status, 401); assert.equal(b.status, 401); assert.equal(a.json.error, b.json.error);
});
await test('Login: the cookie is HttpOnly and SameSite=Strict, and no password or hash is sent back', async () => {
  const r = await call('POST', '/api/login', { username: 'valid_name', password: 'password1' });
  assert.equal(r.status, 200); assert.match(r.setCookie[0], /HttpOnly/); assert.match(r.setCookie[0], /SameSite=Strict/);
  assert.ok(!/pass|hash|email/i.test(r.text));
});
await test('Sessions: /api/me needs the cookie; logout ends the session on the server', async () => {
  assert.equal((await call('GET', '/api/me')).status, 401);
  const p = await newPlayer();
  assert.equal((await call('GET', '/api/me', undefined, p.cookie)).json.name, p.name);
  const out = await call('POST', '/api/logout', {}, p.cookie);
  assert.match(out.setCookie[0], /Max-Age=0/);
  assert.equal((await call('GET', '/api/me', undefined, p.cookie)).status, 401);    // the old cookie no longer works
});
await test('Lockout: 5 wrong passwords lock the account, even for the right password', async () => {
  const p = await newPlayer('locked');
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/api/login', { username: p.name, password: 'badbadbad' })).status, 401);
  const r = await call('POST', '/api/login', { username: p.name, password: 'password1' });
  assert.equal(r.status, 429); assert.match(r.json.error, /Too many attempts/);
});
await test('Requests must be JSON (blocks forms posted from other websites)', async () => {
  const res = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(res.status, 415);
});

// ---------- the game (the API) ----------
await test('Game: the round has pictures and a target, but never the numbers or the solution', async () => {
  const p = await newPlayer();
  assert.equal((await call('POST', '/api/game/round', {}, p.cookie)).status, 409);            // no game started yet
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  const { round } = await playRound(p.cookie);
  assert.equal(round.json.images.length, 2); assert.equal(round.json.gaps, 1); assert.equal(round.json.left, 60); assert.equal(round.json.target, 6);
  assert.ok(!/nums|solution|"answer"/.test(round.text));
});
await test('Game: a correct answer scores 10 + seconds left, and is saved on the server', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  const { answer } = await playRound(p.cookie, ['+']);
  assert.equal(answer.json.result, 'correct'); assert.equal(answer.json.points, 70);
  const me = await call('GET', '/api/me', undefined, p.cookie), hist = await call('GET', '/api/history', undefined, p.cookie);
  assert.equal(me.json.points, 70); assert.equal(me.json.streak, 1); assert.equal(hist.json.length, 1); assert.equal(hist.json[0].result, 'correct');
});
await test('Game: a wrong answer scores 0, and a round cannot be answered twice', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  const { answer } = await playRound(p.cookie, ['×']);                                     // 3 x 3 = 9, but the target is 6
  assert.equal(answer.json.result, 'wrong'); assert.equal(answer.json.points, 0); assert.match(answer.json.answer, /= 6$/);
  assert.equal((await call('POST', '/api/game/answer', { ops: ['+'] }, p.cookie)).status, 409);
});
await test('Game: bad operators are refused, and the round can still be answered', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  await playRound(p.cookie);
  assert.equal((await call('POST', '/api/game/answer', { ops: ['+', '+', '+'] }, p.cookie)).status, 400);
  assert.equal((await call('POST', '/api/game/answer', { ops: ['%'] }, p.cookie)).status, 400);
  assert.equal((await call('POST', '/api/game/answer', { ops: ['+'] }, p.cookie)).json.result, 'correct');
});
await test('Game: the SERVER clock decides: a late answer counts as time up', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  await playRound(p.cookie);
  const real = Date.now; Date.now = () => real() + 70000;                                  // pretend 70 seconds passed
  let r; try { r = await call('POST', '/api/game/answer', { ops: ['+'] }, p.cookie); } finally { Date.now = real; }
  assert.equal(r.json.result, 'timeup'); assert.equal(r.json.points, 0);
});
await test('Game: a mission has 5 rounds, ends with last: true and counts as a finished mission', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  let last;
  for (let i = 1; i <= 5; i++) { const { answer } = await playRound(p.cookie, ['+']); last = answer.json; assert.equal(last.last, i === 5); }
  assert.equal(last.correct, 5); assert.equal(last.score, 70 + 72 + 74 + 76 + 78);
  assert.equal((await call('GET', '/api/me', undefined, p.cookie)).json.missions, 1);
  assert.equal((await call('POST', '/api/game/round', {}, p.cookie)).status, 409);          // the mission is over
});

// ---------- leaderboard, colour, files ----------
await test('Leaderboard: public, sorted, and never shows emails or hashes', async () => {
  const r = await call('GET', '/api/leaderboard');
  assert.equal(r.status, 200); assert.ok(r.json.length >= 2);
  assert.deepEqual(Object.keys(r.json[0]).sort(), ['colour', 'name', 'points', 'streak']);
  for (let i = 1; i < r.json.length; i++) assert.ok(r.json[i - 1].points >= r.json[i].points);
});
await test('Colour: only listed colours are accepted', async () => {
  const p = await newPlayer();
  assert.equal((await call('POST', '/api/colour', { colour: 'red' }, p.cookie)).status, 400);
  assert.equal((await call('POST', '/api/colour', { colour: COLOURS[2] }, p.cookie)).json.colour, COLOURS[2]);
});
await test('Files: the game is served, but server code, saved data and tests are blocked', async () => {
  const page = await fetch(base + '/'); assert.equal(page.status, 200); assert.match(await page.text(), /BrainBoost/);
  for (const p of ['/server/server.js', '/server/accounts.js', '/tests/run-tests.mjs', '/%2e%2e/%2e%2e/etc/passwd']) assert.ok([403, 404].includes((await fetch(base + p)).status), p);
  assert.equal((await fetch(base + '/js/main.js')).status, 200);
});

// ---------- robustness ----------
await test('Server: a badly formed address is refused and the server keeps running', async () => {
  assert.equal((await fetch(base + '/%')).status, 400);
  assert.equal((await call('GET', '/api/health')).status, 200);
});
await test('Files: only the allow list is served, whatever the capital letters', async () => {
  for (const p of ['/Data/db.json', '/SERVER/accounts.js', '/package.json', '/README.md', '/js/%2e%2e%2fserver%2fserver.js'])
    assert.equal((await fetch(base + p)).status, 403, p);
  assert.match((await fetch(base + '/')).headers.get('content-security-policy'), /default-src 'self'/);
});
await test('Requests: a body that is not an object gets 400, not a server error', async () => {
  const res = await fetch(base + '/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: 'null' });
  assert.equal(res.status, 400);
});
await test('Fish API: a reply with a bad count or extra parts is rejected', () => {
  for (const bad of ['iVBORabc,7abc', 'iVBORabc,-1', 'iVBORabc,1,x', 'iVBORabc', '<html>,3', '']) assert.throws(() => fish.parse(bad), /format/, bad);
});
await test('Fish API: the live reply has two numbers; the first is the solution', () => {
  const p = fish.parse('iVBORabc,1,6\n'); assert.equal(p.solution, 1); assert.equal(p.offline, false);
});
await test('Rules: a target of zero is never "minus zero"', () => {
  const real = Math.random; const picks = [0.3, 0.6]; let i = 0; Math.random = () => picks[i++ % 2];     // "-" then "x"
  const r = rules.build([0, 5, 0].map(x => ({ image: 'x', solution: x }))); Math.random = real;
  assert.ok(Object.is(r.target, 0));
});
await test('Game: skipping a round ends the answer streak', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  assert.equal((await playRound(p.cookie, ['+'])).answer.json.streak, 1);
  const { round } = await playRound(p.cookie);                                     // ask for a round, never answer it
  assert.deepEqual(round.json.ops, rules.OPS);
  const next = (await playRound(p.cookie, ['+'])).answer.json;
  assert.equal(next.streak, 1); assert.equal(next.points, 70);                     // no streak bonus
});
await test('Game: two round requests at the same time make only one round', async () => {
  const p = await newPlayer();
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie);
  const both = await Promise.all([call('POST', '/api/game/round', {}, p.cookie), call('POST', '/api/game/round', {}, p.cookie)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 429]);
});
await test('Daily streak: shows 0 after a missed day', async () => {
  const user = { id: 999, name: 'gap', points: 5, streak: 4, lastPlay: '2000-01-01', missions: 0, colour: null };
  assert.equal(accounts.profile(user).streak, 0);
});
await test('Events: passwords are hidden in the console, and one bad handler does not stop the next', async () => {
  const { bus } = await import('../js/eventBus.js');
  const lines = [], log = console.log, err = console.error; let reached = false;
  console.log = (...a) => lines.push(JSON.stringify(a)); console.error = () => {};
  bus.on('t:x', () => { throw new Error('boom'); }); bus.on('t:x', () => { reached = true; });
  bus.emit('t:x', { u: 'ann', p: 'topsecret1' }); console.log = log; console.error = err;
  assert.ok(reached); assert.ok(!lines.join().includes('topsecret1')); assert.ok(lines.join().includes('ann'));
});
// ---------- the database ----------
const { DatabaseSync } = require('node:sqlite');
await test('Database: a damaged file stops the server instead of being overwritten', () => {
  const good = process.env.DB_FILE, damaged = good + '.damaged', junk = 'this is not a database '.repeat(50);
  fs.writeFileSync(damaged, junk);
  process.env.DB_FILE = damaged;
  assert.throws(() => accounts.init()); assert.equal(fs.readFileSync(damaged, 'utf8'), junk);
  process.env.DB_FILE = good; accounts.init();
});
await test('Database: players and rounds stay saved after the server restarts; no plain passwords', async () => {
  const p = await newPlayer('saved');
  await call('POST', '/api/game/start', { level: 'easy' }, p.cookie); await playRound(p.cookie, ['+']);
  accounts.close(); accounts.init();                                              // like stopping and starting the server
  assert.equal((await call('GET', '/api/me', undefined, p.cookie)).json.points, 70);
  assert.equal((await call('GET', '/api/history', undefined, p.cookie)).json.length, 1);
  const look = new DatabaseSync(process.env.DB_FILE);
  const row = look.prepare('SELECT * FROM users WHERE name = ?').get(p.name);
  assert.match(row.pass, /^[0-9a-f]{32}:[0-9a-f]{128}$/); assert.ok(!JSON.stringify({ ...row }).includes('password1'));
  assert.ok(!look.prepare('SELECT token_hash FROM sessions').all().some(s => p.cookie.includes(s.token_hash)));
  look.close();
});
await test('Database: SQL typed into the login is treated as plain text', async () => {
  const r = await call('POST', '/api/login', { username: "' OR '1'='1", password: "' OR '1'='1" });
  assert.equal(r.status, 401);
  assert.equal((await call('GET', '/api/leaderboard')).status, 200);
});
await test('Database: the same name registered twice at once makes one account', async () => {
  const body = { username: 'twin_name', email: 'a@b.co', password: 'password1' };
  const both = await Promise.all([call('POST', '/api/register', body), call('POST', '/api/register', body)]);
  assert.deepEqual(both.map(r => r.status).sort(), [200, 409]);
});
await test('Database: a round that cannot be saved changes nothing (transaction)', async () => {
  const p = await newPlayer('atomic'), user = accounts.userFromToken(p.cookie.split('=')[1]);
  assert.throws(() => accounts.recordRound(user, { level: 'impossible', result: 'correct', points: 50 }, true));
  const me = (await call('GET', '/api/me', undefined, p.cookie)).json;
  assert.equal(me.points, 0); assert.equal(me.missions, 0);
});
await test('Lockout: wrong tries sent at the same time are all counted', async () => {
  const p = await newPlayer('burst');
  await Promise.all(Array.from({ length: 5 }, () => call('POST', '/api/login', { username: p.name, password: 'badbadbad' })));
  assert.equal((await call('POST', '/api/login', { username: p.name, password: 'password1' })).status, 429);
});
await test('Database: players from the old db.json file are imported once', async () => {
  const good = process.env.DB_FILE, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-old-'));
  fs.writeFileSync(path.join(dir, 'db.json'), JSON.stringify({
    users: { u_olduser: { name: 'olduser', email: 'o@x.com', pass: await accounts.hashPassword('password1'), points: 120, streak: 1, lastPlay: '2026-11-30', missions: 2, colour: null } },
    history: { u_olduser: [{ date: '2026-11-30', level: 'hard', result: 'correct', points: 20 }, { date: '2026-11-29', level: 'easy', result: 'wrong', points: 0 }] } }));
  process.env.DB_FILE = path.join(dir, 'brainboost.db'); accounts.init(); accounts.init();
  assert.equal((await accounts.login('olduser', 'password1')).user.points, 120);
  assert.deepEqual(accounts.historyOf('olduser').map(r => r.level), ['hard', 'easy']);
  assert.equal(accounts.leaderboard().length, 1);
  process.env.DB_FILE = good; accounts.init();
});

console.log('\n' + passed + ' tests passed');
fishMock.close(); app.close(); process.exit(0);
