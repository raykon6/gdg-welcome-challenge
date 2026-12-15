// Game logic shared by the local server (dev-server.js) and the Vercel functions (api/*.js).
// Every step is verified from a signed token the server issued; the flag and the
// next-challenge download are only released after the utilman escalation.
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const FLAG = process.env.FLAG;
if (!FLAG) throw new Error('FLAG is not set. Set the FLAG environment variable.');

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


// The next challenge's locked zip. It lives in private/ (never served as a static
// file) and is only handed out with a download token the server signs at the same
// moment it releases the flag, so it cannot be fetched without solving.
const NEXT_NAME = 'The Matrix - Follow the White Rabbit.zip';
const NEXT_PATH = [path.join(process.cwd(), 'private', NEXT_NAME), path.join(__dirname, '..', 'private', NEXT_NAME)]
  .find((p) => fs.existsSync(p));
const NEXT_FILE = NEXT_PATH ? fs.readFileSync(NEXT_PATH) : null;
if (!NEXT_FILE) console.warn('Next-challenge file not found; the desktop download is disabled.');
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

// Backing up utilman.exe first (copy/move/ren utilman.exe <somewhere>) is what a careful
// attacker does, and real cmd lets you. Succeeds, but grants nothing: only replacing
// utilman.exe with cmd.exe does. Returns the console output, or null if not a backup.
function backsUpUtilman(command) {
  const parts = norm(command).toLowerCase().replace(/"/g, '').split(' ');
  const verb = parts[0];
  if (!['copy', 'xcopy', 'move', 'ren', 'rename'].includes(verb)) return null;
  const args = parts.slice(1).filter((a) => !a.startsWith('/'));
  const src = args[0] || '';
  if (!/(^|\\)utilman\.exe$/.test(src) || args.join(' ').includes('cmd.exe')) return null;
  const dst = args[1];
  if (!dst) return ['The file cannot be copied onto itself.', '        0 file(s) copied.'];
  if (dst === src) return ['The file cannot be copied onto itself.', '        0 file(s) copied.'];
  if (verb === 'move') return ['        1 file(s) moved.'];
  if (verb === 'ren' || verb === 'rename') return [];
  return ['        1 file(s) copied.'];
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
  const backup = backsUpUtilman(cmd);
  if (backup) return sendJson(res, 200, { ok: true, lines: backup });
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

// POST /api/<name>. Uses the body Vercel already parsed when there is one.
function handle(name, req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const route = ROUTES['/api/' + name];
  if (!route) return sendJson(res, 404, { error: 'Not found' });
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Use POST' });
  }
  if (req.body !== undefined) {
    const data = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return null; } })() : req.body;
    if (!data || typeof data !== 'object') return sendJson(res, 400, { error: 'Expected JSON' });
    if (JSON.stringify(data).length > 2048) return sendJson(res, 413, { error: 'Request too large' });
    return route(data, res);
  }
  return readJson(req, res, (data) => route(data, res));
}

// GET /download/next?t=<token> — the next challenge file, for solvers only.
function download(req, res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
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

module.exports = { handle, download, ROUTES };
