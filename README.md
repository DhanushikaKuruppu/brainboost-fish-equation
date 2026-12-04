# BrainBoost: Fish Equation

A maths puzzle game. Count the fish in each picture, choose the signs, and reach the target before the timer ends.

**CIS045-3 Distributed Service Architectures, Assignment 1**

BrainBoost is a full-stack web application built on the Fish Game API: a browser front end, a Node.js back end and an SQLite database.

Each round shows 2 to 4 fish pictures and a target number. The fish count in each picture is a number (the treasure chests are ignored). The player chooses +, -, x or ÷ between the pictures, worked left to right, to reach the target. Division puzzles always give whole numbers.

A mission is 5 rounds and ends with 1 to 3 stars. Pearls (points) build up ranks, a daily streak, a profile with a fish colour, and a leaderboard shared by every player.

## Contents

1. [How it fits together](#how-it-fits-together)
2. [Run it](#run-it)
3. [The API](#the-api)
4. [Security](#security)
5. [Tests](#tests)
6. [Test the offline backup](#test-the-offline-backup-fish-api-down)
7. [Files](#files)
8. [The four themes](#the-four-themes)
9. [Known limits](#known-limits)
10. [Changes since the Week 8 version](#changes-since-the-week-8-version)
11. [Database tables](#database-tables)
12. [AI use and sources](#ai-use-and-sources)

## How it fits together

```
Browser (HTML, CSS, JavaScript, event bus)
   |  HTTP + JSON, login cookie (HttpOnly)
Backend (Node.js, server/)   <- accounts, sessions, game rules, scores, leaderboard
   |        |  SQL
   |     SQLite database (data/brainboost.db): users, sessions, rounds
   |  HTTPS, CSV + base64
Fish Game API (marcconrad.com)   <- puzzle pictures and fish counts
```

The browser only talks to our backend. Only the backend talks to the Fish API. The answers, the timer check and the scoring are on the server, so a player cannot cheat by reading the page.

If the Fish API is down, the server tries twice, then draws its own picture and the game shows "Offline practice mode".

## Run it

1. Install Node.js 22.13 or newer. The database is built into Node, so no packages are needed to play. (Some versions print an "ExperimentalWarning" for SQLite. It is not an error.)
2. In the project folder run:
   ```
   npm start
   ```
   Then open http://localhost:3000
3. If `npm start` is blocked in PowerShell, run:
   ```
   node server/server.js
   ```
4. Data is saved in `data/brainboost.db` (created automatically). To start fresh, stop the server and delete the `data` folder. An older `data/db.json` is imported the first time.

Live Server and `python -m http.server` no longer work, because the game needs the backend.

## The API

Routes are in `server/server.js`.

| Route | Needs login | What it does |
|---|---|---|
| POST /api/register | no | Make an account (username, email, password) |
| POST /api/login | no | Log in; sets the HttpOnly cookie `bb_sid` |
| POST /api/logout | no | End the session on the server and clear the cookie |
| GET /api/me | yes | Your profile: pearls, daily streak, missions, colour, leaderboard place |
| GET /api/leaderboard | no | Top players (name, pearls, streak, colour only) |
| GET /api/history | yes | Your last 200 rounds |
| POST /api/colour | yes | Choose a fish colour (only listed colours) |
| POST /api/game/start | yes | Start a mission at easy, medium or hard |
| POST /api/game/round | yes | Get the next round: pictures and target (never the solution) |
| POST /api/game/answer | yes | Send the chosen signs; the server checks them, scores them and saves them |
| POST /api/game/exit | yes | Leave the mission |

## Security

What the backend does:

- **Passwords:** scrypt with a random salt for every user. Only `salt:hash` is saved.
- **Login:** the same message for a wrong user and a wrong password, the same work for both, and 5 wrong tries lock an account for one minute.
- **Sessions:** a random 32-byte token in an HttpOnly, SameSite=Strict cookie that lasts one hour. The server saves only a SHA-256 hash of the token and can end a session at logout.
- **Requests:** must be JSON and at most 20 KB. Login and register are rate limited per address.
- **Files:** only `index.html`, `css/`, `js/` and `images/` can be downloaded (an allow list), and the page has a Content-Security-Policy.
- **Bad requests:** badly formed requests are refused without stopping the server.
- **Event log:** passwords and emails are hidden in the browser's event log.
- **SQL:** all database queries use `?` placeholders, so typed text cannot change a query (SQL injection).
- **Cheating:** answers, solutions and the timer are on the server. The round the browser receives has no solution.

## Tests

- `npm test`: 44 tests. They start the real server with a pretend Fish API and cover the rules, scoring, the Fish API client and its fallback, password hashing, registration, login, cookie flags, lockout, sessions, the whole game, the leaderboard, the blocked files and error cases (bad requests, bad Fish API replies, skipped rounds, hidden passwords, damaged database file) and the database (saved after restart, SQL injection text, duplicate names, transactions, import of old data). No packages needed.
- `npm install` once, then `npm run test:ui`: 26 checks that click through every screen in a simulated browser (jsdom) against the real server, including leaving a round early and an ended login.

## Test the offline backup (Fish API down)

The game calls the Fish API from the server. If the Fish API cannot be reached, the server tries twice, then draws its own picture. The player sees a yellow message: "Offline practice mode".

To test it, start the server with a wrong Fish address.

Windows PowerShell:

```
$env:UPSTREAM="http://127.0.0.1:9/x"; node server/server.js
```

Mac or Linux:

```
UPSTREAM=http://127.0.0.1:9/x node server/server.js
```

Open http://localhost:3000, log in, and start a round. You should see a drawn picture and the yellow message.

To go back to normal, stop the server (Ctrl+C), close the terminal window, and start it again with `node server/server.js`.

> **Note:** turning the browser offline in F12 does not test this. That cuts the browser from our own server, so the game shows "The game server did not answer". The Fish API is called by the server, not the browser.

## Files

| File | Job |
|---|---|
| index.html, css/style.css, images/ | Screens, theme and hand-drawn SVG artwork |
| js/main.js | Connects screen events to the backend calls (composition root) |
| js/ui.js | The only file that changes the page (DOM) |
| js/api.js | The only browser file that uses the network: calls our backend |
| js/auth.js | Sends register, login, logout and profile requests |
| js/game.js | Shows the clock and sends answers. No DOM code |
| js/eventBus.js | Publish/subscribe hub that connects the modules |
| js/rank.js, js/strength.js, js/avatar.js | Small pure functions (ranks and stars, password meter, avatar) |
| server/server.js | HTTP server: API routes and the game files |
| server/accounts.js | Accounts, scrypt passwords, sessions, history, leaderboard (SQL queries) |
| server/database.js | Opens the SQLite database, creates the tables, transactions, import of old data |
| server/rules.js | Game rules: targets, signs, exact division, scoring |
| server/fish.js | The only code that talks to the Fish API (timeout, retry, local fallback) |
| check-fish.js | Small tool: shows one live Fish API picture and its numbers |
| tests/ | Automatic tests |

## The four themes

1. **Coupling and cohesion:** one job per file in the browser and on the server. The rules (`rules.js`) are pure functions, the accounts are separate from the routes, and the Fish API code is in one file.
2. **Events:** the browser modules talk through `eventBus.js` (for example `ui:answer`, `round:ready`, `timer:tick`, `round:ended`). The server answers each request and holds no screen code.
3. **Interoperability:** the browser talks to our own JSON API. Our backend talks to the Fish API over HTTPS (`out=csv&base64=yes`, format taken from the unit's Java example), with a 5 second timeout, a retry and a locally drawn puzzle if the service is down.
4. **Virtual identity:** salted scrypt hashes, an HttpOnly session cookie, server-side sessions and a lockout. The browser never sees the cookie or any password hash.

## Known limits

An honest list of weaknesses:

- SQLite is a single file on one computer, and Node's calls to it block while they run. A large system would use a database server such as PostgreSQL.
- There is no backup and no tool for changing the table design later (migrations).
- Locally the site uses plain http, so the cookie has no `Secure` flag. Behind https it should have one.
- An unfinished mission is kept in the server's memory, so a restart ends it (points already earned are saved).
- There is no password reset and no email check.
- After 5 wrong tries the "Too many attempts" message appears only for real accounts, and registration says when a name is taken, so someone could find out which usernames exist.
- The list of fish colours is written twice (`js/avatar.js` and `server/server.js`).
- A player can leave a hard round and start a new mission without it being saved in the history.
- The daily streak uses UTC dates.
- Lockout is per account. Rate limiting is per address and kept in memory.
- Screens are switched in one page, so the browser Back button does not move between screens.
- Accounts made in the older browser-only version are not moved to the backend.

## Changes since the Week 8 version

| Week 8 version | This version |
|---|---|
| Accounts, scores and history in the browser (localStorage) | Saved by the Node server in an SQLite database |
| PBKDF2 hashing in the browser, cookie set by JavaScript | scrypt on the server, HttpOnly cookie |
| Answers and scoring in the browser | Answers, timer and scoring on the server |
| Browser could call the Fish API directly | Only the server calls the Fish API |
| Could run without Node | Needs Node |

## Database tables

| Table | Holds | Linked to |
|---|---|---|
| users | name (unique), email, salt:hash, lockout counters, pearls, streak, missions, colour | |
| sessions | SHA-256 of the cookie value, expiry time | users |
| rounds | date, level, result, pearls | users |

## sources

- The Fish API request format comes from the unit's Java example (`GameServer.java`).
- Fish Game API by Marc Conrad: https://marcconrad.com/uob/fish/doc.php (not for commercial use; may be discontinued without notice).
- Test tool: jsdom (npm package), used only by `npm run test:ui`.