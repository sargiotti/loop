import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { getTrack } from '../tracks';
import { createRoadPoint, createRoadSurface } from './road-surface';
import { createRoadMesh } from './track-mesh';

// P-03a: la altura visual con la que se apoyan karts y sombras es la del asfalto dibujado.
const track = getTrack('nave-quemada');
const road = createRoadMesh(track);
road.updateMatrixWorld(true);
const surface = createRoadSurface('nave-quemada', track);
const p = createRoadPoint();
const ray = new THREE.Raycaster();
const drawn = (x: number, y: number, z: number): number => {
  ray.set(new THREE.Vector3(x, y + 1, z), new THREE.Vector3(0, -1, 0));
  return ray.intersectObject(road, true)[0].point.y;
};

describe('P-03a: altura visual del asfalto', () => {
  it('Pista gris: coincide con el asfalto del modelo', async () => {
    const fs = await import('node:fs' as string); // `as string`: el proyecto no trae los tipos de node
    const glb = fs.readFileSync('public/models/test-loop.glb');
    const json = JSON.parse(glb.subarray(20, 20 + glb.readUInt32LE(12)).toString());
    const mesh = json.meshes[json.nodes.find((n: { name: string }) => n.name === 'asphalt').mesh];
    const top = json.accessors[mesh.primitives[0].attributes.POSITION].max[1];
    const grey = getTrack('test-loop');
    createRoadSurface('test-loop', grey).at(p, 0, 50, grey.samples[50].x, grey.samples[50].z);
    expect(p.y).toBeCloseTo(top, 4);
  });

  it.each([[0, 'principal'], [1, 'roseton'], [2, 'galeria']])('Nave Quemada, rama %i (%s): coincide con la malla', (branch) => {
    const br = track.branches[branch];
    const errors: number[] = [];
    for (let i = 0; i < br.samples.length; i += 3) {
      const sm = br.samples[i];
      for (const lat of [-0.3, 0, 0.3]) {
        const x = sm.x + sm.tz * sm.w * lat + sm.tx * 0.3; // 0,3 m adelante: el rayo no cae justo en una junta de la malla
        const z = sm.z - sm.tx * sm.w * lat + sm.tz * 0.3;
        surface.at(p, branch, i, x, z);
        if (p.ok) errors.push(Math.abs(p.y - drawn(x, p.y, z)));
      }
    }
    // 98 %: en la boca de un empalme hay 1 a 3 m en los que una losa pisa a la otra.
    errors.sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length * 0.98)]).toBeLessThan(0.02);
  }, 20_000);
});
