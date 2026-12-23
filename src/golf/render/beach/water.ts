// Agua de la playa: mar turquesa que se aclara en la orilla, olas con encaje de espuma, y la corriente.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import type { Hole } from '../../sim/hole';
import { VARYING_W } from './ground';
import type { Fields } from './ground';
import { air } from './kit';
import type { Kit, Placed } from './kit';

export function sea(hole: Hole, tex: Fields, kit: Kit): THREE.Mesh {
  const low = quality.level === 'low';
  const mat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true });
  mat.customProgramCacheKey = () => 'golf-sea';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uA: { value: tex.a }, uBox: { value: tex.box }, uFoam: { value: kit.foam }, uTime: air.time });
    VARYING_W(sh);
    sh.fragmentShader =
      `varying vec3 vW; uniform sampler2D uA, uFoam; uniform vec4 uBox; uniform float uTime;\n` +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  vec2 P = vec2(vW.x, -vW.z);
  vec2 uv = (vW.xz - uBox.xy + 0.5) / uBox.zw, cu = clamp(uv, 0.002, 0.998);
  float d = texture2D(uA, cu).r + length((uv - cu) * uBox.zw); // m hasta la orilla
  float far = length(vW - cameraPosition);
  float swell = texture2D(uFoam, P * 0.016 + vec2(uTime * 0.0045, uTime * 0.003)).b;
  float chop = texture2D(uFoam, P.yx * 0.043 - vec2(uTime * 0.007, 0.0)).b;
  float n = swell * 0.65 + chop * 0.35;
  // De la arena al azul hondo
  vec3 c = mix(vec3(0.42, 0.89, 0.80), vec3(0.09, 0.74, 0.74), smoothstep(0.0, 12.0, d + (n - 0.5) * 5.0));
  c = mix(c, vec3(0.015, 0.50, 0.68), smoothstep(9.0, 38.0, d + (n - 0.5) * 20.0));
  c = mix(c, vec3(0.008, 0.29, 0.56), smoothstep(34.0, 210.0, d + (n - 0.5) * 60.0));
  c *= 0.90 + 0.22 * n;
  float near = 1.0 - smoothstep(60.0, 260.0, far);
  ${low ? '' : `float net = texture2D(uFoam, P * 0.071 + vec2(uTime * 0.010, swell * 0.4)).g * texture2D(uFoam, P.yx * 0.059 - uTime * 0.008).g;
  c += vec3(0.30, 0.42, 0.36) * net * smoothstep(42.0, 4.0, d) * near;`}
  // Destellos del sol sobre las crestas
  float glint = texture2D(uFoam, P * vec2(0.055, 0.11) + uTime * 0.012).b * texture2D(uFoam, P.yx * vec2(0.13, 0.07) - uTime * 0.010).b;
  c += vec3(0.75, 0.80, 0.70) * smoothstep(0.375, 0.43, glint) * (0.25 + 0.75 * near) * smoothstep(1.0, 9.0, d) * 0.55;
  // Olas: el frente es filoso y atrás queda el encaje
  float lace = texture2D(uFoam, P * 0.115 + vec2(uTime * 0.010, 0.0)).r;
  float w = fract(d / 12.5 + uTime * 0.075 + (swell - 0.5) * 1.6);
  float trail = smoothstep(0.42, 0.0, w) * smoothstep(0.0, 0.025, w);
  float foam = smoothstep(1.02 - trail, 1.30 - trail, lace + 0.30 * trail) * smoothstep(23.0, 7.0, d) * smoothstep(0.35, 0.60, chop * 0.5 + swell * 0.5 + 0.12);
  foam = max(foam, (1.0 - smoothstep(0.1, 1.5 + 0.8 * n, d)) * (0.45 + 0.55 * smoothstep(0.2, 0.5, lace)));
  // Cielo reflejado cuando se mira de costado
  vec3 V = normalize(cameraPosition - vW);
  float graze = pow(1.0 - clamp(V.y, 0.0, 1.0), 4.0);
  c = mix(c, vec3(0.42, 0.78, 0.93), graze * 0.42 * smoothstep(8.0, 60.0, d));
  diffuseColor.rgb = mix(c, vec3(0.96, 1.0, 0.99), clamp(foam, 0.0, 1.0) * 0.93);
  diffuseColor.a = max(mix(0.30, 0.97, smoothstep(0.0, 17.0, d)), foam) * smoothstep(-1.0, -0.3, d); // tierra adentro no hay mar, aunque un pozo de arena quede más bajo`,
      );
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(4400, 4400).rotateX(-Math.PI / 2), mat);
  m.position.set(hole.tee.x, 0, hole.tee.z);
  m.userData.inkSolid = true;
  m.name = 'mar';
  return m;
}

