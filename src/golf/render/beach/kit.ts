// Juego de piezas de Bahía Tortuga (G-03): texturas pintadas y modelos que se bajan una sola vez, quedan en memoria y comparten todos los
// Hoyos. Lo marcado con `shared` no se libera al cambiar de Hoyo. Se arman con tools/golf/playa.py y playa_texturas.py.
import * as THREE from 'three';
import { loadModel } from '../../../render/models';

export const reduced = typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
export const MOVE = reduced ? 0.2 : 1; // cuánto se mueve lo que solo adorna

// Lo que comparten todos los materiales de la playa. `wind`: dirección en x y z, fuerza en y.
export const air = {
  time: { value: 0 },
  wind: { value: new THREE.Vector3(1, 0.4, 0) },
};
export const SUN = new THREE.Vector3(-60, 95, 40).normalize(); // hacia el sol, igual que la luz de la escena; cada Pista pone el suyo antes de armar el Hoyo

export const shared = <T extends { userData: Record<string, unknown> }>(o: T): T => {
  o.userData.shared = true;
  return o;
};

// Colores del suelo de una Pista. `sand` es lo que queda pelado en el borde: arena en la playa, tierra roja en el cañón.
export interface Palette { rough: number; semi: number; fairway: number; green: number; fringe: number; sand: number; bunker: number; bed: number; tee: number }
export const BEACH_PALETTE: Palette = {
  rough: 0x5cb068, semi: 0x74c173, fairway: 0x98d98c, green: 0xb6e8a8, fringe: 0x82ca80, sand: 0xf5f3f1, bunker: 0xfcfaf7, bed: 0x9fe0cf, tee: 0xa8de9b,
};
export interface Kit {
  palette: Palette;
  through: THREE.Color; // color de la luz que atraviesa las hojas
  leaves: THREE.Texture; // atlas de hojas y matas
  grass: THREE.Texture;
  sand: THREE.Texture;
  foam: THREE.Texture; // R encaje de espuma, G red de luz, B ruido
  pieces: Map<string, THREE.BufferGeometry>;
  solid: THREE.MeshLambertMaterial;
  roca?: THREE.Texture; // piedra de las paredes, en las Pistas de mesetas
}

// Rincones del atlas de plantas: [x, y, ancho, alto] sobre 1024, contados desde arriba.
const CELLS = {
  palma: [4, 4, 376, 1016], hibisco: [388, 4, 312, 312], redonda: [708, 4, 312, 312], duna: [388, 324, 312, 312], espigas: [708, 324, 312, 312],
  pasto: [388, 644, 312, 184], flores: [708, 644, 312, 184], penca: [388, 836, 312, 184], guia: [708, 836, 312, 184],
  copa: [4, 4, 376, 376], copa2: [4, 388, 376, 376], tuna: [4, 768, 376, 252], // solo en el atlas del cañón
} as const;
export type Cell = keyof typeof CELLS;
export const cell = (name: Cell): [u: number, v: number, w: number, h: number] => {
  const [x, y, w, h] = CELLS[name];
  return [x / 1024, 1 - (y + h) / 1024, w / 1024, h / 1024];
};

const loader = new THREE.TextureLoader();
export function texture(file: string, color: boolean, plain: readonly [number, number, number, number]): Promise<THREE.Texture> {
  const setup = (t: THREE.Texture): THREE.Texture => {
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    else t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 4;
    return shared(t);
  };
  // Sin red el Hoyo se juega igual, con colores lisos.
  return loader.loadAsync(`${import.meta.env.BASE_URL}models/golf/${file}`).then(setup, () => {
    const t = new THREE.DataTexture(new Uint8Array(plain), 1, 1);
    t.needsUpdate = true;
    return setup(t);
  });
}

// Las piezas vienen con números enteros para pesar menos: acá pasan a metros, listas para juntarlas.
function unpack(m: THREE.Mesh): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const a = m.geometry.getAttribute(name);
    const out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  g.setIndex(m.geometry.index!.clone());
  m.updateWorldMatrix(true, false);
  g.applyMatrix4(m.matrixWorld);
  g.computeBoundingBox();
  m.geometry.dispose();
  return shared(g);
}

