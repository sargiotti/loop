import * as THREE from 'three';
import mundo from '../tracks/isla-mundo.json';
import type { Track } from '../sim/track';
import { createLightField, isla, islaTexture, litMaterial, packBake } from './isla-light';
import { floorInk, smoothFloor } from './kuro-road';
import { createRoadMesh } from './track-mesh';
import type { RoadPalette } from './track-mesh';

// Calles de la isla (I-01): la malla de siempre, que ya resuelve empalmes y cruces, con un piso distinto por lugar y por camino.
// Así cada camino se reconoce de lejos: losas del templo, bambú de la Trenza, basalto del volcán, río, cueva, arena, cubierta y nácar.

const PALETTE: RoadPalette = {
  asphalt: 0xffffff, asphaltAlt: 0xffffff, shoulder: 0xb9a88c, skirt: 0xa8988a, wall: 0xd8c8ae, wallTop: 0xf0e2c4, red: 0xd8432e, bone: 0xf3e6c8,
  yellow: 0xffffff, black: 0xffffff, land: 0xffffff, landAlt: 0xffffff, pad: 0x28d7ff, pillar: 0xa8988a, floor: 0x000000, iron: 0xc79a55, gore: 0xe2cfae, edgeB: 0xf09a2e,
};
const KIND = { tiles: 0, jungle: 1, basalt: 2, river: 3, cave: 4, sand: 5, deck: 6, bamboo: 7, shell: 8, lava: 9 };
// Desde qué s de la principal va cada piso; y el piso de cada camino.
const ZONES: [number, number][] = [
  [-50, KIND.tiles], [mundo.trenza[0] - 26, KIND.jungle], [mundo.trenza[1] + 4, KIND.basalt], [mundo.river[0] + 6, KIND.river],
  [mundo.lip, KIND.cave], [mundo.grieta[1] + 6, KIND.sand], [1452, KIND.deck], [1604, KIND.tiles],
];
const ROUTE_KIND: Record<string, number> = { trenza: KIND.bamboo, tubo: KIND.lava, grieta: KIND.cave, copas: KIND.deck, mar: KIND.shell };

