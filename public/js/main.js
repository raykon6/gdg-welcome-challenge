import * as THREE from '../vendor/three.min.js';
import { CASE, POWER_BUTTON, BOARD_MOUNT, PSU_BAY } from './case.js';
import { BOARD, SLOTS } from './motherboard.js';
import { updateRgb, setPower } from './rgb.js';
import {
  scene, DESK, MAT_H, pcCase, buttonIcon, setButtonLight, board, lamp, monitor, socket, connectedCord,
  items, item, boardItem,
} from './workbench.js';

const canvas = document.getElementById('scene');
const statusEl = document.getElementById('status');
const tipEl = document.getElementById('tip');
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const UP = v3(0, 1, 0);

/* ---------- renderer and camera ---------- */

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.shadowMap.autoUpdate = false; // refreshed only when something moves
renderer.toneMapping = THREE.ACESFilmicToneMapping;
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new THREE.RoomEnvironment(), 0.04).texture;

const camera = new THREE.PerspectiveCamera(38, 1, 0.5, 700);
const controls = new THREE.OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.1;
controls.minDistance = 12;
controls.maxPolarAngle = 1.48;

/* ---------- build state and messages ---------- */

const ON_BOARD = ['cpu', 'cooler', 'ram1', 'ram2', 'gpu', 'ssd'];
const KIND = {
  cpu: 'the CPU socket',
  memory: 'a memory slot',
  pcie: 'an expansion card slot',
  m2: 'an M.2 drive slot',
  power: 'a power connector',
  sata: 'a drive connector',
};

let state = 'resting'; // resting | carrying | busy
let carried = null;
let cameFrom = null; // id of the slot the carried part was pulled out of
let target = null;
let press = null;
let poweredOn = false;
let activeView = 'bench';
let viewRun = 0;
let needsRender = true;
let loaded = false;
let currentFlag = null;
let session = null; // signed token the server issues; carries puzzle progress
monitor.onChange = () => { needsRender = true; };
monitor.onSolved = (flag, extra) => revealFlag(flag, extra);
monitor.onDownload = () => document.getElementById('next-download').click();
monitor.actions = {
  recovery: (command) => serverCall('api/recovery', { command }),
  system: (command) => serverCall('api/system', { command }),
  login: (password) => serverCall('api/login', { user: 'Administrator', password }),
};

const fittedCount = () => ON_BOARD.filter((id) => item[id].slot).length;
const boardReady = () => fittedCount() === ON_BOARD.length;
const capital = (s) => s[0].toUpperCase() + s.slice(1);

function say(text, tone = '') {
  statusEl.textContent = text;
  statusEl.dataset.tone = tone;
}

/** What to do next, without naming the parts still missing. */
function progress() {
  if (poweredOn) return 'The PC is running.';
  if (item.cord.slot) return 'Power connected. Press the power button on top of the case.';
  if (boardItem.slot) {
    return item.psu.slot
      ? 'Everything is in the case. Now connect the PC to the power socket.'
      : 'The motherboard is in. The case still needs one essential part.';
  }
  if (boardReady()) return 'The motherboard is ready. Drag it into the case.';
  const n = fittedCount();
  return n
    ? `Essential parts on the motherboard: ${n} of ${ON_BOARD.length}.`
    : 'Choose the parts this PC needs to start, and fit them to the motherboard.';
}

/* ---------- target outline ---------- */

const outline = new THREE.LineSegments(
  new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
  new THREE.LineBasicMaterial({ color: 0xffffff, depthTest: false, transparent: true })
);
outline.renderOrder = 10;
outline.visible = false;

const caseBox = new THREE.Box3(v3(-CASE.length / 2, 0, -CASE.width / 2), v3(CASE.length / 2 + 2, CASE.height, CASE.width / 2));
const socketBox = new THREE.Box3(v3(-5.5, 0, -2.5), v3(5.5, 13, 3));
const monitorBox = new THREE.Box3(v3(-28, 0, -8), v3(28, 44, 8));
const buttonBox = new THREE.Box3(
  v3(POWER_BUTTON.x - 1.9, CASE.height - 0.1, POWER_BUTTON.z - 1.9),
  v3(POWER_BUTTON.x + 1.9, CASE.height + 0.8, POWER_BUTTON.z + 1.9)
);

