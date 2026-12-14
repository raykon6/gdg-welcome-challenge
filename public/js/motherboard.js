import * as THREE from '../vendor/three.min.js';
import { M, Parts, sheet, rectHole, canvasTexture } from './parts.js';
import { CPU } from './processor.js';
import { Rgb } from './rgb.js';

// ATX: 24.4 x 30.5 cm. Layout coordinates run from the top-left corner,
// x to the right and z towards the bottom edge. Rear I/O is on the left.
export const BOARD = { width: 24.4, depth: 30.5, thickness: 0.16 };

const SOCKET = { x: 10.6, z: 9.4, w: 6, d: 6.8, seat: 0.3 };

/**
 * Everything a part can be dropped into.
 * x/z is the centre, w/d the footprint, top the height of the opening.
 */
export const SLOTS = [
  { id: 'CPU', kind: 'cpu', x: SOCKET.x, z: SOCKET.z, w: SOCKET.w, d: SOCKET.d, top: SOCKET.seat },
  ...['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'].map((id, i) => (
    { id, kind: 'memory', x: 17.2 + i * 1.05, z: 8.4, w: 0.72, d: 13.8, top: 0.9 })),
  { id: 'M2_1', kind: 'm2', x: 9.3, z: 15.7, w: 9.4, d: 1.5, top: 0.45 },
  { id: 'PCIEX16_1', kind: 'pcie', x: 8.6, z: 17.9, w: 8.9, d: 0.8, top: 1.1 },
  { id: 'PCIEX1_1', kind: 'pcie', x: 5.4, z: 19.93, w: 2.5, d: 0.8, top: 1.1 },
  { id: 'M2_2', kind: 'm2', x: 9.3, z: 21.96, w: 9.4, d: 1.5, top: 0.45 },
  { id: 'PCIEX16_2', kind: 'pcie', x: 8.6, z: 23.99, w: 8.9, d: 0.8, top: 1.1 },
  { id: 'PCIEX1_2', kind: 'pcie', x: 5.4, z: 26.02, w: 2.5, d: 0.8, top: 1.1 },
  { id: 'ATX_PWR', kind: 'power', x: 23.5, z: 9.6, w: 1, d: 5.3, top: 1.2 },
  { id: 'CPU_PWR', kind: 'power', x: 4.6, z: 0.75, w: 1.9, d: 1, top: 1.2 },
  { id: 'SATA', kind: 'sata', x: 23.3, z: 20.4, w: 1.9, d: 5.4, top: 1.5 },
];

const slot = (id) => SLOTS.find((s) => s.id === id);

/** Motherboard. Origin is the centre of the PCB's underside. */
export function createMotherboard() {
  const root = new THREE.Group();
  root.name = 'motherboard';
  const layout = new THREE.Group();
  layout.position.set(-BOARD.width / 2, BOARD.thickness, -BOARD.depth / 2);
  root.add(layout);

  const pcbSide = new THREE.MeshStandardMaterial({ color: 0x0f1114, roughness: 0.6 });
  const pcbTop = new THREE.MeshStandardMaterial({ map: drawPcb(), roughness: 0.55 });
  const pcb = new THREE.Mesh(
    new THREE.BoxGeometry(BOARD.width, BOARD.thickness, BOARD.depth),
    [pcbSide, pcbSide, pcbTop, pcbSide, pcbSide, pcbSide]
  );
  pcb.position.y = BOARD.thickness / 2;
  pcb.castShadow = pcb.receiveShadow = true;
  root.add(pcb);

  const p = new Parts();
  addMemorySlots(p);
  addExpansionSlots(p);
  addM2(p, slot('M2_1'));
  addM2(p, slot('M2_2'));
  addPower(p);
  addSata(p);
  addRearIo(p);
  addPowerStage(p);
  addChipset(p);
  addSmallParts(p);
  layout.add(p.build());

  layout.add(createBoardLights());

  const socket = createSocket();
  layout.add(socket.group);

  return { root, layout, setSocketClosed: socket.setClosed };
}

/* ---------- slots ---------- */

