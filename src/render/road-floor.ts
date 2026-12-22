import * as THREE from 'three';
import { toMainS } from '../sim/track';
import type { Branch, Track, TrackSample } from '../sim/track';
import { CELL } from './road-overlap';
import type { RoadIndex } from './road-overlap';
import { quality } from './quality';

// Piso por zona de Nave Quemada (B-03b). Un solo material: cada vértice de la carretera lleva sus coordenadas de Pista
// (s, lateral), la clase de superficie y el peso de cada zona, y el shader dibuja losas, hiladas, chapas o grietas.
// Los dibujos con dirección salen de (s, lateral) y siguen la curva; las manchas, de la posición en el mundo.

export const FLOOR = { none: 0, road: 1, painted: 2, clean: 3, skirt: 4, inner: 5 }; // clase: sin dibujo de zona, asfalto, pintado encima (se ve el relieve), liso, pared

// Zonas a lo largo de la principal (s del diseño, longitud DESIGN_LENGTH). Orden de los pesos: [ábside, metal, ceniza, cripta]; la nave es lo que falta.
const DESIGN_LENGTH = 1961.71;
const ZONES: { from: number; k: number }[] = [
  { from: 0, k: -1 }, // nave y recta
  { from: 218, k: 0 }, // ábside
  { from: 455, k: 1 }, // puente, galería y espiral
  { from: 1088, k: 2 }, // procesión y fundición
  { from: 1556, k: 3 }, // cripta
  { from: 1714, k: -1 }, // última curva y recta de ataque
];
const BLEND = 15; // m de transición

export type ZoneWeights = [number, number, number, number];
export function zoneWeights(track: Track, mainS: number): ZoneWeights {
  const s = (mainS / track.length) * DESIGN_LENGTH;
  const w: ZoneWeights = [0, 0, 0, 0];
  let cur = -1;
  for (const z of ZONES) {
    const t = z.from === 0 ? 1 : THREE.MathUtils.smoothstep(s, z.from - BLEND / 2, z.from + BLEND / 2);
    if (t <= 0) break;
    if (cur >= 0) w[cur] = 1 - t;
    if (z.k >= 0) w[z.k] = t;
    cur = z.k;
  }
  return w;
}

type V3 = [number, number, number];
const APART = 16; // m fuera de la calzada de la principal en que una ruta B pasa a sus propias coordenadas
const PERIOD = 48; // m: todos los dibujos se repiten en s cada PERIOD

// Proyección de un punto sobre el tramo a -> b: s y lateral continuos de un tramo al siguiente. `t` fuera de 0..1: el punto no es de este tramo.
function project(a: TrackSample, b: TrackSample, ds: number, x: number, z: number): { s: number; lat: number; t: number } {
  const da = (x - a.x) * a.tx + (z - a.z) * a.tz;
  const db = (x - b.x) * b.tx + (z - b.z) * b.tz;
  const t = da === db ? 0 : da / (da - db);
  const la = (x - a.x) * a.tz - (z - a.z) * a.tx;
  const lb = (x - b.x) * b.tz - (z - b.z) * b.tx;
  return { s: a.s + ds * t, lat: la + (lb - la) * t, t };
}

export interface FloorCoord {
  s: number;
  lat: number;
  edge: number; // -1..1 de borde a borde de su propia rama
  zone: ZoneWeights;
}

