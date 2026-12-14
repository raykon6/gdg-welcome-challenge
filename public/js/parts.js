import * as THREE from '../vendor/three.min.js';

// 1 unit = 1 cm everywhere.

const mat = (color, roughness = 0.7, metalness = 0, extra = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra });

export const M = {
  black: mat(0x24272c, 0.6),
  dark: mat(0x0b0c0d, 0.9),
  charcoal: mat(0x34383d, 0.6, 0.2),
  grey: mat(0x83898f, 0.6),
  latch: mat(0x9aa1a9, 0.6),
  armour: mat(0x8d959e, 0.45, 0.5),
  steel: mat(0xc9cdd1, 0.38, 0.85),
  aluminium: mat(0x5a616a, 0.5, 0.5),
  gold: mat(0xe0b04a, 0.35, 0.85),
  brass: mat(0xc79a45, 0.4, 0.8),
  paint: mat(0x4b5159, 0.65, 0.1, { side: THREE.DoubleSide }),
  paintDark: mat(0x1c1f24, 0.6, 0.1, { side: THREE.DoubleSide }),
  ferrite: mat(0x55595d, 0.75),
  usbBlue: mat(0x2f7fd6, 0.5),
  green: mat(0x57a55a, 0.5),
  lamp: mat(0x3a3f47, 0.45, 0.4),
  lampShade: mat(0x3a3f47, 0.45, 0.4, { side: THREE.DoubleSide }),
  pink: mat(0xd9788a, 0.5),
};

/** Collects primitive shapes and merges them into one mesh per material. */
export class Parts {
  constructor() {
    this.byMaterial = new Map();
  }

  add(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    g.applyMatrix4(
      new THREE.Matrix4()
        .makeRotationFromEuler(new THREE.Euler(rx, ry, rz))
        .setPosition(x, y, z)
    );
    if (!this.byMaterial.has(material)) this.byMaterial.set(material, []);
    this.byMaterial.get(material).push(g);
    return this;
  }

  /** Box centred on x/z whose underside sits at y. */
  box(material, x, y, z, w, h, d) {
    return this.add(new THREE.BoxGeometry(w, h, d), material, x, y + h / 2, z);
  }

  /** Upright cylinder whose underside sits at y. */
  cyl(material, x, y, z, r, h, segments = 14) {
    return this.add(new THREE.CylinderGeometry(r, r, h, segments), material, x, y + h / 2, z);
  }

  build() {
    const group = new THREE.Group();
    for (const [material, list] of this.byMaterial) {
      const mesh = new THREE.Mesh(THREE.mergeGeometries(list), material);
      mesh.castShadow = mesh.receiveShadow = true;
      group.add(mesh);
    }
    return group;
  }
}

/** Flat sheet in the XY plane with holes cut out. Holes are Path objects. */
export function sheet(x0, y0, x1, y1, thickness, holes = []) {
  const shape = new THREE.Shape([
    new THREE.Vector2(x0, y0), new THREE.Vector2(x1, y0),
    new THREE.Vector2(x1, y1), new THREE.Vector2(x0, y1),
  ]);
  shape.holes = holes;
  return new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false, curveSegments: 20 });
}

export function rectHole(x0, y0, x1, y1) {
  return new THREE.Path([
    new THREE.Vector2(x0, y0), new THREE.Vector2(x0, y1),
    new THREE.Vector2(x1, y1), new THREE.Vector2(x1, y0),
  ]);
}

export function roundHole(x, y, r) {
  const p = new THREE.Path();
  p.absarc(x, y, r, 0, Math.PI * 2, true);
  return p;
}

export function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