/** Hollow edge connector: four walls, a floor, contacts and a key bridging the gap. */
function edgeConnector(p, s, material, keyAt) {
  const along = s.w > s.d ? 'x' : 'z';
  const len = Math.max(s.w, s.d), wid = Math.min(s.w, s.d), h = s.top;
  const gap = 0.2, wall = (wid - gap) / 2;
  const put = (m, a, b, y, la, hh, lb) => along === 'x'
    ? p.box(m, s.x + a, y, s.z + b, la, hh, lb)
    : p.box(m, s.x + b, y, s.z + a, lb, hh, la);

  put(M.dark, 0, 0, 0, len, 0.2, wid);
  for (const side of [-1, 1]) put(material, 0, side * (gap + wall) / 2, 0, len, h, wall);
  for (const side of [-1, 1]) put(material, side * (len / 2 - 0.15), 0, 0, 0.3, h, wid);
  put(material, keyAt, 0, 0, 0.2, h - 0.05, gap);
  for (let a = -len / 2 + 0.5; a < len / 2 - 0.45; a += 0.22) {
    if (Math.abs(a - keyAt) < 0.2) continue;
    for (const side of [-1, 1]) put(M.gold, a, side * (gap / 2 - 0.02), 0.3, 0.1, h - 0.36, 0.05);
  }
}

function addMemorySlots(p) {
  SLOTS.filter((s) => s.kind === 'memory').forEach((s, i) => {
    edgeConnector(p, s, i % 2 ? M.armour : M.black, 0.6);
    // Retention latches, swung open.
    for (const end of [-1, 1]) {
      p.add(new THREE.BoxGeometry(0.6, 1.5, 0.35), M.latch, s.x, 0.85, s.z + end * (s.d / 2 + 0.2), end * 0.4);
    }
  });
}

function addExpansionSlots(p) {
  for (const s of SLOTS.filter((s) => s.kind === 'pcie')) {
    edgeConnector(p, s, s.id === 'PCIEX16_1' ? M.armour : M.black, -s.w / 2 + 1.25);
    if (s.w > 5) p.box(M.latch, s.x + s.w / 2 + 0.25, 0, s.z, 0.45, 0.8, 0.5);
  }
}

function addM2(p, s) {
  const left = s.x - s.w / 2;
  p.box(M.black, left + 0.4, 0, s.z, 0.8, 0.42, 2.2);
  p.box(M.dark, left + 0.81, 0.12, s.z, 0.02, 0.16, 1.9);
  for (let z = -0.85; z <= 0.85; z += 0.1) p.box(M.gold, left + 0.83, 0.14, s.z + z, 0.04, 0.05, 0.05);
  p.cyl(M.brass, left + s.w - 0.35, 0, s.z, 0.28, 0.25, 6);
  p.cyl(M.dark, left + s.w - 0.35, 0.25, s.z, 0.13, 0.01);
}

function pinHeaderBlock(p, s, cols, rows) {
  const pitchX = s.w / cols, pitchZ = s.d / rows;
  p.box(M.black, s.x, 0, s.z, s.w, s.top, s.d);
  for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
    const x = s.x - s.w / 2 + (c + 0.5) * pitchX, z = s.z - s.d / 2 + (r + 0.5) * pitchZ;
    p.box(M.grey, x, s.top, z, pitchX * 0.82, 0.015, pitchZ * 0.82);
    p.box(M.dark, x, s.top + 0.01, z, pitchX * 0.66, 0.015, pitchZ * 0.66);
    p.box(M.gold, x, s.top + 0.02, z, 0.1, 0.015, 0.1);
  }
}

function addPower(p) {
  pinHeaderBlock(p, slot('ATX_PWR'), 2, 12);
  p.box(M.black, 22.9, 0.5, 9.6, 0.25, 0.5, 0.8);
  pinHeaderBlock(p, slot('CPU_PWR'), 4, 2);
}

