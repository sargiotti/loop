import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getTrack } from '../tracks';
import { getNaveTerrain } from './terrain';
import { createRoadMesh } from './track-mesh';
import { createClearanceCheck } from './clearance';

// B-02e: ninguna malla visible entra al volumen de paso del kart (calzada + banquina, 0,15 a 3 m), en ninguna rama.
// Acá: carretera (muros, faldones, vigas, pads) y terreno (con el techo y los portales de la cripta). La ambientación
// (modelos .glb) se revisa en el navegador con `?clearance` (DEV).
describe('B-02e: gálibo de Nave Quemada', () => {
  it('la carretera y el terreno no tapan la calzada en ninguna rama', () => {
    const track = getTrack('nave-quemada');
    const terrain = getNaveTerrain(track);
    const road = createRoadMesh(track, terrain);
    const { ground } = terrain.mesh(4, new THREE.Texture());
    const hits = createClearanceCheck(track).check([road, ground], (o) => o.name === 'gores', 20);
    expect(hits.map((h) => `${h.object} en ${h.branch} s ${h.s} lat ${h.lat}`)).toEqual([]);
  }, 20000);
  it('el chequeo detecta una pieza atravesada en la calzada', () => {
    const track = getTrack('nave-quemada');
    const sm = track.samples[100];
    const box = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1));
    box.position.set(sm.x, sm.y + 1, sm.z);
    box.name = 'caja';
    expect(createClearanceCheck(track).check([box]).length).toBeGreaterThan(0);
  });
});