function showOutline(at, color) {
  let parent, box;
  if (at?.slot) {
    const { x, z, w, d, top } = at.slot;
    parent = board.layout;
    box = new THREE.Box3(v3(x - w / 2 - 0.15, 0, z - d / 2 - 0.15), v3(x + w / 2 + 0.15, top + 0.2, z + d / 2 + 0.15));
  } else if (at?.surface === 'case') [parent, box] = [pcCase, caseBox];
  else if (at?.surface === 'socket') [parent, box] = [socket, socketBox];
  outline.visible = Boolean(box);
  needsRender = true;
  if (!box) return;
  parent.add(outline);
  outline.material.color.set(color);
  box.getCenter(outline.position);
  box.getSize(outline.scale);
}

/* ---------- animation helpers ---------- */

const tweens = new Set();
const easeInOut = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const easeOut = (t) => 1 - (1 - t) ** 3;
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

function tween(ms, step, ease = easeInOut) {
  return new Promise((resolve) => {
    tweens.add({ start: performance.now(), ms: reducedMotion ? 1 : ms, step, ease, resolve });
  });
}

/** Move a part (still in world space) to a pose. */
function move({ object }, position, quaternion, ms, { arc = 0, ease } = {}) {
  const from = object.position.clone(), fromQ = object.quaternion.clone();
  const to = position.clone(), toQ = quaternion.clone();
  return tween(ms, (t) => {
    object.position.lerpVectors(from, to, t);
    object.position.y += Math.sin(t * Math.PI) * arc;
    object.quaternion.slerpQuaternions(fromQ, toQ, t);
  }, ease);
}

/* ---------- picking ---------- */

const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();
const plane = new THREE.Plane();

function aim(event) {
  const r = canvas.getBoundingClientRect();
  pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
  raycaster.setFromCamera(pointer, camera);
}

function rayAtHeight(y) {
  plane.set(UP, -y);
  return raycaster.ray.intersectPlane(plane, new THREE.Vector3());
}

/** Distance along the current ray to a box in an object's own space, or Infinity. */
function distanceTo(object, box) {
  const local = raycaster.ray.clone().applyMatrix4(object.matrixWorld.clone().invert());
  const hit = local.intersectBox(box, new THREE.Vector3());
  return hit ? local.origin.distanceTo(hit) : Infinity;
}

/** Nearest thing under the pointer: { kind: 'item' | 'board' | 'case' | 'monitor', item }. */
function pick() {
  let best = null;
  const offer = (distance, kind, i) => {
    if (distance < (best?.distance ?? Infinity)) best = { kind, item: i, distance };
  };
  offer(distanceTo(pcCase, caseBox), 'case');
  offer(distanceTo(monitor.root, monitorBox), 'monitor');
  if (!boardItem.slot) offer(distanceTo(board.root, boardItem.box), 'board', boardItem);
  for (const i of items) {
    if (i.slot && (boardItem.slot || !i.accepts)) continue; // inside the case for good
    offer(distanceTo(i.object, i.grabBox), 'item', i);
  }
  return best;
}

function overButton() {
  const d = distanceTo(pcCase, buttonBox);
  return d < Infinity && d <= distanceTo(pcCase, caseBox) + 0.05;
}

/**
 * Where the current ray meets the live monitor screen, in its 1280x720 canvas
 * pixels, with the hit distance. Only while the booted screen is interactive and
 * in view, so ordinary clicks elsewhere are unaffected.
 */
function screenHit() {
  if (!(poweredOn && monitor.isInteractive() && activeView === 'monitor')) return null;
  const hits = raycaster.intersectObject(monitor.screen, false);
  if (!hits.length || !hits[0].uv) return null;
  return { cx: hits[0].uv.x * 1280, cy: (1 - hits[0].uv.y) * 720, distance: hits[0].distance };
}

/** What a press on this pick would carry. A fully fitted board moves as one piece. */
function grabbable(hit) {
  if (!hit?.item) return null;
  if (hit.kind === 'item' && !hit.item.slot) return hit.item;
  if (boardReady()) return boardItem;
  return hit.kind === 'item' ? hit.item : null;
}

function nearestSlot(x, z) {
  let best = null, bestDistance = 1;
  for (const s of SLOTS) {
    const d = Math.hypot(Math.max(Math.abs(x - s.x) - s.w / 2, 0), Math.max(Math.abs(z - s.z) - s.d / 2, 0));
    if (d < bestDistance) [best, bestDistance] = [s, d];
  }
  return best;
}