const PARS = /* glsl */ `
varying vec4 vRoad; // s, lateral, clase, posición de borde a borde (-1..1)
uniform sampler2D tLosa, tRoca;
uniform vec2 uZones[${ZONES.length}];
uniform vec4 uEnds; // piso de la principal al empezar y al terminar el camino, y su s de punta a punta
uniform vec4 uFlow; // s0, s1, vaivén y largo del hilo de la corriente
vec3 roadGlow = vec3(0.0);
float line(float d, float w, float f) { return clamp((w - d) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
float rep(float x, float n) { return abs(fract(x / n + 0.5) - 0.5) * n; }
vec3 planks(vec2 p, vec2 f, float w, vec3 a, vec3 b, float seed) {
  float id = floor(p.x / w), k = iHash(vec2(id, seed));
  vec3 c = mix(a, b, floor(k * 4.0) / 3.0);
  float grain = iNoise(vec2(p.x * 7.0, p.y * 0.55 + id * 3.0));
  c *= 0.74 + 0.36 * smoothstep(0.35, 0.65, grain);
  c = mix(c, c * 0.5, smoothstep(0.78, 0.84, iNoise(vec2(p.x * 9.0, p.y * 0.3 + id * 7.0))));
  float gap = line(rep(p.x, w), 0.05, f.x), lit = line(abs(fract(p.x / w) * w - 0.12), 0.035, f.x);
  float nail = line(length(vec2(abs(fract(p.x / w) - 0.5) * w - w * 0.2, abs(abs(p.y) - 4.6))), 0.06, max(f.x, f.y));
  return (c + lit * 0.10) * (1.0 - 0.8 * gap) * (1.0 - 0.6 * nail);
}
vec3 water(float s, float lat, vec2 f) {
  float th = uFlow.z * sin((s - uFlow.x) / uFlow.w * 6.28318), off = abs(lat - th), fast = exp(-off * off / 9.0);
  float edge = abs(lat) - (7.4 + 0.5 * sin(s * 0.21 + uTime * 0.9) + 1.3 * (iNoise(vec2(s * 0.3 - uTime * 1.6, lat * 0.2)) - 0.5));
  edge = max(edge, (uFlow.x + 6.0 - s) + 3.0 * iNoise(vec2(lat * 0.5, uTime * 0.5)));
  float v1 = s * 0.20 - uTime * 2.6, v2 = s * 0.32 - uTime * (3.4 + 1.5 * step(off, 3.2)), bend = 0.8 * sin(s * 0.13 + uTime * 0.4);
  float n = 0.45 * iNoise(vec2(lat * 0.9 + bend, v1 * 1.3)) + 0.33 * iNoise(vec2(lat * 2.1 + 7.0 + bend, v2 * 2.1)) + 0.22 * iNoise(vec2(lat * 4.6 - bend, s * 1.1 - uTime * 8.0));
  vec3 w = mix(vec3(0.004, 0.17, 0.27), vec3(0.012, 0.33, 0.40), smoothstep(0.30, 0.36, n + 0.18 * fast));
  w = mix(w, vec3(0.07, 0.52, 0.53), smoothstep(0.56, 0.60, n + 0.16 * fast));
  float st = 0.6 * iNoise(vec2(lat * 2.3 + bend, s * 0.13 - uTime * 2.0)) + 0.4 * iNoise(vec2(lat * 5.5, s * 0.5 - uTime * 6.5));
  w = mix(w, vec3(0.36, 0.62, 0.62), smoothstep(0.64, 0.67, st + 0.11 * fast - 0.04) * (0.3 + 0.45 * fast));
  float lip = smoothstep(uFlow.y - 9.0, uFlow.y, s + 5.0 * iNoise(vec2(lat * 0.9, uTime * 1.4)));
  w = mix(w, vec3(0.42, 0.64, 0.64), lip * (0.35 + 0.5 * smoothstep(0.4, 0.6, n)));
  vec3 r = texture2D(tLosa, vec2(lat, s) / 6.0).rgb * vec3(0.62, 0.72, 0.66);
  r = mix(r, r * vec3(0.5, 0.95, 0.95) + vec3(0.0, 0.05, 0.05), smoothstep(2.6, 0.2, edge));
  float ea = fwidth(edge) + 0.02;
  vec3 c = mix(w, r, smoothstep(-ea, ea, edge));
  c = mix(c, vec3(0.60, 0.76, 0.73), smoothstep(0.32 + ea, 0.32 - ea, abs(edge + 0.1)));
  roadGlow = w * 0.10 * step(edge, 0.0);
  return c;
}
vec3 floorOf(float kind, vec2 p, vec2 f) {
  vec2 g = vWP.xz;
  float near = 1.0 - smoothstep(0.05, 0.3, max(f.x, f.y)), big = iNoise(g * 0.13);
  vec3 stone = texture2D(tLosa, vec2(p.y, p.x) / 6.0).rgb;
  if (kind < 0.5) { // losas del templo, con la rosa del sol tallada cada 30 m
    vec3 c = stone * vec3(1.10, 1.03, 0.94) + vec3(0.012, 0.010, 0.012);
    c = mix(c, c * vec3(1.16, 1.12, 1.04), smoothstep(4.5, 1.0, abs(abs(p.y) - 2.8)) * 0.6);
    float r = length(vec2(rep(p.x - 15.0, 30.0), p.y)), a = atan(p.y, fract((p.x - 15.0) / 30.0 + 0.5) - 0.5), px = max(f.x, f.y) + 0.02;
    float sun = max(max(line(abs(r - 4.4), 0.14, px), line(abs(r - 2.3), 0.12, px)), line(abs(r - 3.35 - 0.7 * (abs(fract(a * 1.9099) - 0.5) * 2.0 - 0.5)), 0.11, px));
    return mix(c, vec3(0.06, 0.34, 0.34), sun * 0.75 * step(0.3, iNoise(g * 1.3)));
  }
  if (kind < 1.5) { // losas comidas por la selva
    vec3 c = stone * vec3(0.92, 0.95, 0.80);
    float m = smoothstep(0.50, 0.60, iNoise(g * 0.35) * 0.6 + iNoise(g * 1.1) * 0.4 + 0.22 * smoothstep(0.55, 1.0, abs(vRoad.w)));
    return mix(c, vec3(0.06, 0.16, 0.035) * (0.7 + 0.8 * iNoise(g * 5.0)), m * 0.85);
  }
  if (kind < 2.5 || kind > 8.5) { // basalto: placas negras, y brasa en las juntas (en el Tubo, lava de verdad)
    float hot = step(8.5, kind);
    vec2 q = g * 0.42; vec2 i = floor(q), e = fract(q); float a = 9.0, b = 9.0, id = 0.0;
    for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 o = vec2(float(x), float(y)); float h = iHash(i + o); vec2 d = o + 0.5 + 0.42 * vec2(sin(h * 40.0), cos(h * 71.0)) - e; float l = dot(d, d); if (l < a) { b = a; a = l; id = h; } else if (l < b) b = l; }
    float gap = sqrt(b) - sqrt(a), fw = fwidth(gap) + 0.01;
    vec3 c = mix(vec3(0.052, 0.045, 0.058), vec3(0.115, 0.095, 0.105), floor(id * 4.0) / 3.0) * (0.8 + 0.5 * iNoise(g * 2.3));
    c += vec3(0.05, 0.045, 0.05) * smoothstep(0.24, 0.10, gap) * smoothstep(0.05, 0.09, gap);
    c = mix(c, vec3(0.15, 0.125, 0.115), smoothstep(2.2, 0.6, abs(abs(p.y) - 2.6)) * 0.45);
    float crack = smoothstep(0.075 + fw, 0.075 - fw, gap), beat = smoothstep(0.35, 0.75, iNoise(g * 0.16 + vec2(uTime * 0.12, -uTime * 0.08)));
    float fire = crack * mix(smoothstep(0.30, 0.70, beat) * smoothstep(0.05, 0.60, 0.8 * abs(vRoad.w) + 1.1 * (iNoise(g * 0.09 + 5.0) - 0.35)), 0.35 + 0.65 * beat, hot);
    float core = smoothstep(0.045 + fw, 0.012, gap);
    roadGlow = mix(vec3(1.25, 0.15, 0.005), vec3(1.9, 0.74, 0.06), core * (0.35 + 0.65 * beat)) * fire + hot * vec3(0.16, 0.035, 0.0) * smoothstep(0.34, 0.06, gap) * beat;
    return c * (1.0 - 0.75 * crack);
  }
  if (kind < 3.5) return water(p.x, p.y, f);
  if (kind < 4.5) { // piedra de cueva, mojada
    vec3 c = stone * vec3(0.80, 0.90, 1.02);
    float pool = smoothstep(0.56, 0.60, iNoise(g * 0.24) * 0.7 + iNoise(g * 0.8) * 0.3);
    float glint = smoothstep(0.62, 0.66, iNoise(g * 1.6 + uTime * 0.25) * iNoise(g * 1.6 - uTime * 0.2 + 9.0) * 2.0);
    return mix(c, c * vec3(0.40, 0.66, 0.74) + vec3(0.0, 0.03, 0.045) + glint * vec3(0.03, 0.12, 0.13), pool * 0.85);
  }
  if (kind < 5.5) { // arena apisonada con huellas y piedritas
    vec3 c = mix(vec3(0.40, 0.245, 0.11), vec3(0.58, 0.385, 0.19), smoothstep(0.35, 0.62, iNoise(g * 0.22) * 0.7 + iNoise(g * 0.9) * 0.3));
    float ripple = smoothstep(0.55, 0.7, iNoise(vec2(p.x * 1.1 + 1.5 * iNoise(g * 0.4), p.y * 0.3))) * near;
    c *= 1.0 - 0.26 * ripple;
    float rut = smoothstep(1.5, 0.35, abs(abs(p.y) - 2.7 - 0.5 * sin(p.x * 0.05)));
    c *= 1.0 - rut * (0.26 + 0.16 * step(0.5, fract(p.x * 1.5 + abs(p.y) * 0.8)) * near);
    vec2 q = g * 0.9, i = floor(q), e = fract(q) - 0.5; float k = iHash(i), st = line(length(e - 0.3 * (vec2(iHash(i + 1.0), iHash(i + 2.0)) - 0.5)), 0.07 + 0.10 * iHash(i + 7.0), max(f.x, f.y));
    c = mix(c, mix(vec3(0.70, 0.62, 0.50), vec3(0.78, 0.38, 0.30), step(0.95, k)), st * step(0.84, k) * near);
    return mix(c, c * vec3(0.62, 0.66, 0.64), smoothstep(0.72, 1.0, abs(vRoad.w) + 0.2 * (big - 0.5)));
  }
  if (kind < 6.5) return planks(p, f, 0.86, vec3(0.26, 0.135, 0.06), vec3(0.46, 0.27, 0.13), 5.0) * (1.0 - 0.45 * line(abs(abs(p.y) - 3.4), 0.10, f.y)) * (0.85 + 0.3 * big);
  if (kind < 7.5) { // bambú atado
    float w = 0.42, id = floor(p.x / w), u = fract(p.x / w) - 0.5, k = iHash(vec2(id, 3.0));
    vec3 c = mix(vec3(0.20, 0.165, 0.062), vec3(0.34, 0.26, 0.105), k);
    c *= 0.62 + 0.62 * smoothstep(0.5, 0.1, abs(u + 0.12));
    c *= 1.0 - 0.45 * line(rep(p.y + 2.0 * k, 1.7), 0.045, f.y);
    c = mix(c, vec3(0.30, 0.17, 0.07) * (0.7 + 0.6 * step(0.5, fract(p.x * 4.0 + p.y * 3.0))), line(abs(abs(p.y) - 2.2), 0.16, f.y));
    return mix(c, vec3(0.24, 0.19, 0.075), smoothstep(0.1, 0.4, f.x)) * (0.85 + 0.3 * big);
  }
  // Nácar: escamas turquesas con filo que brilla
  vec2 q = vec2(p.x / 1.5, p.y / 1.7); float row = floor(q.x); q.y += 0.5 * mod(row, 2.0); vec2 c0 = vec2(fract(q.x), fract(q.y) - 0.5); float r = length(vec2(c0.x * 0.9, c0.y * 1.05)), k = iHash(vec2(row, floor(q.y)));
  float up = step(r, 0.62), id = up > 0.5 ? k : iHash(vec2(row + 1.0, floor(q.y + 0.5)));
  vec3 c = mix(vec3(0.03, 0.24, 0.30), vec3(0.10, 0.46, 0.47), id); c = mix(c, vec3(0.42, 0.24, 0.44), step(0.86, id) * 0.8);
  float rim = line(abs(r - 0.60), 0.035, max(f.x, f.y)); c *= 0.8 + 0.35 * smoothstep(0.1, 0.6, r);
  float wave = smoothstep(0.75, 1.0, sin(p.x * 0.16 - uTime * 2.2) * 0.5 + 0.5);
  roadGlow = vec3(0.06, 0.55, 0.55) * rim * (0.35 + 1.3 * wave);
  return mix(c, vec3(0.55, 0.85, 0.80), rim * 0.55);
}
`;
const BODY = /* glsl */ `
{
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  bool lane = vRoad.z > 0.5 && vRoad.z < 2.5 && abs(vRoad.w) <= 1.002;
  float steep = 1.0 - abs(normalize(vWN).y);
  if (lane && steep < 0.6) {
    float kind = uZones[0].y;
#if ROUTE < 0
    float s = p.x > ${(mundo.lip + 700).toFixed(1)} + 90.0 ? p.x : p.x, edge = 1e3;
    for (int i = 1; i < ${ZONES.length}; i++) {
      float from = uZones[i].x + (i == 4 ? 0.0 : 3.0 * (iNoise(vec2(p.y * 0.7, float(i) * 9.0)) - 0.5));
      if (s >= from) kind = uZones[i].y;
      edge = min(edge, abs(s - from));
    }
#else
    // En las puntas, el piso del camino se deshace en el de la principal en vez de cortarse a regla.
    float tip = min(p.x - uEnds.z, uEnds.w - p.x) - 0.8 - 5.0 * iNoise(vWP.xz * 0.42) - 1.2 * iNoise(vWP.xz * 1.7), next = p.x < 0.5 * (uEnds.z + uEnds.w) ? uEnds.x : uEnds.y;
    bool wet = next > 2.5 && next < 3.5;
    float edge = wet ? 1e3 : abs(tip);
    kind = tip < 0.0 && !wet ? next : float(ROUTE);
#endif
    vec3 c = floorOf(kind, p, f);
    c *= 1.0 - 0.45 * line(edge, 0.16, f.x);
#if ROUTE >= 0
    if (wet) { // sale del río: mojado, con un filo de espuma
      float damp = smoothstep(0.05, -0.05, tip);
      c = mix(mix(c, c * vec3(0.34, 0.52, 0.56) + vec3(0.0, 0.03, 0.035), damp), vec3(0.60, 0.76, 0.73), smoothstep(0.42, 0.30, abs(tip + 0.25 * sin(uTime * 1.3 + p.y * 0.6))));
      roadGlow *= 1.0 - damp;
    }
#endif
    float rim = abs(p.y) * (1.0 / max(abs(vRoad.w), 0.02) - 1.0); // m hasta el borde
    c *= 1.0 - 0.30 * smoothstep(1.9, 0.4, rim) * step(kind, 2.9) ;
#if ROUTE < 0
    if (abs(s) < 1.5) c = mix(c, mod(floor(s / 0.75) + floor(p.y / 0.75), 2.0) > 0.5 ? vec3(0.9, 0.84, 0.72) : vec3(0.05, 0.04, 0.05), 0.9);
#endif
    diffuseColor.rgb = c;
  } else if (vRoad.z > 2.5 && vRoad.z < 3.5) {
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.90, 0.80, 0.58), 0.75) * (0.62 + 0.42 * smoothstep(0.24, 0.32, iNoise(vWP.xz * 2.3))); // pintura gastada
  } else {
    // Muros, cordones y banquina: la piedra de la roca, en bloques.
    vec3 n = abs(normalize(vWN));
    vec3 q = vWP / 6.0, b = pow(n, vec3(6.0)); b /= b.x + b.y + b.z; // por las tres caras, para que no se estire
    vec3 r = texture2D(tRoca, q.xz).rgb * b.y + texture2D(tRoca, q.zy).rgb * b.x + texture2D(tRoca, q.xy).rgb * b.z;
    diffuseColor.rgb *= r * 1.15 + 0.10;
    float moss = smoothstep(0.52, 0.62, iNoise(vWP.xz * 0.5 + vWP.y * 0.3)) * smoothstep(0.02, 0.12, vBake.a * vBake.a);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.19, 0.045) * (0.7 + 0.7 * iNoise(vWP.xz * 4.0)), moss * 0.7 * smoothstep(0.3, 0.8, n.y));
  }
}
`;

