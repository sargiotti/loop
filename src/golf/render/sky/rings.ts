// Los aros de oro: la pieza esculpida, una película de luz adentro que gira despacio, y el destello cuando pasa la pelota.
import * as THREE from 'three';
import { ringAt } from '../../sim/ball';
import type { Hole } from '../../sim/hole';
import { air, MOVE } from '../beach/kit';
import type { Kit } from '../beach/kit';

export function rings(hole: Hole, kit: Kit, piece: THREE.BufferGeometry | undefined, solid: THREE.Material): { group: THREE.Group; update(beat: number): void; flare(): void } {
  const group = new THREE.Group();
  const at = { x: 0, y: 0, z: 0 };
  const list = hole.rings.map((r) => {
    const root = new THREE.Group();
    const flash = { value: 0 };
    if (piece) {
      const m = new THREE.Mesh(piece, solid);
      m.scale.setScalar(r.r / 0.44);
      m.castShadow = true;
      root.add(m);
    }
    const film = new THREE.Mesh(new THREE.CircleGeometry(r.r * 1.02, 40), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, uniforms: { uTime: air.time, uNoise: { value: kit.foam }, uFlash: flash },
      vertexShader: 'varying vec2 vQ; void main() { vQ = position.xy / ' + (r.r * 1.02).toFixed(2) + '; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform sampler2D uNoise; uniform float uTime, uFlash; varying vec2 vQ;
void main() { float d = length(vQ), a = atan(vQ.y, vQ.x) / 6.28319 + d * 0.35 - uTime * ${(0.05 * MOVE).toFixed(3)}; float s = texture2D(uNoise, vec2(a * 1.0, d * 0.22 - uTime * ${(0.03 * MOVE).toFixed(3)})).b;
  float edge = smoothstep(0.55, 1.0, d); float wave = 1.0 - smoothstep(0.0, 0.10, abs(d - (1.0 - uFlash))); float k = edge * 0.34 + smoothstep(0.50, 0.68, s) * (0.10 + 0.22 * edge) + uFlash * (0.5 + 0.9 * wave);
  gl_FragColor = vec4(mix(vec3(1.0, 0.80, 0.36), vec3(0.62, 0.92, 1.0), smoothstep(0.35, 0.65, s)) * k * 0.8, 1.0); }`,
    }));
    film.userData.noInk = true;
    film.renderOrder = 3;
    root.add(film);
    root.rotation.y = Math.atan2(r.nx, r.nz);
    group.add(root);
    return { r, root, flash };
  });
  let last = 0;
  return {
    group,
    flare: () => list.forEach((q) => (q.flash.value = 1)),
    update(beat) {
      const dt = Math.min(0.1, Math.max(0, beat - last));
      last = beat;
      for (const { r, root, flash } of list) {
        ringAt(r, beat, at);
        root.position.set(at.x, at.y, at.z);
        root.scale.setScalar(1 + 0.10 * flash.value);
        flash.value = Math.max(0, flash.value - dt * 1.4);
      }
    },
  };
}
