
// The BrainBoost backend (Node, no extra packages). Start it with: npm start
//  1. A JSON API under /api/... (accounts, login, the game, leaderboard).
//  2. The game files (index.html, css, js, images).
// The browser talks only to this server. This server is the only one that talks to the Fish API.
const http = require('http'), fs = require('fs'), path = require('path');
const acc = require('./accounts'), rules = require('./rules'), fish = require('./fish');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png' };
const COLOURS = ['#ff8a4c', '#35b6c9', '#8e7cf0', '#ef5da8', '#4cbf7a', '#f2c14e'];   // same list as js/avatar.js
const games = new Map();                                      // username -> the mission being played

const fail = (status, message) => Object.assign(new Error(message), { status });
const send = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(data));
};
// The login cookie. HttpOnly: JavaScript in the page cannot read it. SameSite=Strict: only sent from our own site.
const sessionCookie = (token, maxAge) => 'bb_sid=' + token + '; HttpOnly; SameSite=Strict; Path=/; Max-Age=' + maxAge;
const parseCookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(s => s.trim().split('=')).filter(p => p[0]).map(([k, ...v]) => [k, v.join('=')]));

// Only JSON bodies up to 20 KB are accepted. A form posted from another website cannot send JSON, which blocks that attack.
function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!(req.headers['content-type'] || '').startsWith('application/json')) return reject(fail(415, 'Send JSON.'));
    let body = '';
    req.on('data', c => { body += c; if (body.length > 20000) { reject(fail(413, 'Too much data.')); req.destroy(); } });
    req.on('end', () => {
      try {
        const data = body ? JSON.parse(body) : {};
        if (!data || typeof data !== 'object') throw new Error('not an object');   // "null" or a number is not a request
        resolve(data);
      } catch { reject(fail(400, 'Bad JSON.')); }
    });
    req.on('error', reject);
  });
}

// A simple limit on login and register: at most LOGIN_LIMIT requests per minute from one address.
const hits = new Map();
function limited(ip) {
  const now = Date.now(), list = (hits.get(ip) || []).filter(t => now - t < 60000);
  list.push(now); hits.set(ip, list);
  return list.length > Number(process.env.LOGIN_LIMIT || 40);
}