// Coordenadas de piso de un punto del tramo i -> i+1 de una rama. En los empalmes una ruta B usa las de la principal y, al
// alejarse de su calzada, pasa de a poco a las propias: el dibujo no se corta donde una losa entra en la otra.
export function createFloorCoords(ctx: RoadIndex): (bi: number, i: number, p: V3) => FloorCoord {
  const { track } = ctx;
  const main = track.branches[0];
  const step = (br: Branch): number => br.length / (br.closed ? br.samples.length : br.samples.length - 1);
  // Punto de la principal frente a `p`; `k`: 0 sobre su calzada, 1 ya separado de ella (al costado o en altura).
  const onMain = (p: V3): { s: number; lat: number; k: number } | null => {
    const n = main.samples.length;
    const ds = step(main);
    let best: { s: number; lat: number; k: number } | null = null;
    const cx = Math.floor(p[0] / CELL);
    const cz = Math.floor(p[2] / CELL);
    for (let gx = cx - 2; gx <= cx + 2; gx++) {
      for (let gz = cz - 2; gz <= cz + 2; gz++) {
        for (const { sm, bi, i } of ctx.cells.get(`${gx},${gz}`) ?? []) {
          if (bi !== 0) continue;
          const q = project(sm, main.samples[(i + 1) % n], ds, p[0], p[2]);
          if (q.t < 0 || q.t > 1 || (best && Math.abs(q.lat) >= Math.abs(best.lat))) continue;
          const half = sm.w / 2;
          const y = sm.y + sm.slope * ds * q.t - THREE.MathUtils.clamp(q.lat, -half - 2, half + 2) * Math.tan(sm.bank);
          const k = Math.max(THREE.MathUtils.smoothstep(Math.abs(q.lat), half, half + APART), THREE.MathUtils.smoothstep(Math.abs(y - p[1]), 1, 4));
          if (k < 1) best = { s: q.s, lat: q.lat, k };
        }
      }
    }
    return best;
  };
  // Coordenadas propias de una ruta B: rectas que pasan por las de la principal en los dos puntos donde ya se separó de ella
  // (mitad de la mezcla), con la s en la misma fase. Así la mezcla casi no deforma el dibujo.
  const own = track.branches.map((br) => {
    if (br.closed) return null;
    const n = br.samples.length;
    const anchor = (from: number, dir: number): { s: number; ms: number; lat: number } => {
      for (let i = from; i >= 0 && i < n; i += dir) {
        const sm = br.samples[i];
        const m = onMain([sm.x, sm.y, sm.z]);
        if (!m || m.k >= 0.5) return { s: sm.s, ms: m?.s ?? toMainS(br, sm.s), lat: m?.lat ?? 0 };
      }
      return { s: br.samples[from].s, ms: toMainS(br, br.samples[from].s), lat: 0 };
    };
    const a = anchor(0, 1);
    const b = anchor(n - 1, -1);
    const len = Math.max(1, b.s - a.s);
    const ms = b.ms + Math.round((a.ms + len - b.ms) / PERIOD) * PERIOD;
    return { s: (s: number): number => a.ms + ((s - a.s) * (ms - a.ms)) / len, lat: (s: number): number => a.lat + ((b.lat - a.lat) * THREE.MathUtils.clamp((s - a.s) / len, 0, 1)) };
  });
  return (bi, i, p) => {
    const br = track.branches[bi];
    const n = br.samples.length;
    const q = project(br.samples[i], br.samples[(i + 1) % n], step(br), p[0], p[2]);
    const map = own[bi];
    // Ancho en el punto, no el del tramo: si no, la línea del borde sale en escalones donde la calzada se ensancha.
    const w0 = br.samples[i].w;
    const w1 = (br.samples[i + 1] ?? br.samples[br.closed ? 0 : i]).w;
    const edge = (2 * q.lat) / (w0 + (w1 - w0) * THREE.MathUtils.clamp(q.t, 0, 1));
    if (!map) return { s: q.s, lat: q.lat, edge, zone: zoneWeights(track, ((q.s % br.length) + br.length) % br.length) };
    const m = onMain(p);
    const k = m ? m.k : 1;
    const s = map.s(q.s);
    const lat = q.lat + map.lat(q.s);
    // La fase de la principal que corresponde: en la reunión difieren en un número entero de períodos.
    const ms = m ? m.s + Math.round((s - m.s) / PERIOD) * PERIOD : s;
    return {
      s: ms + (s - ms) * k,
      lat: m ? m.lat + (lat - m.lat) * k : lat,
      edge,
      zone: zoneWeights(track, m && k < 1 ? m.s : toMainS(br, Math.max(0, Math.min(br.length, q.s)))),
    };
  };
}

// Velas a los costados de la cripta: dan los reflejos del piso mojado. `rows` empieza en `s0` y va cada `step` m.
export interface CandleRows {
  s0: number;
  step: number;
  points: THREE.Vector3[]; // de a dos por fila: izquierda y derecha
}