function addSata(p) {
  const s = slot('SATA');
  for (let i = 0; i < 3; i++) {
    const z = s.z - s.d / 2 + 0.9 + i * 1.8;
    p.box(M.black, s.x, 0, z, s.w, s.top, 1.55);
    for (const y of [0.18, 0.86]) {
      p.box(M.dark, s.x + s.w / 2, y, z, 0.03, 0.46, 1.25);
      p.box(M.grey, s.x + s.w / 2 + 0.02, y + 0.2, z - 0.08, 0.03, 0.09, 0.9);
    }
  }
}

/* ---------- fixed components ---------- */

function addRearIo(p) {
  // Ports face -x and overhang the board edge slightly.
  const shell = (z, d, h, w = 2) => p.box(M.steel, w / 2 - 0.35, 0, z, w, h, d);
  const opening = (m, z, y, d, h) => p.box(m, -0.36, y, z, 0.04, h, d);
  const usb = (z, n, tongue) => {
    shell(z, 1.5, n * 0.78 + 0.1);
    for (let i = 0; i < n; i++) {
      opening(M.dark, z, 0.14 + i * 0.78, 1.28, 0.54);
      p.box(tongue, -0.38, 0.36 + i * 0.78, z, 0.04, 0.2, 1.1);
    }
  };
  usb(2.1, 2, M.black);
  shell(4, 1.8, 0.75);
  opening(M.dark, 4, 0.15, 1.5, 0.45);
  shell(6.1, 1.9, 0.8);
  opening(M.dark, 6.1, 0.15, 1.6, 0.5);
  usb(8.1, 4, M.usbBlue);
  shell(10.2, 1.7, 2.9);
  opening(M.dark, 10.2, 1.5, 1.2, 1.05);
  opening(M.usbBlue, 10.2, 0.2, 1.3, 0.5);
  usb(12.2, 4, M.usbBlue);
  p.box(M.black, 0.75, 0, 14.4, 2.2, 3, 1.7);
  [M.pink, M.green, M.usbBlue].forEach((m, i) => {
    p.add(new THREE.CylinderGeometry(0.36, 0.36, 0.12, 18), m, -0.38, 0.5 + i * 0.95, 14.4, 0, 0, Math.PI / 2);
    p.add(new THREE.CylinderGeometry(0.18, 0.18, 0.14, 14), M.dark, -0.4, 0.5 + i * 0.95, 14.4, 0, 0, Math.PI / 2);
  });
}

function finnedHeatsink(p, x, z, w, d, h, finsAlong) {
  p.box(M.aluminium, x, 0.2, z, w, 0.5, d);
  const n = Math.floor((finsAlong === 'x' ? d : w) / 0.45);
  for (let i = 0; i < n; i++) {
    const o = (i + 0.5) / n - 0.5;
    if (finsAlong === 'x') p.box(M.aluminium, x, 0.7, z + o * d, w, h - 0.7, 0.2);
    else p.box(M.aluminium, x + o * w, 0.7, z, 0.2, h - 0.7, d);
  }
}

function addPowerStage(p) {
  finnedHeatsink(p, 3.5, 8.6, 1.9, 8.4, 2.3, 'x');
  finnedHeatsink(p, 10.6, 1.5, 8.2, 1.6, 2, 'z');
  for (let i = 0; i < 6; i++) p.box(M.ferrite, 5.5, 0, 5.2 + i * 1.45, 1, 0.75, 1.05);
  for (let i = 0; i < 5; i++) p.box(M.ferrite, 7.6 + i * 1.5, 0, 3.4, 1.05, 0.75, 1);
  const cap = (x, z) => {
    p.cyl(M.steel, x, 0, z, 0.31, 0.85, 16);
    p.box(M.black, x - 0.17, 0.85, z, 0.16, 0.01, 0.42);
  };
  for (let i = 0; i < 7; i++) cap(7.4 + i * 0.95, 4.75);
  for (let i = 0; i < 5; i++) cap(6.75, 6.6 + i * 1.25);
  for (const [x, z] of [[22.2, 2], [22.2, 13.8], [3.2, 17.2], [3.2, 22.6], [15.2, 28], [2, 26.4], [2, 25.4]]) cap(x, z);
}