export interface Model { geometry: THREE.BufferGeometry; material: THREE.MeshLambertMaterial; pieces: Map<string, THREE.BufferGeometry> }
const models = new Map<string, Promise<Model | null>>();
export function model(file: string): Promise<Model | null> {
  let p = models.get(file);
  if (!p) {
    p = loadModel(`golf/${file}.glb`).then((root) => {
      const pieces = new Map<string, THREE.BufferGeometry>();
      let map: THREE.Texture | null = null;
      root.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        map ??= (m.material as THREE.MeshStandardMaterial).map;
        pieces.set(m.name, unpack(m));
      });
      if (map) shared(map as THREE.Texture).anisotropy = 4;
      const material = shared(new THREE.MeshLambertMaterial({ map }));
      return { geometry: [...pieces.values()][0], material, pieces };
    }).catch(() => {
      models.delete(file); // se vuelve a intentar en el próximo Hoyo
      return null;
    });
    models.set(file, p);
  }
  return p;
}

let kit: Promise<Kit> | null = null;
export function loadKit(): Promise<Kit> {
  return (kit ??= Promise.all([
    texture('plantas.webp', true, [96, 160, 80, 255]), texture('pasto.webp', false, [128, 128, 128, 255]),
    texture('arena.webp', false, [128, 128, 128, 255]), texture('espuma.webp', false, [40, 0, 128, 255]), model('playa'),
  ]).then(([leaves, grass, sand, foam, playa]) => {
    if (!playa) kit = null;
    return { palette: BEACH_PALETTE, through: new THREE.Color().setRGB(0.55, 0.62, 0.16, THREE.LinearSRGBColorSpace), leaves, grass, sand, foam, pieces: playa?.pieces ?? new Map(), solid: playa?.material ?? shared(new THREE.MeshLambertMaterial()) };
  }));
}

export interface Placed { piece: string; x: number; y: number; z: number; turn: number; size: number; tilt?: number; tint?: number }
// Muchas piezas quietas en una sola malla: se dibujan de una vez.
export function assemble(pieces: Map<string, THREE.BufferGeometry>, list: readonly Placed[]): THREE.BufferGeometry | null {
  const parts = list.filter((p) => pieces.has(p.piece));
  if (!parts.length) return null;
  let [nv, ni] = [0, 0];
  for (const p of parts) {
    const g = pieces.get(p.piece)!;
    nv += g.attributes.position.count;
    ni += g.index!.count;
  }
  const [pos, nor, uv, col, idx] = [new Float32Array(nv * 3), new Float32Array(nv * 3), new Float32Array(nv * 2), new Float32Array(nv * 3), new Uint32Array(ni)];
  const [m, q, e, v, s, c] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Euler(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Color()];
  let [a, b] = [0, 0];
  for (const p of parts) {
    const g = pieces.get(p.piece)!;
    m.compose(v.set(p.x, p.y, p.z), q.setFromEuler(e.set(p.tilt ?? 0, p.turn, 0, 'YXZ')), s.setScalar(p.size));
    const [gp, gn, gu] = [g.attributes.position, g.attributes.normal, g.attributes.uv];
    c.set(p.tint ?? 0xffffff);
    for (let i = 0; i < gp.count; i++) {
      v.fromBufferAttribute(gp, i).applyMatrix4(m).toArray(pos, (a + i) * 3);
      v.fromBufferAttribute(gn, i).applyQuaternion(q).toArray(nor, (a + i) * 3);
      uv[(a + i) * 2] = gu.getX(i);
      uv[(a + i) * 2 + 1] = gu.getY(i);
      c.toArray(col, (a + i) * 3);
    }
    const gi = g.index!;
    for (let i = 0; i < gi.count; i++) idx[b + i] = gi.getX(i) + a;
    a += gp.count;
    b += gi.count;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  return out;
}
