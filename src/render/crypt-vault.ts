import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { branchSampleAt, SHOULDER_W, WALL_MARGIN } from '../sim/track';
import type { Track, TrackSample } from '../sim/track';
import { cryptRoofY, getNaveTerrain, GROUND_Y } from './terrain';
import { paintGeometry } from './baked-model';
import type { BakedModel } from './baked-model';
import type { CandleRows } from './road-floor';
import naveData from '../tracks/nave-quemada.json';

// Bóveda de la cripta (B-03b): bóvedas de crucería de columna a columna bajo la losa de `terrain.ts`, con nervios, claves
// y la luz de las velas ya pintada. Respeta el techo (`cryptRoofY`) por arriba y el gálibo por abajo.

const BAY = 16; // m entre filas de columnas
const COLUMN_LAT = WALL_MARGIN + 3 + 1.2; // m del borde del asfalto al eje de las columnas
const CANDLE_LAT = COLUMN_LAT - 2.2;
const BEYOND = 4; // m que sigue la bóveda detrás de las columnas, hasta el osario
const CROWN = GROUND_Y - 0.2; // altura de la clave
const RISE = 3.5; // m de los arranques a la clave
const POINT = 1.3; // radio del arco apuntado, en semiluces
const RIB_W = 0.5;
const RIB_H = 0.34;
const CLEAR_WEB = 3.3; // m libres sobre la calzada y la banquina
const CLEAR_RIB = 3.08;
const CHANDELIER_DROP = 2.35; // m que cuelga la araña
const LINTEL = 1.6; // m de fondo del dintel de los portales (terrain.ts)
const FLOOR_Y = -9.5;

export interface CryptLayout {
  from: number; // s donde empieza y termina la bóveda, detrás del dintel de cada portal
  to: number;
  rows: number[]; // s de cada fila de columnas (la primera y la última quedan afuera, en la trinchera)
  candles: CandleRows;
}

export function cryptLayout(track: Track): CryptLayout {
  const d = naveData as unknown as { length: number; tunnels: { from: number; to: number }[] };
  const sc = track.length / d.length;
  const from = d.tunnels[0].from * sc + LINTEL;
  const to = d.tunnels[0].to * sc - LINTEL;
  const terrain = getNaveTerrain(track);
  const rows: number[] = [];
  const points: THREE.Vector3[] = [];
  const first = from - LINTEL - BAY / 2;
  for (let s = first; s < to + LINTEL + BAY / 2; s += BAY) {
    rows.push(s);
    const sm = track.samples[branchSampleAt(track.branches[0], s)];
    for (const side of [1, -1]) {
      const lat = side * (sm.w / 2 + CANDLE_LAT);
      const x = sm.x + sm.tz * lat;
      const z = sm.z - sm.tx * lat;
      points.push(new THREE.Vector3(x, Math.max(FLOOR_Y, terrain.groundAt(x, z)) + 1.2, z));
    }
  }
  return { from, to, rows, candles: { s0: first, step: BAY, points } };
}

export const columnLateral = (sm: TrackSample): number => sm.w / 2 + COLUMN_LAT;
export const candleLateral = (sm: TrackSample): number => sm.w / 2 + CANDLE_LAT;
// Altura donde apoyan los nervios: el tope de las columnas de adentro.
export const VAULT_SPRING = CROWN - RISE;

// Arco apuntado: 1 en la clave (t = 0), 0 en el arranque (|t| = 1).
const pointed = (t: number): number => {
  const a = Math.min(1, Math.abs(t));
  const h = (u: number): number => Math.sqrt(Math.max(0, POINT * POINT - (u + POINT - 1) ** 2));
  return h(a) / h(0);
};

// Altura de la bóveda en una muestra: `t` = lateral / semiluz, `u` = -1..1 entre dos filas. `drop`: m por debajo (nervios).
function vaultY(sm: TrackSample, t: number, u: number, drop: number): number {
  const lat = t * columnLateral(sm);
  const arch = CROWN - RISE * (1 - Math.max(pointed(t), pointed(u))) - drop;
  const reach = sm.w / 2 + SHOULDER_W;
  // Sobre el corredor nunca baja del gálibo (cerca de los portales la calzada sube); afuera, vuelve a su arco de a poco.
  const l = Math.max(-reach, Math.min(reach, lat));
  const floor = sm.y - l * Math.tan(sm.bank) + (drop > 0 ? CLEAR_RIB : CLEAR_WEB) - Math.max(0, Math.abs(lat) - reach - 3) * 0.9; // 3 m de más: una celda de la grilla no corta la esquina
  return Math.min(cryptRoofY(sm, lat) - 0.12, Math.max(arch, floor));
}

