import * as THREE from 'three';
import { createSparks } from './drift-fx';
import { fxConfig } from './fx-config';
import { createMarkTrail } from './mark-buffer';
import type { MarkTrail } from './mark-buffer';
import { quality } from './quality';
import { createRoadPoint } from './road-surface';
import type { RoadSurface } from './road-surface';
import type { KartFrame } from './scene';
import { createSkidMarks } from './skid-marks';

// Efectos de las ruedas traseras en Derrape (chispas y marcas), con un pool de cada uno para todos los karts.
const WHEEL_RADIUS = 0.2; // m
const MIN_SPEED = 2; // m/s: por debajo no hay dirección de marcha para orientar la marca
const MARK_LIFT = 0.02; // m sobre el asfalto (en los empalmes, el borde a rayas opuesto a la ruta B se dibuja 2 cm más arriba)

export interface WheelTrail {
  marks: MarkTrail;
  x: number; // contacto en el frame anterior
  z: number;
  on: boolean;
  due: number; // chispas pendientes
}
export const createWheelTrail = (): WheelTrail => ({ marks: createMarkTrail(), x: 0, z: 0, on: false, due: 0 });

export function createWheelFx(scene: THREE.Scene) {
  const sparks = createSparks(scene);
  const marks = createSkidMarks(scene);
  const contact = createRoadPoint();
  const left = createRoadPoint();
  const right = createRoadPoint();

  return {
    // `wheel`: nodo de la rueda con su matriz de mundo al día; `up`: eje Y del plano del kart. `touching`: el kart está en el piso.
    wheel(t: WheelTrail, f: KartFrame, road: RoadSurface, wheel: THREE.Object3D, up: ArrayLike<number>, touching: boolean, dt: number): void {
      const speed = Math.hypot(f.vx, f.vz);
      const on = f.drifting && touching && !f.airborne && !f.respawning && speed > MIN_SPEED;
      if (on) {
        const m = wheel.matrixWorld.elements;
        const x = m[12] - up[4] * WHEEL_RADIUS;
        const z = m[14] - up[6] * WHEEL_RADIUS;
        road.at(contact, f.branch, f.hint, x, z);
        const hw = fxConfig.markWidth / 2;
        const nx = (f.vz / speed) * hw;
        const nz = (-f.vx / speed) * hw;
        road.at(left, f.branch, f.hint, x + nx, z + nz);
        road.at(right, f.branch, f.hint, x - nx, z - nz);
        if (contact.ok && left.ok && right.ok) {
          marks.extend(t.marks, x + nx, left.y + MARK_LIFT, z + nz, x - nx, right.y + MARK_LIFT, z - nz);
          t.due = f.driftLevel >= 1 ? t.due + fxConfig.sparkRate * quality.particleScale * dt : 0;
          while (t.due >= 1) {
            t.due -= 1;
            // Repartidas en lo que avanzó la rueda: si no, salen en grupos.
            const back = t.on ? Math.random() : 0;
            const dx = (t.x - x) * back;
            const dz = (t.z - z) * back;
            if (Math.abs(dx) + Math.abs(dz) > 3) continue; // salto de posición
            sparks.emit(x + dx, z + dz, contact, contact.y + contact.gx * dx + contact.gz * dz, f.driftLevel, f.vx, f.vz);
          }
          t.x = x;
          t.z = z;
          t.on = true;
          return;
        }
      }
      if (t.on) marks.cut(t.marks);
      t.on = false;
      t.due = 0;
    },
    update(dt: number): void {
      sparks.update(dt);
      marks.update(dt);
    },
    clear(): void {
      sparks.clear();
      marks.clear();
    },
  };
}