function addChipset(p) {
  p.box(M.charcoal, 18.6, 0.15, 21.6, 5.4, 0.55, 5.4);
  for (let i = 0; i < 6; i++) p.box(M.aluminium, 18.6, 0.7, 19.35 + i * 0.9, 5, 0.22, 0.5);
}

function addSmallParts(p) {
  // Coin cell.
  p.cyl(M.black, 14.9, 0, 24.6, 1.15, 0.28, 24);
  p.cyl(M.steel, 14.9, 0.28, 24.6, 1, 0.14, 24);
  // Audio codec, network controller, BIOS chip, Super I/O.
  for (const [x, z, w, d] of [[2.4, 24, 0.9, 0.9], [3.4, 15.6, 1, 1], [20.6, 26.2, 0.7, 0.55], [12.8, 26.4, 1.3, 1.3]]) {
    p.box(M.black, x, 0, z, w, 0.14, d);
  }
  // Pin headers along the bottom edge plus fan headers.
  const header = (x, z, cols, rows) => {
    p.box(M.black, x, 0, z, cols * 0.254, 0.25, rows * 0.254);
    for (let c = 0; c < cols; c++) for (let r = 0; r < rows; r++) {
      p.box(M.gold, x + (c - (cols - 1) / 2) * 0.254, 0.25, z + (r - (rows - 1) / 2) * 0.254, 0.07, 0.6, 0.07);
    }
  };
  for (const [x, cols] of [[3, 5], [7, 5], [10, 5], [18, 5], [22, 5]]) header(x, 29.5, cols, 2);
  for (const [x, z] of [[14, 29.5], [15.4, 2.4], [15.1, 17.8]]) header(x, z, 4, 1);
  // Tiny surface-mount parts, scattered but fixed so every load looks the same.
  const random = seeded(7);
  const blocked = [
    ...SLOTS.map((s) => [s.x, s.z, s.w / 2 + 0.6, s.d / 2 + 0.6]),
    [3.5, 8.6, 1.6, 5.5], [10.6, 2.5, 5, 2.8], [18.6, 21.6, 3.1, 3.1], [1, 8, 1.8, 8.5],
    [14.9, 24.6, 1.4, 1.4], [12, 29.5, 13, 0.8], [6.2, 9, 1.4, 5],
  ];
  for (let i = 0; i < 260; i++) {
    const x = 0.8 + random() * 22.8, z = 0.8 + random() * 28.6, turn = random() > 0.5;
    if (blocked.some(([bx, bz, hw, hd]) => Math.abs(x - bx) < hw && Math.abs(z - bz) < hd)) continue;
    p.box(random() > 0.5 ? M.brass : M.black, x, 0, z, turn ? 0.24 : 0.12, 0.08, turn ? 0.12 : 0.24);
  }
}

/** Light bars on the heatsinks and a glow around the board's edge once it is in the case. */
function createBoardLights() {
  const rgb = new Rgb();
  const along = (v) => v * 0.03;
  const flat = -Math.PI / 2;
  // Rear heatsink, then both sides of the chipset cover.
  rgb.led(new THREE.BoxGeometry(0.28, 0.14, 8), (x, y, z) => along(z), 3.5, 2.36, 8.6);
  rgb.glow(9.5, 3.4, (x) => along(-x), 3.5, 2.5, 8.6, flat, 0, Math.PI / 2);
  for (const side of [-1, 1]) {
    rgb.led(new THREE.BoxGeometry(0.16, 0.2, 5), (x, y, z) => 0.3 + along(z), 18.6 + side * 2.62, 0.78, 21.6);
    rgb.glow(6.5, 2.4, (x) => 0.3 + along(-x), 18.6 + side * 2.9, 0.95, 21.6, flat, 0, Math.PI / 2);
  }
  // Edge glow, just clear of the case's motherboard tray.
  const y = -0.76, { width: w, depth: d } = BOARD;
  rgb.glow(w, 7, (x) => along(x), w / 2, y, d, flat);
  rgb.glow(w, 3, (x) => 0.5 + along(x), w / 2, y, 0, flat);
  rgb.glow(d, 7, (x) => 0.7 + along(-x), w, y, d / 2, flat, 0, Math.PI / 2);
  return rgb.build();
}

