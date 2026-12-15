import * as THREE from '../vendor/three.min.js';
import { M, Parts } from './parts.js';

const W = 1280, H = 720;

const REC_PROMPT = 'X:\\Sources> ';
const SYS_PROMPT = 'C:\\Windows\\system32> ';
const FLAG_PATH = 'c:\\users\\administrator\\desktop\\flag.txt';

/**
 * Desktop monitor. Origin is the middle of the stand's base; the screen faces +z.
 *
 * Once the PC boots it shows a locked Windows sign-in, and the player has to work
 * the classic "utilman" trick on the screen itself: boot to recovery, replace
 * utilman.exe with cmd.exe, then use Ease of Access to get a SYSTEM shell and
 * reset the password (or read the flag). Clicks come in as screen coordinates
 * from main.js; typing comes in through screenKey.
 */
export function createMonitor() {
  const root = new THREE.Group();
  root.name = 'monitor';
  const p = new Parts();
  p.add(new THREE.RoundedBoxGeometry(24, 1, 17, 2, 0.4), M.lamp, 0, 0.5, 0);
  p.box(M.lamp, 0, 1, -3.4, 5, 24, 1.6);
  p.add(new THREE.RoundedBoxGeometry(56, 33, 2.2, 3, 0.5), M.charcoal, 0, 27.5, 0);
  p.box(M.charcoal, 0, 19, -2, 26, 16, 2.4);
  root.add(p.build());

  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const c = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const screen = new THREE.Mesh(
    new THREE.PlaneGeometry(54, 30.4),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
  );
  screen.position.set(0, 28, 1.12);
  root.add(screen);

  const led = new THREE.Mesh(new THREE.PlaneGeometry(0.9, 0.25), new THREE.MeshBasicMaterial({ color: 0x6b3a08 }));
  led.position.set(24, 11.9, 1.13);
  root.add(led);

  const glow = new THREE.PointLight(0x7fb4ff, 0, 70, 1);
  glow.position.set(0, 27, 12);
  root.add(glow);

  /* ---------- 2D drawing helpers ---------- */

  const fill = (color, x = 0, y = 0, w = W, h = H) => { c.fillStyle = color; c.fillRect(x, y, w, h); };
  const panel = (x, y, w, h, r, color) => { c.fillStyle = color; c.beginPath(); c.roundRect(x, y, w, h, r); c.fill(); };
  const stroke = (x, y, w, h, r, color, lw = 2) => {
    c.strokeStyle = color; c.lineWidth = lw; c.beginPath(); c.roundRect(x, y, w, h, r); c.stroke();
  };
  const text = (value, x, y, font, color, align = 'left') => {
    c.font = `${font} "Segoe UI", Arial, sans-serif`;
    c.fillStyle = color;
    c.textAlign = align;
    c.textBaseline = 'middle';
    c.fillText(value, x, y);
  };
  const windowsLogo = (x, y, size, color) => {
    const pane = size * 0.475, step = size - pane;
    for (const dx of [0, step]) for (const dy of [0, step]) fill(color, x + dx, y + dy, pane, pane);
  };

  const wrapFlag = (flag) => {
    // Flags have no spaces, so wrap by character to whatever fits a terminal line.
    c.font = '400 22px Consolas, "Courier New", monospace';
    const out = [];
    let line = '';
    for (const ch of [...(flag ?? ''), null]) {
      if (ch === null || c.measureText(line + ch).width > W - 60) { out.push(line); line = ''; }
      line += ch ?? '';
    }
    return out;
  };

  /* ---------- puzzle state ---------- */

  let st = 'off';
  let flagText = ''; // only set once the server releases the flag
  let nextFile = false; // the server offered the next challenge file
  let utilmanReplaced = false; // server confirmed Ease of Access now opens a SYSTEM shell
  let pwInput = '';
  let lockError = '';
  let lockNote = ''; // a one-line hint that depends on how far the player has got
  let powerMenu = false;
  let termLines = [];
  let termInput = '';
  let busy = false; // a server round-trip is in flight
  let regions = []; // clickable boxes for the current screen
  let cursorOn = true;
  let blinkTimer = null;

  const region = (id, x, y, w, h) => { regions.push({ id, x, y, w, h }); };

  const emitChange = () => { api.onChange?.(); };

  const isTerminal = () => st === 'reccmd' || st === 'systemcmd';
  const interactive = () => isTerminal() || st === 'lock' || st === 'winre1' || st === 'winre2'
    || (st === 'desktop' && nextFile); // the next-challenge zip icon is clickable

  function startBlink() {
    stopBlink();
    blinkTimer = setInterval(() => {
      cursorOn = !cursorOn;
      if (isTerminal() || st === 'lock') paint();
    }, 530);
  }
  function stopBlink() {
    if (blinkTimer) clearInterval(blinkTimer);
    blinkTimer = null;
    cursorOn = true;
  }

  /* ---------- screens ---------- */

  function drawBoot(t) {
    fill('#000');
    windowsLogo(W / 2 - 75, 220, 150, '#2f9bff');
    for (let i = 0; i < 6; i++) {
      const u = (((t * 0.6 - i * 0.045) % 1) + 1) % 1;
      const a = (u - Math.sin(u * Math.PI * 2) / 9) * Math.PI * 2 - Math.PI / 2;
      c.fillStyle = '#fff';
      c.beginPath();
      c.arc(W / 2 + Math.cos(a) * 30, 540 + Math.sin(a) * 30, 4.5, 0, 7);
      c.fill();
    }
  }

  function drawLock() {
    const bg = c.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#13233f');
    bg.addColorStop(0.55, '#20314f');
    bg.addColorStop(1, '#0c1526');
    fill(bg);

    // Clock, top-left.
    const now = new Date();
    text(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), 60, 70, '300 52px', '#eef3fb');
    text(now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' }), 62, 112, '400 20px', '#c4d2e6');

    // Instruction line.
    text('Locked. The sign-in needs a password you do not have.', W / 2, 150, '400 20px', 'rgba(230,238,250,0.85)', 'center');

    // Avatar.
    c.fillStyle = '#9fb0c3';
    c.beginPath(); c.arc(W / 2, 250, 66, 0, 7); c.fill();
    c.fillStyle = '#44506a';
    c.beginPath(); c.arc(W / 2, 232, 24, 0, 7); c.fill();
    c.beginPath(); c.arc(W / 2, 300, 40, Math.PI * 1.12, Math.PI * 1.88); c.fill();

    text('Administrator', W / 2, 360, '600 32px', '#f2f6fc', 'center');

    // Password box.
    const bx = W / 2 - 180, by = 392, bw = 360, bh = 48;
    panel(bx, by, bw, bh, 6, 'rgba(255,255,255,0.14)');
    stroke(bx, by, bw, bh, 6, 'rgba(255,255,255,0.4)');
    if (pwInput) text('•'.repeat(pwInput.length), bx + 18, by + bh / 2, '400 26px', '#fff');
    else text('Password', bx + 18, by + bh / 2, '400 20px', 'rgba(255,255,255,0.55)');
    // Submit arrow.
    const ax = bx + bw - 26;
    c.strokeStyle = 'rgba(255,255,255,0.75)';
    c.lineWidth = 2; c.beginPath(); c.arc(ax, by + bh / 2, 15, 0, 7); c.stroke();
    text('\u2192', ax, by + bh / 2 + 1, '400 22px', 'rgba(255,255,255,0.85)', 'center');
    region('pwfield', bx, by, bw - 36, bh);
    region('pwsubmit', ax - 18, by + bh / 2 - 18, 36, 36);

    if (lockError) text(lockError, W / 2, 470, '400 18px', '#ff9a90', 'center');
    else if (lockNote) text(lockNote, W / 2, 470, '400 18px', '#9fd0ff', 'center');

    // Bottom-right: Ease of Access and Power.
    const ey = H - 50;
    drawEaseIcon(W - 172, ey);
    region('ease', W - 172 - 24, ey - 24, 48, 48);
    drawPowerIcon(W - 64, ey);
    region('power', W - 64 - 24, ey - 24, 48, 48);
    text('Ease of Access', W - 172, ey + 36, '400 13px', 'rgba(220,230,245,0.75)', 'center');
    text('Power', W - 64, ey + 36, '400 13px', 'rgba(220,230,245,0.75)', 'center');

    if (powerMenu) {
      const mx = W - 236, my = H - 230, mw = 196, mh = 132;
      panel(mx, my, mw, mh, 8, '#2b3040');
      stroke(mx, my, mw, mh, 8, 'rgba(255,255,255,0.12)');
      const labels = [['sleep', 'Sleep'], ['shutdown', 'Shut down'], ['restart', 'Restart']];
      labels.forEach(([id, label], i) => {
        const ry = my + 10 + i * 34;
        text(label, mx + 18, ry + 17, '400 20px', '#eef2f8');
        region(id, mx, ry, mw, 32);
      });
      text('Hold Shift and click Restart \u2192 recovery', mx + mw / 2, my - 14, '400 14px', '#9fd0ff', 'center');
    }
  }

  function drawEaseIcon(x, y) {
    c.strokeStyle = 'rgba(235,242,252,0.85)';
    c.lineWidth = 2.5;
    c.beginPath(); c.arc(x, y, 21, 0, 7); c.stroke();
    c.fillStyle = 'rgba(235,242,252,0.9)';
    c.beginPath(); c.arc(x, y - 9, 3.2, 0, 7); c.fill(); // head
    c.beginPath();
    c.moveTo(x, y - 5); c.lineTo(x, y + 4); // body
    c.moveTo(x - 9, y - 1); c.lineTo(x + 9, y - 1); // arms
    c.moveTo(x, y + 4); c.lineTo(x - 7, y + 12); // legs
    c.moveTo(x, y + 4); c.lineTo(x + 7, y + 12);
    c.stroke();
  }

  function drawPowerIcon(x, y) {
    c.strokeStyle = 'rgba(235,242,252,0.85)';
    c.lineWidth = 2.5;
    c.beginPath(); c.arc(x, y + 1, 18, Math.PI * 1.75, Math.PI * 1.25); c.stroke();
    c.beginPath(); c.moveTo(x, y - 20); c.lineTo(x, y - 2); c.stroke();
  }

  function winreRow(id, x, y, w, h, title, sub) {
    panel(x, y, w, h, 6, 'rgba(255,255,255,0.06)');
    panel(x + 16, y + h / 2 - 22, 44, 44, 6, 'rgba(255,255,255,0.16)');
    text(title, x + 82, y + h / 2 - (sub ? 11 : 0), '400 26px', '#ffffff');
    if (sub) text(sub, x + 82, y + h / 2 + 18, '400 17px', 'rgba(255,255,255,0.7)');
    region(id, x, y, w, h);
  }

  function drawWinre1() {
    fill('#1e3a5f');
    text('Choose an option', 80, 96, '300 42px', '#ffffff');
    winreRow('troubleshoot', 80, 180, 760, 96, 'Troubleshoot', 'Reset your PC or see advanced options');
    winreRow('continue', 80, 296, 760, 96, 'Continue', 'Exit and continue to Windows');
    text('Recovery environment (WinRE)', 80, H - 40, '400 16px', 'rgba(255,255,255,0.6)');
  }

  function drawWinre2() {
    fill('#1e3a5f');
    text('Advanced options', 80, 96, '300 42px', '#ffffff');
    winreRow('cmd', 80, 170, 760, 92, 'Command Prompt', 'Use the Command Prompt for advanced troubleshooting');
    winreRow('repair', 80, 278, 760, 92, 'Startup Repair', 'Fix problems that keep Windows from loading');
    winreRow('back', 80, 386, 760, 92, 'Go back', '');
  }

  function drawTerminal(title) {
    fill('#0c0c0c');
    fill('#1f2430', 0, 0, W, 38);
    text(title, 16, 20, '400 17px', '#e8e8e8');
    c.font = '400 22px Consolas, "Courier New", monospace';
    c.textAlign = 'left';
    c.textBaseline = 'alphabetic';
    c.fillStyle = '#e6e6e6';
    const lh = 30, top = 72;
    const rows = Math.floor((H - top - 10) / lh);
    const shown = termLines.slice(-(rows - 1));
    let y = top;
    for (const ln of shown) { c.fillText(ln, 20, y); y += lh; }
    const promptStr = st === 'reccmd' ? REC_PROMPT : SYS_PROMPT;
    const current = busy ? '' : promptStr + termInput;
    c.fillText(current, 20, y);
    if (cursorOn) {
      const w = c.measureText(current).width;
      c.fillStyle = '#e6e6e6';
      c.fillRect(22 + w, y - 18, 10, 22);
    }
  }

  function drawDesktop() {
    const sky = c.createLinearGradient(0, 0, W, H);
    sky.addColorStop(0, '#0b2f6b');
    sky.addColorStop(0.55, '#2a74c9');
    sky.addColorStop(1, '#0d3d86');
    fill(sky);
    for (let i = 0; i < 11; i++) {
      c.save();
      c.translate(W / 2, H * 0.9);
      c.rotate((i - 5) * 0.3);
      const petal = c.createLinearGradient(-90, 0, 90, 0);
      petal.addColorStop(0, 'rgba(20,80,190,0.75)');
      petal.addColorStop(0.5, 'rgba(110,190,255,0.75)');
      petal.addColorStop(1, 'rgba(16,60,160,0.75)');
      c.fillStyle = petal;
      c.beginPath();
      c.ellipse(0, -250, 88, 280, 0, 0, 7);
      c.fill();
      c.restore();
    }

    panel(34, 34, 52, 60, 6, '#f4f6f8');
    for (let i = 0; i < 4; i++) fill('#9aa7b5', 44, 48 + i * 11, 32, 4);
    text('flag.txt', 60, 112, '400 17px', '#fff', 'center');

    if (nextFile) {
      // Next challenge: a zip "folder" icon on the desktop. Clicking it downloads the file.
      panel(30, 150, 60, 48, [4, 10, 6, 6], '#e9b949');
      panel(30, 142, 26, 12, [4, 4, 0, 0], '#e9b949');
      fill('#6b5a2a', 56, 150, 6, 48);
      for (let i = 0; i < 5; i++) fill(i % 2 ? '#f6e3a1' : '#3a3220', 56, 154 + i * 8, 6, 4);
      text('The Matrix -', 60, 216, '400 16px', '#fff', 'center');
      text('Follow the', 60, 236, '400 16px', '#fff', 'center');
      text('White Rabbit.zip', 60, 256, '400 16px', '#fff', 'center');
      region('nextzip', 8, 136, 108, 130);
    }

    const x = 230, y = 130, w = 820, h = 380;
    c.shadowColor = 'rgba(0,0,0,0.5)';
    c.shadowBlur = 40;
    panel(x, y, w, h, 10, '#fbfbfb');
    c.shadowBlur = 0;
    panel(x, y, w, 48, [10, 10, 0, 0], '#dfe8f3');
    text('flag.txt - Notepad', x + 20, y + 25, '400 19px', '#1b1b1b');
    text('\u2013     \u25a1     \u2715', x + w - 22, y + 25, '400 19px', '#1b1b1b', 'right');
    text('File     Edit     View', x + 20, y + 72, '400 18px', '#333');
    fill('#e3e3e3', x, y + 94, w, 1);
    text('Signed in as Administrator. Here is your flag:', x + 28, y + 140, '400 28px', '#1b1b1b');
    c.font = '700 34px Consolas, "Courier New", monospace';
    c.fillStyle = '#0a3d8f';
    c.textAlign = 'left';
    c.textBaseline = 'middle';
    const flagRows = wrapFlag(flagText);
    flagRows.forEach((line, row) => { if (row < 4) c.fillText(line, x + 28, y + 204 + row * 44); });
    if (nextFile) {
      const ny = y + 204 + Math.min(flagRows.length, 4) * 44 + 22;
      text('Your next challenge file is on the desktop:', x + 28, ny, '400 22px', '#1b1b1b');
      text('The Matrix - Follow the White Rabbit.zip (click it to download).', x + 28, ny + 32, '400 22px', '#1b1b1b');
      text('Unzip it with 7-Zip or WinRAR. The password is the flag above.', x + 28, ny + 64, '400 22px', '#555');
    }

    fill('rgba(226,236,248,0.94)', 0, H - 58, W, 58);
    const icons = ['#f2b632', '#2d8ae0', '#2aa36b', '#5b6ee1'];
    windowsLogo(W / 2 - 140, H - 45, 32, '#1173d4');
    icons.forEach((color, i) => panel(W / 2 - 82 + i * 54, H - 45, 32, 32, 7, color));
    const now = new Date();
    text(now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), W - 22, H - 39, '400 16px', '#1b1b1b', 'right');
    text(now.toLocaleDateString(), W - 22, H - 18, '400 16px', '#1b1b1b', 'right');
  }

  function drawFail(message) {
    fill('#07080a');
    text(message, W / 2, H / 2, '400 28px', '#ff9a90', 'center');
  }

  const SCREENS = {
    off: () => fill('#07080a'),
    lock: drawLock,
    winre1: drawWinre1,
    winre2: drawWinre2,
    reccmd: () => drawTerminal('Administrator: X:\\Windows\\System32\\cmd.exe'),
    systemcmd: () => drawTerminal('Administrator: C:\\Windows\\system32\\cmd.exe'),
    desktop: drawDesktop,
    fail: () => drawFail(failMessage),
  };
  let failMessage = '';

  function paint() {
    regions = [];
    c.setTransform(1, 0, 0, 1, 0, 0);
    (SCREENS[st] ?? SCREENS.off)();
    texture.needsUpdate = true;
    const bright = st === 'off' ? 0 : st === 'desktop' ? 11 : st === 'fail' ? 2 : 7;
    glow.intensity = bright;
    led.material.color.set(bright ? 0x9fd0ff : 0x6b3a08);
    emitChange();
  }

  /* ---------- command processing (server-authoritative) ---------- */
  //
  // The consoles are thin: we echo the typed line and print whatever the server
  // returns. The flag only ever arrives inside a server response, and only after
  // the server itself has accepted the utilman escalation. The client cannot
  // shortcut it — there is no flag stored here to reveal.

  const norm = (s) => s.trim().replace(/\s+/g, ' ');

  function solve(flag, extra = {}) {
    flagText = flag;
    nextFile = Boolean(extra.download);
    st = 'desktop';
    stopBlink();
    paint();
    api.onSolved?.(flag, extra);
  }

  // Recovery (X:\Sources>) console. Replacing utilman.exe here is what the
  // server records as the foothold.
  async function runRecovery(input) {
    termLines.push(REC_PROMPT + input);
    if (norm(input).toLowerCase() === 'exit') {
      termLines = [];
      termInput = '';
      lockNote = utilmanReplaced
        ? 'Rebooted. utilman.exe is now cmd.exe \u2014 click Ease of Access.'
        : 'Rebooted. Still locked.';
      lockError = '';
      st = 'lock';
      paint();
      return;
    }
    busy = true;
    paint();
    try {
      const d = await api.actions.recovery(input);
      (d.lines || []).forEach((line) => termLines.push(line));
      if (d.replaced) utilmanReplaced = true;
    } catch {
      termLines.push('The recovery console is not responding. Run the command again.');
    }
    busy = false;
    paint();
  }

  // SYSTEM (C:\Windows\system32>) shell behind Ease of Access. The flag only
  // comes back if the server accepts the session as SYSTEM.
  async function runSystem(input) {
    termLines.push(SYS_PROMPT + input);
    if (norm(input).toLowerCase() === 'exit') {
      termLines = [];
      termInput = '';
      lockNote = 'Sign in as Administrator with the password you set.';
      lockError = '';
      st = 'lock';
      paint();
      return;
    }
    busy = true;
    paint();
    try {
      const d = await api.actions.system(input);
      (d.lines || []).forEach((line) => termLines.push(line));
      if (d.flag) { busy = false; solve(d.flag, d); return; }
    } catch {
      termLines.push('The shell is not responding. Run the command again.');
    }
    busy = false;
    paint();
  }

  async function submitPassword() {
    const pw = pwInput;
    busy = true;
    paint();
    let offline = false;
    try {
      const d = await api.actions.login(pw);
      if (d.ok && d.flag) { busy = false; solve(d.flag, d); return; }
    } catch { offline = true; }
    busy = false;
    lockError = offline
      ? 'Could not reach the sign-in service. Try again.'
      : utilmanReplaced
      ? 'That is not the password you set.'
      : 'The password is incorrect. You will need another way in.';
    pwInput = '';
    paint();
  }

  /* ---------- public API ---------- */

  const api = {
    root,
    screen,
    onChange: null,
    actions: null, // { recovery, system, login } async server calls, set by main
    onSolved: null, // called with the flag when the puzzle is solved
    onDownload: null, // called when the next-challenge zip on the desktop is clicked

    off() {
      st = 'off';
      stopBlink();
      paint();
    },

    /** Boot screen. t runs in seconds and drives the spinner. */
    boot(t) {
      st = 'boot';
      c.setTransform(1, 0, 0, 1, 0, 0);
      drawBoot(t);
      texture.needsUpdate = true;
      glow.intensity = 3;
      led.material.color.set(0x9fd0ff);
    },

    /** The build booted; show the locked sign-in and start the puzzle. */
    login() {
      pwInput = '';
      lockError = '';
      termInput = '';
      powerMenu = false;
      utilmanReplaced = false;
      st = 'lock';
      startBlink();
      paint();
    },

    fail(message) {
      failMessage = message;
      st = 'fail';
      stopBlink();
      paint();
    },

    isInteractive: interactive,

    /** A click on the screen, in canvas pixels. Returns 'solved' or null. */
    screenClick(cx, cy, shift) {
      const hit = regions.find((r) => cx >= r.x && cx <= r.x + r.w && cy >= r.y && cy <= r.y + r.h);
      const id = hit?.id;

      if (st === 'lock') {
        if (id === 'pwsubmit') { if (!busy) submitPassword(); return null; }
        if (id === 'pwfield') { lockError = ''; paint(); return null; }
        if (id === 'ease') {
          if (utilmanReplaced) {
            st = 'systemcmd';
            termLines = systemBanner();
            termInput = '';
          } else {
            lockError = 'Ease of Access runs utilman.exe. If that were cmd.exe, it would open a command prompt.';
          }
          paint();
          return null;
        }
        if (id === 'power') { powerMenu = !powerMenu; paint(); return null; }
        if (id === 'restart') {
          powerMenu = false;
          if (shift) { st = 'winre1'; }
          else { lockError = 'Hold Shift while clicking Restart to boot into the recovery environment.'; }
          paint();
          return null;
        }
        if (id === 'sleep' || id === 'shutdown') { powerMenu = false; paint(); return null; }
        if (powerMenu) { powerMenu = false; paint(); }
        return null;
      }
      if (st === 'winre1') {
        if (id === 'troubleshoot') { st = 'winre2'; paint(); }
        else if (id === 'continue') { st = 'lock'; paint(); }
        return null;
      }
      if (st === 'winre2') {
        if (id === 'cmd') { st = 'reccmd'; termLines = recoveryBanner(); termInput = ''; paint(); }
        else if (id === 'back') { st = 'winre1'; paint(); }
        return null;
      }
      if (st === 'desktop' && id === 'nextzip') { api.onDownload?.(); return null; }
      return null;
    },

    /** A key while a screen is focused. Returns 'solved', 'consumed' or null. */
    screenKey(key) {
      if (isTerminal()) {
        if (busy) return 'consumed';
        if (key === 'Enter') {
          const input = termInput;
          termInput = '';
          if (st === 'reccmd') runRecovery(input); else runSystem(input);
          return 'consumed';
        }
        if (key === 'Backspace') { termInput = termInput.slice(0, -1); paint(); return 'consumed'; }
        if (key.length === 1) { termInput += key; paint(); return 'consumed'; }
        return null;
      }
      if (st === 'lock') {
        if (key === 'Enter') { if (!busy) submitPassword(); return 'consumed'; }
        if (busy) return 'consumed';
        if (key === 'Backspace') { pwInput = pwInput.slice(0, -1); lockError = ''; paint(); return 'consumed'; }
        if (key.length === 1) { pwInput += key; lockError = ''; paint(); return 'consumed'; }
        return null;
      }
      return null;
    },
  };

  const recoveryBanner = () => [
    'Microsoft Windows [Version 10.0.19045.3803]',
    '(c) Microsoft Corporation. All rights reserved.',
    '',
  ];
  const systemBanner = () => [
    'Microsoft Windows [Version 10.0.19045.3803]',
    '(c) Microsoft Corporation. All rights reserved.',
    '',
  ];

  api.off();
  return api;
}
