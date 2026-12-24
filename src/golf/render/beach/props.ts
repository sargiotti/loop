// Utilería, piedras, islotes y pieza propia de cada Hoyo. Lo quieto se junta en pocas mallas.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { random, YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { air, assemble, model, MOVE } from './kit';
import type { Kit, Placed } from './kit';
import { balloons, bridges, clubhouse, cluster, fair, grounded, lighthouse, octopus, village, whales, windmill } from './wonders';
import type { Wonder } from './wonders';
import { VARYING_W } from './ground';
import { palms, toLine } from './plants';
import type { Palm } from './plants';
import type { Scene } from './scenes';
import { flowMaterial, foamRings, ribbon } from './water';

const rad = Math.PI / 180;
const low = quality.level === 'low';
const ROOM: Record<string, number> = { palapa: 5.5, sombrilla: 2.6, tablas: 2, canoa: 3.5, castillo: 2.2, muelle: 3, cartel: 1.2 };

export interface Layout { near: Placed[]; far: Placed[]; keep: { x: number; z: number; r: number }[] }
export function layProps(hole: Hole, scene: Scene, seed: number): Layout {
  const near: Placed[] = [];
  const keep: Layout['keep'] = [];
  for (const [piece, px, py, turn, size = 1] of scene.props) {
    const [x, z] = [px * YARD, -py * YARD];
    // El muelle va sobre el agua: su piso queda a la misma altura entre la playa y el mar.
    near.push({ piece, x, z, y: piece === 'muelle' ? 0.1 : Math.max(-0.1, hole.height(x, z)), turn: turn * rad, size });
    keep.push({ x, z, r: (ROOM[piece] ?? 2) * size });
  }
  if (scene.landmark?.file === 'faro') keep.push({ x: (scene.landmark.x + 4) * YARD, z: -(scene.landmark.y - 4) * YARD, r: 13 * scene.landmark.size }); // la torre y la casita
  if (scene.landmark?.file === 'feria') keep.push({ x: scene.landmark.x * YARD, z: -scene.landmark.y * YARD, r: 12 * scene.landmark.size });
  for (const [piece, x, y, , size = 1] of scene.landmark?.parts ?? []) keep.push({ x: x * YARD, z: -y * YARD, r: (piece === 'anillo' ? 12 : piece === 'carpa' ? 4.5 : 2.5) * size });
  for (const p of hole.pillars) keep.push({ x: p.x, z: p.z, r: 2.6 });
  for (const p of hole.blocks) keep.push({ x: p.x, z: p.z, r: p.r + 2 });
  for (const [x0, y0, x1, y1] of scene.landmark?.spans ?? []) for (let k = 0; k <= 12; k++) keep.push({ x: (x0 + ((x1 - x0) * k) / 12) * YARD, z: -(y0 + ((y1 - y0) * k) / 12) * YARD, r: 3 });
  // Piedras en la rompiente, de a dos o tres: siempre en el agua o al filo, donde la pelota ya se perdió.
  const r = random(seed + 31);
  const groups = low ? 5 : 9;
  const rocks: { x: number; z: number }[] = [];
  for (let n = 0, tries = 0; n < groups && tries < 3000; tries++) {
    const [x, z] = [hole.x0 + r() * hole.nx, hole.z0 + r() * hole.nz];
    const land = hole.field('land', x, z);
    if (land < 1.5 || land > 6 || toLine(hole, x, z) < 26 || rocks.some((q) => Math.hypot(q.x - x, q.z - z) < 40) || keep.some((q) => Math.hypot(q.x - x, q.z - z) < q.r + 6)) continue;
    rocks.push({ x, z });
    n++;
    const many = low ? 1 : 1 + Math.floor(r() * 2);
    for (let i = 0; i <= many; i++) {
      const [a, d] = [r() * 6.283, i * (1.8 + r() * 1.6)];
      const [qx, qz] = [x + Math.cos(a) * d, z + Math.sin(a) * d];
      const size = (i ? 0.35 : 0.75) + r() * 0.45;
      near.push({ piece: `roca${1 + Math.floor(r() * 3)}`, x: qx, z: qz, y: Math.max(-0.5, hole.height(qx, qz)) - 0.15 * size, turn: r() * 6.283, size });
    }
  }
  const far = scene.far.map(([piece, x, y, turn, size = 1]): Placed => ({ piece, x: x * YARD, y: -1.6, z: -y * YARD, turn: turn * rad, size }));
  return { near, far, keep };
}

