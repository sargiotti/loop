// Por dónde rodó el putt: un trazo finito apoyado en el green que muestra cómo se fue doblando. Queda, más tenue, hasta el Golpe siguiente.
import * as THREE from 'three';

const SIZE = 420;
const STEP = 0.1; // m entre puntos

export function createPuttLine() {
  const geo = new THREE.BufferGeometry();
  const pos = new THREE.BufferAttribute(new Float32Array(SIZE * 6), 3);
  const side = new THREE.BufferAttribute(new Float32Array(SIZE * 6), 3);
  const edge = new THREE.BufferAttribute(new Float32Array(SIZE * 4), 2); // de qué borde es y cuántos m van
  geo.setAttribute('position', pos);
  geo.setAttribute('aSide', side);
  geo.setAttribute('aEdge', edge);
  geo.setIndex(Array.from({ length: SIZE - 1 }, (_, i) => [i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3]).flat());
  const u = { uAlpha: { value: 0 }, uWide: { value: 0.0019 } };
  const mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: u, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3,
    vertexShader: `attribute vec3 aSide; attribute vec2 aEdge; uniform float uWide; varying vec2 vE;
void main() { vE = aEdge; vec4 w = modelViewMatrix * vec4(position, 1.0); float r = max(0.016, length(w.xyz) * uWide) * (0.35 + 0.65 * smoothstep(0.0, 0.8, aEdge.y));
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position + aSide * r, 1.0); }`,
    // Blanco con un borde azul muy leve: es el mismo recurso de los puntitos, sobre el pasto claro el blanco solo no se veía.
    fragmentShader: `uniform float uAlpha; varying vec2 vE; void main() { float d = abs(vE.x), core = 1.0 - smoothstep(0.5, 0.68, d);
  gl_FragColor = vec4(mix(vec3(0.10, 0.17, 0.42), vec3(1.0), core), uAlpha * mix(0.34 * (1.0 - smoothstep(0.72, 1.0, d)), 0.9, core) * smoothstep(0.0, 0.5, vE.y)); }`,
  }));
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.renderOrder = 3;
  mesh.visible = false;
  let count = 0; // el último punto va siempre pegado a la pelota
  let goal = 1;
  const p = new THREE.Vector3();
  const a = new THREE.Vector3();
  const put = (i: number, n: { x: number; y: number; z: number }): void => {
    const [x, y, z] = [p.x + n.x * 0.012, p.y + n.y * 0.012, p.z + n.z * 0.012];
    let run = 0;
    if (i > 0) {
      const j = (i - 1) * 2;
      a.set(x - pos.getX(j), y - pos.getY(j), z - pos.getZ(j));
      run = edge.getY(j) + a.length();
      if (a.lengthSq() > 1e-8) a.normalize().cross(n as THREE.Vector3).normalize();
      else a.set(side.getX(j), side.getY(j), side.getZ(j));
      if (i === 1) for (const s of [0, 1]) side.setXYZ(s, s ? a.x : -a.x, s ? a.y : -a.y, s ? a.z : -a.z);
    } else a.set(0, 0, 0);
    for (const s of [0, 1]) {
      const k = s ? 1 : -1;
      pos.setXYZ(i * 2 + s, x, y, z);
      side.setXYZ(i * 2 + s, a.x * k, a.y * k, a.z * k);
      edge.setXY(i * 2 + s, k, run);
    }
  };
  return {
    mesh,
    clear(): void {
      count = 0;
      mesh.visible = false;
    },
    // Al preparar el Golpe siguiente queda de fondo, para corregir mirando el anterior.
    dim: (): void => void (goal = 0.5),
    roll(x: number, y: number, z: number, n: { x: number; y: number; z: number }): void {
      p.set(x, y, z);
      if (!count) {
        put(0, n);
        count = 2;
        goal = u.uAlpha.value = 1;
      }
      put(count - 1, n);
      const j = (count - 2) * 2;
      if (count < SIZE && Math.hypot(x - pos.getX(j), z - pos.getZ(j)) > STEP) put(count++, n);
      pos.needsUpdate = side.needsUpdate = edge.needsUpdate = true;
      geo.setDrawRange(0, (count - 1) * 6);
      mesh.visible = true;
    },
    update(dt: number): void {
      u.uWide.value = innerWidth < 600 ? 0.0026 : 0.0019;
      u.uAlpha.value += (goal - u.uAlpha.value) * (1 - Math.exp(-5 * dt));
    },
  };
}
