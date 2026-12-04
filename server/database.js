
// The database layer: an SQLite file (built into Node, no extra packages) and its tables.
// It only opens the database and creates tables. The queries about players are in accounts.js.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs'), path = require('path');

const SCHEMA = `
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS users (
  id         INTEGER PRIMARY KEY,
  name       TEXT    NOT NULL UNIQUE,
  email      TEXT    NOT NULL,
  pass       TEXT    NOT NULL,                 -- "salt:hash", never the password
  fails      INTEGER NOT NULL DEFAULT 0,
  lock_until INTEGER NOT NULL DEFAULT 0,
  points     INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  streak     INTEGER NOT NULL DEFAULT 0,
  last_play  TEXT    NOT NULL DEFAULT '',
  missions   INTEGER NOT NULL DEFAULT 0,
  colour     TEXT
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT    PRIMARY KEY,              -- SHA-256 of the cookie value
  user_id    INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires    INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS rounds (
  id      INTEGER PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  date    TEXT    NOT NULL,
  level   TEXT    NOT NULL CHECK (level IN ('easy', 'medium', 'hard')),
  result  TEXT    NOT NULL CHECK (result IN ('correct', 'wrong', 'timeup')),
  points  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS rounds_by_user ON rounds (user_id, id);
`;

// Runs several changes as one: all of them are saved, or none of them.
function transaction(db, work) {
  db.exec('BEGIN');
  try { const result = work(); db.exec('COMMIT'); return result; }
  catch (e) { db.exec('ROLLBACK'); throw e; }
}

// Copies players and history from the older data/db.json file. Runs only when the new database is empty.
function importOldJson(db, file) {
  if (!fs.existsSync(file) || db.prepare('SELECT COUNT(*) AS n FROM users').get().n > 0) return 0;
  const old = JSON.parse(fs.readFileSync(file, 'utf8'));
  const addUser = db.prepare('INSERT INTO users (name, email, pass, points, streak, last_play, missions, colour) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
  const addRound = db.prepare('INSERT INTO rounds (user_id, date, level, result, points) VALUES (?, ?, ?, ?, ?)');
  return transaction(db, () => {
    let count = 0;
    for (const [key, u] of Object.entries(old.users || {})) {
      const id = addUser.run(u.name, String(u.email), u.pass, u.points || 0, u.streak || 0, u.lastPlay || '', u.missions || 0, u.colour || null).lastInsertRowid;
      for (const r of [...((old.history || {})[key] || [])].reverse()) addRound.run(id, r.date, r.level, r.result, r.points);   // oldest first
      count++;
    }
    return count;
  });
}

// Opens (or creates) the database. A damaged file throws an error, so the server stops and nothing is overwritten.
function open(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  try { db.exec(SCHEMA); } catch (e) { db.close(); throw e; }
  return db;
}

module.exports = { open, transaction, importOldJson };
