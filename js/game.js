
// The game in the browser: it shows the clock and sends the player's answer. No DOM code here: it only emits events.
// The RULES, the answers, the timer check and the score are on the server (server/rules.js), so a player cannot cheat.
import { post } from './api.js';
import { bus } from './eventBus.js';

let st = null, timer = null;
let turn = 0;               // goes up on every stop. A server reply that belongs to an older turn is ignored.

export function newSession(level) { stop(); st = { level, started: false, left: 0, open: false }; }
export function stop() { turn++; clearInterval(timer); if (st) st.open = false; }

// Starts a mission if needed, then asks for a round. 409 means the server no longer has this mission
// (for example it was restarted), so we start a new one and ask again, once.
async function requestRound(s, again = true) {
  try {
    if (!s.started) { await post('/api/game/start', { level: s.level }); s.started = true; }
    return await post('/api/game/round');             // pictures, target, seconds. The solution stays on the server.
  } catch (e) {
    if (e.status !== 409 || !again) throw e;
    s.started = false;
    return requestRound(s, false);
  }
}

// Asks the server for the next round, then starts the clock on the screen.
export async function nextRound() {
  stop();
  const mine = turn, s = st;
  bus.emit('round:loading');
  let r;
  try { r = await requestRound(s); }
  catch (e) { if (mine === turn) throw e; return; }
  if (mine !== turn) return;                          // the player left while it was loading
  s.left = r.left; s.open = true;
  bus.emit('round:ready', r);
  timer = setInterval(() => { s.left--; bus.emit('timer:tick', s.left); if (s.left <= 0) submit(null).catch(e => bus.emit('game:error', e)); }, 1000);   // null = time is up
}

// Sends the chosen operators (for example ['+', '÷']). The server checks them and works out the points.
export async function submit(ops) {
  if (!st?.open) return;
  st.open = false; clearInterval(timer);
  const mine = turn;
  let result;
  try { result = await post('/api/game/answer', { ops }); }
  catch (e) { if (mine === turn) throw e; return; }
  if (mine === turn) bus.emit('round:ended', result);
}
