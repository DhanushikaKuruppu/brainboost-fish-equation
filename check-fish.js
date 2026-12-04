
// Checks the live Fish API. Run: node check-fish.js   Then open check-fish.html and count the fish.
const fs = require('fs'), https = require('https');
https.get('https://marcconrad.com/uob/fish/api.php?out=csv&base64=yes&t=' + Date.now(), res => {
  let body = '';
  res.on('data', c => body += c);
  res.on('end', () => {
    const [picture, ...numbers] = body.trim().split(',');
    console.log('Status:', res.statusCode, '| Numbers sent:', numbers.join(' and '));
    try {
      const p = require('./server/fish').parse(body);
      fs.writeFileSync('check-fish.html', '<img src="' + p.image + '"><h2>Numbers sent: ' + numbers.join(' and ') + '. The game uses: ' + p.solution + '</h2>');
      console.log('OK. Open check-fish.html. The game uses:', p.solution);
    } catch (e) { console.log('Problem:', e.message, '| Reply starts:', body.slice(0, 80)); }
  });
}).on('error', e => console.log('Cannot reach the Fish API:', e.message));
