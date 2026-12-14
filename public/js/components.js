import * as THREE from '../vendor/three.min.js';
import { M, Parts, sheet, roundHole, canvasTexture } from './parts.js';

// Loose parts. Each is modelled the way it sits once installed, with its origin
// at the point that meets the slot. main.js turns them to lie flat on the desk.

const std = (color, roughness = 0.6, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const C = {
  pcb: std(0x14181d, 0.55),
  pcbGreen: std(0x2f6b4a, 0.55),
  pcbBlue: std(0x27487a, 0.55),
  shell: std(0x353a42, 0.5, 0.3),
  cordBlack: std(0x2b2d31, 0.7),
  cordBlue: std(0x3b72b5, 0.6),
  clear: std(0xb9c4cc, 0.3),
  red: std(0xb03a32, 0.5),
  lens: std(0x0a0f1c, 0.1, 0.2),
};

function label(w, h, pxW, pxH, draw, background = '#d9dcdf') {
  return new THREE.Mesh(
    new THREE.PlaneGeometry(w, h),
    new THREE.MeshStandardMaterial({
      roughness: 0.7,
      map: canvasTexture(pxW, pxH, (c) => {
        c.fillStyle = background;
        c.fillRect(0, 0, pxW, pxH);
        c.fillStyle = background === '#d9dcdf' ? '#1c2024' : '#e4e7ea';
        c.textBaseline = 'middle';
        draw(c);
      }),
    })
  );
}

/** Fan face in the XY plane looking along +z. */
function fanFace(p, x, y, z, r) {
  p.add(new THREE.CylinderGeometry(r, r, 0.1, 36), M.dark, x, y, z, Math.PI / 2);
  p.add(new THREE.TorusGeometry(r, 0.12, 6, 40), M.grey, x, y, z + 0.05);
  for (let i = 0; i < 9; i++) {
    const blade = new THREE.BoxGeometry(r * 0.4, r * 0.72, 0.08);
    blade.rotateY(0.5);
    blade.translate(0, r * 0.56, 0);
    p.add(blade, M.charcoal, x, y, z + 0.2, 0, 0, (i / 9) * Math.PI * 2);
  }
  p.add(new THREE.CylinderGeometry(r * 0.3, r * 0.3, 0.3, 24), C.shell, x, y, z + 0.2, Math.PI / 2);
}

export function createGraphicsCard() {
  const p = new Parts();
  // x runs away from the rear bracket, y up from the slot, fans face +z.
  p.box(C.pcb, 4.1, 0.8, 0, 25.6, 10, 0.16);
  p.box(C.pcb, 0, 0.1, 0, 8.4, 0.8, 0.16);
  for (const z of [-0.09, 0.09]) p.box(M.gold, 0, 0.1, z, 8.1, 0.55, 0.02);
  p.box(M.steel, -8.85, 0.2, 1.35, 0.1, 11.4, 4);
  for (let i = 0; i < 3; i++) p.box(M.dark, -8.91, 2.2 + i * 2.7, 0.9, 0.04, 1.8, 0.7);
  p.box(C.shell, 4.4, 1.4, -0.28, 24.8, 9.3, 0.22);
  p.add(new THREE.RoundedBoxGeometry(25.4, 10, 3.1, 3, 0.5), C.shell, 4.2, 6.2, 1.8);
  for (const x of [-3.9, 4.2, 12.3]) fanFace(p, x, 6.2, 3.36, 3.7);
  for (const x of [0.15, 8.25]) for (const s of [-1, 1]) p.box(M.steel, x, s > 0 ? 9.5 : 1.7, 3.37, 2.4, 0.9, 0.06);
  p.box(M.black, 13.5, 10.8, 0.8, 2.6, 0.7, 1.1);
  return p.build();
}

export function createRam() {
  const p = new Parts();
  p.box(C.pcb, 0, 0, 0, 0.13, 3, 13);
  for (const x of [-0.075, 0.075]) p.box(M.gold, x, 0.02, 0, 0.02, 0.45, 12.6);
  p.box(C.shell, 0, 0.75, 0, 0.62, 2.5, 13);
  for (let i = 0; i < 9; i++) p.box(C.shell, 0, 3.25, -5.8 + i * 1.45, 0.62, 0.35, 0.9);
  for (const x of [-0.32, 0.32]) {
    p.box(M.steel, x, 1.2, 0, 0.03, 0.18, 11.8);
    p.box(M.steel, x, 2, 0, 0.03, 0.7, 4.2);
  }
  return p.build();
}

export function createSsd() {
  const p = new Parts();
  p.box(C.pcb, 0, 0, 0, 8, 0.1, 2.2);
  p.box(M.gold, -3.8, 0.1, 0, 0.35, 0.02, 1.9);
  p.box(M.black, -2.3, 0.1, 0, 1.3, 0.12, 1.4);
  for (const x of [0.2, 2.4]) p.box(M.black, x, 0.1, 0, 1.9, 0.13, 1.6);
  const group = p.build();
  const sticker = label(5.6, 1.7, 448, 136, (c) => {
    c.font = '700 46px Arial, sans-serif';
    c.fillText('M.2 SSD', 24, 48);
    c.font = '400 34px Arial, sans-serif';
    c.fillText('1 TB  NVMe', 24, 98);
  });
  sticker.rotation.x = -Math.PI / 2;
  sticker.position.set(0.7, 0.24, 0);
  group.add(sticker);
  return group;
}

export function createCooler() {
  const p = new Parts();
  p.box(M.steel, 0, 0, 0, 4, 0.5, 4);
  for (const z of [-1.5, -0.5, 0.5, 1.5]) for (const x of [-1.6, 0.6]) {
    p.cyl(M.brass, x, 0.5, z * 1.6, 0.3, 11.2, 12);
  }
  for (let i = 0; i < 19; i++) p.box(M.aluminium, -0.6, 2.4 + i * 0.47, 0, 5, 0.1, 9.4);
  p.box(C.shell, -0.6, 11.3, 0, 5.2, 0.35, 9.6);
  p.add(sheet(-4.7, -4.7, 4.7, 4.7, 2.2, [roundHole(0, 0, 4.35)]), M.black, 4.3, 6.9, 0, 0, -Math.PI / 2);
  p.add(new THREE.CylinderGeometry(1.5, 1.5, 1.8, 20), M.charcoal, 3.2, 6.9, 0, 0, 0, Math.PI / 2);
  for (let i = 0; i < 7; i++) {
    const blade = new THREE.BoxGeometry(0.12, 2.7, 1.9);
    blade.rotateY(0.7);
    blade.translate(0, 2.8, 0);
    p.add(blade, M.grey, 3.2, 6.9, 0, (i / 7) * Math.PI * 2);
  }
  return p.build();
}

export const PSU = { length: 15, height: 8.6, width: 15 };

export function createPsu() {
  const { length: L, height: H, width: W } = PSU;
  const p = new Parts();
  p.add(new THREE.RoundedBoxGeometry(L, H, W, 2, 0.2), C.shell, 0, H / 2, 0);
  // Intake fan on top.
  const fan = new Parts();
  fanFace(fan, 0, 0, 0, 6.2);
  for (const r of [1.8, 3.2, 4.6]) fan.add(new THREE.TorusGeometry(r, 0.08, 6, 40), M.grey, 0, 0, 0.45);
  const top = fan.build();
  top.rotation.x = -Math.PI / 2;
  top.position.y = H - 0.02;
  // Rear face (-x): inlet, switch and vents.
  const back = -L / 2 - 0.02;
  p.box(M.dark, back, 3, 0, 0.06, 2.4, 3);
  for (const [y, z] of [[4.5, 0], [3.8, -0.7], [3.8, 0.7]]) p.box(M.steel, back - 0.04, y, z, 0.06, 0.5, 0.2);
  p.box(C.red, back, 3.4, 3.2, 0.08, 1.6, 1.2);
  for (let i = 0; i < 6; i++) p.box(M.dark, back, 1.2 + i * 1.1, -4.6, 0.06, 0.6, 3.6);
  // Output leads.
  for (const [y, z] of [[2, 3], [2, 4.4], [3.4, 3.7], [3.2, 5]]) {
    p.add(new THREE.CylinderGeometry(0.45, 0.45, 2.4, 10), C.cordBlack, L / 2 + 1, y, z, 0, 0, Math.PI / 2);
    p.box(M.black, L / 2 + 2.3, y - 0.5, z, 0.9, 1, 1);
  }
  const group = p.build();
  group.add(top);
  const sticker = label(9, 5, 540, 300, (c) => {
    c.font = '700 92px Arial, sans-serif';
    c.fillText('750 W', 36, 110);
    c.font = '400 44px Arial, sans-serif';
    c.fillText('POWER SUPPLY', 36, 206);
  }, '#171a1f');
  sticker.position.set(0, H / 2, W / 2 + 0.02);
  group.add(sticker);
  return group;
}

/** Loosely coiled cable with a connector at each loose end. */
function coil(p, material, r, thickness, turns) {
  const points = [];
  for (let i = 0; i <= turns * 24; i++) {
    const a = (i / 24) * Math.PI * 2, wobble = Math.sin(i * 0.9) * 0.18;
    const radius = r + wobble + ((i / 24) % 1) * 0.25;
    points.push(new THREE.Vector3(Math.cos(a) * radius, thickness + (i / 24) * thickness * 1.5, Math.sin(a) * radius));
  }
  points.unshift(new THREE.Vector3(r + 0.6, thickness, -r * 0.9));
  points.push(new THREE.Vector3(r * 0.7, thickness * 2, r * 1.05));
  p.add(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), turns * 60, thickness, 8), material);
}

