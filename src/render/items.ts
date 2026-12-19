import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createBoxes } from '../sim/items';
import type { Track } from '../sim/track';

const BOX_SIZE = 1.1; // m de lado
const FLOAT_HEIGHT = 1.0; // m sobre el asfalto
const SPIN_RATE = 1.6; // rad/s

// Cajas de Ítems: cubos biselados ámbar emisivos, girando y flotando; apagadas, invisibles.
export function createItemsRender(scene: THREE.Scene, track: Track) {
  const geo = new RoundedBoxGeometry(BOX_SIZE, BOX_SIZE, BOX_SIZE, 3, 0.15);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff8a00, emissiveIntensity: 0.9, roughness: 0.4 });
  const meshes = createBoxes(track).map((b) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(b.x, FLOAT_HEIGHT, b.z);
    scene.add(m);
    return m;
  });
  let time = 0;
  return {
    update(active: boolean[], dt: number): void {
      time += dt;
      meshes.forEach((m, i) => {
        m.visible = active[i] === true;
        m.rotation.y = time * SPIN_RATE + i;
        m.rotation.x = 0.4;
        m.position.y = FLOAT_HEIGHT + 0.15 * Math.sin(time * 2.2 + i);
      });
    },
  };
}