type V3 = THREE.Vector3;

const VERT_HEAD = 'attribute float glow;\nvarying vec2 vMason;\nvarying float vGlow;\n';
const FRAG_HEAD = 'varying vec2 vMason;\nvarying float vGlow;\n';
// Sillares con junta y la luz en escalones: sombra parda, piedra tibia, ámbar.
const FRAG_BODY = /* glsl */ `
{
  vec2 f = max(vec2(fwidth(vMason.x), fwidth(vMason.y)), 1e-4);
  vec2 size = vec2(1.5, 0.75);
  vec2 q = vMason / size;
  float row = floor(q.y);
  q.x += 0.5 * mod(row, 2.0);
  vec2 e = fract(q);
  e = min(e, 1.0 - e) * size;
  float near = 1.0 - smoothstep(0.12, 0.4, max(f.x, f.y));
  float h = fract(sin(dot(vec2(floor(q.x), row), vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  float joint = clamp((0.03 - min(e.x, e.y)) / max(f.x, f.y) + 0.5, 0.0, 1.0) * near * vColor.g;
  float l = vGlow + h * 0.1 * near * vColor.g;
  float aa = fwidth(vGlow) + 0.004;
  float band = smoothstep(0.24 - aa, 0.24 + aa, l) + smoothstep(0.4 - aa, 0.4 + aa, l) + smoothstep(0.62 - aa, 0.62 + aa, l);
  vec3 c = mix(vec3(0.03, 0.016, 0.009), vec3(0.075, 0.036, 0.016), clamp(band, 0.0, 1.0));
  c = mix(c, vec3(0.18, 0.078, 0.024), clamp(band - 1.0, 0.0, 1.0));
  c = mix(c, vec3(0.4, 0.17, 0.045), clamp(band - 2.0, 0.0, 1.0));
  diffuseColor.rgb = c * vColor.r * (1.0 - 0.45 * joint);
}
`;

export interface CryptModels {
  boss: BakedModel | null; // clave
  corbel: BakedModel | null; // arranque de los nervios
  chandelier: BakedModel | null; // araña de velas
}
export interface CryptVault {
  group: THREE.Group;
  lights: V3[]; // centro de las velas de cada araña (para su halo)
  center: V3;
  radius: number;
}