export async function createIslaRoad(track: Track): Promise<THREE.Group> {
  const [losa, roca] = await Promise.all([islaTexture('losa.webp'), islaTexture('roca.webp')]);
  // Sin terreno: los faldones quedan cortos y el sostén lo pone la roca.
  const group = createRoadMesh(track, undefined, PALETTE, false);
  for (const o of [...group.children]) if (['pillars', 'floor', 'marks'].includes(o.name)) (group.remove(o), (o as THREE.Mesh).geometry.dispose());
  const flow = track.flows[0];
  const uniforms = { tLosa: { value: losa }, tRoca: { value: roca }, uZones: { value: ZONES.map(([s, k]) => new THREE.Vector2(s, k)) }, uFlow: { value: new THREE.Vector4(flow.s0, flow.s1, flow.sway, flow.len) } };
  const light = createLightField(track);
  const mats = new Map<number, THREE.Material>();
  const mainKind = (s: number): number => ZONES.reduce((k, [from, kind]) => (s >= from ? kind : k), ZONES[0][1]);
  const ends = (route: number): THREE.Vector4 => {
    const br = track.branches.find((b, i) => i > 0 && ROUTE_KIND[b.id] === route);
    const span = br && (mundo as unknown as Record<string, number[]>)[br.id];
    return span ? new THREE.Vector4(mainKind(span[0]), mainKind(span[1]), br.from, br.from + br.length) : new THREE.Vector4();
  };
  const dress = (route: number): THREE.Material => {
    let m = mats.get(route);
    if (m) return m;
    m = litMaterial(`calle${route}`, { vertexColors: true }, { vert: 'attribute vec4 road;\nvarying vec4 vRoad;\n', vertMain: 'vRoad = road;', pars: PARS, uniforms: { ...uniforms, uEnds: { value: ends(route) } }, color: BODY, glow: 'outgoingLight += roadGlow;', flip: false });
    m.defines = { ...m.defines, ROUTE: route };
    m.userData.inkNormal = floorInk();
    mats.set(route, m);
    return m;
  };
  group.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const pos = m.geometry.getAttribute('position');
    const bake = new Float32Array(pos.count * 4);
    for (let i = 0; i < pos.count; i++) bake.set(packBake(light(pos.getX(i), pos.getY(i) + 1.4, pos.getZ(i))), i * 4);
    m.geometry.setAttribute('bake', new THREE.BufferAttribute(bake, 4));
    smoothFloor(m.geometry);
    m.receiveShadow = m.castShadow = true;
    m.material = dress(ROUTE_KIND[m.name.replace('road:', '')] ?? -1);
  });

  // Turbo: flechas de luz sobre el piso, apoyadas en la pendiente.
  const padMat = new THREE.ShaderMaterial({
    uniforms: { uTime: isla.time },
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv; void main() {
      float v = fract(vUv.y * 3.0 - abs(vUv.x - 0.5) * 0.9 - uTime * 1.8); float a = smoothstep(0.42, 0.46, v) * smoothstep(0.92, 0.88, v);
      float e = min(vUv.x, 1.0 - vUv.x) * 2.0; vec3 c = mix(vec3(0.03, 0.17, 0.2), vec3(0.45, 2.3, 2.2), a * step(0.08, e)); gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
  });
  for (const pad of track.pads) {
    const br = track.branches[pad.branch];
    const rows = 8;
    const pos: number[] = [];
    const uv: number[] = [];
    const idx: number[] = [];
    let at = 0;
    br.samples.forEach((m, i) => { if ((m.x - pad.x) ** 2 + (m.z - pad.z) ** 2 < (br.samples[at].x - pad.x) ** 2 + (br.samples[at].z - pad.z) ** 2) at = i; });
    for (let r = 0; r <= rows; r++) {
      const m = br.samples[Math.max(0, Math.min(br.samples.length - 1, at + Math.round((r / rows - 0.5) * pad.len)))];
      for (const sd of [-0.5, 0.5]) {
        const lat = -sd * pad.w;
        pos.push(m.x + m.tz * lat, m.y - lat * Math.tan(m.bank) + 0.09, m.z - m.tx * lat);
        uv.push(sd + 0.5, r / rows);
      }
      if (r) idx.push(r * 2 - 2, r * 2 - 1, r * 2, r * 2 - 1, r * 2 + 1, r * 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    group.add(Object.assign(new THREE.Mesh(g, padMat), { name: 'pad' }));
  }
  group.userData.procedural = true;
  return group;
}