/** Where a carried part would land: { surface: 'board' | 'case' | 'socket' | 'bench', point, slot }. */
function findTarget(i) {
  let best = { surface: 'bench', distance: Infinity };
  const consider = (surface, distance, slot = null) => {
    if (distance < best.distance) best = { surface, distance, slot };
  };
  if (i !== boardItem && !boardItem.slot) {
    const onBoard = rayAtHeight(board.root.position.y + BOARD.thickness + 0.5);
    if (onBoard) {
      const l = board.layout.worldToLocal(onBoard.clone());
      if (l.x > -0.6 && l.x < BOARD.width + 0.6 && l.z > -0.6 && l.z < BOARD.depth + 0.6) {
        consider('board', onBoard.distanceTo(raycaster.ray.origin), nearestSlot(l.x, l.z));
      }
    }
  }
  consider('case', distanceTo(pcCase, caseBox));
  consider('socket', distanceTo(socket, socketBox));
  if (best.surface !== 'bench') {
    best.point = raycaster.ray.at(best.distance, new THREE.Vector3());
    return best;
  }
  best.point = rayAtHeight(MAT_H) ?? i.object.position.clone();
  best.point.x = THREE.MathUtils.clamp(best.point.x, -DESK.w / 2, DESK.w / 2);
  best.point.z = THREE.MathUtils.clamp(best.point.z, DESK.back + 4, DESK.front);
  return best;
}

/* ---------- lamp focus ---------- */

// Where the lamp head goes and what it points at. The head stays right of the
// case so the arm never swings through it.
const followAim = v3(0, 0, 0);
const LAMP = {
  bench: () => ({ head: v3(8, 47, 6), aim: v3(1, 2, 14), angle: 0.95, power: 9 }),
  parts: () => ({ head: v3(8, 48, 18), aim: v3(0, 0, 24), angle: 0.9, power: 8 }),
  board: () => ({ head: v3(6, 35, 9), aim: v3(22, 2, 2), angle: 0.58, power: 6 }),
  case: () => ({ head: v3(8, 44, 22), aim: v3(-22, 21, -12), angle: 0.62, power: 10 }),
  monitor: () => ({ head: v3(12, 46, 0), aim: v3(38, 8, -24), angle: 0.5, power: 4 }),
  socket: () => ({ head: v3(8, 44, 22), aim: v3(-60, 5, 12), angle: 0.4, power: 8 }),
  carried: () => ({
    head: v3(8, 36, THREE.MathUtils.clamp(followAim.z - 4, 0, 20)), aim: followAim, angle: 0.42, power: 5.5,
  }),
};
let lampFocus = 'bench';
const restingFocus = () => activeView ?? (boardItem.slot ? 'case' : 'board');

/* ---------- pick up and carry ---------- */

const FRONT_OF_CASE = v3(BOARD_MOUNT.x, BOARD_MOUNT.y, 30);
const layoutQuat = () => board.layout.getWorldQuaternion(new THREE.Quaternion());
const slotPoint = (slot, height) => board.layout.localToWorld(v3(slot.x, height, slot.z));
const standingQuat = () => pcCase.quaternion.clone()
  .multiply(new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0), Math.PI / 2));

function updateTarget() {
  target = findTarget(carried);
  lampFocus = target.surface === 'bench' ? 'carried' : target.surface;
  showOutline(target, 0xffffff);
}

// Capture phase on window so this runs before OrbitControls sees the event.
window.addEventListener('pointerdown', (event) => {
  if (event.target !== canvas || event.button !== 0 || !event.isPrimary) return;
  tipEl.hidden = true;
  aim(event);
  press = { x: event.clientX, y: event.clientY, t: event.timeStamp, moved: false, button: overButton() };
  const picked = press.button ? null : pick();
  const i = press.button ? null : grabbable(picked);
  const sh = screenHit();
  // A tap on the live monitor screen beats grabbing a part behind or beside it.
  const screenIntent = Boolean(sh) && (!i || sh.distance <= picked.distance + 0.01);
  if (!press.button && !i && !screenIntent) return; // left to the camera controls
  event.stopPropagation();
  event.preventDefault();
  if (press.button) return;
  if (screenIntent) { press.screen = true; return; } // handled as a screen click on release
  // Mid-animation: swallow the press so it does not spin the camera by accident.
  if (state !== 'resting') { press = null; return; }
  if (i === item.cpu && i.slot && item.cooler.slot) {
    press = null;
    say('The CPU cooler is sitting on the processor. Take the cooler off first.', 'bad');
    return;
  }

  canvas.setPointerCapture(event.pointerId);
  canvas.style.cursor = 'grabbing';
  viewRun++;
  state = 'carrying';
  carried = i;
  cameFrom = i.slot;
  if (i.slot) {
    i.slot = null;
    scene.attach(i.object);
    if (i === item.cpu) tween(260, (t) => board.setSocketClosed(1 - t), easeOut);
  }
  say(`Holding the ${i.name}.`);
  updateTarget();
}, true);

