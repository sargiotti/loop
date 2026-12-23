import * as THREE from 'three';
import { LAND_NOISE, WATER_Y } from './bahia-land';
import type { Land } from './bahia-land';

// Cascadas de Bahía Coral (M-00): cintas que siguen un recorrido de puntos, con chorros de cómic que caen. Las opacas llevan
// contorno de tinta como cualquier pieza; la cortina de la herradura es traslúcida, para ver la laguna a través.

const VERT = /* glsl */ `
attribute vec2 aRun; // m a lo ancho y m recorridos
attribute vec2 aEnd; // ancho total y largo total
varying vec2 vRun;
varying vec2 vEnd;
varying float vDist;
varying vec3 vN;
varying vec3 vNv;
void main() {
  vNv = normalMatrix * normal;
  vRun = aRun; vEnd = aEnd;
  vN = normal;
  vec4 m = modelViewMatrix * vec4(position, 1.0);
  vDist = -m.z;
  gl_Position = projectionMatrix * m;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uFog;
uniform float uAlpha;
varying vec2 vRun;
varying vec2 vEnd;
varying float vDist;
varying vec3 vN;
varying vec3 vNv;
${LAND_NOISE}
void main() {
  float x = vRun.x, y = vRun.y;
  float steep = 1.0 - abs(normalize(vN).y);
  float v = y * 0.16 - uTime * 1.5;
  float edge = min(x, vEnd.x - x);
  float ragged = 0.35 + 0.7 * lNoise(vec2(x > vEnd.x * 0.5 ? 9.0 : 2.0, y * 0.5 - uTime * 2.2));
#if CUT > 0
  if (edge < ragged) discard;
#endif
#ifdef INK
  gl_FragColor = vec4(normalize(vNv) * (gl_FrontFacing ? 0.5 : -0.5) + 0.5, 1.0);
  return;
#endif
  float n = 0.62 * lNoise(vec2(x * 0.75, v)) + 0.38 * lNoise(vec2(x * 2.1 + 5.0, v * 1.9));
  float aa = clamp(fwidth(n), 0.01, 0.2);
  vec3 c = mix(vec3(0.16, 0.66, 0.78), vec3(0.50, 0.88, 0.92), smoothstep(0.36 - aa, 0.36 + aa, n));
  c = mix(c, vec3(0.96, 1.0, 1.0), smoothstep(0.54 - aa, 0.54 + aa, n + 0.1 * steep));
  // Espuma en los bordes y donde rompe abajo.
  float foot = smoothstep(vEnd.y - 5.0, vEnd.y - 0.5, y + 2.5 * lNoise(vec2(x * 0.8, uTime * 1.6)));
  float foam = max(foot, 1.0 - smoothstep(0.2, 0.8, edge - ragged));
  c = mix(c, vec3(1.0), foam);
  c = mix(c, uFog, smoothstep(200.0, 1100.0, vDist) * 0.8);
  float a = uAlpha < 1.0 ? uAlpha * (0.45 + 0.75 * smoothstep(0.4, 0.62, n)) * smoothstep(0.0, 1.5, edge) : 1.0;
  gl_FragColor = vec4(c, max(a, uAlpha < 1.0 ? foot * 0.7 : 1.0));
  #include <colorspace_fragment>
}`;

export interface Fall { path: THREE.Vector3[]; width: number; grow?: number; veil?: boolean; from?: number; total?: number } // from, total: m de recorrido antes de este tramo y del recorrido entero

// Recorrido pegado al terreno, cuesta abajo desde (x, z) hacia (dx, dz), hasta el agua. Donde el suelo cae de golpe, vuela.
export function runDown(land: Land, x: number, z: number, dx: number, dz: number, max = 90, y0?: number, step = 1.25, flat = false): THREE.Vector3[] {
  const k = 1 / Math.hypot(dx, dz);
  const out: THREE.Vector3[] = [];
  let y = y0 ?? land.heightAt(x, z) + 0.5;
  let vy = 0;
  for (let d = 0; d <= max; d += step) {
    const [px, pz] = [x + dx * k * d, z + dz * k * d];
    const ground = land.heightAt(px, pz) + 0.45;
    vy = Math.min(7.2 * step, vy + step);
    const next = Math.max(ground, y - vy);
    if (next > y - vy) vy = Math.max(0, y - next);
    y = Math.min(y, next);
    out.push(new THREE.Vector3(px, Math.max(y, WATER_Y - 0.4), pz));
    if (y <= WATER_Y) break;
    if (flat && y < 3 && d > 3 && out.length > 4 && out[out.length - 5].y - y < step * 1.2) break; // ya cayó: termina en espuma sobre la orilla
  }
  return out;
}

export function createFalls(list: Fall[], fog: THREE.Color, clock: { value: number }): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const make = (veil: boolean): THREE.ShaderMaterial => {
    const m = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, side: THREE.DoubleSide, transparent: veil, depthWrite: !veil,
      uniforms: { uTime: clock, uFog: { value: fog }, uAlpha: { value: veil ? 0.5 : 1 } }, defines: { CUT: veil ? 0 : 1 },
    });
    if (!veil) { // el contorno sigue el borde deshilachado
      const ink = m.clone();
      ink.uniforms = m.uniforms;
      ink.defines = { ...m.defines, INK: 1 };
      m.userData = { inkNormal: ink };
    }
    return m;
  };
  const solid = make(false);
  const veil = make(true);
  for (const kind of [false, true]) {
    const cols = 7;
    const pos: number[] = [];
    const run: number[] = [];
    const end: number[] = [];
    const idx: number[] = [];
    for (const f of list) {
      if (!!f.veil !== kind || f.path.length < 2) continue;
      const o = pos.length / 3;
    const len = f.path.reduce((t, p, i) => (i ? t + p.distanceTo(f.path[i - 1]) : 0), 0);
    let d = 0;
    f.path.forEach((p, i) => {
      const a = f.path[Math.max(0, i - 1)];
      const b = f.path[Math.min(f.path.length - 1, i + 1)];
      if (i) d += p.distanceTo(a);
      const h = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
      if (h.lengthSq() < 1e-6) h.set(f.path[f.path.length - 1].x - f.path[0].x, 0, f.path[f.path.length - 1].z - f.path[0].z);
      h.normalize();
      const w = f.width * (1 + (f.grow ?? 0.25) * (d / len));
      for (let c = 0; c <= cols; c++) {
        const u = c / cols - 0.5;
        const arch = (0.25 - u * u) * 1.6; // panza hacia afuera
        pos.push(p.x - h.z * u * w + h.x * arch, p.y + arch * 0.4 - 0.25, p.z + h.x * u * w + h.z * arch);
        run.push((u + 0.5) * w, (f.from ?? 0) + d);
        end.push(w, f.total ?? len);
        if (i && c < cols) {
          const q = o + i * (cols + 1) + c;
          idx.push(q - cols - 1, q, q + 1, q - cols - 1, q + 1, q - cols);
        }
      }
    });
    }
    if (!idx.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('aRun', new THREE.Float32BufferAttribute(run, 2));
    g.setAttribute('aEnd', new THREE.Float32BufferAttribute(end, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    group.add(Object.assign(new THREE.Mesh(g, kind ? veil : solid), { name: 'fall', renderOrder: kind ? 2 : 0 }));
  }
  return { group, dispose: () => { (solid.userData.inkNormal as THREE.Material).dispose(); solid.dispose(); veil.dispose(); } };
}
