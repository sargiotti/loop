// Cámara del golf: siempre va hacia un encuadre pedido, con retardo suave, y nunca se mete en el suelo.
import * as THREE from 'three';
import { smooth } from '../sim/hole';
import type { Hole } from '../sim/hole';

// Un río de nube que vuela (o su acueducto): la cámara que se le mete adentro sube hasta quedar por encima.
function overFlumes(hole: Hole, pos: THREE.Vector3): void {
  for (const { pts, r } of hole.flumes) {
    let [best, top] = [Infinity, 0];
    for (const p of pts) {
      const d = Math.hypot(pos.x - p.x, pos.z - p.z);
      if (d < best) [best, top] = [d, p.y + 2.4];
    }
    if (pos.y < top && pos.y > top - 7) pos.y += (top - pos.y) * smooth(r + 4.5, r + 1.5, best);
  }
}

// Por los ríos de nube y los caminitos la cámara va sobre el mismo recorrido, `back` metros atrás de la pelota y mirando `ahead` adelante:
// en línea recta, en las vueltas se metía en la montaña.
type Spot = [x: number, y: number, z: number];
export function followPath(paths: readonly (readonly { x: number; y: number; z: number }[])[], b: { x: number; y: number; z: number }, back: number, ahead: number): [from: Spot, to: Spot] | null {
  let [best, line, at] = [Infinity, paths[0], 0];
  for (const pts of paths) {
    pts.forEach((p, i) => {
      const d = Math.hypot(p.x - b.x, p.y - b.y, p.z - b.z);
      if (d < best) [best, line, at] = [d, pts, i];
    });
  }
  if (!line || best > 9) return null;
  const walk = (dir: 1 | -1, far: number): Spot => {
    let [x, y, z] = [b.x, b.y, b.z];
    for (let i = at + dir, end = false; far > 0 && !end; i += dir) {
      end = !line[i]; // pasada la punta, sigue derecho
      const [p, q] = end ? [line[i - dir], line[i - 2 * dir]] : [line[i], { x, y, z }];
      const [dx, dy, dz] = [p.x - q.x, p.y - q.y, p.z - q.z];
      const l = Math.hypot(dx, dy, dz) || 1;
      const k = end ? far / l : Math.min(1, far / l);
      [x, y, z] = [x + dx * k, y + dy * k, z + dz * k];
      far -= l * k;
    }
    return [x, y, z];
  };
  return [walk(-1, back), walk(1, ahead)];
}

export function createGolfCamera(camera: THREE.PerspectiveCamera) {
  const pos = new THREE.Vector3();
  const look = new THREE.Vector3();
  const wantPos = new THREE.Vector3();
  const wantLook = new THREE.Vector3();
  let cut = true;
  return {
    want(p: readonly [number, number, number], l: readonly [number, number, number]): void {
      wantPos.set(...p);
      wantLook.set(...l);
    },
    cut(): void {
      cut = true;
    },
    update(dt: number, hole: Hole, follow: number, turn: number, fov: number): void {
      const a = cut ? 1 : 1 - Math.exp(-follow * dt);
      const b = cut ? 1 : 1 - Math.exp(-turn * dt);
      pos.lerp(wantPos, a);
      look.lerp(wantLook, b);
      pos.y = Math.max(pos.y, hole.height(pos.x, pos.z) + 0.55, 0.6);
      if (hole.flumes.length) overFlumes(hole, pos);
      for (const p of hole.blocks) { // tampoco se mete adentro de un edificio: lo rodea
        const d = Math.hypot(pos.x - p.x, pos.z - p.z);
        if (d > p.r + 0.9 || d < 1e-3 || pos.y > p.top + 0.8 || pos.y < p.base - 0.8) continue;
        pos.x = p.x + ((pos.x - p.x) / d) * (p.r + 0.9);
        pos.z = p.z + ((pos.z - p.z) / d) * (p.r + 0.9);
      }
      camera.position.copy(pos);
      camera.lookAt(look);
      const f = cut ? fov : camera.fov + (fov - camera.fov) * (1 - Math.exp(-4 * dt));
      if (Math.abs(f - camera.fov) > 0.01) {
        camera.fov = f;
        camera.updateProjectionMatrix();
      }
      cut = false;
    },
  };
}
