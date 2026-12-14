import * as THREE from '../vendor/three.min.js';

// The PC's RGB lighting. It is off until setPower(true) is called at boot; unlit
// strips look like frosted plastic. Colour is a hue that drifts with time and
// varies along each strip. The glow is faked with additive quads.

const CYCLE = 0.05; // hue cycles per second
const FADE = 1.2;   // seconds to fade on or off
const time = { value: 0 };
const level = { value: 0 }; // 0 = off, 1 = fully lit

const HUE = /* glsl */ `
  uniform float time;
  uniform float level;
  varying float vPhase;
  varying vec2 vUv;
  vec3 hue(float h) {
    vec3 c = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0);
    return c * c * (3.0 - 2.0 * c);
  }`;

const vertexShader = /* glsl */ `
  attribute float phase;
  varying float vPhase;
  varying vec2 vUv;
  void main() {
    vPhase = phase;
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const material = (main, options) => new THREE.ShaderMaterial({
  uniforms: { time, level }, vertexShader, fragmentShader: `${HUE}\nvoid main() {\n${main}\n}`, ...options,
});
const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending };

const MATERIALS = {
  led: createLedMaterial(),
  strip: material(`
    float across = 1.0 - abs(vUv.y * 2.0 - 1.0);
    float ends = smoothstep(0.0, 0.12, vUv.x) * smoothstep(1.0, 0.88, vUv.x);
    gl_FragColor = vec4(hue(vPhase + time) * across * across * ends * 0.6 * level, 1.0);`, additive),
  ring: material(`
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float band = smoothstep(0.15, 0.72, r) * smoothstep(1.0, 0.74, r);
    gl_FragColor = vec4(hue(vPhase + atan(p.y, p.x) / 6.28318 + time) * band * 0.5 * level, 1.0);`,
  { ...additive, side: THREE.DoubleSide }),
};

/** Frosted plastic that takes the room's light when off and glows when on. */
function createLedMaterial() {
  const led = new THREE.MeshStandardMaterial({ color: 0x8b9096, roughness: 0.6 });
  led.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { time, level });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float phase;\nvarying float vPhase;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPhase = phase;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${HUE}`)
      .replace('#include <dithering_fragment>', `#include <dithering_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, mix(vec3(1.0), hue(vPhase + time), 0.85), level);`);
  };
  return led;
}

const glows = [];
const lights = [];

/** Collects light strips and their glow, merged into one mesh per material. */
export class Rgb {
  constructor() {
    this.lists = { led: [], strip: [], ring: [] };
  }

  /** phase is a number, or a function of (x, y, z, u) in the geometry's own space. */
  push(kind, geometry, phase, x, y, z, rx = 0, ry = 0, rz = 0) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry.clone();
    const pos = g.attributes.position, uv = g.attributes.uv;
    const values = new Float32Array(pos.count);
    for (let i = 0; i < pos.count; i++) {
      values[i] = typeof phase === 'function' ? phase(pos.getX(i), pos.getY(i), pos.getZ(i), uv.getX(i)) : phase;
    }
    g.setAttribute('phase', new THREE.BufferAttribute(values, 1));
    g.applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, rz)).setPosition(x, y, z));
    this.lists[kind].push(g);
    return this;
  }

  led(geometry, phase, ...at) { return this.push('led', geometry, phase, ...at); }

  /** Soft glow quad in the XY plane, length along x. */
  glow(length, width, phase, ...at) { return this.push('strip', new THREE.PlaneGeometry(length, width), phase, ...at); }

  /** Lit fan ring in the XY plane. */
  fanRing(radius, phase, ...at) {
    this.led(new THREE.TorusGeometry(radius, 0.17, 6, 48), (x, y, z, u) => phase + u, ...at);
    return this.push('ring', new THREE.PlaneGeometry(radius * 2.7, radius * 2.7), phase, ...at);
  }

  build() {
    const group = new THREE.Group();
    for (const [kind, list] of Object.entries(this.lists)) {
      if (!list.length) continue;
      const mesh = new THREE.Mesh(THREE.mergeGeometries(list), MATERIALS[kind]);
      if (kind !== 'led') {
        mesh.renderOrder = 2;
        mesh.visible = false;
        glows.push(mesh);
      }
      group.add(mesh);
    }
    return group;
  }
}

/** Point light whose colour follows the same cycle. */
export function rgbLight(phase, intensity, distance) {
  const light = new THREE.PointLight(0xffffff, 0, distance, 1);
  lights.push({ light, phase, intensity });
  return light;
}

let powered = false;

/** Switch the PC's lighting on or off. Call with true when the PC boots. */
export function setPower(on) {
  powered = on;
}

/** Advance by dt seconds. Returns true if anything changed and needs drawing. */
export function updateRgb(dt, still = false) {
  const goal = powered ? 1 : 0;
  if (!goal && !level.value) return false;
  if (still && level.value === goal) return false;
  const step = still ? 1 : dt / FADE;
  level.value = goal ? Math.min(1, level.value + step) : Math.max(0, level.value - step);
  if (!still) time.value = (time.value + dt * CYCLE) % 1;
  for (const mesh of glows) mesh.visible = level.value > 0;
  for (const { light, phase, intensity } of lights) {
    light.intensity = intensity * level.value;
    light.color.setHSL((phase + time.value) % 1, 1, 0.55);
  }
  return true;
}