/* ---------- CPU socket ---------- */

function createSocket() {
  const { x, z, w, d, seat } = SOCKET;
  const group = new THREE.Group();
  group.position.set(x, 0, z);

  const p = new Parts();
  // Plastic frame with a recess exactly the size of the processor.
  const hw = CPU.width / 2 + 0.06, hd = CPU.depth / 2 + 0.06;
  p.add(sheet(-w / 2, -d / 2, w / 2, d / 2, 0.5, [rectHole(-hw, -hd, hw, hd)]), M.black, 0, 0.5, 0, Math.PI / 2);
  p.box(M.steel, 0, 0, -d / 2 - 0.2, w, 0.55, 0.4);
  p.box(M.steel, 0, 0, d / 2 + 0.2, 1.4, 0.5, 0.4);
  group.add(p.build());

  const contacts = new THREE.Mesh(
    new THREE.PlaneGeometry(hw * 2, hd * 2),
    new THREE.MeshStandardMaterial({
      roughness: 0.45, metalness: 0.35,
      map: canvasTexture(360, 416, (c, W, H) => {
        c.fillStyle = '#17191b';
        c.fillRect(0, 0, W, H);
        c.fillStyle = '#d9ac4c';
        for (let y = 10; y < H - 8; y += 10) for (let cx = 10; cx < W - 8; cx += 10) {
          if (cx > 120 && cx < 235 && y > 145 && y < 265) continue;
          c.fillRect(cx - 2, y - 2, 5, 4);
        }
      }),
    })
  );
  contacts.rotation.x = -Math.PI / 2;
  contacts.position.y = seat - 0.02;
  contacts.receiveShadow = true;
  group.add(contacts);

  // Load plate, hinged on the top edge. Its window clears the raised lid.
  const plateParts = new Parts();
  const ww = (CPU.width - 1) / 2, wd = (CPU.depth - 1.2) / 2;
  plateParts.add(
    sheet(-w / 2 + 0.1, 0, w / 2 - 0.1, d + 0.2, 0.1, [rectHole(-ww, d / 2 + 0.1 - wd, ww, d / 2 + 0.1 + wd)]),
    M.steel, 0, 0.1, 0, Math.PI / 2
  );
  plateParts.box(M.steel, 0, 0, d + 0.35, 1, 0.1, 0.4);
  const plate = plateParts.build();
  plate.position.set(0, 0.56, -d / 2 - 0.1);
  group.add(plate);

  // Locking lever on the right-hand side.
  const leverParts = new Parts();
  leverParts.add(new THREE.CylinderGeometry(0.1, 0.1, d + 0.2, 10), M.steel, 0, 0, d / 2, Math.PI / 2);
  leverParts.add(new THREE.CylinderGeometry(0.1, 0.1, 0.8, 10), M.steel, 0.35, 0, d + 0.1, 0, 0, Math.PI / 2);
  const lever = leverParts.build();
  lever.position.set(w / 2 + 0.2, 0.4, -d / 2);
  group.add(lever);

  /** 0 = fully open, 1 = clamped down. The plate drops first, then the lever. */
  const setClosed = (t) => {
    const plateT = Math.min(t / 0.6, 1), leverT = Math.max((t - 0.5) / 0.5, 0);
    plate.rotation.x = -1.95 * (1 - plateT);
    lever.rotation.x = -1.75 * (1 - leverT);
  };
  setClosed(0);
  return { group, setClosed };
}

/* ---------- printed circuit board artwork ---------- */

