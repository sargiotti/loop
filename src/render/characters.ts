import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { loadModel } from './models';

// Personajes (C-02): public/models/characters/<id>.glb, hechos con tools/personaje.py. Malla `body` con esqueleto (torso, brazos y
// antebrazos; ver rider-rig) y `head` rígida con pivote en el cuello, ya en el espacio del kart.
export const CHARACTERS = ['brian', 'miss-turbo', 'nona', 'salaryman', 'cangrejo', 'buitre', 'fray', 'kitsu'] as const;
export type CharacterId = (typeof CHARACTERS)[number];
export const isCharacter = (v: unknown): v is CharacterId => CHARACTERS.includes(v as CharacterId);

const cache = new Map<CharacterId, Promise<THREE.Group>>();
export async function loadCharacter(id: CharacterId): Promise<THREE.Group> {
  let p = cache.get(id);
  if (!p) {
    p = loadModel(`characters/${id}.glb`).catch((e) => {
      cache.delete(id); // la próxima carga vuelve a intentar
      throw e;
    });
    cache.set(id, p);
  }
  const g = cloneSkinned(await p) as THREE.Group; // cada kart con su propio esqueleto
  g.name = 'rider';
  return g;
}