window.addEventListener('pointermove', (event) => {
  if (press && Math.hypot(event.clientX - press.x, event.clientY - press.y) > 6) press.moved = true;
  if (state === 'carrying') {
    if (!event.isPrimary) return;
    event.stopPropagation();
    aim(event);
    updateTarget();
  } else if (event.target === canvas && event.buttons === 0) {
    hover(event);
  }
}, true);

/** Name whatever is under the mouse. */
function hover(event) {
  aim(event);
  const button = overButton();
  const hit = button ? null : pick();
  const name = button ? 'power button' : hit?.item?.name;
  canvas.style.cursor = !button && state === 'resting' && grabbable(hit) ? 'grab' : button || hit ? 'pointer' : '';
  tipEl.hidden = !name || event.pointerType === 'touch';
  if (tipEl.hidden) return;
  tipEl.textContent = capital(name);
  tipEl.style.transform = `translate(${Math.min(event.clientX + 16, innerWidth - 150)}px, ${event.clientY + 18}px)`;
}
canvas.addEventListener('pointerleave', () => { tipEl.hidden = true; });

window.addEventListener('pointerup', (event) => {
  if (!event.isPrimary) return;
  const p = press;
  press = null;
  const tapped = p && !p.moved && event.timeStamp - p.t < 400;
  if (state === 'carrying') {
    event.stopPropagation();
    canvas.style.cursor = '';
    drop(tapped);
    return;
  }
  if (!tapped) return;
  if (p.button) { pressPower(); return; }
  if (p.screen) {
    aim(event);
    const sh = screenHit();
    if (sh) monitor.screenClick(sh.cx, sh.cy, event.shiftKey);
    return;
  }
  if (event.target !== canvas) return;
  aim(event);
  const hit = pick();
  if (!hit || hit.kind === 'item') return;
  goTo(hit.kind);
  if (hit.kind === 'board' && state === 'resting') say(progress());
}, true);

window.addEventListener('pointercancel', (event) => {
  press = null;
  if (state === 'carrying' && event.isPrimary) drop(true);
}, true);

// Typing goes to the monitor's sign-in screen or command prompt once the PC is on.
window.addEventListener('keydown', (event) => {
  if (!poweredOn || !monitor.isInteractive()) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return;
  if (document.activeElement && document.activeElement.tagName === 'BUTTON') return;
  const result = monitor.screenKey(event.key);
  if (!result) return;
  event.preventDefault();
});

const HOVER = 2.4;
const carryPoint = v3(0, 0, 0);
const standsUpright = (i) => i.accepts || i.id === 'sound';

/** Keep the carried part under the pointer, turned the way it would go in. */
function carry(dt) {
  const dir = raycaster.ray.direction;
  const lift = dir.y < -0.15 ? HOVER / dir.y : -HOVER; // back along the line of sight
  let quat = carried.deskQuat;
  carryPoint.copy(target.point);
  if (target.surface === 'board') {
    quat = layoutQuat();
    carryPoint.addScaledVector(dir, lift);
  } else if (target.surface === 'case' && carried === boardItem) {
    quat = standingQuat();
    pcCase.localToWorld(carryPoint.copy(FRONT_OF_CASE));
  } else {
    carryPoint.addScaledVector(dir, target.surface === 'bench' ? lift : -12).add(carried.deskOffset);
    if (carried === boardItem) carryPoint.y += 4;
  }
  carried.object.position.lerp(carryPoint, 1 - Math.exp(-22 * dt));
  carried.object.quaternion.slerp(quat, 1 - Math.exp(-14 * dt));
  followAim.copy(target.point);
}

/* ---------- drop ---------- */

