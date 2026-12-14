import * as THREE from '../vendor/three.min.js';
import { M, Parts } from './parts.js';

const ARM = 34;       // both arm segments, in cm
const SHOULDER = 4.5; // pivot height above the base

/** Articulated desk lamp. Its head moves to a point and aims at another. */
export function createLamp() {
  const root = new THREE.Group();
  root.name = 'lamp';

  const base = new Parts();
  base.cyl(M.lamp, 0, 0, 0, 5, 1.1, 40);
  base.cyl(M.lamp, 0, 1.1, 0, 1.1, SHOULDER - 1.6, 20);
  root.add(base.build());

  const turret = new THREE.Group();
  turret.position.y = SHOULDER;
  root.add(turret);

  const makeArm = () => {
    const p = new Parts();
    for (const x of [-0.75, 0.75]) p.cyl(M.lamp, x, 0, 0, 0.3, ARM, 10);
    p.cyl(M.steel, 0, 3, 0, 0.22, ARM * 0.4, 8);
    for (const y of [0, ARM]) p.add(new THREE.CylinderGeometry(0.95, 0.95, 2.4, 18), M.steel, 0, y, 0, 0, 0, Math.PI / 2);
    const arm = p.build();
    turret.add(arm);
    return arm;
  };
  const lower = makeArm(), upper = makeArm();

  // Head: built along +z, which lookAt() points at the target.
  const head = new THREE.Group();
  const shade = new THREE.Mesh(
    new THREE.LatheGeometry([[0, -2.2], [1.7, -2.2], [2, -1.6], [2.2, 0.4], [4.6, 4.4], [4.7, 5]]
      .map(([x, y]) => new THREE.Vector2(x, y)), 36),
    M.lampShade
  );
  shade.rotation.x = Math.PI / 2;
  const bulb = new THREE.Mesh(new THREE.CircleGeometry(4, 32), new THREE.MeshBasicMaterial({ color: 0xffe9c9 }));
  bulb.position.z = 3.9;
  head.add(shade, bulb);
  root.add(head);

  const light = new THREE.SpotLight(0xffe3bd, 4, 0, 0.6, 0.55, 0);
  light.position.z = 5.4; // just past the rim, so the shade does not shadow itself
  light.castShadow = true;
  light.shadow.mapSize.set(2048, 2048);
  light.shadow.camera.near = 3;
  light.shadow.camera.far = 170;
  light.shadow.bias = -0.0006;
  light.shadow.normalBias = 0.06;
  head.add(light);
  const aimPoint = new THREE.Object3D();
  light.target = aimPoint;

  const now = { head: new THREE.Vector3(), aim: new THREE.Vector3(), angle: 0.6, power: 4 };
  const local = new THREE.Vector3();

  function pose() {
    // Two-bone reach in the vertical plane through the base and the head.
    local.copy(now.head).sub(root.position);
    turret.rotation.y = Math.atan2(local.x, local.z);
    const across = Math.hypot(local.x, local.z), up = local.y - SHOULDER;
    const reach = Math.min(Math.hypot(across, up), ARM * 2 - 0.1);
    const lean = Math.atan2(across, up), bend = Math.acos(reach / (2 * ARM));
    lower.rotation.x = lean - bend;
    upper.rotation.x = lean + bend;
    upper.position.set(0, Math.cos(lean - bend) * ARM, Math.sin(lean - bend) * ARM);
    head.position.copy(local);
    root.updateMatrixWorld(true);
    head.lookAt(now.aim);
    aimPoint.position.copy(now.aim);
    aimPoint.updateMatrixWorld(true);
    light.angle = now.angle;
    light.intensity = now.power;
  }

  return {
    root,
    /** Ease towards a goal { head, aim, angle, power }. Returns true while still moving. */
    update(goal, k) {
      const gap = now.head.distanceTo(goal.head) + now.aim.distanceTo(goal.aim) + Math.abs(now.angle - goal.angle) * 20 + Math.abs(now.power - goal.power);
      if (gap < 0.01) return false;
      if (gap < 0.05) k = 1;
      now.head.lerp(goal.head, k);
      now.aim.lerp(goal.aim, k);
      now.angle += (goal.angle - now.angle) * k;
      now.power += (goal.power - now.power) * k;
      pose();
      return true;
    },
  };
}
