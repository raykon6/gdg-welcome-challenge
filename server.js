// Local server for the workbench (Docker or `node --env-file=.env server.js`).
// The hosted version runs on Vercel: public/ is served statically and api/*.js
// call the same game logic in lib/game.js.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const game = require('./lib/game.js');

const PORT = Number(process.env.PORT) || 8080;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
};

// Files are read once at startup. Requests only look names up in this map,
// so no request can reach anything outside public/.
const files = new Map();
const root = path.join(__dirname, 'public');
for (const entry of fs.readdirSync(root, { recursive: true, withFileTypes: true })) {
  if (!entry.isFile()) continue;
  const full = path.join(entry.parentPath, entry.name);
  const body = fs.readFileSync(full);
  files.set('/' + path.relative(root, full).split(path.sep).join('/'), {
    body, gzip: zlib.gzipSync(body), type: TYPES[path.extname(full)] || 'application/octet-stream',
  });
}
files.set('/', files.get('/index.html'));


const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const url = req.url.split('?')[0];
  if (url === '/download/next') return game.download(req, res);
  if (url.startsWith('/api/') && game.ROUTES[url]) return game.handle(url.slice(5), req, res);

  const file = files.get(url);
  if (!file || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Not found');
  }
  const gzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '');
  const body = gzip ? file.gzip : file.body;
  res.writeHead(200, {
    'Content-Type': file.type,
    'Content-Length': body.length,
    'Cache-Control': 'no-cache',
    Vary: 'Accept-Encoding',
    ...(gzip && { 'Content-Encoding': 'gzip' }),
  });
  res.end(req.method === 'HEAD' ? undefined : body);
});

server.listen(PORT, () => console.log(`Workbench running on port ${PORT}`));
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => process.exit(0));
