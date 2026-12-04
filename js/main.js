
// Composition root: wires UI events to the backend (accounts, game) and the screens.
import { bus } from './eventBus.js';
import * as auth from './auth.js';
import * as game from './game.js';
import * as ui from './ui.js';
import { COLOURS } from './avatar.js';

let me = null;                                          // the logged-in player's profile, as the server sent it
// One place for errors. 401 = the one-hour login has ended, so ask the player to log in again.
function fail(e) {
  game.stop();
  if (e && e.status === 401) { me = null; ui.show('login'); bus.emit('ui:error', { where: 'login', msg: 'Your session has ended. Please log in again.' }); }
  else ui.show('error');
}
const run = () => game.nextRound().catch(fail);
const refresh = async () => (me = await auth.me());
// Runs a screen's loading code and sends any problem to fail().
const onScreen = (name, load) => bus.on('screen:' + name, () => load().catch(fail));

bus.on('ui:login', async ({ u, p }) => {
  try { me = await auth.login(u, p); ui.show('dashboard'); }
  catch (e) { bus.emit('ui:error', { where: 'login', msg: e.message }); }
});
bus.on('ui:register', async f => {
  try { await auth.register(f.u, f.e, f.p, f.p2); ui.show('login'); bus.emit('ui:error', { where: 'login', msg: 'Account created. Please log in.' }); }
  catch (e) { bus.emit('ui:error', { where: 'register', msg: e.message }); }
});
bus.on('ui:logout', async () => { game.stop(); await auth.logout(); me = null; ui.show('welcome'); });

// When a screen opens, ask the server for fresh data and draw it.
bus.on('screen:welcome', async () => ui.renderTeaser(await auth.leaderboard()));
onScreen('dashboard', async () => { await refresh(); ui.renderDashboard(me.name, me); });
bus.on('screen:leaderboard', async () => ui.renderLeaderboard(await auth.leaderboard(), me && me.name));
onScreen('profile', async () => { await refresh(); ui.renderProfile(me.name, me, me.place); });
onScreen('progress', async () => { await refresh(); ui.renderProgress(await auth.history(), me); });
bus.on('ui:colour', async c => {
  if (!COLOURS.includes(c)) return;
  try { me = await auth.setColour(c); ui.renderProfile(me.name, me, me.place); } catch (e) { fail(e); }
});

bus.on('ui:start', ({ level }) => { game.newSession(level); ui.show('game'); run(); });
bus.on('ui:next', () => { ui.show('game'); run(); });
bus.on('ui:exit', () => { game.stop(); auth.leaveGame(); ui.show('dashboard'); });
bus.on('ui:answer', ops => game.submit(ops).catch(fail));
bus.on('game:error', fail);                             // the automatic time-up answer failed
bus.on('round:ended', r => { if (r.user) me = r.user; });   // the server has already saved the points, streak and history

me = await auth.me().catch(() => null);                 // resume a login: the cookie is sent by the browser
ui.show(me ? 'dashboard' : 'welcome');
