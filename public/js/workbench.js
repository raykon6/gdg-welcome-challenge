import * as THREE from '../vendor/three.min.js';
import { createCase, CASE, POWER_BUTTON } from './case.js';
import { createMotherboard, BOARD } from './motherboard.js';
import { createProcessor } from './processor.js';
import * as build from './components.js';
import { createMonitor } from './monitor.js';
import { createPowerSocket, createMonitorCables, createConnectedCord } from './cables.js';
import { createLamp } from './lamp.js';
import { M, Parts } from './parts.js';

// Everything standing on the desk, and the list of loose parts.

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

export const scene = new THREE.Scene();
scene.background = new THREE.Color(0x07080b);
scene.environmentIntensity = 0.16;
// Faint cool fill so nothing outside the lamp's pool disappears completely.
scene.add(new THREE.HemisphereLight(0x8fa3d6, 0x1a1526, 0.7));

/* ---------- desk and wall ---------- */

export const DESK = { w: 160, back: -43, front: 62 };
export const MAT_H = 0.3;

const std = (color, roughness) => new THREE.MeshStandardMaterial({ color, roughness });
const bench = new Parts();
bench.box(std(0x2c2724, 0.6), 0, -4, (DESK.back + DESK.front) / 2, DESK.w, 4, DESK.front - DESK.back);
bench.add(new THREE.RoundedBoxGeometry(104, MAT_H * 2, 83, 2, 0.25), std(0x23272f, 0.95), 0, 0, 10.5);
scene.add(bench.build());

// Single-sided, so orbiting behind the wall does not block the view.
const wall = new THREE.Mesh(new THREE.PlaneGeometry(600, 260), std(0x1b1d25, 0.95));
wall.position.set(0, 20, -62);
scene.add(wall);

/* ---------- case, motherboard, lamp, monitor, socket ---------- */

function place(object, x, y, z, yaw = 0) {
  object.position.set(x, y, z);
  object.rotation.y = yaw;
  scene.add(object);
  return object;
}

export const pcCase = place(createCase(), -23, MAT_H, -10, 0.2);

// Power symbol on the case's button. Its colour shows whether the PC has power.
const buttonLight = new THREE.MeshBasicMaterial({ color: 0x6d747d });
export const buttonIcon = new THREE.Group();
buttonIcon.add(
  new THREE.Mesh(new THREE.RingGeometry(0.62, 0.84, 28, 1, Math.PI / 2 + 0.6, Math.PI * 2 - 1.2), buttonLight),
  new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.75).translate(0, 0.62, 0), buttonLight)
);
buttonIcon.rotation.x = -Math.PI / 2;
buttonIcon.position.set(POWER_BUTTON.x, CASE.height + 0.27, POWER_BUTTON.z);
pcCase.add(buttonIcon);
export const setButtonLight = (mode) => buttonLight.color.set({ standby: 0xffb454, on: 0xbfe4ff }[mode]);

const FOAM_H = 1.4;
place(new Parts().box(std(0x15171a, 1), 0, 0, 0, BOARD.width - 0.8, FOAM_H, BOARD.depth - 0.8).build(), 23, MAT_H, 2, -0.1);
export const board = createMotherboard();
place(board.root, 23, MAT_H + FOAM_H, 2, -0.1);

export const lamp = createLamp();
place(lamp.root, 6, MAT_H, -25);

export const monitor = createMonitor();
place(monitor.root, 41, 0, -31, -0.22);

export const socket = place(createPowerSocket(), -62, 0, 12, 0.45);

scene.updateMatrixWorld(true);
scene.add(createMonitorCables(monitor.root, pcCase));
export const connectedCord = createConnectedCord(socket, pcCase);
scene.add(connectedCord.root);

/* ---------- loose parts ---------- */

const LIE_ON_SIDE = new THREE.Quaternion().setFromAxisAngle(v3(1, 0, 0), -Math.PI / 2);
const LIE_FLAT = new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), Math.PI / 2);
const DIMMS = ['DIMM_A1', 'DIMM_A2', 'DIMM_B1', 'DIMM_B2'];