// Every route: who may call it, and what it does.
const routes = {
  'GET /api/health': { run: () => ({ ok: true }) },
  'POST /api/register': { limited: true, run: async ({ body }) => { await acc.register(body); return { ok: true }; } },
  'POST /api/login': { limited: true, run: async ctx => {
    const { token, user } = await acc.login(ctx.body.username, ctx.body.password);
    ctx.headers['Set-Cookie'] = sessionCookie(token, 3600);
    return acc.profile(user);
  } },
  'POST /api/logout': { run: ctx => { acc.logout(ctx.token); games.delete(ctx.user && ctx.user.name); ctx.headers['Set-Cookie'] = sessionCookie('', 0); return { ok: true }; } },
  'GET /api/me': { auth: true, run: ({ user }) => acc.profile(user) },
  'GET /api/leaderboard': { run: () => acc.leaderboard() },
  'GET /api/history': { auth: true, run: ({ user }) => acc.historyOf(user.name) },
  'POST /api/colour': { auth: true, run: ({ body, user }) => {
    if (!COLOURS.includes(body.colour)) throw fail(400, 'Unknown colour.');
    acc.setColour(user, body.colour);
    return acc.profile(user);
  } },

  // ---- the game: the server holds the answers, the timer and the score ----
  'POST /api/game/start': { auth: true, run: ({ body, user }) => {
    if (!rules.LEVELS[body.level]) throw fail(400, 'Unknown level.');
    games.set(user.name, { level: body.level, round: 0, score: 0, streak: 0, correct: 0, current: null });
    return { rounds: rules.ROUNDS };
  } },
  'POST /api/game/round': { auth: true, run: async ({ user }) => {
    const g = games.get(user.name);
    if (!g) throw fail(409, 'Start a game first.');
    if (g.round >= rules.ROUNDS) throw fail(409, 'This mission is finished.');
    if (g.busy) throw fail(429, 'The next round is already loading.');         // stops two requests making two rounds
    if (g.current && !g.current.answered) g.streak = 0;                         // skipping a round ends the answer streak
    g.current = null; g.busy = true;
    const L = rules.LEVELS[g.level];
    const puzzles = await Promise.all(Array.from({ length: L.n }, () => fish.fetchPuzzle())).finally(() => { g.busy = false; });
    const r = rules.build(puzzles);
    g.round++; g.current = { nums: r.nums, target: r.target, solution: r.solution, secs: L.secs, startedAt: Date.now(), answered: false };
    // Only what the screen needs. The numbers and the solution stay on the server.
    return { n: g.round, total: rules.ROUNDS, score: g.score, left: L.secs, gaps: L.n - 1, ops: rules.OPS, target: r.target, images: r.images,
      offline: puzzles.some(p => p.offline), prompt: 'Count only the fish, not the treasure chests. Pick a sign between the pictures. Work from left to right.' };
  } },
  'POST /api/game/answer': { auth: true, run: ({ body, user }) => {
    const g = games.get(user.name), c = g && g.current;
    if (!c || c.answered) throw fail(409, 'There is no open round.');
    if (body.ops !== null && !rules.validOps(body.ops, c.nums.length - 1)) throw fail(400, 'Choose an operator for every gap.');
    c.answered = true;
    const elapsed = Date.now() - c.startedAt;
    const left = Math.max(0, c.secs - Math.floor(elapsed / 1000));      // seconds left, counted by the SERVER clock
    const late = body.ops === null || elapsed > c.secs * 1000 + rules.GRACE_MS;
    const result = late ? 'timeup' : rules.evaluate(c.nums, body.ops) === c.target ? 'correct' : 'wrong';
    const ok = result === 'correct', points = ok ? rules.pointsFor(left, g.streak) : 0;
    g.streak = ok ? g.streak + 1 : 0; g.score += points; if (ok) g.correct++;
    const last = g.round >= rules.ROUNDS;
    acc.recordRound(user, { level: g.level, result, points }, last);
    return { result, points, streak: g.streak, score: g.score, answer: c.solution, level: g.level, correct: g.correct, last, rounds: rules.ROUNDS, user: acc.profile(user) };
  } },
  'POST /api/game/exit': { auth: true, run: ({ user }) => { games.delete(user.name); return { ok: true }; } }
};

async function handleApi(req, res, url) {
  try {
    const route = routes[req.method + ' ' + url.pathname];
    if (!route) throw fail(404, 'Not found.');
    if (route.limited && limited(req.socket.remoteAddress)) throw fail(429, 'Too many requests. Please wait a minute.');
    const token = parseCookies(req).bb_sid, user = acc.userFromToken(token);
    if (route.auth && !user) throw fail(401, 'Please log in.');
    const ctx = { body: req.method === 'POST' ? await readJson(req) : {}, user, token, headers: {} };
    send(res, 200, await route.run(ctx), ctx.headers);
  } catch (e) {
    if (!e.status) console.error(e);
    send(res, e.status || 500, { error: e.status ? e.message : 'Server error.' });
  }
}

// The game files. An ALLOW list: only these can be read, so server code and saved data are never served
// (a block list could be passed with different capital letters on Windows).
const PUBLIC = /^\/(index\.html|(css|js|images)\/[\w.-]+)$/;
// The page may only load things from our own server (and data: pictures). This limits injected scripts.
const CSP = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";
const refuse = (res, status, text) => { res.writeHead(status); res.end(text); };
function serveFile(url, res) {
  let rel;
  try { rel = decodeURIComponent(url.pathname); } catch { return refuse(res, 400, 'Bad address'); }   // e.g. "/%" must not crash the server
  if (rel === '/') rel = '/index.html';
  if (!PUBLIC.test(rel)) return refuse(res, 403, 'Forbidden');
  const file = path.join(ROOT, rel);
  fs.readFile(file, (err, data) => {
    if (err) return refuse(res, 404, 'Not found');
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': CSP });
    res.end(data);
  });
}

function createServer() {
  acc.init();
  return http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://localhost'); } catch { return refuse(res, 400, 'Bad address'); }
    return url.pathname.startsWith('/api/') ? handleApi(req, res, url) : serveFile(url, res);
  });
}
module.exports = { createServer };

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createServer().listen(port, () => console.log('BrainBoost running at http://localhost:' + port));
}
