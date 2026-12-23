import * as THREE from 'three';
import { getLand, gridGeometry, LAND_NOISE, WATER_Y } from './bahia-land';
import type { Land } from './bahia-land';
import { quality } from './quality';
import type { Track } from '../sim/track';

// Agua de Bahía Coral (M-00): una malla sobre la misma grilla de la isla, con la profundidad en cada vértice. De ahí salen el
// color (de casi transparente a azul), la espuma de la orilla y las redes de luz. No refleja ni refracta la escena.

const FAR = 2600;
const BLOCK = 5;

const VERT = /* glsl */ `
attribute float depth;
varying float vDepth;
varying vec3 vW;
varying float vDist;
void main() {
  vDepth = depth;
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vec4 m = viewMatrix * w;
  vDist = -m.z;
  gl_Position = projectionMatrix * m;
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uFog;
uniform vec3 uSun;
varying float vDepth;
varying vec3 vW;
varying float vDist;
${LAND_NOISE}
// Red de luz: distancia al borde entre celdas que se mueven.
float net(vec2 p, float t) {
  vec2 i = floor(p), f = fract(p);
  float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    float h = lHash(i + c) * 6.283;
    vec2 o = c + 0.5 + 0.36 * vec2(sin(h + t), cos(h * 1.7 + t * 0.8)) - f;
    float d = dot(o, o);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return sqrt(b) - sqrt(a);
}
void main() {
  float d = max(vDepth, 0.0);
  vec2 p = vW.xz;
  float px = max(length(fwidth(p)), 1e-3);
  vec3 shallow = vec3(0.42, 0.93, 0.80), mid = vec3(0.03, 0.70, 0.72), deep = vec3(0.0, 0.36, 0.60);
  // Bordes de color ondulados, en escalones suaves de cómic.
  float wob = (lNoise(p * 0.07 + uTime * 0.02) - 0.5) * 1.6;
  vec3 c = mix(shallow, mid, smoothstep(0.35, 1.9, d + wob * 0.4));
  c = mix(c, deep, smoothstep(3.0, 5.6, d + wob));
  float alpha = mix(0.42, 0.9, smoothstep(0.1, 2.2, d));
  alpha = mix(alpha, 1.0, smoothstep(2.4, 3.6, d));
  // Redes de luz: blancas y finas en lo bajo, más anchas y tenues en lo hondo; se apagan antes de titilar.
  float n1 = net(p * 0.34 + 0.25 * vec2(sin(uTime * 0.3), uTime * 0.18), uTime * 1.1);
  float near = 1.0 - smoothstep(0.35, 1.3, px);
  float aa = clamp(px * 0.5, 0.02, 0.3);
  float lines = (1.0 - smoothstep(0.045, 0.045 + aa + 0.03, n1)) * near;
  c = mix(c, mix(vec3(0.95, 1.0, 0.95), vec3(0.3, 0.86, 0.88), smoothstep(0.5, 3.0, d)), lines * mix(0.75, 0.42, smoothstep(0.5, 3.0, d)));
  float n2 = net(p * 0.075 - uTime * 0.03, uTime * 0.5);
  c = mix(c, c * vec3(0.72, 0.9, 0.97), (1.0 - smoothstep(0.1, 0.32, n2)) * 0.35);
  // Cielo en lo rasante, y destellos del sol.
  vec3 eye = normalize(cameraPosition - vW);
  float graze = pow(1.0 - max(eye.y, 0.0), 5.0);
  c = mix(c, vec3(0.42, 0.78, 0.93), graze * 0.5);
  vec2 g = p * 0.9;
  vec3 nrm = normalize(vec3(lNoise(g + uTime * 0.9) - 0.5, 2.6, lNoise(g + 17.0 - uTime * 0.8) - 0.5));
  float spec = pow(max(dot(reflect(-uSun, nrm), eye), 0.0), 220.0);
  c += vec3(1.0, 0.96, 0.8) * smoothstep(0.25, 0.6, spec) * 1.4 * (1.0 - smoothstep(0.8, 3.0, px));
  // Orilla: espuma pegada a la costa y una segunda línea que llega y se va.
  float wave = 0.5 + 0.5 * sin(uTime * 0.8 + lNoise(p * 0.05) * 7.0);
  float rag = 0.16 * (lNoise(p * 0.9 + uTime * 0.12) - 0.5) + 0.1 * (lNoise(p * 2.6) - 0.5);
  float fd = d + rag;
  float ea = clamp(fwidth(fd), 0.01, 0.3);
  float foam = 1.0 - smoothstep(0.13 + 0.1 * wave - ea, 0.13 + 0.1 * wave + ea, fd);
  float at = 0.34 + 0.45 * (1.0 - wave);
  foam = max(foam, (1.0 - smoothstep(0.035, 0.035 + ea, abs(fd - at))) * (0.45 + 0.4 * wave));
  c = mix(c, vec3(1.0), foam);
  alpha = max(alpha, foam * 0.95);
  // Lejos, el mar toma el color del horizonte.
  c = mix(c, uFog, smoothstep(220.0, 1700.0, vDist) * 0.75);
  gl_FragColor = vec4(c, alpha);
  #include <colorspace_fragment>
}`;

export interface Water { mesh: THREE.Group; update(time: number): void }

