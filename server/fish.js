
// Source: the request format follows the unit's example code GameServer.java (Fish Game API by Marc Conrad).
// The ONLY place that talks to the Fish API. It runs on the server, so the browser never calls the Fish API.
// Fish API format (from the unit's Java example GameServer.java): CSV + base64 -> "<base64 image>,<fish count>,<treasure chest count>"
const http = require('http'), https = require('https');
const url = () => process.env.UPSTREAM || 'https://marcconrad.com/uob/fish/api.php?out=csv&base64=yes';

// Image type from the first letters of the base64 text: iVBOR = PNG, /9j/ = JPEG, R0lGOD = GIF.
const mime = b64 => b64.startsWith('iVBOR') ? 'image/png' : b64.startsWith('/9j/') ? 'image/jpeg' : b64.startsWith('R0lGOD') ? 'image/gif' : 'image/png';

// One HTTP request with a 5 second timeout. Resolves with the reply text, or throws on any problem.
function get(address) {
  return new Promise((resolve, reject) => {
    const lib = address.startsWith('https') ? https : http;
    const req = lib.get(address, { timeout: 5000 }, res => {
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      let body = '';
      res.setEncoding('utf8');
      res.on('data', c => { body += c; if (body.length > 2e6) req.destroy(new Error('Reply too big')); });
      res.on('end', () => resolve(body));
    });
    req.on('timeout', () => req.destroy(new Error('Timeout')));
    req.on('error', reject);
  });
}

// "<picture>,<number>[,<number>]" -> { image, solution, offline }. Throws if the reply has the wrong format.
// The live service sends two numbers: fish, then treasure chests. The game uses the fish count (checked against live pictures).
function parse(text) {
  const [b64, ...numbers] = String(text).trim().split(',');
  // Never trust another system's reply: the picture must look like base64 and every number must be whole.
  if (!/^[A-Za-z0-9+/=]+$/.test(b64 || '') || !numbers.length || !numbers.every(n => /^\s*\d+\s*$/.test(n))) throw new Error('Unexpected response format');
  return { image: 'data:' + mime(b64) + ';base64,' + b64, solution: Number(numbers[0]), offline: false };
}

// Last choice: draw a puzzle ourselves, so the game still works with no internet. offline: true tells the player.
function localPuzzle() {
  const n = 1 + Math.floor(Math.random() * 12);
  const cells = [...Array(18).keys()].sort(() => Math.random() - 0.5).slice(0, n);   // 18 spots: 6 across, 3 down
  const colours = ['#f97316', '#eab308', '#ec4899', '#14b8a6', '#6366f1'];
  const fish = cells.map(c => {
    const x = (c % 6) * 60 + 30 + Math.random() * 10, y = Math.floor(c / 6) * 60 + 30 + Math.random() * 10;
    const col = colours[Math.floor(Math.random() * colours.length)];
    return '<g transform="translate(' + x + ' ' + y + ')"><ellipse rx="20" ry="12" fill="' + col + '"/><polygon points="-18,0 -30,-10 -30,10" fill="' + col +
      '"/><circle cx="10" cy="-3" r="2.5" fill="#fff"/><circle cx="11" cy="-3" r="1.2" fill="#111"/></g>';
  }).join('');
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 360 180"><rect width="360" height="180" fill="#bfe9ff"/>' + fish + '</svg>';
  return { image: 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg), solution: n, offline: true };
}

// The function the rest of the server uses. Two tries, then the local puzzle. The reason for each failure is logged.
async function fetchPuzzle() {
  for (let attempt = 1; attempt <= 2; attempt++) {
    try { const u = url(); return parse(await get(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now())); }
    catch (e) { console.warn('Fish API attempt ' + attempt + ' failed:', e.message); }
  }
  return localPuzzle();
}

module.exports = { fetchPuzzle, parse, localPuzzle };