// Cinta de agua que corre: `v` avanza en metros por el largo, `u` va de un borde al otro en metros.
export function flowMaterial(kit: Kit, speed: number, fall = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ color: 0xffffff, transparent: true, side: THREE.DoubleSide });
  mat.customProgramCacheKey = () => `golf-flow-${speed}-${fall}`;
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: air.time, uFoam: { value: kit.foam } });
    sh.vertexShader = 'attribute float half_, sea; varying vec3 vF; varying float vSea;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvF = vec3(uv, half_); vSea = sea;');
    sh.fragmentShader =
      `varying vec3 vF; varying float vSea; uniform float uTime; uniform sampler2D uFoam;\n` +
      sh.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  float s = vF.y - uTime * ${speed.toFixed(2)};
  float a = texture2D(uFoam, vec2(vF.x * ${fall ? '0.16, s * 0.022' : '0.075, s * 0.030'})).b, b = texture2D(uFoam, vec2(vF.x * ${fall ? '0.31, s * 0.045' : '0.13, s * 0.047'}) + 0.4).b;
  float lace = texture2D(uFoam, vec2(vF.x * 0.13, s * ${fall ? '0.05' : '0.10'})).r;
  float side = vF.z - abs(vF.x); // m hasta el borde
  float foam = smoothstep(${fall ? '0.40, 0.56' : '0.60, 0.70'}, a * 0.5 + b * 0.5 + ${fall ? '0.0' : '0.12 * lace'});
  foam = max(foam, (1.0 - smoothstep(0.0, ${fall ? '0.8' : '1.5'} + a, side)) * smoothstep(0.10, 0.45, lace + 0.25));
  vec3 c = mix(vec3(0.10, 0.66, 0.70), vec3(0.38, 0.90, 0.84), a) * (0.9 + 0.3 * b);
  diffuseColor.rgb = mix(c, vec3(0.97, 1.0, 1.0), clamp(foam, 0.0, 1.0) * 0.92);
  diffuseColor.a = max(${fall ? '0.86' : 'mix(0.42, 0.86, smoothstep(0.0, 3.0, side))'}, foam) * smoothstep(0.0, 0.25, side) * (1.0 - smoothstep(-1.0, 12.0, vSea + (a + lace - 0.8) * 7.0)); // en el mar se deshace`,
      );
  };
  return mat;
}

