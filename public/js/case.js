import * as THREE from '../vendor/three.min.js';
import { M, Parts, sheet, rectHole, roundHole } from './parts.js';
import { Rgb, rgbLight } from './rgb.js';

export const CASE = { length: 43, height: 46, width: 21 };
export const POWER_BUTTON = { x: 18.6, z: 6.2, radius: 1.2 };

// Where things sit inside, in case coordinates.
export const BOARD_MOUNT = { x: -8.9, y: 29.15, z: -7.3 };
export const PSU_BAY = { x: -13.8, y: 1.5, z: 0 };

/**
 * Empty mid-tower, left side panel removed. Origin is the centre of the base.
 * Rear is -x, front is +x, the open side faces +z.
 */
export function createCase() {
  const { length: L, height: H, width: W } = CASE;
  const t = 0.15;
  const foot = 1.2;
  const x0 = -L / 2, x1 = L / 2, z0 = -W / 2, z1 = W / 2, top = H;
  const p = new Parts();

  // Far side, floor, and a top panel with a vent field.
  p.add(sheet(x0, foot, x1, top, t), M.paint, 0, 0, z0);
  // Dark liner so the tray's cut-outs read as openings.
  p.add(sheet(x0 + 0.5, foot + 0.5, x1 - 2, top - 0.5, 0.05), M.paintDark, 0, 0, z0 + 0.3);
  p.box(M.paint, 0, foot, 0, L, t, W);
  const vents = [];
  for (let i = 0; i < 22; i++) vents.push(rectHole(-14 + i * 1.15, -5.5, -13.5 + i * 1.15, 5.5));
  p.add(sheet(x0, z0, x1, z1, t, vents), M.paint, 0, top, 0, Math.PI / 2);

  // Rear wall. In sheet space x is depth (z) and y is height.
  const fanY = 35.5, fanZ = 3.2;
  const slots = [];
  for (let i = 0; i < 7; i++) slots.push(rectHole(-6.2, 13.67 + i * 2.03, 5.2, 14.97 + i * 2.03));
  const rear = sheet(z0, foot, z1, top, t, [
    rectHole(-8, 27.6, -3.4, 43.5),
    roundHole(fanZ, fanY, 5.7),
    rectHole(-7.5, 2.2, 7.5, 10.6),
    ...slots,
  ]);
  p.add(rear, M.paint, x0 + t, 0, 0, 0, -Math.PI / 2);
  // Blanking plates over the expansion slots.
  for (let i = 0; i < 7; i++) p.box(M.steel, x0 + 0.3, 13.45 + i * 2.03, -0.5, 0.1, 1.75, 12);
  addFan(p, x0 + 1.6, fanY, fanZ);

  // Motherboard tray: cable cut-outs, CPU cooler window and bare standoffs.
  const trayZ = z0 + 2.4;
  p.add(sheet(x0 + t, 11.2, 11.5, top - 0.2, t, [
    rectHole(-14, 30, -5, 40.5),
    rectHole(6.2, 15, 8.6, 25),
    rectHole(6.2, 28, 8.6, 40),
    rectHole(-18, 43.2, -11, 44.8),
    rectHole(-16, 11.8, -9, 13),
    rectHole(-4, 11.8, 3, 13),
  ]), M.paint, 0, 0, trayZ);
  for (const x of [-20.45, -5, 2.65]) for (const y of [14.6, 28.1, 43.75]) {
    p.add(new THREE.CylinderGeometry(0.32, 0.32, 0.65, 6), M.brass, x, y, trayZ + 0.45, Math.PI / 2);
    p.add(new THREE.CylinderGeometry(0.16, 0.16, 0.02, 10), M.dark, x, y, trayZ + 0.79, Math.PI / 2);
  }
  p.box(M.paint, 11.5, foot, (z0 + trayZ) / 2, t, top - foot, 2.4);

  // Power supply shroud with a vented top, open to the rear.
  const shroudVents = [];
  for (let i = 0; i < 9; i++) shroudVents.push(rectHole(-16 + i * 1.5, -5, -15.3 + i * 1.5, 5));
  p.add(sheet(x0 + t, z0, 12, z1 - 0.4, t, shroudVents), M.paintDark, 0, 11.2, 0, Math.PI / 2);
  p.add(sheet(x0 + t, foot, 12, 11.2, t, [rectHole(-19, 3.2, -8, 9.4)]), M.paintDark, 0, 0, z1 - 0.55);

  // Drive cage in the front lower corner.
  for (const y of [3.2, 6.6, 10]) {
    p.box(M.steel, 15.6, y, -0.6, 5.6, 0.12, 14);
    p.box(M.black, 15.6, y + 0.12, 6.1, 5.6, 0.7, 0.4);
  }
  p.box(M.steel, 15.6, foot, -7.6, 5.6, 12.2, 0.12);
  p.box(M.steel, 12.8, foot, -0.6, 0.12, 12.2, 14);

  // Front: steel frame with two intake fans, then the outer fascia.
  p.add(sheet(z0, foot, z1, top, t, [roundHole(0, 36.6, 5.7), roundHole(0, 23.2, 5.7)]),
    M.paint, x1 - 1.8, 0, 0, 0, -Math.PI / 2);
  addFan(p, x1 - 3.2, 36.6, 0);
  addFan(p, x1 - 3.2, 23.2, 0);
  p.add(new THREE.RoundedBoxGeometry(2, H - foot + 0.5, W + 0.3, 3, 0.5), M.paintDark, x1 + 0.6, foot + (H - foot) / 2, 0);
  for (let i = 0; i < 26; i++) p.box(M.dark, x1 + 1.62, 6 + i * 1.4, 0, 0.06, 0.6, W - 5);
  // Power button, USB ports and audio jack on the top front edge.
  p.cyl(M.charcoal, POWER_BUTTON.x, top, POWER_BUTTON.z, 1.5, 0.25, 32);
  for (const z of [3, 0.8]) {
    p.box(M.dark, x1 - 1.6, top + 0.01, z, 0.75, 0.04, 1.5);
    p.box(M.usbBlue, x1 - 1.75, top + 0.02, z, 0.25, 0.05, 1.2);
  }
  p.cyl(M.dark, x1 - 1.6, top + 0.01, -1.4, 0.25, 0.04);

  // Return lip around the open side, and feet.
  p.box(M.paint, 0, foot, z1 - 0.4, L, 1, 0.12);
  p.box(M.paint, 0, top - 1, z1 - 0.4, L, 1, 0.12);
  p.box(M.paint, x0 + 0.5, foot, z1 - 0.4, 1, top - foot, 0.12);
  p.box(M.paint, x1 - 2.3, foot, z1 - 0.4, 1.2, top - foot, 0.12);
  for (const x of [x0 + 4, x1 - 4]) for (const z of [z0 + 3, z1 - 3]) p.cyl(M.black, x, 0, z, 1.5, foot, 20);

  const root = p.build();
  root.name = 'case';
  root.add(createCaseLights(x0, x1, z1, { fanY, fanZ }));
  return root;
}

