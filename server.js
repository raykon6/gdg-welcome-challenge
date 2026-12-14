// Serves the workbench and gates the flag server-side. No dependencies.
// Configure with environment variables: FLAG (required), PORT (default 8080).
//
// The flag is NOT handed out for a finished build. A finished build only boots
// the machine to a locked Windows sign-in. To reach the flag you must actually
// carry out the "utilman" privilege-escalation against the server:
//   1. POST /api/boot    {build}                      -> locked session token
//   2. POST /api/recovery{session, command}           -> replace utilman.exe with
//                                                         cmd.exe to get a SYSTEM session
//   3. POST /api/system  {session, command}           -> whoami / net user / type flag.txt
//   4. POST /api/login   {session, user, password}    -> sign in with the reset password
// Every step is verified from a signed token the server issued; the client
// cannot forge "I replaced utilman" or "I know the password". The flag is only
// released to a SYSTEM-level session (type flag.txt) or to a sign-in whose
// password was set through that SYSTEM shell.
'use strict';
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const crypto = require('node:crypto');

const FLAG = process.env.FLAG;
const PORT = Number(process.env.PORT) || 8080;
if (!FLAG) {
  console.error('FLAG is not set. Start the challenge with the FLAG environment variable.');
  process.exit(1);
}

// Signed, stateless session tokens. The signing key is derived from the flag,
// so it is stable for a given instance (survives restarts) and unguessable
// without the flag. A token is `base64url(json).base64url(hmac)`.
const KEY = crypto.createHmac('sha256', FLAG).update('workbench-session-v1').digest();
const b64u = (buf) => Buffer.from(buf).toString('base64url');
function sign(state) {
  const payload = b64u(JSON.stringify(state));
  const mac = crypto.createHmac('sha256', KEY).update(payload).digest('base64url');
  return `${payload}.${mac}`;
}
function open(token) {
  if (typeof token !== 'string' || token.indexOf('.') < 0) return null;
  const [payload, mac] = token.split('.');
  const expect = crypto.createHmac('sha256', KEY).update(payload).digest('base64url');
  const a = Buffer.from(mac);
  const b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try { return JSON.parse(Buffer.from(payload, 'base64url').toString()); } catch { return null; }
}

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

// The next challenge's locked zip. It lives in private/ (never served as a static
// file) and is only handed out with a download token the server signs at the same
// moment it releases the flag, so it cannot be fetched without solving.
const NEXT_NAME = 'The Matrix - Follow the White Rabbit.zip';
const NEXT_PATH = path.join(__dirname, 'private', NEXT_NAME);
const NEXT_FILE = fs.existsSync(NEXT_PATH) ? fs.readFileSync(NEXT_PATH) : null;
if (!NEXT_FILE) console.warn(`Next-challenge file not found (${NEXT_PATH}); the desktop download is disabled.`);
const solvedExtras = () => (NEXT_FILE ? { download: sign({ stage: 'solved' }), nextName: NEXT_NAME } : {});

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}

function readJson(req, res, cb) {
  let body = '';
  req.setEncoding('utf8');
  req.on('data', (chunk) => {
    if (res.writableEnded) return;
    body += chunk;
    if (body.length > 2048) {
      res.setHeader('Connection', 'close');
      sendJson(res, 413, { error: 'Request too large' });
    }
  });
  req.on('end', () => {
    if (res.writableEnded) return;
    let data;
    try { data = JSON.parse(body); } catch { /* handled below */ }
    if (!data || typeof data !== 'object') return sendJson(res, 400, { error: 'Expected JSON' });
    cb(data);
  });
}

// ---- The hardware build: a prerequisite for booting, never the flag gate. ----
const DIMMS = ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];
const REQUIRED = {
  cpu: ['CPU'],
  cooler: ['CPU'],
  ram1: DIMMS,
  ram2: DIMMS,
  gpu: ['PCIEX16_1', 'PCIEX16_2'],
  ssd: ['M2_1', 'M2_2'],
  psu: ['CASE'],
  board: ['CASE'],
  cord: ['SOCKET'],
};
function isComplete(build) {
  if (!build || typeof build !== 'object') return false;
  const names = Object.keys(build);
  return names.length === Object.keys(REQUIRED).length
    && names.every((name) => Object.hasOwn(REQUIRED, name) && REQUIRED[name].includes(build[name]))
    && build.ram1 !== build.ram2;
}

