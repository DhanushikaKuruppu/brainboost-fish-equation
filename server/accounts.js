
// Accounts, passwords, login sessions and round history, stored in the SQLite database (see database.js).
// Every query uses "?" placeholders, so typed text is never run as SQL (no SQL injection).
// Passwords use scrypt with a random salt. Session tokens are saved only as a SHA-256 hash.
const path = require('path'), crypto = require('crypto'), { promisify } = require('util');
const database = require('./database');
const scrypt = promisify(crypto.scrypt);
const FILE = () => process.env.DB_FILE || path.join(__dirname, '..', 'data', 'brainboost.db');
const SESSION_MS = 3600e3;                                    // a login lasts one hour
let db = null;

const fail = (status, message) => Object.assign(new Error(message), { status });
const sha = text => crypto.createHash('sha256').update(text).digest('hex');
const today = () => new Date().toISOString().slice(0, 10);   // dates are UTC
const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 10);
// A daily streak only counts if the player played today or yesterday.
const streakNow = u => u.lastPlay === today() || u.lastPlay === yesterday() ? u.streak : 0;

// The columns of a player, with the names the rest of the code uses.
const USER = 'users.id, name, email, pass, fails, lock_until AS lockUntil, points, streak, last_play AS lastPlay, missions, colour';
const findUser = name => db.prepare('SELECT ' + USER + ' FROM users WHERE name = ?').get(name);

function init() {
  const next = database.open(FILE());
  database.importOldJson(next, path.join(path.dirname(FILE()), 'db.json'));
  if (db) db.close();
  db = next;
}
function close() { if (db) db.close(); db = null; }

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16).toString('hex');
  return salt + ':' + (await scrypt(pw, salt, 64)).toString('hex');
}
async function verifyPassword(pw, stored) {
  const [salt, hex] = stored.split(':');
  const h = await scrypt(pw, salt, 64), a = Buffer.from(hex, 'hex');
  return a.length === h.length && crypto.timingSafeEqual(a, h);   // timingSafeEqual: no timing clues
}

async function register({ username, email, password }) {
  username = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,20}$/.test(username)) throw fail(400, 'Username needs 3-20 letters, numbers or underscores.');
  if (!/^\S+@\S+\.\S+$/.test(String(email || '')) || String(email).length > 100) throw fail(400, 'Enter a valid email address.');
  if (typeof password !== 'string' || password.length < 8 || password.length > 200) throw fail(400, 'Password needs 8 to 200 characters.');
  if (findUser(username)) throw fail(409, 'That username is taken.');
  const pass = await hashPassword(password);
  // Two requests may race. The UNIQUE rule in the database decides: only one of them adds a row.
  const added = db.prepare('INSERT INTO users (name, email, pass) VALUES (?, ?, ?) ON CONFLICT (name) DO NOTHING').run(username, String(email), pass);
  if (!added.changes) throw fail(409, 'That username is taken.');
}

let dummy = null;
async function login(username, password) {
  username = String(username || '').trim().toLowerCase();
  password = String(password || '');
  const u = findUser(username);
  const bad = fail(401, 'Wrong username or password.');       // the same message for both cases
  if (!u) { await verifyPassword(password, dummy ||= await hashPassword('dummy')); throw bad; }   // same time as a real check
  if (u.lockUntil > Date.now()) throw fail(429, 'Too many attempts. Try again in one minute.');
  if (!(await verifyPassword(password, u.pass))) {
    // Counted inside the database, so wrong tries that arrive together are all counted. The 5th one locks the account.
    db.prepare('UPDATE users SET lock_until = CASE WHEN fails >= 4 THEN ? ELSE lock_until END, fails = CASE WHEN fails >= 4 THEN 0 ELSE fails + 1 END WHERE id = ?')
      .run(Date.now() + 60000, u.id);
    throw bad;
  }
  // Read again: other wrong tries may have locked the account while the password was being checked.
  if (findUser(username).lockUntil > Date.now()) throw fail(429, 'Too many attempts. Try again in one minute.');
  db.prepare('UPDATE users SET fails = 0 WHERE id = ?').run(u.id);
  db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());                   // clean old sessions
  const token = crypto.randomBytes(32).toString('hex');
  db.prepare('INSERT INTO sessions (token_hash, user_id, expires) VALUES (?, ?, ?)').run(sha(token), u.id, Date.now() + SESSION_MS);
  return { token, user: u };
}

function userFromToken(token) {
  if (!token) return null;
  return db.prepare('SELECT ' + USER + ' FROM users JOIN sessions ON sessions.user_id = users.id WHERE token_hash = ? AND expires > ?')
    .get(sha(token), Date.now()) || null;
}
function logout(token) { if (token) db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(sha(token)); }

// Public data only: never emails or password hashes.
const leaderboard = () => db.prepare('SELECT name, points, streak, last_play AS lastPlay, colour FROM users ORDER BY points DESC, id LIMIT 50').all()
  .map(u => ({ name: u.name, points: u.points, streak: streakNow(u), colour: u.colour }));
// Place = 1 + the number of players ahead. With equal points, the older account is ahead.
const place = u => 1 + db.prepare('SELECT COUNT(*) AS n FROM users WHERE points > ? OR (points = ? AND id < ?)').get(u.points, u.points, u.id).n;
const historyOf = name => db.prepare('SELECT date, level, result, rounds.points FROM rounds JOIN users ON users.id = rounds.user_id WHERE name = ? ORDER BY rounds.id DESC LIMIT 200')
  .all(name).map(r => ({ ...r }));
const profile = u => ({ name: u.name, points: u.points, streak: streakNow(u), missions: u.missions, colour: u.colour, place: place(u) });

function setColour(u, colour) {
  db.prepare('UPDATE users SET colour = ? WHERE id = ?').run(colour, u.id);
  u.colour = colour;
}

// Saves one finished round: history, pearls, the daily streak and finished missions. All in one transaction.
function recordRound(u, entry, lastRound) {
  const streak = u.lastPlay === today() ? u.streak : u.lastPlay === yesterday() ? u.streak + 1 : 1;
  database.transaction(db, () => {
    db.prepare('INSERT INTO rounds (user_id, date, level, result, points) VALUES (?, ?, ?, ?, ?)').run(u.id, today(), entry.level, entry.result, entry.points);
    db.prepare('UPDATE users SET points = points + ?, streak = ?, last_play = ?, missions = missions + ? WHERE id = ?')
      .run(entry.points, streak, today(), lastRound ? 1 : 0, u.id);
  });
  Object.assign(u, findUser(u.name));                          // give the caller the new numbers
}

module.exports = { init, close, register, login, logout, userFromToken, leaderboard, historyOf, profile, setColour, recordRound, hashPassword, verifyPassword };