const PARS = /* glsl */ `
varying vec3 vWPos;
varying vec4 vRoad; // s, lateral, clase, posición de borde a borde (-1..1)
varying vec4 vZone; // ábside, metal, ceniza, cripta
uniform vec3 uCandle[CANDLES];
uniform vec2 uCandleRow;
vec3 roadGlow = vec3(0.0);

float rHash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float rNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(rHash(i), rHash(i + vec2(1.0, 0.0)), f.x), mix(rHash(i + vec2(0.0, 1.0)), rHash(i + vec2(1.0, 1.0)), f.x), f.y);
}
// Escalón de borde neto con el ancho de un píxel (f).
float rStep(float e, float v, float f) { return smoothstep(e - f, e + f, v); }
// Línea de semiancho w a la distancia d. Cuando mide menos que un píxel baja su intensidad en vez de titilar.
float rLine(float d, float w, float f) { return clamp((w - d) / f + 0.5, 0.0, 1.0) * min(1.0, 2.0 * w / f); }
// Distancia a la grieta más cercana (bordes entre celdas al azar de 1 unidad).
float rCrack(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  float a = 8.0, b = 8.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    vec2 o = c + 0.15 + 0.7 * vec2(rHash(i + c), rHash(i + c + 41.7)) - f;
    float d = dot(o, o);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return (sqrt(b) - sqrt(a)) * 0.5;
}
// Hiladas trabadas de piezas de size m (a lo largo, a lo ancho). x: junta, y: tono de la pieza (-0.5..0.5).
vec2 rBricks(vec2 p, vec2 size, float w, vec2 f) {
  vec2 q = p / size;
  float row = floor(q.y);
  q.x += 0.5 * mod(row, 2.0);
  vec2 id = vec2(mod(floor(q.x), ${PERIOD.toFixed(1)} / size.x), row);
  vec2 e = fract(q);
  e = min(e, 1.0 - e) * size;
  float far = 1.0 - smoothstep(0.35, 0.9, max(f.x / size.x, f.y / size.y));
  return vec2(max(rLine(e.x, w, f.x), rLine(e.y, w, f.y)), (rHash(id + 3.7) - 0.5) * far);
}
`;