/**
 * at: [x, z, yaw] on the desk. turn: how the part is tipped over to lie there.
 * accepts: motherboard slots it fits. seat: height of its origin when fitted.
 * Decoys have a `why` saying the PC does without them.
 */
export const items = [
  { id: 'cpu', name: 'processor', object: createProcessor(), at: [7, 27, 0.2], accepts: ['CPU'], seat: 0.3 },
  { id: 'cooler', name: 'CPU cooler', object: build.createCooler(), at: [3.2, 13.5, 0.1], accepts: ['CPU'], seat: 0.92 },
  { id: 'ram1', name: 'RAM stick', object: build.createRam(), at: [-8, 26.5, 1.5], turn: LIE_FLAT, accepts: DIMMS, seat: 0.3 },
  { id: 'ram2', name: 'RAM stick', object: build.createRam(), at: [-7.5, 32, 1.62], turn: LIE_FLAT, accepts: DIMMS, seat: 0.3 },
  { id: 'gpu', name: 'graphics card', object: build.createGraphicsCard(), at: [-16, 14.5, 0.06], turn: LIE_ON_SIDE, accepts: ['PCIEX16_1', 'PCIEX16_2'], seat: 0.3 },
  { id: 'ssd', name: 'M.2 SSD', object: build.createSsd(), at: [8.5, 34.5, -0.15], accepts: ['M2_1', 'M2_2'], seat: 0.2 },
  { id: 'psu', name: 'power supply', object: build.createPsu(), at: [-41, 18, 0.12] },
  { id: 'cord', name: 'power cord', object: build.createPowerCord(), at: [-24, 31, 0.3] },

  { id: 'sound', name: 'sound card', object: build.createSoundCard(), at: [26, 39, -0.2], turn: LIE_ON_SIDE, why: 'This PC starts without a sound card.' },
  { id: 'sodimm', name: 'laptop memory', object: build.createLaptopRam(), at: [-8, 38.5, 0.1], why: 'Laptop memory is too short for a desktop board.' },
  { id: 'dvd', name: 'DVD drive', object: build.createDvdDrive(), at: [-42, 39, 0.15], why: 'This PC starts without a DVD drive.' },
  { id: 'lan', name: 'network cable', object: build.createNetworkCable(), at: [-23, 45, 0.8], why: 'A network cable carries data, not power.' },
  { id: 'usb', name: 'USB stick', object: build.createUsbStick(), at: [8, 42, 0.5], why: 'This PC starts without a USB stick.' },
  { id: 'webcam', name: 'webcam', object: build.createWebcam(), at: [42, 30, -0.4], why: 'This PC starts without a webcam.' },
];

for (const i of items) {
  i.object.updateMatrixWorld(true);
  i.box = new THREE.Box3().setFromObject(i.object);
  i.grabBox = i.box.clone().expandByScalar(0.35);
  i.slot = null;
  const turn = i.turn ?? new THREE.Quaternion();
  const lying = i.box.clone().applyMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(turn));
  const spin = new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), i.at[2]);
  i.deskQuat = spin.clone().multiply(turn);
  // From a point on the desk to the part's origin, so it rests centred there.
  i.deskOffset = v3((lying.min.x + lying.max.x) / -2, -lying.min.y, (lying.min.z + lying.max.z) / -2).applyQuaternion(spin);
  i.home = v3(i.at[0], MAT_H, i.at[1]).add(i.deskOffset);
  i.object.position.copy(i.home);
  i.object.quaternion.copy(i.deskQuat);
  scene.add(i.object);
}

/** The motherboard behaves like a part once everything is fitted to it. */
export const boardItem = {
  id: 'board', name: 'motherboard', object: board.root, slot: null,
  box: new THREE.Box3(v3(-BOARD.width / 2, 0, -BOARD.depth / 2), v3(BOARD.width / 2, 0.5, BOARD.depth / 2)),
  deskOffset: v3(0, 0, 0),
  deskQuat: board.root.quaternion.clone(),
  home: board.root.position.clone(),
};

export const item = { ...Object.fromEntries(items.map((i) => [i.id, i])), board: boardItem };
scene.updateMatrixWorld(true);
