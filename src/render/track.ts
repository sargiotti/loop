import * as THREE from 'three';
import { loadModel } from './models';
import { createRoadMesh } from './track-mesh';
import { createTerrain, getNaveTerrain, terrainCell } from './terrain';
import { quality } from './quality';
import { createKuroRoad } from './kuro-road';
import { createBahiaRoad } from './bahia-road';
import { createIslaRoad } from './isla-road';
import type { Track } from '../sim/track';

// Pista 3D todavía sin ambientación: la carretera sobre un piso cuadriculado cada 10 m, para juzgar escala y velocidad.
function createGreybox(track: Track): THREE.Group {
  const terrain = createTerrain(track);
  const group = createRoadMesh(track, terrain);
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#8b8f98';
  g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#747983';
  g.lineWidth = 8;
  g.strokeRect(0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.1, 0.1); // las uv del terreno están en metros
  tex.anisotropy = 8;
  const { ground, under } = terrain.mesh(terrainCell(quality.level === 'low'), tex);
  group.add(ground, under);
  return group;
}

// Malla visual de la Pista (A-04): public/models/test-loop.glb, generado por
// art/models/build-track.mjs desde src/tracks/test-loop.json (mismas muestras que la simulación).
// Las Pistas 3D (formato 2, `track.branches` con altura) se arman en código desde las muestras de la sim.
export async function createTrackMesh(id: string, track: Track): Promise<THREE.Group> {
  if (id === 'nave-quemada') return createRoadMesh(track, getNaveTerrain(track));
  if (id === 'kuro-city') return createKuroRoad(track);
  if (id === 'bahia-coral') return createBahiaRoad(track);
  if (id === 'isla-muestra') return createIslaRoad(track);
  if (id !== 'test-loop') return createGreybox(track);
  const group = await loadModel('test-loop.glb');
  group.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (mat.name === 'grass') {
      // Empuja el pasto hacia atrás en profundidad: refuerzo contra el parpadeo de lejos.
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = 4;
      mat.polygonOffsetUnits = 4;
    }
  });
  return group;
}