function seeded(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

function drawPcb() {
  const k = 64; // pixels per cm
  return canvasTexture(Math.round(BOARD.width * k), Math.round(BOARD.depth * k), (c, W, H) => {
    c.fillStyle = '#181b20';
    c.fillRect(0, 0, W, H);
    c.lineJoin = 'round';

    // Bundles of parallel traces. Each route is a list of [x, z] in cm.
    const bundle = (points, count, pitch, axis) => {
      c.strokeStyle = '#2b313a';
      c.lineWidth = 3;
      for (let i = 0; i < count; i++) {
        const o = (i - count / 2) * pitch;
        c.beginPath();
        points.forEach(([x, z], j) => {
          const px = (x + (axis[j] === 'x' ? o : 0)) * k, pz = (z + (axis[j] === 'z' ? o : 0)) * k;
          j ? c.lineTo(px, pz) : c.moveTo(px, pz);
        });
        c.stroke();
      }
    };
    bundle([[13, 9], [21, 9]], 34, 0.14, 'zz');
    bundle([[13, 12], [15, 14], [21, 14]], 10, 0.14, 'zzz');
    bundle([[9.5, 12], [9.5, 17.5]], 26, 0.14, 'xx');
    bundle([[12.6, 12], [12.6, 15.5], [17, 19.5]], 14, 0.14, 'xxx');
    bundle([[16, 22], [12, 22], [8, 24]], 14, 0.12, 'zzz');
    bundle([[21, 20.4], [23.5, 20.4]], 20, 0.16, 'zz');
    bundle([[18, 24], [18, 29.5]], 18, 0.16, 'xx');
    bundle([[1, 12], [1, 17], [3, 20], [3, 29]], 8, 0.16, 'xxxx');
    bundle([[2, 5], [6, 5]], 24, 0.2, 'zz');
    bundle([[15, 26], [5, 28.4]], 8, 0.14, 'zz');

    // Vias.
    const random = seeded(21);
    for (let i = 0; i < 420; i++) {
      const x = random() * W, y = random() * H;
      c.fillStyle = '#6d6a52';
      c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill();
      c.fillStyle = '#08090b';
      c.beginPath(); c.arc(x, y, 1.8, 0, 7); c.fill();
    }

    // Mounting holes.
    for (const x of [0.65, 16.1, 23.75]) for (const z of [0.65, 16.3, 29.8]) {
      c.fillStyle = '#c9cdd1';
      c.beginPath(); c.arc(x * k, z * k, 0.38 * k, 0, 7); c.fill();
      c.fillStyle = '#101314';
      c.beginPath(); c.arc(x * k, z * k, 0.2 * k, 0, 7); c.fill();
    }

    // Silkscreen.
    c.strokeStyle = c.fillStyle = '#e8ece6';
    c.lineWidth = 3;
    const outline = (x, z, w, d) => c.strokeRect((x - w / 2) * k, (z - d / 2) * k, w * k, d * k);
    const text = (label, x, z, size = 0.42, vertical = false) => {
      c.save();
      c.translate(x * k, z * k);
      if (vertical) c.rotate(-Math.PI / 2);
      c.font = `600 ${size * k}px Arial, sans-serif`;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(label, 0, 0);
      c.restore();
    };
    for (const s of SLOTS) if (s.kind !== 'm2') outline(s.x, s.z, s.w + 0.24, s.d + 0.24);
    for (const id of ['M2_1', 'M2_2']) { const s = slot(id); outline(s.x, s.z, s.w, 2.3); text(id, s.x + 1, s.z); }
    SLOTS.filter((s) => s.kind === 'memory').forEach((s) => text(s.id.replace('DIMM_', ''), s.x, 16.15, 0.42));
    text('DIMM', 18.8, 0.6, 0.4);
    text('PCIEX16_1', 8.6, 18.75, 0.4);
    text('PCIEX1_1', 8.6, 19.93, 0.4);
    text('PCIEX16_2', 8.6, 24.85, 0.4);
    text('PCIEX1_2', 8.6, 26.02, 0.4);
    text('ATX_PWR', 22.55, 9.6, 0.36, true);
    text('CPU_PWR', 4.6, 1.75, 0.36);
    text('SATA', 22, 20.4, 0.4, true);
    text('F_AUDIO', 3, 28.75, 0.34);
    text('USB_1', 7, 28.75, 0.34);
    text('USB_2', 10, 28.75, 0.34);
    text('F_PANEL', 22, 28.75, 0.34);
    text('ATX MAINBOARD  REV 1.0', 9, 27.6, 0.5);
  });
}
