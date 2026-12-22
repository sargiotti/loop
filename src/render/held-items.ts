import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { ItemKind } from '../sim/items';
import { paintGeometry } from './baked-model';

// Ítem en el puño del Personaje (V-01): los mismos tres dibujos del HUD, grandes y simples para que se lean de lejos.
// Una geometría por Ítem y un solo material para todos los karts.
type Part = [THREE.BufferGeometry, number];
const PARTS: Record<ItemKind, () => Part[]> = {
  bolt: () => [
    [new THREE.CylinderGeometry(0.15, 0.15, 0.085, 6).rotateX(Math.PI / 2), 0x3fae5a],
    [new THREE.CylinderGeometry(0.125, 0.125, 0.1, 6).rotateX(Math.PI / 2), 0x8fe0a0],
    [new THREE.CylinderGeometry(0.06, 0.06, 0.108, 10).rotateX(Math.PI / 2), 0x2b2926],
  ],
  nitro: () => [
    [new THREE.CylinderGeometry(0.075, 0.075, 0.23, 10), 0x3f9bff],
    [new THREE.CylinderGeometry(0.079, 0.079, 0.07, 10), 0xf3e9d8],
    [new THREE.CylinderGeometry(0.035, 0.07, 0.04, 10).translate(0, 0.135, 0), 0x3f9bff],
    [new THREE.CylinderGeometry(0.028, 0.028, 0.05, 8).translate(0, 0.175, 0), 0xd9cdb9],
  ],
  oil: () => [
    [new THREE.BoxGeometry(0.18, 0.21, 0.12), 0xf4c20d],
    [new THREE.BoxGeometry(0.188, 0.025, 0.128).translate(0, 0.08, 0), 0x2b2926],
    [new THREE.BoxGeometry(0.188, 0.025, 0.128).translate(0, -0.08, 0), 0x2b2926],
    [new THREE.CylinderGeometry(0.018, 0.03, 0.1, 6).rotateZ(-0.5).translate(0.07, 0.14, 0), 0xd9cdb9],
  ],
};

const cache = new Map<ItemKind, THREE.BufferGeometry>();
let material: THREE.MeshToonMaterial | undefined;

export function createHeldItem(kind: ItemKind): THREE.Mesh {
  let geo = cache.get(kind);
  if (!geo) {
    const parts = PARTS[kind]().map(([g, hex]) => paintGeometry(g, new THREE.Color(hex)));
    geo = mergeGeometries(parts);
    cache.set(kind, geo);
  }
  material ??= new THREE.MeshToonMaterial({ vertexColors: true });
  const m = new THREE.Mesh(geo, material);
  m.name = `held-${kind}`;
  m.userData.ownLook = true; // el acabado del kart le borraría los colores
  m.castShadow = true;
  m.visible = false;
  return m;
}