export function createCryptVault(track: Track, layout: CryptLayout, models: CryptModels): CryptVault {
  const main = track.branches[0];
  const n = main.samples.length;
  const ds = main.length / n;
  const group = new THREE.Group();
  // Muestra interpolada en s: los paños no copian el escalonado de 1 m de las muestras.
  const at = (s: number): TrackSample => {
    const i = Math.floor(s / ds);
    const a = main.samples[i % n];
    const b = main.samples[(i + 1) % n];
    const k = s / ds - i;
    const mix = (p: number, q: number): number => p + (q - p) * k;
    return { x: mix(a.x, b.x), y: mix(a.y, b.y), z: mix(a.z, b.z), tx: mix(a.tx, b.tx), tz: mix(a.tz, b.tz), s, w: mix(a.w, b.w), bank: mix(a.bank, b.bank), slope: a.slope };
  };
  // Tramos entre filas; los de las puntas se cortan en los portales.
  const bays = layout.rows.map((s) => ({ s0: s, s1: s + BAY, mid: s + BAY / 2 })).filter((b) => b.s1 > layout.from && b.s0 < layout.to);
  const point = (s: number, t: number, u: number, drop: number): V3 => {
    const sm = at(s);
    const lat = t * columnLateral(sm);
    return new THREE.Vector3(sm.x + sm.tz * lat, vaultY(sm, t, u, drop), sm.z - sm.tx * lat);
  };

  // Arañas: bajo la clave, tramo por medio y solo donde queda gálibo de sobra.
  const hangs = bays.filter((b, i) => {
    if (i % 2 === 0 || b.mid < layout.from + 6 || b.mid > layout.to - 6) return false;
    const sm = at(b.mid);
    return CROWN - CHANDELIER_DROP - sm.y > 3.6;
  });
  const lights = hangs.map((b) => point(b.mid, 0, 0, 0).add(new THREE.Vector3(0, -1.5, 0)));
  const sources: { p: V3; k: number }[] = [
    ...layout.candles.points.map((p) => ({ p, k: 1 })),
    ...lights.map((p) => ({ p, k: 0.55 })),
  ];
  const lightAt = (p: V3, nx: number, ny: number, nz: number): number => {
    let l = 0.04;
    for (const { p: c, k } of sources) {
      const dx = c.x - p.x;
      const dy = c.y - p.y;
      const dz = c.z - p.z;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 > 400) continue;
      const facing = (dx * nx + dy * ny + dz * nz) / Math.sqrt(d2);
      l += (k * Math.max(0, 0.35 + 0.65 * facing) * 1.9) / (1 + d2 * 0.075);
    }
    return Math.min(1, l);
  };

  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const glow: number[] = [];
  const col: number[] = []; // r: tono, g: lleva sillares
  const e1 = new THREE.Vector3();
  const e2 = new THREE.Vector3();
  const tri = (a: V3, b: V3, c: V3, ua: number[], ub: number[], uc: number[], tone: number, mason: number): void => {
    e1.subVectors(b, a);
    e2.subVectors(c, a);
    e1.cross(e2).normalize();
    const vs = [a, b, c];
    for (const v of vs) {
      pos.push(v.x, v.y, v.z);
      nor.push(e1.x, e1.y, e1.z);
      // Los paños toman la luz como si miraran hacia abajo: con la normal de cada cara se notaban los triángulos.
      glow.push(mason ? lightAt(v, 0, -1, 0) : lightAt(v, e1.x, e1.y, e1.z));
      col.push(tone, mason, 0);
    }
    uv.push(...ua, ...ub, ...uc);
  };
  // Cara hacia abajo o hacia el punto `inside`: da vuelta el orden si hace falta.
  const face = (a: V3, b: V3, c: V3, d: V3, inside: V3, uvs: number[][], tone: number, mason: number): void => {
    e1.subVectors(b, a);
    e2.subVectors(d, a);
    e1.cross(e2);
    e2.subVectors(inside, a);
    if (e1.dot(e2) >= 0) {
      tri(a, b, c, uvs[0], uvs[1], uvs[2], tone, mason);
      tri(a, c, d, uvs[0], uvs[2], uvs[3], tone, mason);
    } else {
      tri(a, c, b, uvs[0], uvs[2], uvs[1], tone, mason);
      tri(a, d, c, uvs[0], uvs[3], uvs[2], tone, mason);
    }
  };

  const N = 8; // celdas por media luz (con menos, cerca de los portales la bóveda entraba al gálibo): las diagonales de la grilla son las aristas de la crucería
  for (const b of bays) {
    const sOf = (u: number): number => b.mid + (u * BAY) / 2;
    const tOut = 1 + BEYOND / columnLateral(at(b.mid));
    const ts = [-tOut, ...Array.from({ length: 2 * N + 1 }, (_, i) => i / N - 1), tOut];
    for (let iu = -N; iu < N; iu++) {
      const u0 = iu / N;
      const u1 = (iu + 1) / N;
      const s0 = Math.max(layout.from, sOf(u0));
      const s1 = Math.min(layout.to, sOf(u1));
      if (s1 - s0 < 0.01) continue;
      const v0 = (s0 - b.mid) / (BAY / 2);
      const v1 = (s1 - b.mid) / (BAY / 2);
      for (let k = 0; k + 1 < ts.length; k++) {
        const t0 = ts[k];
        const t1 = ts[k + 1];
        const L = columnLateral(at(b.mid));
        const p = [point(s0, t0, v0, 0), point(s1, t0, v1, 0), point(s1, t1, v1, 0), point(s0, t1, v0, 0)];
        // Los sillares corren a lo largo de cada cañón: el principal en s, el de los costados en el lateral.
        const cross = Math.abs((t0 + t1) / 2) > Math.abs((v0 + v1) / 2);
        const m = (s: number, t: number): number[] => (cross ? [t * L, s] : [s, t * L * 1.15]);
        const uvs = [m(s0, t0), m(s1, t0), m(s1, t1), m(s0, t1)];
        // Diagonal hacia el centro del tramo.
        const down = (a: V3, c: V3): V3 => new THREE.Vector3((a.x + c.x) / 2, a.y - 50, (a.z + c.z) / 2);
        const inward = ((t0 + t1) / 2) * ((v0 + v1) / 2) > 0;
        if (inward) face(p[0], p[1], p[2], p[3], down(p[0], p[2]), uvs, 1, 1);
        else face(p[1], p[2], p[3], p[0], down(p[1], p[3]), [uvs[1], uvs[2], uvs[3], uvs[0]], 1, 1);
      }
    }
  }

  // Tímpanos: cierran los arcos de los costados por encima del osario.
  for (const b of bays) {
    const L = columnLateral(at(b.mid));
    for (const t of [1 + BEYOND / L, -1 - BEYOND / L]) {
      for (let k = -N; k < N; k++) {
        const s0 = Math.max(layout.from, b.mid + (k / N) * (BAY / 2));
        const s1 = Math.min(layout.to, b.mid + ((k + 1) / N) * (BAY / 2));
        if (s1 - s0 < 0.01) continue;
        const p0 = point(s0, t, (s0 - b.mid) / (BAY / 2), 0);
        const p1 = point(s1, t, (s1 - b.mid) / (BAY / 2), 0);
        const down = (p: V3): V3 => new THREE.Vector3(p.x, VAULT_SPRING - 1.5, p.z);
        face(p0, p1, down(p1), down(p0), point(b.mid, 0, 0, 2), [[s0, p0.y], [s1, p1.y], [s1, VAULT_SPRING - 1.5], [s0, VAULT_SPRING - 1.5]], 1, 1);
      }
    }
  }

  // Nervios: barra de tres caras que cuelga del paño, siguiendo una línea (s, t, u).
  const rib = (path: (k: number) => { s: number; t: number; u: number }, steps: number, w: number, h: number): void => {
    const sect: { c: V3; q: V3[] }[] = [];
    for (let i = 0; i <= steps; i++) {
      const a = path(i / steps);
      const d0 = path(Math.max(0, i / steps - 0.01));
      const d1 = path(Math.min(1, i / steps + 0.01));
      const top = point(a.s, a.t, a.u, 0);
      const low = point(a.s, a.t, a.u, h);
      const dir = point(d1.s, d1.t, d1.u, 0).sub(point(d0.s, d0.t, d0.u, 0)).setY(0).normalize();
      const n2 = new THREE.Vector3(dir.z, 0, -dir.x);
      const q = [top.clone().addScaledVector(n2, w / 2), low.clone().addScaledVector(n2, w * 0.36), low.clone().addScaledVector(n2, -w * 0.36), top.clone().addScaledVector(n2, -w / 2)];
      q[0].y += 0.15;
      q[3].y += 0.15;
      sect.push({ c: top.clone().add(low).multiplyScalar(0.5), q });
    }
    for (let i = 0; i < steps; i++) {
      const A = sect[i];
      const B = sect[i + 1];
      for (let k = 0; k < 3; k++) {
        const mid = A.q[k].clone().add(A.q[k + 1]).multiplyScalar(0.5);
        const outside = mid.clone().multiplyScalar(2).sub(A.c); // hacia afuera de la barra
        if (k === 1) outside.set(mid.x, mid.y - 5, mid.z);
        face(A.q[k], B.q[k], B.q[k + 1], A.q[k + 1], outside, [[0, 0], [0, 0], [0, 0], [0, 0]], k === 1 ? 1.55 : 1.15, 0);
      }
    }
  };
  const SEG = N * 3;
  for (const s of layout.rows) if (s > layout.from && s < layout.to) rib((k) => ({ s, t: k * 2 - 1, u: 1 }), SEG, RIB_W * 1.5, RIB_H * 1.2);
  for (const b of bays) {
    const cut = (u: number): number => Math.max(layout.from, Math.min(layout.to, b.mid + (u * BAY) / 2));
    const uOf = (s: number): number => (s - b.mid) / (BAY / 2);
    for (const sign of [1, -1]) {
      rib((k) => {
        const s = cut(k * 2 - 1);
        const u = uOf(s);
        return { s, t: u * sign, u };
      }, SEG, RIB_W, RIB_H);
    }
    rib((k) => {
      const s = cut(k * 2 - 1);
      return { s, t: 0, u: uOf(s) };
    }, 6, RIB_W * 0.8, RIB_H * 0.8);
  }

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('mason', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('glow', new THREE.Float32BufferAttribute(glow, 1));
  g.computeBoundingSphere();
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = 'attribute vec2 mason;\n' + VERT_HEAD + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvMason = mason;\nvGlow = glow;');
    shader.fragmentShader = FRAG_HEAD + shader.fragmentShader.replace('#include <color_fragment>', FRAG_BODY);
  };
  mat.customProgramCacheKey = () => 'crypt-vault';
  const web = new THREE.Mesh(g, mat);
  web.name = 'crypt-vault';
  group.add(web);

  // Piezas: clave en cada cruce, ménsula en cada arranque y arañas. Sin su modelo, una versión simple.
  const box = (w: number, h: number, d: number, y: number, hex: number): THREE.BufferGeometry => paintGeometry(new THREE.BoxGeometry(w, h, d).translate(0, y, 0), new THREE.Color(hex));
  const disc = (r0: number, r1: number, h: number, y: number, hex: number): THREE.BufferGeometry => paintGeometry(new THREE.CylinderGeometry(r0, r1, h, 8).translate(0, y, 0), new THREE.Color(hex));
  const simple = {
    boss: (): BakedModel => ({ solid: mergeGeometries([disc(0.9, 0.7, 0.5, -0.05, 0x8d7a68), disc(0.45, 0.3, 0.2, -0.38, 0xb98a3a)]), glow: null }),
    corbel: (): BakedModel => ({ solid: mergeGeometries([box(1.4, 0.4, 1.4, 0.2, 0x8d7a68), box(1.1, 0.9, 1.1, 0.8, 0x9c8874)]), glow: null }),
  };
  const solidMat = new THREE.MeshToonMaterial({ vertexColors: true });
  const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(2.6, 2.4, 2.2) }); // más de 1: resplandece
  const place = (name: string, model: BakedModel, list: THREE.Matrix4[]): void => {
    if (!list.length) return;
    for (const [geo, material] of [[model.solid, solidMat], [model.glow, glowMat]] as const) {
      if (!geo) continue;
      const im = new THREE.InstancedMesh(geo.clone(), material, list.length); // copia: al cambiar de Pista se libera y el modelo queda en caché
      list.forEach((m, i) => im.setMatrixAt(i, m));
      im.computeBoundingSphere();
      im.name = name;
      group.add(im);
    }
  };
  const turned = (p: V3, sm: TrackSample): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(Math.atan2(sm.tx, sm.tz)).setPosition(p);
  const crossings = bays.filter((b) => b.mid > layout.from + 1 && b.mid < layout.to - 1 && at(b.mid).y + CLEAR_WEB + 0.75 < CROWN);
  place('crypt-boss', models.boss ?? simple.boss(), crossings.map((b) => turned(point(b.mid, 0, 0, RIB_H * 0.8), at(b.mid))));
  place(
    'crypt-corbel',
    models.corbel ?? simple.corbel(),
    layout.rows.filter((s) => s > layout.from && s < layout.to).flatMap((s) => [1, -1].map((t) => turned(point(s, t, 1, 0).add(new THREE.Vector3(0, -0.55, 0)), at(s)))),
  );
  if (models.chandelier) place('crypt-chandelier', models.chandelier, hangs.map((b) => turned(point(b.mid, 0, 0, 0), at(b.mid))));
  const center = point((layout.from + layout.to) / 2, 0, 0, 0);
  return { group, lights: models.chandelier ? lights : [], center, radius: g.boundingSphere?.radius ?? 80 };
}