// Lo que sale del mar lleva la rompiente en la base y arriba una franja mojada, en dos tonos: apoya en el agua en vez de flotar.
function soaked(from: THREE.MeshLambertMaterial, high: number): THREE.MeshLambertMaterial {
  const mat = from.clone();
  mat.userData = {};
  mat.customProgramCacheKey = () => `golf-wet-${high}`;
  mat.onBeforeCompile = (sh) => {
    sh.uniforms.uTime = air.time;
    VARYING_W(sh);
    sh.fragmentShader = 'varying vec3 vW; uniform float uTime;\n' + sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
  float wave = sin(vW.x * 0.45 + vW.z * 0.35) + 0.6 * sin(vW.x * 1.1 - vW.z * 0.9);
  float tide = vW.y / ${high.toFixed(2)} + 0.35 * wave;
  diffuseColor.rgb *= mix(vec3(0.38, 0.42, 0.56), vec3(1.0), smoothstep(2.9, 3.2, tide) * 0.55 + smoothstep(4.4, 4.7, tide) * 0.45);
  float splash = vW.y - 0.75 - 0.3 * sin(uTime * 0.8 + vW.x * 0.12 + vW.z * 0.1) - 0.28 * sin(vW.x * 1.7 + uTime * 0.5) * sin(vW.z * 1.9 - uTime * 0.4);
`).replace('#include <opaque_fragment>', 'outgoingLight = mix(outgoingLight, vec3(0.90, 0.97, 0.98), 1.0 - smoothstep(-0.12, 0.12, splash));\n#include <opaque_fragment>');
  };
  return mat;
}

export function props(kit: Kit, lay: Layout): THREE.Mesh[] {
  const out: THREE.Mesh[] = [foamRings(kit, [...lay.far, ...lay.near.filter((p) => p.piece.startsWith('roca'))])];
  const mat = kit.solid.clone();
  mat.vertexColors = true;
  // De a manzanas de 90 m: lo que queda fuera de cámara no se dibuja.
  const blocks = new Map<string, Placed[]>();
  for (const p of lay.near) {
    const key = `${Math.floor(p.x / 90)}:${Math.floor(p.z / 90)}`;
    blocks.set(key, [...(blocks.get(key) ?? []), p]);
  }
  const wet = soaked(mat, 1);
  const add = (list: readonly Placed[], name: string, near: boolean): void => {
    const g = assemble(kit.pieces, list);
    if (!g) return;
    const m = new THREE.Mesh(g, near ? mat : wet);
    m.name = name;
    m.castShadow = m.receiveShadow = near;
    if (near) g.computeBoundingSphere();
    m.userData.noInk = !near; // tan lejos la tinta de pantalla ya no llega: alcanza con la pintada
    out.push(m);
  };
  for (const list of blocks.values()) add(list, 'utileria', true);
  add(lay.far, 'islotes', false);
  return out;
}

// La pieza que hace único al Hoyo. `update` recibe el tiempo en segundos.
export async function landmark(hole: Hole, scene: Scene, kit: Kit): Promise<Wonder | null> {
  const l = scene.landmark;
  const m = l && (await model(l.file));
  if (!l || !m) return null;
  if (l.file === 'palafito') return village(l, m, kit);
  if (l.file === 'ballena') return whales(l, m, kit);
  if (l.file === 'puente') return bridges(hole, l, m, kit);
  if (l.file === 'ruinas') {
    const at = (l.parts ?? []).map(([piece, x, y, turn, size = 1]): Placed => ({ piece, x: x * YARD, z: -y * YARD, y: Math.max(-0.2, hole.height(x * YARD, -y * YARD)) - l.sink, turn: turn * rad, size }));
    const avenue = hole.pillars.map((p, i): Placed => ({ piece: p.h > 7 ? 'columna' : 'columna_rota', x: p.x, y: p.y - 0.25, z: p.z, turn: i * 2.4, size: 1.15 }));
    return cluster('ruinas', [...at, ...avenue].map((p, i) => ({ ...p, tint: [0xffffff, 0xf6f0ff, 0xfff6e6][i % 3] })), m, kit);
  }
  if (l.file === 'feria') return fair(hole, l, m, kit);
  if (l.file === 'pulpo') return octopus(l, m, kit);
  if (l.file === 'globos') return balloons(l, m);
  if (l.file === 'club') return clubhouse(hole, l, m, kit);
  if (l.file === 'castillo' || l.file === 'arco' || l.file === 'casa' || l.file === 'caracola' || l.file === 'fosil') return grounded(hole, l, m, kit);
  if (l.file === 'molino') return windmill(hole, l, m);
  const group = new THREE.Group();
  group.name = l.file;
  group.position.set(l.x * YARD, -l.sink, -l.y * YARD);
  group.rotation.y = l.turn * rad;
  group.scale.setScalar(l.size);
  if (l.file === 'faro') return lighthouse(hole, group, m, l.sink);
  const body = new THREE.Mesh(m.geometry, l.file === 'cascada' ? m.material : soaked(m.material, l.file === 'galeon' ? 0.35 : 0.2));
  body.userData.noInk = l.file !== 'cascada';
  group.add(body);
  const foam = l.file === 'cascada' ? null : foamRings(kit, [{ piece: '', x: 0, y: -l.sink / l.size, z: 0, turn: 0, size: 1 }], m.geometry);
  if (foam) {
    foam.position.y = l.sink / l.size; // al nivel del mar
    group.add(foam);
  }
  if (l.file === 'isla-tortuga') {
    // Duerme con palmeras en el lomo; respira tan despacio que recién se nota al rato.
    const top = (x: number, z: number): number => 2.7 + 14.1 * Math.sqrt(Math.max(0, 1 - (x / 24) ** 2 - ((z + 1.8) / 28.2) ** 2));
    const r = random(5);
    const grove: Palm[] = [[-6, 4], [-2, 8], [4, -2], [9, 3], [-9, -8], [1, -12], [6, -14], [-3, -4], [12, -8], [-13, 2]].map(([x, z]) => ({ x, z, y: top(x, z) - 0.4, h: 6 + r() * 3.5, r: 2.6 + r() * 0.8, turn: r() * 6.283 }));
    for (const p of palms(kit, grove, 9)) {
      p.castShadow = p.receiveShadow = false;
      p.userData.noInk = true;
      group.add(p);
    }
    return {
      group,
      update(t) {
        const b = Math.sin(t * 0.55) * MOVE;
        group.position.y = -l.sink + b * 0.35;
        if (foam) foam.position.y = -group.position.y / l.size;
        body.scale.set(1 + b * 0.006, 1 + b * 0.02, 1 + b * 0.006);
      },
    };
  }
  if (l.file === 'galeon') {
    body.rotation.set(-0.05, 0, 0.09); // encallado: escorado y con la proa en alto
    return { group, update: () => undefined };
  }
  // Cascada: el agua baja los escalones de la roca y se va por la corriente.
  body.castShadow = body.receiveShadow = true;
  const S = 34;
  const fall: [y: number, z: number, r: number][] = [[0.735, -0.50, 0.050], [0.735, -0.30, 0.060], [0.715, -0.225, 0.064], [0.60, -0.185, 0.066], [0.575, -0.14, 0.068], [0.555, -0.075, 0.070], [0.41, -0.04, 0.072], [0.385, 0.0, 0.074], [0.365, 0.045, 0.076], [0.225, 0.08, 0.078], [0.200, 0.12, 0.080], [0.175, 0.165, 0.084], [0.04, 0.20, 0.095], [0.028, 0.36, 0.13]];
  const sheet = new THREE.Mesh(ribbon(fall.map(([y, z, r]) => ({ x: 0, y: y * S + 0.25, z: z * S, r: r * S }))), flowMaterial(kit, 9, true));
  sheet.userData.inkSolid = true;
  sheet.name = 'salto';
  group.add(sheet);
  return { group, update: () => undefined };
}
