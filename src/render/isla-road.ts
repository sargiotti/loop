import * as THREE from 'three';
import mundo from '../tracks/isla-muestra-mundo.json';
import { flowThread } from '../sim/track';
import type { Track } from '../sim/track';
import { isla, islaTexture, litMaterial, packBake, probeAt } from './isla-light';

// Piso de la muestra de la isla (I-00): losas gastadas con cordón de piedra, y el río que baja por su cauce en U.

const LIP = mundo.lip;
const OUT = 1.9; // m que sigue el piso más allá del borde, hasta la roca

// Cinta sobre la Pista entre s0 y s1. `cols`: por columna, lateral como fracción de la media calzada, m de más y m de alto.
export function ribbon(track: Track, s0: number, s1: number, cols: [number, number, number][], step = 1): THREE.BufferGeometry {
  const rows = Math.max(2, Math.ceil((s1 - s0) / step) + 1);
  const n = track.samples.length;
  const pos: number[] = [];
  const road: number[] = []; // s, lateral, m de más allá del borde
  const bake: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r < rows; r++) {
    const s = s0 + ((s1 - s0) * r) / (rows - 1);
    const u = ((s / track.length) * n + n) % n;
    let i = Math.floor(u) % n;
    let j = (i + 1) % n;
    let t = u - Math.floor(u);
    if (track.samples[j].cliff) (j = i), (t = 0); // no se estira por el escalón de la cascada
    if (track.samples[i].cliff && s <= LIP) (i = j = (i - 1 + n) % n), (t = 0);
    const a = track.samples[i];
    const b = track.samples[j];
    const mix = (p: number, q: number): number => p + (q - p) * t;
    const w = mix(a.w, b.w);
    const light = packBake(probeAt(track, s));
    const over = i === j && r === rows - 1 ? s - a.s : 0;
    for (const [f, m, h] of cols) {
      const lat = (f * w) / 2 + m;
      const lc = Math.max(-w / 2 - 1.7, Math.min(w / 2 + 1.7, lat));
      const y = mix(a.y, b.y) - lc * Math.tan(mix(a.bank, b.bank)) + mix(a.bowl ?? 0, b.bowl ?? 0) * (lc / (w / 2)) ** 2 + h;
      pos.push(mix(a.x, b.x) + mix(a.tz, b.tz) * lat + a.tx * over, y, mix(a.z, b.z) - mix(a.tx, b.tx) * lat + a.tz * over);
      road.push(s, lat, Math.abs(lat) - w / 2);
      bake.push(...light);
    }
    if (r) for (let c = 0; c + 1 < cols.length; c++) {
      const p = (r - 1) * cols.length + c;
      idx.push(p, p + cols.length, p + 1, p + 1, p + cols.length, p + cols.length + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('road', new THREE.Float32BufferAttribute(road, 3));
  g.setAttribute('bake', new THREE.Float32BufferAttribute(bake, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  if (g.attributes.normal.getY(Math.floor(cols.length / 2)) < 0) {
    g.setIndex(idx.map((_, k) => idx[k - (k % 3) + [0, 2, 1][k % 3]]));
    g.computeVertexNormals();
  }
  return g;
}

const ROAD_VERT = 'attribute vec3 road;\nvarying vec3 vRoad;\n';
const ROAD_PARS = 'varying vec3 vRoad;\nuniform sampler2D tLosa, tRoca;\n';

export async function createIslaRoad(track: Track): Promise<THREE.Group> {
  const [losa, roca] = await Promise.all([islaTexture('losa.webp'), islaTexture('roca.webp')]);
  const group = new THREE.Group();
  group.userData.procedural = true;
  const uniforms = { tLosa: { value: losa }, tRoca: { value: roca } };
  const add = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    m.receiveShadow = true;
    group.add(m);
    return m;
  };

  const flat: [number, number, number][] = [[-1, -OUT, -0.12], [-1, -0.4, 0], [-0.5, 0, 0], [0, 0, 0], [0.5, 0, 0], [1, 0.4, 0], [1, OUT, -0.12]];
  const stone = litMaterial('losa', {}, {
    vert: ROAD_VERT, vertMain: 'vRoad = road;', pars: ROAD_PARS, uniforms,
    color: /* glsl */ `
      vec2 g = vec2(vRoad.y, vRoad.x) / 6.0;
      vec3 c = texture2D(tLosa, g).rgb * vec3(1.10, 1.03, 0.94) + vec3(0.012, 0.010, 0.012);
      c *= 0.86 + 0.3 * iNoise(vRoad.xy * 0.13);
      // Huellas: el centro, más pulido; los bordes, con arena y sombra de los cordones.
      c = mix(c, c * vec3(1.16, 1.12, 1.04), smoothstep(4.5, 1.0, abs(abs(vRoad.y) - 2.8)) * 0.6);
      c *= 1.0 - 0.28 * smoothstep(-1.6, 0.0, vRoad.z);
      // Cenefa turquesa gastada a los lados, para leer el ancho de lejos.
      float line = smoothstep(0.16, 0.12, abs(vRoad.z + 1.25)) * step(0.34, iNoise(vRoad.xy * vec2(0.55, 1.6)));
      c = mix(c, vec3(0.10, 0.52, 0.52), line * 0.8);
      // Largada: damero tallado.
      float s = vRoad.x;
      if (abs(s) < 1.5) c = mix(c, mod(floor(s / 0.75) + floor(vRoad.y / 0.75), 2.0) > 0.5 ? vec3(0.9, 0.84, 0.72) : vec3(0.16, 0.13, 0.17), 0.88);
      diffuseColor.rgb = c;`,
  });
  add('road', ribbon(track, LIP + 6, track.length + 56, flat), stone);

  // Cordón de piedra de los dos lados, en bloques pintados que se fueron despintando.
  const curbMat = litMaterial('cordon', {}, {
    vert: ROAD_VERT, vertMain: 'vRoad = road;', pars: ROAD_PARS, uniforms,
    color: /* glsl */ `
      float k = vRoad.x / 2.2, id = floor(k), e = min(fract(k), 1.0 - fract(k)) * 2.2;
      vec3 c = texture2D(tRoca, vec2(vRoad.x, vRoad.z + vWP.y * 0.7) / 5.0).rgb * 0.95;
      float worn = iNoise(vec2(vRoad.x * 1.3, vRoad.z * 5.0 + id));
      vec3 paint = mod(id, 2.0) > 0.5 ? vec3(0.80, 0.24, 0.17) : vec3(0.93, 0.86, 0.72);
      c = mix(c, paint * (0.8 + 0.3 * worn), smoothstep(0.30, 0.36, worn) * 0.85);
      diffuseColor.rgb = c * mix(0.32, 1.0, smoothstep(0.03, 0.08, e));`,
  });
  for (const side of [-1, 1]) {
    const cols: [number, number, number][] = [[side, side * 0.0, -0.05], [side, side * 0.1, 0.09], [side, side * 0.8, 0.1], [side, side * 1.0, -0.1]];
    add('curb', ribbon(track, LIP + 9, track.length + 40, side > 0 ? cols : [...cols].reverse()), curbMat).castShadow = false;
  }

  // Río: agua en el medio del cauce y piedra mojada en las orillas, con el hilo rápido marcado por la espuma.
  const flow = track.flows[0];
  const cols: [number, number, number][] = [];
  for (let i = -9; i <= 9; i++) cols.push([i / 9, i === -9 ? -OUT : i === 9 ? OUT : 0, 0]);
  const river = ribbon(track, flow.s0 - 14, LIP, cols);
  const road = river.attributes.road;
  const thread = new Float32Array(road.count);
  for (let i = 0; i < road.count; i++) thread[i] = flowThread(flow, road.getX(i));
  river.setAttribute('thread', new THREE.BufferAttribute(thread, 1));
  add('river', river, litMaterial('rio', {}, {
    vert: `${ROAD_VERT}attribute float thread;\nvarying float vThread;\n`, vertMain: 'vRoad = road; vThread = thread;',
    pars: `${ROAD_PARS}varying float vThread;\nuniform vec2 uFlow;\nvec3 riverGlow = vec3(0.0);\n`,
    uniforms: { ...uniforms, uFlow: { value: new THREE.Vector2(flow.s0, LIP) } },
    color: /* glsl */ `
      float s = vRoad.x, lat = vRoad.y, off = abs(lat - vThread);
      float fast = exp(-off * off / 9.0);
      float half_ = lat - vRoad.z * sign(lat);
      // Agua hasta donde el cauce empieza a trepar; el borde respira.
      float edge = abs(lat) - (7.0 + 0.5 * sin(s * 0.21 + uTime * 0.9) + 1.3 * (iNoise(vec2(s * 0.3 - uTime * 1.6, lat * 0.2)) - 0.5));
      edge = max(edge, (uFlow.x - 10.0 - s) + 2.0 * iNoise(vec2(lat * 0.7, uTime * 0.5)));
      float v1 = s * 0.20 - uTime * 2.6, v2 = s * 0.32 - uTime * (3.4 + 1.5 * step(off, 3.2));
      float bend = 0.8 * sin(s * 0.13 + uTime * 0.4);
      float n = 0.45 * iNoise(vec2(lat * 0.9 + bend, v1 * 1.3)) + 0.33 * iNoise(vec2(lat * 2.1 + 7.0 + bend, v2 * 2.1)) + 0.22 * iNoise(vec2(lat * 4.6 - bend, s * 1.1 - uTime * 8.0));
      vec3 deep = vec3(0.004, 0.17, 0.27), mid = vec3(0.012, 0.33, 0.40), top = vec3(0.07, 0.52, 0.53);
      vec3 w = mix(deep, mid, smoothstep(0.30, 0.36, n + 0.18 * fast));
      w = mix(w, top, smoothstep(0.56, 0.60, n + 0.16 * fast));
      float st = 0.6 * iNoise(vec2(lat * 2.3 + bend, s * 0.13 - uTime * 2.0)) + 0.4 * iNoise(vec2(lat * 5.5, s * 0.5 - uTime * 6.5));
      float streak = smoothstep(0.62, 0.65, st + 0.13 * fast - 0.04);
      w = mix(w, vec3(0.50, 0.74, 0.72), streak * (0.3 + 0.45 * fast));
      float lip = smoothstep(uFlow.y - 9.0, uFlow.y, s + 5.0 * iNoise(vec2(lat * 0.9, uTime * 1.4)));
      w = mix(w, vec3(0.62, 0.80, 0.78), lip * (0.35 + 0.5 * smoothstep(0.4, 0.6, n)));
      // Orilla: losa mojada con una lámina de agua que sube y baja.
      vec3 r = texture2D(tRoca, vec2(lat, s) / 8.0).rgb * vec3(0.62, 0.70, 0.66);
      r = mix(r, r * vec3(0.55, 0.95, 0.95) + vec3(0.0, 0.05, 0.05), smoothstep(2.6, 0.2, edge));
      float ea = fwidth(edge) + 0.02;
      vec3 c = mix(w, r, smoothstep(-ea, ea, edge));
      c = mix(c, vec3(0.60, 0.76, 0.73), smoothstep(0.32 + ea, 0.32 - ea, abs(edge + 0.1)));
      c = mix(c, vec3(0.30, 0.62, 0.62), smoothstep(0.10 + ea, 0.10, abs(edge + 1.5 - 0.7 * sin(uTime * 1.3 + s * 0.12))) * 0.6);
      diffuseColor.rgb = c;
      riverGlow = w * 0.10 * step(edge, 0.0);`,
    glow: 'outgoingLight += riverGlow;',
  }));

  // Turbo: flechas de luz sobre la losa.
  for (const pad of track.pads) {
    const g = new THREE.PlaneGeometry(pad.w, pad.len, 1, 8).rotateX(-Math.PI / 2);
    const m = new THREE.Mesh(g, new THREE.ShaderMaterial({
      uniforms: { uTime: isla.time },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
        float v = fract(vUv.y * 3.0 - abs(vUv.x - 0.5) * 0.9 - uTime * 1.8); float a = smoothstep(0.42, 0.46, v) * smoothstep(0.92, 0.88, v);
        float e = min(vUv.x, 1.0 - vUv.x) * 2.0; vec3 c = mix(vec3(0.03, 0.17, 0.2), vec3(0.45, 2.3, 2.2), a * step(0.08, e)); gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
    }));
    const sm = track.samples[Math.round((nearIndex(track, pad.x, pad.z)))];
    m.position.set(pad.x, sm.y + 0.05, pad.z);
    m.rotation.set(Math.atan(sm.slope), Math.atan2(-pad.tx, -pad.tz), 0, 'YXZ');
    m.name = 'pad';
    group.add(m);
  }
  return group;
}

function nearIndex(track: Track, x: number, z: number): number {
  let best = 0;
  let bd = Infinity;
  track.samples.forEach((m, i) => {
    const d = (m.x - x) ** 2 + (m.z - z) ** 2;
    if (d < bd) (bd = d), (best = i);
  });
  return best;
}
