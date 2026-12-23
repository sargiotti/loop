import * as THREE from 'three';
import mundo from '../tracks/isla-mundo.json';
import type { Track, TrackSample } from '../sim/track';
import { loadModel } from './models';
import { canvasTex, rng, tightCurves } from './scenery';

// Lo que guía y lo que llena la isla (I-02): un cartel colgado sobre la boca de cada camino, con su dibujo; flechas de madera en
// las curvas cerradas; y la playa habitada: palapas, canoas, sombrillas, castillos, tablas y cangrejos que cruzan la arena.

export interface Spot { x: number; y: number; z: number; yaw: number; k: number; tilt?: [number, number]; light?: number[] }
export interface PropKit {
  at(s: number, branch?: number): TrackSample;
  ground(x: number, z: number, from: number): number;
  blocks(x: number, y: number, z: number, gap: number, below?: number, above?: number): boolean;
  place(model: THREE.Group, key: string, spots: Spot[]): THREE.InstancedMesh[];
}

const NAMES = ['cartel', 'flecha', 'palapa', 'canoa', 'sombrilla', 'castillo', 'tablas', 'cangrejo'] as const;
export const loadIslaProps = (): Promise<THREE.Group[]> => Promise.all(NAMES.map((n) => loadModel(`isla/${n}.glb`)));

const INK = '#2a1a16';
type Pen = CanvasRenderingContext2D;
const shape = (c: Pen, d: string, fill: string, w = 7): void => {
  const p = new Path2D(d);
  c.lineJoin = c.lineCap = 'round';
  c.lineWidth = w;
  c.strokeStyle = INK;
  c.stroke(p);
  c.fillStyle = fill;
  c.fill(p);
};
const rope = (c: Pen, d: string, col: string, w = 24): void => {
  const p = new Path2D(d);
  c.lineCap = 'round';
  for (const [s, k] of [[INK, w + 12], [col, w]] as const) {
    c.strokeStyle = s;
    c.lineWidth = k;
    c.stroke(p);
  }
};
// Dibujos en un tablero de 400 × 170, centrados.
const ICONS: Record<string, { back: string; draw(c: Pen): void }> = {
  trenza: { back: '#5b8f3a', draw: (c) => {
    rope(c, 'M60 50C130 50 150 125 205 125C260 125 280 50 345 50', '#ffd65a');
    rope(c, 'M60 122C130 122 150 48 205 48C260 48 280 122 345 122', '#fff1c4');
    rope(c, 'M75 51C130 56 150 125 205 125', '#ffd65a');
    rope(c, 'M262 82C285 56 300 50 335 50', '#ffd65a');
  } },
  tubo: { back: '#7a2418', draw: (c) => {
    shape(c, 'M90 146L165 62L190 74L212 60L240 76L312 146Z', '#4a3a40');
    shape(c, 'M165 62L190 74L212 60L240 76L250 88C236 92 238 122 222 120C208 118 214 94 200 94C186 94 190 132 174 128C160 124 172 90 152 78Z', '#ff8a1f', 6);
    shape(c, 'M200 52C176 40 190 22 186 8C206 16 214 26 212 36C220 32 222 24 220 16C238 30 232 48 216 54Z', '#ffd23f', 6);
  } },
  grieta: { back: '#3b2f78', draw: (c) => {
    shape(c, 'M178 146L166 60L200 14L236 60L222 146Z', '#5fe9ff');
    shape(c, 'M118 146L108 96L134 62L160 98L164 146Z', '#c58bff');
    shape(c, 'M236 146L244 100L268 70L292 104L282 146Z', '#ff8ad0');
    c.fillStyle = 'rgba(255,255,255,.75)';
    c.fill(new Path2D('M186 128L178 64L198 36L196 128Z'));
  } },
  copas: { back: '#1f7a5a', draw: (c) => {
    shape(c, 'M190 150C196 120 196 100 188 74L212 72C214 104 216 124 222 150Z', '#c98d4e');
    for (const d of ['M200 74C160 40 110 48 86 84C124 74 160 78 200 84Z', 'M200 74C240 40 290 48 314 84C276 74 240 78 200 84Z', 'M200 74C180 30 140 14 106 24C140 34 170 54 196 80Z', 'M200 74C220 30 260 14 294 24C260 34 230 54 204 80Z', 'M200 76C186 46 190 24 200 8C212 24 216 48 204 78Z']) shape(c, d, '#7fe05a', 6);
  } },
  mar: { back: '#0f5f86', draw: (c) => {
    shape(c, 'M96 84C130 34 236 28 278 78C292 66 306 58 326 54C318 74 318 96 328 116C306 112 290 102 278 92C236 142 132 134 96 84Z', '#4fe3dc');
    shape(c, 'M126 74a9 9 0 1 0 18 0a9 9 0 1 0 -18 0Z', '#fff', 5);
    rope(c, 'M172 56C184 74 184 96 172 114', '#fff1c4', 7);
    rope(c, 'M208 52C222 72 222 98 208 118', '#fff1c4', 7);
    for (const [x, y, r] of [[70, 60, 9], [54, 36, 6], [80, 26, 5]]) shape(c, `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`, '#d6fbff', 4);
  } },
};