export function createPowerCord() {
  const p = new Parts();
  coil(p, C.cordBlack, 5, 0.42, 3);
  // PC end, then the three-pin wall plug.
  p.add(new THREE.RoundedBoxGeometry(2.4, 1.7, 3, 2, 0.3), C.cordBlack, 5.6, 0.9, -6);
  p.box(M.dark, 5.6, 0.4, -7.52, 1.8, 1, 0.06);
  p.add(new THREE.RoundedBoxGeometry(3.6, 2.2, 3.4, 2, 0.5), C.cordBlack, 3.4, 1.15, 7);
  for (const x of [-0.9, 0.9]) p.box(M.brass, 3.4 + x, 0.8, 9.3, 0.3, 0.6, 1.4);
  p.box(M.brass, 3.4, 1.6, 9.4, 0.35, 0.6, 1.6);
  return p.build();
}

/* ---------- decoys ---------- */

export function createSoundCard() {
  const p = new Parts();
  p.box(C.pcbBlue, 2.6, 0.7, 0, 11, 6.6, 0.16);
  p.box(M.gold, -1.2, 0.05, 0, 2.2, 0.7, 0.14);
  p.box(M.steel, -3, 0, 0.7, 0.1, 8.4, 1.9);
  [M.pink, M.green, M.usbBlue, M.gold].forEach((m, i) => {
    p.add(new THREE.CylinderGeometry(0.4, 0.4, 1, 16), m, -2.8, 1.6 + i * 1.4, 0.6, 0, 0, Math.PI / 2);
  });
  p.box(M.black, 2.6, 3, 0.15, 2, 2, 0.2);
  p.box(M.black, 5.8, 2, 0.15, 1.2, 1.2, 0.16);
  for (let i = 0; i < 5; i++) {
    p.add(new THREE.CylinderGeometry(0.35, 0.35, 0.9, 14), M.gold, 0.2 + i * 1.5, 6.2, 0.5, Math.PI / 2);
  }
  return p.build();
}