const BODY = /* glsl */ `
if (vRoad.z > 3.5) {
  // Paredes de contención (B-05): ladrillo en hiladas, contrafuertes de hierro remachado cada 8 m, cornisa bajo la
  // calzada y una viga corrida. x = s de la Pista, y = m por debajo del borde de arriba.
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  vec2 b = rBricks(p, vec2(1.6, 0.6), 0.05, f);
  float soot = rNoise(vec2(p.x * 0.35, p.y * 0.6));
  vec3 col = vec3(0.21, 0.125, 0.078) * (1.0 + 0.65 * b.y) * (1.0 - 0.3 * rStep(0.55, soot, 0.03)) * (1.0 - 0.7 * b.x);
  float px = abs(fract(p.x / 8.0) - 0.5) * 8.0; // distancia al eje del contrafuerte
  float beam = abs(p.y - 3.3);
  float iron = max(rStep(-0.42, -px, f.x), rStep(-0.24, -beam, f.y));
  col = mix(col, vec3(0.105, 0.098, 0.095), iron);
  col *= 1.0 - 0.75 * max(rLine(abs(px - 0.45), 0.06, f.x), rLine(abs(beam - 0.27), 0.05, f.y)); // tinta
  vec2 r = vec2(px - 0.24, (fract(p.y / 0.7) - 0.5) * 0.7); // remaches del contrafuerte
  vec2 r2 = vec2((fract(p.x / 0.8) - 0.5) * 0.8, beam - 0.11); // y de la viga
  float fr = max(f.x, f.y);
  float rivet = (1.0 - rStep(0.065, min(length(r), length(r2)), fr * 0.7)) * (1.0 - smoothstep(0.07, 0.16, fr)) * iron;
  col = mix(col, vec3(0.36, 0.3, 0.23), rivet);
  float cornice = rStep(-0.5, -p.y, f.y);
  col = mix(col, vec3(0.3, 0.23, 0.17) * (1.0 - 0.6 * rLine(abs(fract(p.x / 2.0) - 0.5) * 2.0, 0.04, f.x)), cornice);
  col *= 1.0 - 0.7 * rLine(abs(p.y - 0.52), 0.05, f.y);
  diffuseColor.rgb = col;
  roadGlow = col * (0.22 + 0.12 * cornice); // luz rebotada: de espaldas al sol no queda en negro
} else if (vRoad.z < 0.5) {
  // Muros, islas y rellenos: el adoquinado de siempre en lo horizontal, por posición en el mundo.
  vec2 q = vWPos.xz;
  q.x += floor(q.y) * 0.5;
  vec2 f = fract(q);
  float joint = step(min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y)), 0.035);
  float flatTop = step(0.6, abs(normalize(cross(dFdx(vWPos), dFdy(vWPos))).y));
  diffuseColor.rgb *= mix(1.0, (0.82 + 0.34 * rHash(floor(q))) * (1.0 - 0.28 * joint), flatTop);
} else if (vRoad.z < 2.5) {
  vec2 p = vRoad.xy;
  vec2 f = max(vec2(length(vec2(dFdx(p.x), dFdy(p.x))), length(vec2(dFdx(p.y), dFdy(p.y)))), 1e-4);
  vec2 g = vWPos.xz;
  float fg = max(length(dFdx(g)), length(dFdy(g)));
  float near = 1.0 - smoothstep(0.5, 2.0, fg); // las manchas chicas se apagan antes de medir un píxel
  float big = rNoise(g * 0.22);
  float mid = mix(0.5, rNoise(g * 0.9 + 7.3), near);
  float mix2 = big * 0.6 + mid * 0.4;
  float fn = fg * 0.35 + 0.01;
  float nave = max(0.0, 1.0 - vZone.x - vZone.y - vZone.z - vZone.w);
  vec3 col = vec3(0.0);
  float base = 0.0; // luminancia media de la zona, para lo pintado encima
  if (nave > 0.003) {
    // Losa grande y clara, con vetas gastadas.
    vec2 b = rBricks(p, vec2(3.0, 2.25), 0.045, f);
    vec3 c = vec3(0.33, 0.3, 0.262) * (1.0 + 0.3 * b.y) * (1.0 - 0.16 * rStep(0.56, mix2, fn));
    col += nave * c * (1.0 - 0.62 * b.x);
    base += nave * 0.29;
  }
  if (vZone.x > 0.003) {
    // Hiladas angostas que siguen la curva; en las partes gastadas la junta se pierde y la piedra aclara.
    vec2 b = rBricks(p, vec2(1.6, 0.9), 0.04, f);
    float worn = rStep(0.55, mix2, fn);
    vec3 c = mix(vec3(0.165, 0.112, 0.072), vec3(0.225, 0.168, 0.115), worn) * (1.0 + (0.6 - 0.35 * worn) * b.y);
    col += vZone.x * c * (1.0 - (0.68 - 0.3 * worn) * b.x);
    base += vZone.x * 0.14;
  }
  if (vZone.y > 0.003) {
    // Chapas remachadas, con óxido que sale de las costuras.
    vec2 size = vec2(4.0, 2.4);
    vec2 b = rBricks(p, size, 0.05, f);
    vec2 q = p / size;
    q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 e = fract(q);
    e = min(e, 1.0 - e) * size;
    float edge = min(e.x, e.y);
    vec2 r = vec2(e.x < e.y ? p.y : p.x + 2.0 * mod(floor(q.y), 2.0), edge - 0.22);
    r.x = (fract(r.x / 0.6 + (e.x < e.y ? 0.0 : 0.5)) - 0.5) * 0.6;
    float fr = max(f.x, f.y);
    float rivet = (1.0 - rStep(0.07, length(r), fr * 0.7)) * (1.0 - smoothstep(0.06, 0.16, fr));
    float rust = rStep(0.68, mix2 + 0.2 * (1.0 - smoothstep(0.0, 0.7, edge)) * near, fn);
    vec3 c = mix(vec3(0.088, 0.118, 0.148), vec3(0.17, 0.095, 0.058), rust * 0.8) * (1.0 + 0.42 * b.y);
    c *= 1.0 - 0.72 * b.x;
    c = mix(c, c * 1.75 + 0.02, rivet);
    col += vZone.y * c;
    base += vZone.y * 0.115;
  }
  if (vZone.z > 0.003) {
    // Losa quemada: ceniza acumulada y grietas con brasa.
    vec2 b = rBricks(p, vec2(3.0, 2.25), 0.05, f);
    vec3 c = vec3(0.098, 0.088, 0.082) * (1.0 + 0.5 * b.y) * (1.0 - 0.6 * b.x);
    float drift = rStep(0.57, mix2, fn);
    c = mix(c, vec3(0.2, 0.185, 0.168), drift * 0.75);
    float hot = smoothstep(0.48, 0.66, rNoise(g * 0.13 + 11.0)) * (1.0 - drift);
    hot *= 1.0 - smoothstep(0.62, 0.8, abs(vRoad.w)); // lejos del borde: no se confunde con la raya naranja de las rutas B
    float d = 1.0;
    float open = 0.0;
    if (hot > 0.01) {
      d = rCrack(g * 0.55) / 0.55;
      open = smoothstep(0.3, 0.7, rNoise(g * 0.6 + 5.0)) * hot; // las grietas se abren y se cierran
    }
    float fc = fg * 1.1 + 0.004;
    c *= 1.0 - 0.6 * open * rLine(d, 0.16, fc);
    float crack = rLine(d, 0.075 * open, fc);
    c = mix(c, vec3(0.2, 0.034, 0.008), crack);
    roadGlow += vZone.z * crack * vec3(0.45, 0.042, 0.004);
    col += vZone.z * c;
    base += vZone.z * 0.1;
  }
  if (vZone.w > 0.003) {
    // Losa mojada: charcos más oscuros donde se estiran los reflejos de las velas.
    vec2 b = rBricks(p, vec2(2.4, 1.5), 0.045, f);
    float wet = rStep(0.5, mix2, fn);
    vec3 c = vec3(0.108, 0.128, 0.142) * (1.0 + 0.5 * b.y) * (1.0 - 0.6 * b.x) * (1.0 - 0.32 * wet);
    vec3 v = normalize(vWPos - cameraPosition);
    vec3 up = normalize(vec3((mid - 0.5) * 0.05, 1.0, (rNoise(g * 1.7) - 0.5) * 0.05 * near));
    vec3 r = reflect(v, up);
    float row = floor((p.x - uCandleRow.x) / uCandleRow.y + 0.5);
    float shine = 0.0;
    for (int k = -1; k <= CANDLE_REACH; k++) {
      int at = int(clamp(row + float(k), 0.0, float(CANDLES / 2 - 1))) * 2;
      for (int side = 0; side < 2; side++) {
        vec3 l = uCandle[at + side] - vWPos;
        float d2 = dot(l, l);
        shine += pow(max(dot(l, r) / sqrt(d2), 0.0), 60.0) / (1.0 + d2 * 0.003);
      }
    }
    shine = floor(min(shine, 1.0) * 3.0 + 0.5) / 3.0; // en escalones, como el resto del cómic
    roadGlow += vZone.w * shine * (0.35 + 0.65 * wet) * (1.0 - 0.7 * b.x) * vec3(0.62, 0.2, 0.03);
    col += vZone.w * c;
    base += vZone.w * 0.1;
  }
  if (vRoad.z < 1.5) diffuseColor.rgb = col;
  else {
    diffuseColor.rgb *= clamp(dot(col, vec3(0.3, 0.59, 0.11)) / max(base, 0.01), 0.45, 1.25);
    roadGlow *= 0.0;
  }
}
`;