/** Fan rings, a strip under the top panel, the front edge strips and the light they throw. */
function createCaseLights(x0, x1, z1, { fanY, fanZ }) {
  const { height: H, width: W } = CASE;
  const rgb = new Rgb();
  const side = Math.PI / 2;
  rgb.fanRing(5.5, 0, x0 + 2.9, fanY, fanZ, 0, side);
  rgb.fanRing(5.5, 0.25, x1 - 4.5, 36.6, 0, 0, side);
  rgb.fanRing(5.5, 0.5, x1 - 4.5, 23.2, 0, 0, side);

  const along = (v) => v * 0.012;
  rgb.led(new THREE.BoxGeometry(36, 0.25, 0.4), (x) => along(x), -2, H - 0.5, -7.4);
  rgb.glow(38, 12, (x) => along(x), -2, H - 3, -7.85);
  rgb.led(new THREE.BoxGeometry(30, 0.25, 0.3), (x) => 0.5 + along(x), -5, 11.5, -7.5);
  rgb.glow(32, 7, (x) => 0.5 + along(x), -5, 12.6, -7.8);

  // Front fascia: one line facing the open side, two on the front itself.
  const tall = H - 6;
  rgb.led(new THREE.BoxGeometry(0.3, tall, 0.12), (x, y) => along(y), x1 + 0.6, H / 2 + 0.6, z1 + 0.17);
  rgb.glow(tall + 3, 4, (x) => along(x), x1 + 0.6, H / 2 + 0.6, z1 + 0.3, 0, 0, side);
  for (const z of [-W / 2 + 1.6, W / 2 - 1.6]) {
    rgb.led(new THREE.BoxGeometry(0.12, tall, 0.35), (x, y) => along(y), x1 + 1.62, H / 2 + 0.6, z);
    rgb.glow(tall + 3, 4, (x) => along(x), x1 + 1.75, H / 2 + 0.6, z, side, side, 0);
  }
  const group = rgb.build();
  const rear = rgbLight(0.05, 16, 48), front = rgbLight(0.4, 16, 48);
  rear.position.set(x0 + 9, fanY, 3);
  front.position.set(x1 - 11, 28, 3);
  group.add(rear, front);
  return group;
}

/** 120 mm fan whose axle runs along x. */
function addFan(p, x, y, z) {
  p.add(sheet(-6, -6, 6, 6, 2.4, [roundHole(0, 0, 5.65)]), M.black, x + 1.2, y, z, 0, -Math.PI / 2);
  p.add(new THREE.CylinderGeometry(2, 2, 2, 20), M.charcoal, x, y, z, 0, 0, Math.PI / 2);
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    const blade = new THREE.BoxGeometry(0.12, 3.5, 2.5);
    blade.rotateY(0.7);
    blade.translate(0, 3.6, 0);
    p.add(blade, M.charcoal, x, y, z, a);
  }
  for (const a of [Math.PI / 4, -Math.PI / 4]) p.add(new THREE.BoxGeometry(0.2, 11.6, 0.7), M.black, x - 1, y, z, a);
}
