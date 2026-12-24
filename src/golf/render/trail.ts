// Estela de una pelota: cinta que mira a la cámara, fina atrás y ancha adelante.
import * as THREE from 'three';

// Cuánto se achica en pantalla lo que se aleja volando. De verdad se perdería a los 40 m, y con tamaño fijo parece que no se va: queda en el medio.
export const recede = (d: number): number => Math.max(0.28, Math.min(1, (10.7 / d) ** 0.55));

export function createTrail(size: number) {
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(size * 2 * 3), 3);
  const alpha = new THREE.BufferAttribute(new Float32Array(size * 2), 1);
  geo.setAttribute('position', pos);
  geo.setAttribute('aA', alpha);
  geo.setIndex(Array.from({ length: size - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
  const color = new THREE.Color(0xffffff);
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uColor: { value: color } },
    vertexShader: 'attribute float aA; varying float vA; void main() { vA = aA; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 uColor; varying float vA; void main() { gl_FragColor = vec4(uColor, vA); }',
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const pts: THREE.Vector3[] = [];
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  return {
    mesh,
    color,
    get length() {
      return pts.length;
    },
    push(x: number, y: number, z: number): void {
      const l = pts[pts.length - 1];
      if (!l || l.distanceTo(a.set(x, y, z)) > 0.35) pts.push(new THREE.Vector3(x, y, z));
      if (pts.length > size - 1) pts.shift();
    },
    fade: (): void => void pts.splice(0, 4),
    clear: (): void => void (pts.length = 0),
    // `receding`: se afina con la distancia, como la pelota propia. Las ajenas son un marcador y se ven parejas.
    update(camera: THREE.Camera, receding = false): void {
      const count = pts.length;
      mesh.visible = count > 1;
      if (!mesh.visible) return;
      for (let i = 0; i < count; i++) {
        const p = pts[i];
        a.copy(pts[Math.min(count - 1, i + 1)]).sub(pts[Math.max(0, i - 1)]);
        b.copy(camera.position).sub(p);
        const dist = b.length();
        const k = i / (count - 1);
        a.cross(b).normalize().multiplyScalar(Math.max(0.015, dist * 0.0026 * (receding ? recede(dist) : 1)) * k);
        pos.setXYZ(i * 2, p.x + a.x, p.y + a.y, p.z + a.z);
        pos.setXYZ(i * 2 + 1, p.x - a.x, p.y - a.y, p.z - a.z);
        alpha.setX(i * 2, k * 0.75);
        alpha.setX(i * 2 + 1, k * 0.75);
      }
      pos.needsUpdate = alpha.needsUpdate = true;
      geo.setDrawRange(0, (count - 1) * 6);
    },
  };
}