// La carretera de track-mesh recibe sombras y se aclara bajo la luz ámbar (el color por vértice se multiplica).
export function dressRoad(road: THREE.Object3D, candles: CandleRows): void {
  const done = new Set<THREE.Material>();
  road.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    m.receiveShadow = true;
    const mat = m.material as THREE.MeshStandardMaterial;
    if (!mat.vertexColors || done.has(mat)) return;
    done.add(mat);
    mat.color.setRGB(1.75, 1.68, 1.62);
    mat.defines = { ...mat.defines, CANDLES: candles.points.length, CANDLE_REACH: quality.level === 'low' ? 1 : 2 };
    mat.onBeforeCompile = (shader) => {
      shader.uniforms.uCandle = { value: candles.points };
      shader.uniforms.uCandleRow = { value: new THREE.Vector2(candles.s0, candles.step) };
      shader.vertexShader =
        'attribute vec4 road;\nattribute vec4 zone;\nvarying vec3 vWPos;\nvarying vec4 vRoad;\nvarying vec4 vZone;\n' +
        shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvWPos = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvRoad = road;\nvZone = zone;');
      shader.fragmentShader =
        PARS +
        shader.fragmentShader
          .replace('#include <color_fragment>', `#include <color_fragment>\n${BODY}`)
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += roadGlow;');
    };
    mat.customProgramCacheKey = () => 'nave-road';
  });
}