export function createIslaProps(track: Track, models: THREE.Group[], kit: PropKit): { group: THREE.Group; update(t: number): void; dispose(): void } {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  const [cartel, flecha, palapa, canoa, sombrilla, castillo, tablas, cangrejo] = models;
  const { at, ground, blocks, place } = kit;
  const left = (m: TrackSample, lat: number): { x: number; z: number } => ({ x: m.x + m.tz * lat, z: m.z - m.tx * lat });
  const r = rng(77);

  // Carteles: apenas la ruta se separó lo suficiente como para que los dos postes no pisen la otra calle.
  const gates: Spot[] = [];
  track.branches.forEach((br, b) => {
    const icon = ICONS[br.id];
    if (!b || !icon) return;
    for (let s = 12; s < 90; s += 2) {
      const m = at(s, b);
      const half = m.w / 2 + 2.1;
      const k = half / 0.615;
      const posts = [1, -1].map((sg) => left(m, sg * half));
      if (posts.some((p) => blocks(p.x, m.y, p.z, 1.3, 9, 3))) continue;
      const yaw = Math.atan2(-m.tx, -m.tz);
      const y = m.y - 0.2 + Math.max(0, 4 - 0.276 * k); // que pase la cámara por debajo
      gates.push({ x: m.x, y, z: m.z, yaw, k: k / 10 });
      const tex = canvasTex(400, (c) => {
        c.scale(1, 400 / 170);
        c.fillStyle = INK;
        c.beginPath();
        c.roundRect(6, 4, 388, 162, 26);
        c.fill();
        c.fillStyle = icon.back;
        c.beginPath();
        c.roundRect(15, 13, 370, 144, 20);
        c.fill();
        c.fillStyle = 'rgba(255,255,255,.10)';
        for (let i = 0; i < 4; i++) c.fillRect(15, 22 + i * 36, 370, 14);
        icon.draw(c);
      });
      const mat = new THREE.MeshBasicMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, color: new THREE.Color(1.15, 1.15, 1.15) });
      const geo = new THREE.PlaneGeometry(0.555, 0.236).translate(0, 0.425, 0.027).scale(k, k, k);
      const board = new THREE.Mesh(geo, mat);
      board.position.set(m.x, y, m.z);
      board.rotation.y = yaw;
      board.name = 'cartel-dibujo';
      group.add(board);
      own.push(tex, mat, geo);
      break;
    }
  });
  place(cartel, 'cartel', gates);

  // Flechas: del lado de afuera de cada curva cerrada, de cara al que llega. El tablón apunta a +X: girado, a la izquierda.
  const arrows: Spot[] = [];
  track.branches.forEach((br) => {
    const ds = br.length / (br.closed ? br.samples.length : br.samples.length - 1);
    for (const { i0, i1, dir } of tightCurves(br)) {
      const len = (i1 - i0) * ds;
      const n = THREE.MathUtils.clamp(Math.round(len / 15), 2, 6);
      for (let c = 0; c < n; c++) {
        const m = br.samples[Math.round(i0 + ((0.75 * len) / ds) * (c / (n - 1)))];
        if (!m) continue;
        const sg = -Math.sign(dir);
        const p = left(m, sg * (m.w / 2 + 2.5));
        const y = m.y - sg * (m.w / 2) * Math.tan(m.bank);
        if (blocks(p.x, y, p.z, 1.5, 5, 3) || arrows.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 7 && Math.abs(q.y - y) < 4) || gates.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < 9)) continue;
        // De cara al que viene, un poco volcada hacia la calle.
        const face = Math.atan2(-m.tx - sg * m.tz * 0.5, -m.tz + sg * m.tx * 0.5);
        arrows.push({ x: p.x, y: y + 0.35, z: p.z, yaw: face + (dir > 0 ? Math.PI : 0), k: 1.05 });
      }
    }
  });
  place(flecha, 'flecha', arrows);

  // Playa: puestos a los dos lados, solo donde el suelo es llano, seco y no está sobre otra calle.
  const FROM = mundo.grieta[1] + 26;
  const TO = 1446;
  const taken: { x: number; z: number; r: number }[] = [];
  const settle = (s: number, sg: number, out: number, k: number, size: number, yaw: number): Spot | null => {
    const m = at(s);
    const p = left(m, sg * (m.w / 2 + out));
    const y = ground(p.x, p.z, m.y + 12);
    const around = [[size, 0], [-size, 0], [0, size], [0, -size]].map(([a, b]) => ground(p.x + a, p.z + b, m.y + 12));
    if (y < mundo.water + 0.25 || y > m.y + 7 || around.some((h) => Math.abs(h - y) > 0.55 * size)) return null;
    if (blocks(p.x, y, p.z, 2.2 + size, 10, 8) || taken.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < q.r + size)) return null;
    taken.push({ x: p.x, z: p.z, r: size });
    return { x: p.x, y: (y + Math.min(...around)) / 2 - 0.04, z: p.z, yaw: Math.atan2(-sg * m.tz, sg * m.tx) + yaw, k };
  };
  const lists: Record<string, Spot[]> = { palapa: [], canoa: [], sombrilla: [], castillo: [], tablas: [] };
  const KINDS: [string, number, number, number][] = [['palapa', 1, 4, 8], ['sombrilla', 1.15, 2.2, 5], ['canoa', 1, 3, 6], ['castillo', 1.2, 2.2, 4.5], ['sombrilla', 1.1, 2.2, 6], ['tablas', 1.1, 1.6, 4.5]];
  let turn = 0;
  for (const s0 of [FROM, FROM + 4]) for (let s = s0; s < TO; s += 8) {
    const sg = s0 === FROM ? 1 : -1;
    for (let q = 0; q < 8; q++) { // si no entra, prueba más afuera y con la pieza siguiente
      const [name, k, size, out] = KINDS[(turn + (q >> 1)) % KINDS.length];
      const spin = name === 'canoa' ? 1.2 + r() * 0.8 : (r() - 0.5) * 0.7;
      const p = settle(s + 3 * (r() - 0.5), sg, out + q * 1.4 + 1.5 * r(), k * (0.92 + 0.2 * r()), size, spin);
      if (!p) continue;
      lists[name].push(p);
      turn += 1 + (q >> 1);
      break;
    }
  }
  place(palapa, 'palapa', lists.palapa);
  place(canoa, 'canoa', lists.canoa);
  place(sombrilla, 'sombrilla', lists.sombrilla);
  place(castillo, 'castillo', lists.castillo);
  place(tablas, 'tablas', lists.tablas);

  // Cangrejos: van y vienen de costado, se frenan, y siguen.
  const crabs: Spot[] = [];
  for (let s = FROM; s < TO; s += 13) for (const sg of [1, -1]) {
    const p = settle(s + 6 * r(), sg, 3 + 4 * r(), 0.75 + 0.35 * r(), 1.2, 0);
    if (p) crabs.push(p);
  }
  const herd = place(cangrejo, 'cangrejo', crabs);
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const E = new THREE.Euler();
  const P = new THREE.Vector3();
  const K = new THREE.Vector3();
  return {
    group,
    update(t): void {
      crabs.forEach((c, i) => {
        const u = t * 0.55 + i * 2.4;
        const step = Math.sin(u) + 0.25 * Math.sin(3 * u); // con pausas en las puntas
        const v = Math.abs(Math.cos(u) + 0.75 * Math.cos(3 * u));
        E.set(0, c.yaw, 0.07 * Math.sin(t * 17 + i) * Math.min(1, v));
        P.set(c.x + Math.cos(c.yaw) * step * 0.9, c.y + 0.05 * Math.abs(Math.sin(t * 17 + i)) * Math.min(1, v), c.z - Math.sin(c.yaw) * step * 0.9);
        M.compose(P, Q.setFromEuler(E), K.setScalar(c.k));
        for (const m of herd) m.setMatrixAt(i, M);
      });
      for (const m of herd) m.instanceMatrix.needsUpdate = true;
    },
    dispose: () => own.forEach((o) => o.dispose()),
  };
}
