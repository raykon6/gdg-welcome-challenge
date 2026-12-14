import * as THREE from '../vendor/three.min.js';
import { M, Parts, canvasTexture } from './parts.js';

export const CPU = { width: 4.5, depth: 5.2, height: 0.62 };

/** Processor. Origin is the centre of its underside. */
export function createProcessor() {
  const root = new THREE.Group();
  root.name = 'processor';
  const { width: w, depth: d } = CPU;

  const substrate = new THREE.MeshStandardMaterial({ color: 0x2f6b4a, roughness: 0.55 });
  const p = new Parts();
  p.box(substrate, 0, 0.02, 0, w, 0.14, d);
  // Heat spreader: wide flange with a raised, rounded lid on top.
  p.add(new THREE.RoundedBoxGeometry(w - 0.5, 0.2, d - 0.5, 2, 0.08), M.steel, 0, 0.24, 0);
  p.add(new THREE.RoundedBoxGeometry(w - 1.1, 0.34, d - 1.3, 3, 0.12), M.steel, 0, 0.45, 0);
  // Alignment triangle in the pin-1 corner.
  const tri = new THREE.Shape([new THREE.Vector2(0, 0), new THREE.Vector2(0.24, 0), new THREE.Vector2(0, 0.24)]);
  p.add(new THREE.ShapeGeometry(tri), M.gold, -w / 2 + 0.02, 0.166, d / 2 - 0.02, -Math.PI / 2);
  root.add(p.build());

  const engraving = new THREE.Mesh(
    new THREE.PlaneGeometry(w - 1.5, d - 1.8),
    new THREE.MeshStandardMaterial({
      transparent: true, roughness: 0.7, metalness: 0.2,
      map: canvasTexture(384, 436, (c) => {
        c.fillStyle = '#3d4247';
        c.textAlign = 'center';
        c.font = '600 46px Arial, sans-serif';
        c.fillText('PROCESSOR', 192, 120);
        c.font = '400 34px Arial, sans-serif';
        c.fillText('X7-3600', 192, 176);
        c.fillText('3.60 GHz', 192, 222);
        c.font = '400 24px "Courier New", monospace';
        c.fillText('L350F114', 192, 300);
        for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
          if ((x * 7 + y * 5 + x * y) % 3) c.fillRect(168 + x * 6, 330 + y * 6, 6, 6);
        }
      }),
    })
  );
  engraving.rotation.x = -Math.PI / 2;
  engraving.position.y = 0.625;
  root.add(engraving);

  // Land pads on the underside.
  const pads = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshStandardMaterial({
      roughness: 0.4, metalness: 0.4,
      map: canvasTexture(360, 416, (c, W, H) => {
        c.fillStyle = '#2f6b4a';
        c.fillRect(0, 0, W, H);
        c.fillStyle = '#e6bd5c';
        for (let y = 10; y < H - 8; y += 10) for (let x = 10; x < W - 8; x += 10) {
          if (x > 120 && x < 235 && y > 145 && y < 265) continue;
          c.fillRect(x - 3, y - 3, 6, 6);
        }
      }),
    })
  );
  pads.rotation.x = Math.PI / 2;
  pads.position.y = 0.015;
  root.add(pads);

  return root;
}