// ---- Command parsing for the simulated consoles. ----
const norm = (s) => String(s == null ? '' : s).trim().replace(/\s+/g, ' ');
function replacesUtilman(command) {
  const l = norm(command).toLowerCase().replace(/"/g, '');
  if (!l.startsWith('copy ')) return false;
  const c = l.indexOf('cmd.exe');
  const u = l.indexOf('utilman.exe');
  return c >= 0 && u > c;
}

// POST /api/boot — a finished build boots to a LOCKED sign-in. No flag here.
function boot(data, res) {
  if (!isComplete(data.build)) return sendJson(res, 200, { boots: false });
  return sendJson(res, 200, { boots: true, session: sign({ stage: 'locked' }) });
}

// POST /api/recovery — the WinRE command prompt. This is the intended foothold:
// it lets you overwrite the accessibility tool, mirroring a real offline attack.
function recovery(data, res) {
  const s = open(data.session);
  if (!s) return sendJson(res, 401, { ok: false, lines: ['Session expired. Reboot the PC and try again.'] });
  const cmd = norm(data.command);
  const l = cmd.toLowerCase();
  if (l === '' || l === 'exit') return sendJson(res, 200, { ok: true, lines: [] });
  if (l === 'help' || l === '?') {
    return sendJson(res, 200, { ok: true, lines: [
      'Replace the accessibility tool with a command shell, then reboot. For example:',
      '  copy c:\\windows\\system32\\cmd.exe c:\\windows\\system32\\utilman.exe',
    ] });
  }
  if (replacesUtilman(cmd)) {
    return sendJson(res, 200, {
      ok: true, replaced: true,
      lines: ['Overwrite C:\\Windows\\System32\\utilman.exe? (Yes/No/All): Yes', '        1 file(s) copied.'],
      session: sign({ stage: 'locked', utilman: true }),
    });
  }
  if (l.startsWith('copy') && l.includes('sethc.exe')) {
    return sendJson(res, 200, { ok: true, lines: [
      '        1 file(s) copied.',
      'Sticky Keys (five Shift presses) is not wired up here — replace utilman.exe instead.',
    ] });
  }
  if (l.startsWith('copy')) {
    return sendJson(res, 200, { ok: false, lines: ['The system cannot find the file specified.', '        0 file(s) copied.'] });
  }
  if (l.startsWith('dir')) {
    return sendJson(res, 200, { ok: true, lines: [' Volume in drive X is Boot', ' Directory of X:\\Sources', '', 'cmd.exe   setup.exe   recovery\\'] });
  }
  return sendJson(res, 200, { ok: false, lines: [
    `'${cmd.split(' ')[0]}' is not recognized as an internal or external command,`,
    'operable program or batch file.',
  ] });
}

// POST /api/system — the SYSTEM shell behind Ease of Access. Only works if the
// session proves utilman.exe was replaced. One of the two flag release points.
function system(data, res) {
  const s = open(data.session);
  if (!s) return sendJson(res, 401, { lines: ['Session expired. Reboot the PC and try again.'] });
  if (!s.utilman) return sendJson(res, 403, { lines: ['Access is denied.'] });
  const cmd = norm(data.command);
  const l = cmd.toLowerCase();
  if (l === '' || l === 'exit') return sendJson(res, 200, { lines: [] });
  if (l === 'whoami') return sendJson(res, 200, { lines: ['nt authority\\system'] });
  if (l.startsWith('type') && l.includes('flag.txt')) {
    return sendJson(res, 200, { lines: [FLAG], flag: FLAG, ...solvedExtras() });
  }
  const parts = cmd.split(' ');
  if (parts[0].toLowerCase() === 'net' && (parts[1] || '').toLowerCase() === 'user') {
    const who = (parts[2] || '').toLowerCase();
    if (!who) {
      return sendJson(res, 200, { lines: ['User accounts for \\\\DESKTOP-CTF', '', 'Administrator            Guest', 'The command completed successfully.'] });
    }
    if (who !== 'administrator') return sendJson(res, 200, { lines: ['The user name could not be found.'] });
    if (parts.length < 4) {
      return sendJson(res, 200, { lines: ['User name                    Administrator', 'Account active               Yes', 'The command completed successfully.'] });
    }
    const pw = parts.slice(3).join(' ');
    return sendJson(res, 200, {
      lines: ['The command completed successfully.', '', `Password set. Type  exit , then sign in as Administrator with: ${pw}`],
      session: sign({ ...s, adminPw: pw }),
    });
  }
  return sendJson(res, 200, { lines: [
    `'${parts[0]}' is not recognized as an internal or external command,`,
    'operable program or batch file.',
  ] });
}

// POST /api/login — the sign-in screen. The flag is released only if the
// password matches one that was set through the SYSTEM shell (net user).
function login(data, res) {
  const s = open(data.session);
  if (!s) return sendJson(res, 401, { ok: false });
  const user = String(data.user == null ? '' : data.user).toLowerCase();
  const ok = user === 'administrator' && s.adminPw != null && data.password === s.adminPw;
  return sendJson(res, 200, ok ? { ok: true, flag: FLAG, ...solvedExtras() } : { ok: false });
}

const ROUTES = {
  '/api/boot': boot,
  '/api/recovery': recovery,
  '/api/system': system,
  '/api/login': login,
};

const server = http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const url = req.url.split('?')[0];

  // GET /download/next?t=<token> — the next challenge file, for solvers only.
  if (url === '/download/next') {
    const token = new URL(req.url, 'http://x').searchParams.get('t');
    const s = open(token);
    if (!NEXT_FILE || !s || s.stage !== 'solved' || (req.method !== 'GET' && req.method !== 'HEAD')) {
      res.writeHead(403, { 'Content-Type': 'text/plain', 'Cache-Control': 'no-store' });
      return res.end('Access is denied. Solve the challenge first.');
    }
    res.writeHead(200, {
      'Content-Type': 'application/zip',
      'Content-Length': NEXT_FILE.length,
      'Content-Disposition': `attachment; filename="${NEXT_NAME}"`,
      'Cache-Control': 'no-store',
    });
    return res.end(req.method === 'HEAD' ? undefined : NEXT_FILE);
  }

  const route = ROUTES[url];
  if (route) {
    if (req.method === 'POST') return readJson(req, res, (data) => route(data, res));
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST' });
  }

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