async function drop(cancelled) {
  const i = carried, from = cameFrom;
  state = 'busy';
  carried = cameFrom = null;
  const failure = cancelled ? { quiet: true } : await tryToFit(i, target);
  if (failure) {
    if (failure.text) await knock(i, target, failure.text);
    showOutline(null);
    lampFocus = restingFocus();
    // A tap on a fitted part leaves it fitted. Anything else returns to its spot.
    const slot = cancelled && SLOTS.find((s) => s.id === from);
    if (slot) await seat(i, slot);
    else await move(i, i.home, i.deskQuat, 480, { arc: 5 });
    if (failure.quiet) say(progress());
  } else {
    say(progress(), boardReady() ? 'good' : '');
  }
  showOutline(null);
  lampFocus = restingFocus();
  state = 'resting';
}

/** Fit the part. Resolves to nothing on success, or { text } / { quiet } if it cannot go there. */
async function tryToFit(i, { surface, slot }) {
  if (surface === 'bench') return { quiet: true };
  if (i.why) return { text: `Not needed. ${i.why}` };

  if (surface === 'socket' && i !== item.cord) return { text: `The ${i.name} does not plug into the power socket.` };
  if (i === item.cord && surface !== 'board') {
    if (!boardItem.slot || !item.psu.slot) return { text: 'The PC is not ready for power yet. Finish the build first.' };
    return connectCord();
  }
  if (surface === 'case') {
    if (i === boardItem) return mountBoard();
    if (i === item.psu) return mountPsu();
    return { text: `The case has no place for the ${i.name} on its own.` };
  }

  if (!slot) return { text: 'That is not a slot. Aim for one of the empty slots on the motherboard.' };
  if (!i.accepts?.includes(slot.id)) {
    if (i === item.gpu && slot.kind === 'pcie') return { text: `Rejected. ${slot.id} is too short for the graphics card.` };
    const place = slot.kind === 'cpu' ? 'That' : slot.id;
    return { text: `Rejected. ${place} is ${KIND[slot.kind]}, so the ${i.name} does not fit.` };
  }
  if (i === item.cooler) {
    if (!item.cpu.slot) return { text: 'The cooler needs something to cool. Fit the processor first.' };
  } else if (items.some((other) => other.slot === slot.id)) {
    return { text: `${slot.id} is already taken.` };
  }
  return seat(i, slot);
}

async function seat(i, slot) {
  say(`Fitting the ${i.name}…`);
  const quat = layoutQuat();
  await move(i, slotPoint(slot, i.seat + (i === item.cooler ? 4 : 2.4)), quat, 240, { ease: easeOut });
  await move(i, slotPoint(slot, i.seat), quat, 340);
  board.layout.attach(i.object);
  i.slot = slot.id;
  showOutline({ slot }, 0x3ddc84);
  if (i === item.cpu) await tween(750, board.setSocketClosed);
  else await tween(220, () => {});
}

/** The part bumps against the spot without going in. */
async function knock(i, at, text) {
  showOutline(at, 0xff3b2f);
  if (at.slot) {
    const quat = layoutQuat(), gap = standsUpright(i) ? 0.05 : 0.6;
    await move(i, slotPoint(at.slot, at.slot.top + 1.6 + gap), quat, 160, { ease: easeOut });
    await move(i, slotPoint(at.slot, at.slot.top + gap), quat, 160);
  }
  say(text, 'bad');
  if (reducedMotion) return;
  const x = i.object.position.x, size = at.surface === 'board' ? 0.35 : 0.9;
  await tween(360, (t) => { i.object.position.x = x + Math.sin(t * Math.PI * 6) * size * (1 - t); }, (t) => t);
}

async function mountBoard() {
  say('Mounting the motherboard…');
  const quat = standingQuat();
  await move(boardItem, pcCase.localToWorld(FRONT_OF_CASE.clone()), quat, 420, { ease: easeOut });
  await move(boardItem, pcCase.localToWorld(v3(BOARD_MOUNT.x, BOARD_MOUNT.y, BOARD_MOUNT.z)), quat, 900);
  pcCase.attach(board.root);
  boardItem.slot = 'CASE';
  if (activeView === 'board') goTo('case');
}

