import * as THREE from '../vendor/three.min.js';
import { M, Parts, canvasTexture } from './parts.js';

const rubber = new THREE.MeshStandardMaterial({ color: 0x2b2d31, roughness: 0.7 });

function tube(points, radius) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 160, radius, 8), rubber);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function plug(at, object, w, h, d) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), rubber);
  mesh.position.copy(at);
  object.getWorldQuaternion(mesh.quaternion);
  mesh.castShadow = true;
  return mesh;
}

/** Mains socket in a block on the desk. Origin is the middle of its base; it faces +z. */
export function createPowerSocket() {
  const p = new Parts();
  p.add(new THREE.RoundedBoxGeometry(11, 13, 5, 3, 0.6), M.grey, 0, 6.5, 0);
  p.add(new THREE.RoundedBoxGeometry(8.6, 8.6, 0.5, 2, 0.2), M.latch, 0, 6, 2.5);
  for (const x of [-1.1, 1.1]) p.box(M.dark, x, 4.8, 2.76, 0.6, 1, 0.04);
  p.box(M.dark, 0, 6.9, 2.76, 0.7, 1.2, 0.04);
  const root = p.build();
  root.name = 'socket';
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(6, 1.3),
    new THREE.MeshStandardMaterial({
      transparent: true, roughness: 0.8,
      map: canvasTexture(384, 84, (c) => {
        c.fillStyle = '#14171b';
        c.font = '700 60px Arial, sans-serif';
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.fillText('POWER', 192, 44);
      }),
    })
  );
  sign.position.set(0, 11.6, 2.52);
  root.add(sign);
  return root;
}

/** The monitor's own leads: video to the back of the case, mains over the back of the desk. */
export function createMonitorCables(monitor, pcCase) {
  const m = (x, y, z) => monitor.localToWorld(new THREE.Vector3(x, y, z));
  const k = (x, y, z) => pcCase.localToWorld(new THREE.Vector3(x, y, z));
  const v = (x, y, z) => new THREE.Vector3(x, y, z);
  const group = new THREE.Group();
  group.add(
    tube([m(-4, 20, -3), m(-4, 13, -7), m(-9, 0.5, -8), v(8, 0.4, -38), v(-25, 0.4, -37), v(-49, 0.4, -27),
      k(-31, 5, -2), k(-28, 24, -5), k(-23, 25.4, -5)], 0.35),
    plug(k(-22.6, 25.4, -5), pcCase, 2.6, 1.7, 0.9),
    tube([m(5, 20, -3), m(5, 12, -7), m(7, 0.5, -9), m(8, 0.4, -12), m(8, -6, -16), m(8, -30, -17)], 0.4)
  );
  return group;
}

/** Power cord in use, from the socket to the supply at the back of the case. */
export function createConnectedCord(socket, pcCase) {
  const s = (x, y, z) => socket.localToWorld(new THREE.Vector3(x, y, z));
  const k = (x, y, z) => pcCase.localToWorld(new THREE.Vector3(x, y, z));
  const lead = tube([s(0, 6, 5), s(0, 5.4, 8), s(1, 0.5, 10), s(7, 0.5, 9), k(-33, 0.2, 9), k(-30, 0.8, 2), k(-27, 5.6, 0), k(-24, 5.7, 0)], 0.42);
  const wallPlug = plug(s(0, 6, 4), socket, 3.6, 3.6, 2.6);
  const pcPlug = plug(k(-22.8, 5.7, 0), pcCase, 2.6, 1.7, 2.4);
  const group = new THREE.Group();
  group.add(lead, wallPlug, pcPlug);
  group.visible = false;
  const total = lead.geometry.index.count;
  return {
    root: group,
    /** 0 = unplugged, 1 = connected. The lead grows from the socket to the PC. */
    setProgress(t) {
      group.visible = t > 0;
      lead.geometry.setDrawRange(0, Math.floor((total * t) / 3) * 3);
      pcPlug.visible = t > 0.97;
    },
  };
}