export function ribbon(p: readonly { x: number; y: number; z: number; r: number }[]): THREE.BufferGeometry {
  const [pos, uv, half, index]: number[][] = [[], [], [], []];
  let s = 0;
  p.forEach((a, i) => {
    const [b, c] = [p[Math.max(0, i - 1)], p[Math.min(p.length - 1, i + 1)]];
    const l = Math.hypot(c.x - b.x, c.z - b.z) || 1;
    const [sx, sz] = [-(c.z - b.z) / l, (c.x - b.x) / l];
    if (i) s += Math.hypot(a.x - p[i - 1].x, a.y - p[i - 1].y, a.z - p[i - 1].z);
    for (const k of [-1, 1]) {
      pos.push(a.x + sx * k * a.r, a.y, a.z + sz * k * a.r);
      uv.push(k * a.r, s);
      half.push(a.r);
    }
    if (i) index.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('half_', new THREE.Float32BufferAttribute(half, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

export function stream(hole: Hole, kit: Kit): THREE.Mesh | null {
  if (hole.streamPath.length < 2) return null;
  const g = ribbon(hole.streamPath.map((p) => ({ ...p, r: p.r + 1.4 })));
  g.setAttribute('sea', new THREE.Float32BufferAttribute(hole.streamPath.flatMap((p) => Array<number>(2).fill(hole.field('land', p.x, p.z))), 1)); // m mar adentro
  const m = new THREE.Mesh(g, flowMaterial(kit, 4.5));
  m.userData.inkSolid = true;
  m.renderOrder = 2; // después del mar: si no, lo tapaba donde ya es transparente
  m.name = 'corriente';
  return m;
}

// Por dónde corta el agua a una pieza: los triángulos que cruzan esa altura, juntos por cercanía y envueltos por fuera.
type Dot = [x: number, z: number];
function waterline(g: THREE.BufferGeometry, y: number): Dot[][] {
  const [p, idx] = [g.attributes.position, g.index!];
  const groups: Dot[][] = [];
  if (!g.boundingSphere) g.computeBoundingSphere();
  const reach = 0.05 * g.boundingSphere!.radius;
  for (let t = 0; t < idx.count; t += 3) {
    const cut: Dot[] = [];
    for (let k = 0; k < 3; k++) {
      const [a, b] = [idx.getX(t + k), idx.getX(t + ((k + 1) % 3))];
      const [ya, yb] = [p.getY(a) - y, p.getY(b) - y];
      if (ya * yb >= 0) continue;
      const u = ya / (ya - yb);
      cut.push([p.getX(a) + (p.getX(b) - p.getX(a)) * u, p.getZ(a) + (p.getZ(b) - p.getZ(a)) * u]);
    }
    if (!cut.length) continue;
    const near = groups.filter((q) => q.some((c) => cut.some((d) => Math.abs(c[0] - d[0]) + Math.abs(c[1] - d[1]) < reach)));
    for (const q of near.slice(1)) groups.splice(groups.indexOf(q), 1); // une los que toca
    if (near.length) near[0].push(...near.slice(1).flat(), ...cut);
    else groups.push(cut);
  }
  const turn = (o: Dot, a: Dot, b: Dot): number => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: Dot[]): Dot[] => {
    const h: Dot[] = [];
    for (const c of list) {
      while (h.length > 1 && turn(h[h.length - 2], h[h.length - 1], c) <= 0) h.pop();
      h.push(c);
    }
    return h.slice(0, -1);
  };
  return groups.filter((q) => q.length > 5).map((q) => {
    const s = [...q].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    return [...half(s), ...half([...s].reverse())];
  });
}

const known = new WeakMap<THREE.BufferGeometry, Map<string, Dot[][]>>();
// Espuma alrededor de lo que sale del mar. `own`: la forma, cuando no es del juego de piezas.
export function foamRings(kit: Kit, list: readonly Placed[], own?: THREE.BufferGeometry): THREE.Mesh {
  const [pos, uv, index]: number[][] = [[], [], []];
  for (const it of list) {
    const g = own ?? kit.pieces.get(it.piece);
    if (!g) continue;
    const y = -it.y / it.size;
    const cuts = known.get(g) ?? new Map<string, Dot[][]>();
    known.set(g, cuts);
    const key = y.toFixed(1);
    if (!cuts.has(key)) cuts.set(key, waterline(g, y));
    const [c, s] = [Math.cos(it.turn), Math.sin(it.turn)];
    for (const loop of cuts.get(key)!) {
      const pts = loop.map(([x, z]): Dot => [it.x + (x * c + z * s) * it.size, it.z + (z * c - x * s) * it.size]);
      const [mx, mz] = [0, 1].map((k) => pts.reduce((q, v) => q + v[k], 0) / pts.length);
      const span = Math.max(...pts.map((v) => Math.hypot(v[0] - mx, v[1] - mz)));
      const wide = Math.min(8, 0.8 + span * 0.42);
      const n = Math.max(12, Math.min(48, Math.round(span * 3)));
      const first = pos.length / 3;
      for (let i = 0; i <= n; i++) {
        const a = (i / n) * Math.PI * 2;
        const [dx, dz] = [Math.cos(a), Math.sin(a)];
        let r = 0; // hasta el contorno en esta dirección
        pts.forEach((p, k) => {
          const q = pts[(k + 1) % pts.length];
          const [ex, ez, wx, wz] = [q[0] - p[0], q[1] - p[1], p[0] - mx, p[1] - mz];
          const det = dx * ez - dz * ex;
          if (Math.abs(det) < 1e-6) return;
          const [far, u] = [(wx * ez - wz * ex) / det, (wx * dz - wz * dx) / det];
          if (far > 0 && u >= -1e-3 && u <= 1.001) r = Math.max(r, far);
        });
        for (const k of [0, 1]) {
          const at = r + (k ? wide : -0.18 * wide);
          pos.push(mx + dx * at, 0.05, mz + dz * at);
          uv.push(i / n, k);
        }
        if (i) {
          const b = first + i * 2;
          index.push(b - 2, b, b - 1, b - 1, b, b + 1);
        }
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: air.time, uFoam: { value: kit.foam } },
    vertexShader: 'varying float vOut; varying vec3 vW; void main() { vOut = uv.y; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: `uniform float uTime; uniform sampler2D uFoam; varying float vOut; varying vec3 vW;
void main() {
  float n = texture2D(uFoam, vW.xz * 0.045 + uTime * 0.006).b;
  float lace = texture2D(uFoam, vW.xz * 0.11 - uTime * 0.008).r;
  float t = vOut + (n - 0.5) * 0.45;
  float edge = 0.42 + 0.10 * sin(uTime * 0.8 + vW.x * 0.12 + vW.z * 0.1); // la ola llega y se va
  float solid = 1.0 - smoothstep(edge - 0.10, edge, t);
  float net = smoothstep(0.30, 0.62, lace + 0.35 * (1.0 - t)) * (1.0 - smoothstep(0.55, 0.95, t));
  float a = max(solid * 0.95, net * 0.85);
  if (a < 0.02) discard;
  gl_FragColor = vec4(mix(vec3(0.62, 0.93, 0.92), vec3(0.97, 1.0, 1.0), max(solid, net)), a);
  #include <colorspace_fragment>
}`,
  }));
  m.name = 'espuma';
  m.renderOrder = 1; // encima del mar
  return m;
}