async function mountPsu() {
  say('Fitting the power supply…');
  const { x, y, z } = PSU_BAY, quat = pcCase.quaternion;
  // Round the back, then slide in through the rear opening.
  await move(item.psu, pcCase.localToWorld(v3(x - 24, y + 4, z + 14)), quat, 420, { ease: easeOut });
  await move(item.psu, pcCase.localToWorld(v3(x - 20, y, z)), quat, 320);
  await move(item.psu, pcCase.localToWorld(v3(x, y, z)), quat, 700);
  pcCase.attach(item.psu.object);
  item.psu.slot = 'CASE';
}

async function connectCord() {
  say('Plugging in…');
  await move(item.cord, socket.localToWorld(v3(0, 3, 12)), item.cord.deskQuat, 300, { ease: easeOut });
  item.cord.object.visible = false;
  item.cord.slot = 'SOCKET';
  await tween(1100, connectedCord.setProgress);
  setButtonLight('standby');
  goTo('case'); // brings the power button into view
}

/* ---------- power button and boot ---------- */

let bootRun = 0;

async function pressPower() {
  if (state !== 'resting') return;
  const y = CASE.height + 0.27;
  tween(220, (t) => { buttonIcon.position.y = y - Math.sin(t * Math.PI) * 0.15; });
  if (!item.cord.slot) {
    say('Nothing happens. The PC has no power yet.', 'bad');
    return;
  }
  const run = ++bootRun; // a newer press cancels the rest of this one
  poweredOn = !poweredOn;
  setPower(poweredOn);
  setButtonLight(poweredOn ? 'on' : 'standby');
  if (!poweredOn) {
    monitor.off();
    say('The PC is off. Press the power button to start it again.');
    return;
  }

  say('Starting up…');
  const answer = serverBoot();
  await wait(1600); // time to see the lights come on
  if (run !== bootRun) return;
  goTo('monitor');
  const started = performance.now();
  while (performance.now() - started < 4200) {
    monitor.boot((performance.now() - started) / 1000);
    needsRender = true;
    await wait(33);
    if (run !== bootRun) return;
  }
  const res = await answer;
  if (run !== bootRun) return;
  needsRender = true;
  if (!res) {
    monitor.fail('The PC did not respond.');
    say('The server did not answer. Switch the PC off and on again to retry.', 'bad');
    return;
  }
  if (!res.boots) {
    monitor.fail('The PC will not start.');
    say('The build did not boot. Re-check the parts and try again.', 'bad');
    return;
  }
  session = res.session;
  monitor.login();
  say('Windows is locked. Get past the sign-in screen to reach the flag.');
}

/** The puzzle is solved: show the flag in the page's panel too. */
function revealFlag(flag, extra = {}) {
  currentFlag = flag;
  document.getElementById('flag-text').textContent = flag;
  document.getElementById('flag').hidden = false;
  const next = document.getElementById('next-download');
  if (extra.download) {
    next.href = 'download/next?t=' + encodeURIComponent(extra.download);
    next.setAttribute('download', extra.nextName || 'next-challenge.zip');
    next.hidden = false;
    say('You are in. The flag and your next challenge file are on the Administrator desktop.', 'good');
  } else {
    say('You are in. The flag is on the Administrator desktop.', 'good');
  }
  needsRender = true;
}

/**
 * A finished build only boots the PC to a LOCKED sign-in — the flag is never
 * returned here. Reaching it means actually working the utilman escalation
 * against the server (recovery -> replace utilman -> SYSTEM shell), which the
 * server checks from the signed session it hands back.
 */
async function serverBoot() {
  const fitted = [...items.filter((i) => i.slot), boardItem];
  const build = Object.fromEntries(fitted.map((i) => [i.id, i.slot]));
  const res = await post('api/boot', { build });
  if (res && res.session) session = res.session;
  return res;
}

/** Call a puzzle endpoint with the current session, refreshing it if the server
 *  rotates the token. Returns the parsed body; throws if no reply came back. */
async function serverCall(path, extra) {
  const res = await post(path, { session, ...extra });
  // No reply (network error, timeout, non-JSON): let the console say so instead of printing nothing.
  if (!res) throw new Error('No response from ' + path);
  if (res.session) session = res.session;
  return res || {};
}

async function post(path, payload) {
  try {
    const response = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(20000),
    });
    return await response.json();
  } catch (error) {
    console.error(error);
    return null;
  }
}

