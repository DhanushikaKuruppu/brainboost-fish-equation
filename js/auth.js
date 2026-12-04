
// Virtual identity in the browser: it only SENDS requests. The server does the real work
// (password hashing, lockout, sessions and the HttpOnly cookie): see server/accounts.js.
import { get, post } from './api.js';

export function register(username, email, pw, pw2) {
  if (pw !== pw2) return Promise.reject(new Error('Passwords do not match.'));   // quick check here; the server checks everything again
  return post('/api/register', { username, email, password: pw });
}
export const login = (username, pw) => post('/api/login', { username, password: pw });   // the server sets the cookie
export const logout = () => post('/api/logout').catch(() => {});
export const me = () => get('/api/me');                                                   // fails with status 401 if not logged in
export const leaveGame = () => post('/api/game/exit').catch(() => {});
export const leaderboard = () => get('/api/leaderboard').catch(() => []);
export const history = () => get('/api/history');
export const setColour = colour => post('/api/colour', { colour });