// Alturas para el agua: los pozos chicos que quedan bajo una curva peraltada cuentan como secos.
export function basins(land: Land): Land {
  const w = land.nx + 1;
  const h = land.h.slice();
  const seen = new Uint8Array(h.length);
  for (let k = 0; k < h.length; k++) {
    if (seen[k] || h[k] >= WATER_Y) continue;
    const part = [k];
    let deep = 0;
    seen[k] = 1;
    for (let i = 0; i < part.length; i++) {
      const c = part[i];
      if (h[c] < WATER_Y - 1.1) deep++;
      for (const d of [c % w ? c - 1 : c, c % w < w - 1 ? c + 1 : c, c - w, c + w]) {
        if (d < 0 || d >= h.length || seen[d] || h[d] >= WATER_Y) continue;
        seen[d] = 1;
        part.push(d);
      }
    }
    if (deep < 6) for (const c of part) h[c] = WATER_Y + 1;
  }
  // Tampoco cuentan las lenguas playas que no tienen agua honda a mano: serían pura espuma.
  const near = 2;
  const src = h.slice();
  for (let j = 0; j <= land.nz; j++) for (let i = 0; i <= land.nx; i++) {
    const k = j * w + i;
    if (src[k] >= WATER_Y || src[k] < WATER_Y - 1) continue;
    let ok = false;
    for (let v = Math.max(0, j - near); v <= Math.min(land.nz, j + near) && !ok; v++) for (let u = Math.max(0, i - near); u <= Math.min(land.nx, i + near); u++) if (src[v * w + u] < WATER_Y - 1.2) { ok = true; break; }
    if (!ok) h[k] = WATER_Y + 1;
  }
  return { ...land, h };
}

export function createWater(track: Track, sun: THREE.Vector3, fog: THREE.Color): Water {
  const land = basins(getLand(track));
  // El mar hondo se ve parejo: ahí va un cuadro cada BLOCK celdas (plano, así que no deja rendijas).
  const w = land.nx + 1;
  const block = new Uint8Array(Math.ceil(land.nx / BLOCK) * Math.ceil(land.nz / BLOCK));
  const bw = Math.ceil(land.nx / BLOCK);
  const big: number[] = [];
  for (let j = 0; j + BLOCK <= land.nz; j += BLOCK) for (let i = 0; i + BLOCK <= land.nx; i += BLOCK) {
    let top = -Infinity;
    for (let v = 0; v <= BLOCK; v++) for (let u = 0; u <= BLOCK; u++) top = Math.max(top, land.h[(j + v) * w + i + u]);
    if (top > WATER_Y - 3.4) continue;
    block[(j / BLOCK) * bw + i / BLOCK] = 1;
    const a = j * w + i;
    const c = a + BLOCK * w;
    big.push(a, c, c + BLOCK, a, c + BLOCK, a + BLOCK);
  }
  const geo = gridGeometry(land, () => WATER_Y, (a, b, c, d, i, j) => !block[Math.floor(j / BLOCK) * bw + Math.floor(i / BLOCK)] && Math.min(a, b, c, d) < WATER_Y);
  geo.setIndex([...Array.from(geo.index!.array), ...big]);
  geo.setAttribute('depth', new THREE.BufferAttribute(land.h.map((h) => WATER_Y - h), 1));
  geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(land.h.length * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  // Mar abierto: un marco alrededor de la grilla.
  const [x0, z0, x1, z1] = [land.x0, land.z0, land.x0 + land.nx * land.cell, land.z0 + land.nz * land.cell];
  const pos: number[] = [];
  const quad = (ax: number, az: number, bx: number, bz: number): void => {
    pos.push(ax, WATER_Y, az, ax, WATER_Y, bz, bx, WATER_Y, bz, ax, WATER_Y, az, bx, WATER_Y, bz, bx, WATER_Y, az);
  };
  quad(-FAR, -FAR, FAR, z0); quad(-FAR, z1, FAR, FAR); quad(-FAR, z0, x0, z1); quad(x1, z0, FAR, z1);
  const outer = new THREE.BufferGeometry();
  outer.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  outer.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  outer.setAttribute('depth', new THREE.Float32BufferAttribute(new Array(pos.length / 3).fill(60), 1));
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uFog: { value: fog }, uSun: { value: sun.clone().normalize() } },
    defines: quality.level === 'low' ? { LOW: 1 } : {},
  });
  // En el pase de tinta el agua va lisa y sin raya propia: contornea lo que asoma, no el fondo.
  const ink = new THREE.MeshNormalMaterial();
  ink.onBeforeCompile = (sh) => void (sh.fragmentShader = sh.fragmentShader.replace(/}\s*$/, '  gl_FragColor.a = 0.0;\n}'));
  ink.customProgramCacheKey = () => 'water-ink';
  mat.userData.inkNormal = ink;
  mat.addEventListener('dispose', () => ink.dispose());
  const group = new THREE.Group();
  for (const g of [geo, outer]) {
    const m = Object.assign(new THREE.Mesh(g, mat), { name: 'water', renderOrder: -5 });
    m.frustumCulled = false;
    m.userData.inkSolid = true;
    group.add(m);
  }
  return { mesh: group, update: (t) => void (mat.uniforms.uTime.value = t) };
}