document.getElementById('flag-copy').addEventListener('click', async (event) => {
  const text = document.getElementById('flag-text');
  const button = event.currentTarget;
  try {
    await navigator.clipboard.writeText(text.textContent);
    button.textContent = 'Copied';
    setTimeout(() => { button.textContent = 'Copy'; }, 1500);
  } catch {
    // Clipboard access needs HTTPS, which many CTF hosts lack: select it instead.
    getSelection().selectAllChildren(text);
  }
});

/* ---------- camera views ---------- */

const VIEWS = {
  bench: { target: [0, 8, 9], offset: [7, 80, 120] },
  parts: { target: [-3, 0, 17], offset: [0, 90, 52] },
  board: { target: [17, 2, 5], offset: [-2, 48, 33] },
  case: { target: [-22, 22, -10], offset: [28, 44, 88] },
  monitor: { target: [40, 26, -30], offset: [-12, 8, 66] },
};

/** Step back on narrow screens so the subject still fits. */
const viewScale = () => Math.max(1, 1.3 / camera.aspect);

function placeFor(name) {
  const to = v3(...VIEWS[name].target);
  return { to, eye: v3(...VIEWS[name].offset).multiplyScalar(viewScale()).add(to) };
}

function setPressed(name) {
  activeView = name;
  for (const b of document.querySelectorAll('nav button')) b.setAttribute('aria-pressed', String(b.dataset.view === name));
}

function goTo(view) {
  // Once mounted, the motherboard is seen through the case.
  const name = view === 'board' && boardItem.slot ? 'case' : view;
  const run = ++viewRun;
  const { to, eye } = placeFor(name);
  const fromEye = camera.position.clone(), fromTarget = controls.target.clone();
  tween(650, (t) => {
    if (run !== viewRun) return;
    camera.position.lerpVectors(fromEye, eye, t);
    controls.target.lerpVectors(fromTarget, to, t);
  });
  setPressed(name);
  if (state !== 'carrying') lampFocus = name;
}

document.querySelector('nav').addEventListener('click', (event) => {
  const name = event.target.dataset.view;
  if (name) goTo(name);
});
controls.addEventListener('start', () => { viewRun++; setPressed(null); });
controls.addEventListener('change', () => {
  needsRender = true;
  // Free look: light whichever part is in the middle of the screen.
  if (activeView || state !== 'resting') return;
  raycaster.setFromCamera(pointer.set(0, 0), camera);
  const hit = pick();
  if (hit) lampFocus = hit.kind !== 'item' ? hit.kind : hit.item.slot ? 'board' : 'parts';
});

function resize() {
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  controls.maxDistance = 190 * viewScale();
  needsRender = true;
  // Keep the current named view framed, unless the player has moved the camera.
  if (!activeView || state === 'carrying') return;
  viewRun++;
  const { to, eye } = placeFor(activeView);
  camera.position.copy(eye);
  controls.target.copy(to);
}
window.addEventListener('resize', resize);
resize();

/* ---------- frame loop ---------- */

let last = performance.now();
let lastRender = 0;
let rgbChanged = false;

function frame(now) {
  const dt = Math.min((now - last) / 1000, 0.1);
  last = now;

  if (tweens.size || state === 'carrying') renderer.shadowMap.needsUpdate = needsRender = true;
  for (const tw of [...tweens]) {
    const t = THREE.MathUtils.clamp((now - tw.start) / tw.ms, 0, 1);
    tw.step(tw.ease(t));
    if (t === 1) { tweens.delete(tw); tw.resolve(); }
  }
  if (state === 'carrying') carry(dt);

  if (lamp.update(LAMP[lampFocus](), reducedMotion || !lastRender ? 1 : 1 - Math.exp(-5 * dt))) {
    renderer.shadowMap.needsUpdate = needsRender = true;
  }

  controls.update();
  if (updateRgb(dt, reducedMotion)) rgbChanged = true;
  // The RGB cycle alone only needs about 30 frames a second.
  if (needsRender || (rgbChanged && now - lastRender > 32)) {
    needsRender = rgbChanged = false;
    lastRender = now;
    renderer.render(scene, camera);
    if (!loaded) {
      // Let this first frame paint, then fade the dark overlay away.
      loaded = true;
      const loader = document.getElementById('loader');
      requestAnimationFrame(() => loader?.classList.add('gone'));
      setTimeout(() => loader?.remove(), 1500);
    }
  }
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
say(progress());