export function createLaptopRam() {
  const p = new Parts();
  p.box(C.pcbGreen, 0, 0, 0, 6.8, 0.12, 3);
  p.box(M.gold, 0, 0.12, 1.3, 6.4, 0.02, 0.3);
  for (let i = 0; i < 4; i++) p.box(M.black, -2.4 + i * 1.6, 0.12, -0.35, 1.2, 0.12, 1.5);
  return p.build();
}

export function createDvdDrive() {
  const p = new Parts();
  p.box(M.steel, 0, 0, -0.6, 14.6, 4.1, 16);
  p.box(M.black, 0, 0, 7.9, 14.8, 4.2, 1);
  p.box(M.charcoal, 0, 2.3, 8.42, 13, 1.1, 0.06);
  p.box(M.grey, 5.6, 1, 8.44, 1.2, 0.5, 0.12);
  p.box(M.green, 3.8, 1.15, 8.44, 0.3, 0.2, 0.06);
  const group = p.build();
  const sticker = label(9, 6, 540, 360, (c) => {
    c.font = '700 88px Arial, sans-serif';
    c.fillText('DVD-RW', 40, 120);
    c.font = '400 44px Arial, sans-serif';
    c.fillText('OPTICAL DRIVE', 40, 220);
  });
  sticker.rotation.x = -Math.PI / 2;
  sticker.position.set(0, 4.13, -0.5);
  group.add(sticker);
  return group;
}

export function createNetworkCable() {
  const p = new Parts();
  coil(p, C.cordBlue, 4.4, 0.28, 4);
  for (const [x, z] of [[5, -5], [3, 5.6]]) {
    p.box(C.clear, x, 0.1, z, 1.15, 0.8, 2);
    p.box(M.gold, x, 0.9, z + Math.sign(z) * 0.6, 0.9, 0.03, 0.6);
  }
  return p.build();
}

export function createUsbStick() {
  const p = new Parts();
  p.add(new THREE.RoundedBoxGeometry(4, 0.8, 1.8, 2, 0.25), C.red, 0, 0.4, 0);
  p.box(M.steel, 2.6, 0.17, 0, 1.4, 0.46, 1.2);
  return p.build();
}

export function createWebcam() {
  const p = new Parts();
  p.box(M.charcoal, 0, 0, 0, 4, 0.6, 4);
  p.cyl(M.charcoal, 0, 0.6, 0, 0.6, 1.2);
  p.add(new THREE.RoundedBoxGeometry(8, 3, 2.6, 3, 0.9), C.shell, 0, 3.1, 0);
  p.add(new THREE.CylinderGeometry(1.1, 1.1, 0.4, 28), M.black, 0, 3.1, 1.4, Math.PI / 2);
  p.add(new THREE.CylinderGeometry(0.75, 0.75, 0.1, 28), C.lens, 0, 3.1, 1.62, Math.PI / 2);
  return p.build();
}
