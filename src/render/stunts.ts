import * as THREE from 'three';
import { BELL, createHazardPose, hazardAt } from '../sim/hazards';
import { SHOULDER_W, WALL_T } from '../sim/track';
import type { Hazard, Track } from '../sim/track';
import { liveMaterial, loadLive } from './live-model';
import { createRoadPoint, createRoadSurface } from './road-surface';

// Rampas con truco y Peligros de la recta final (R-01): campana en Nave Quemada, camión de reparto en Kuro City.
// Piezas de Sculta (art/models/r01), una geometría y un material cada una. Los Peligros se mueven con el reloj de la
// Carrera, con la misma cuenta que la sim: lo que se ve es lo que choca.
interface Theme {
  ramp: string;
  a: number; // colores de las rayas del cruce
  b: number;
  bell: string; // péndulo y de dónde cuelga
  gibbet: string;
  truck: string; // lo que cruza y de dónde sale
  gate: string;
  crab?: boolean; // cruza de costado, mirando siempre a los karts que llegan
}
const THEMES: Record<string, Theme> = {
  'nave-quemada': { ramp: 'ramp', a: 0xffb01f, b: 0x2a1c14, bell: 'bell_pendulum', gibbet: 'bell_gibbet', truck: 'kuro/truck', gate: 'kuro/truck_gate' },
  'kuro-city': { ramp: 'kuro/ramp', a: 0xffa51a, b: 0x120e24, bell: 'bell_pendulum', gibbet: 'bell_gibbet', truck: 'kuro/truck', gate: 'kuro/truck_gate' },
  'bahia-coral': { ramp: 'bahia/ramp', a: 0xff6a4d, b: 0xfff0cf, bell: 'bahia/anchor', gibbet: 'bahia/gibbet', truck: 'bahia/crab', gate: 'bahia/den', crab: true },
};
const RAMP_LEN = 10; // m, medidas de los modelos
const RAMP_W = 6;
const RAMP_H = 1.6;
const STRIPE = 1.5; // m, paso de las rayas pintadas donde cruza un Peligro
const STRIPE_HALF = 2.4; // m a lo largo

export interface Stunts {
  group: THREE.Group;
  update(raceTime: number, dt: number): void;
  dispose(): void;
}

export async function createStunts(id: string, track: Track): Promise<Stunts | null> {
  const theme = THEMES[id];
  if (!theme || (!track.ramps.length && !track.hazards.length)) return null;
  const has = (kind: Hazard['kind']): boolean => track.hazards.some((h) => h.kind === kind);
  const load = (name: string, on: boolean): Promise<THREE.BufferGeometry | null> => (on ? loadLive(name) : Promise.resolve(null));
  const [rampGeo, gibbet, bell, truckGeo, gate] = await Promise.all([
    load(theme.ramp, track.ramps.length > 0), load(theme.gibbet, has('bell')), load(theme.bell, has('bell')), load(theme.truck, has('truck')), load(theme.gate, has('truck')),
  ]);
  const group = new THREE.Group();
  group.name = 'stunts';
  const clock = { value: 0 };
  const mat = liveMaterial('still', clock);
  const walk = theme.crab ? liveMaterial('crab', clock) : null;
  const own: THREE.BufferGeometry[] = []; // las de los modelos quedan en caché
  const add = (geo: THREE.BufferGeometry, name: string, parent: THREE.Object3D = group): THREE.Mesh => {
    const m = Object.assign(new THREE.Mesh(geo, mat), { name });
    m.castShadow = m.receiveShadow = true;
    parent.add(m);
    return m;
  };

  // Rampas: cada vértice se apoya en la Pista (con peralte y todo) para que la chapa coincida con la superficie de la sim.
  const surface = createRoadSurface(id, track);
  const point = createRoadPoint();
  if (rampGeo) {
    for (const r of track.ramps) {
      const geo = rampGeo.clone();
      own.push(geo);
      const pos = geo.attributes.position as THREE.BufferAttribute;
      const nor = geo.attributes.normal as THREE.BufferAttribute;
      const len = r.s1 - r.s0;
      const n = track.samples.length;
      for (let i = 0; i < pos.count; i++) {
        const along = (-pos.getZ(i) * len) / RAMP_LEN; // el modelo mira a -Z
        const lat = r.lateral - (pos.getX(i) * r.w) / RAMP_W;
        const f = ((r.s0 + along) / track.length) * n;
        const a = track.samples[Math.floor(f) % n];
        const b = track.samples[(Math.floor(f) + 1) % n];
        const u = f - Math.floor(f);
        const mix = (p: number, q: number): number => p + (q - p) * u;
        const tx = mix(a.tx, b.tx);
        const tz = mix(a.tz, b.tz);
        const base = mix(a.y, b.y) - lat * Math.tan(mix(a.bank, b.bank));
        pos.setXYZ(i, mix(a.x, b.x) + tz * lat, base + (pos.getY(i) * r.h) / RAMP_H, mix(a.z, b.z) - tx * lat);
        const [nx, ny, nz] = [nor.getX(i), nor.getY(i), nor.getZ(i)];
        nor.setXYZ(i, -nx * tz - nz * tx, ny, nx * tx - nz * tz);
      }
      geo.computeBoundingSphere();
      add(geo, 'ramp');
    }
  }

  // Peligros.
  const flat = new THREE.MeshBasicMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  const shade = new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.38, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const lampMats: THREE.MeshBasicMaterial[] = [0, 1].map(() => new THREE.MeshBasicMaterial({ color: 0xffa51a }));
  const LAMP_ON = new THREE.Color(0xff5a12).multiplyScalar(1.4);
  const LAMP_OFF = new THREE.Color(0x4a2410);
  const lampGeo = new THREE.CylinderGeometry(0.24, 0.27, 0.42, 10);
  const blobGeo = new THREE.CircleGeometry(BELL.radius * 1.05, 24).rotateX(-Math.PI / 2);
  own.push(lampGeo, blobGeo);
  const moving: { h: Hazard; body: THREE.Object3D; blob: THREE.Mesh | null; yaw: number }[] = [];

  for (const h of track.hazards) {
    const yaw = Math.atan2(h.tx, h.tz) + Math.PI; // el modelo mira a -Z: hacia adelante en la Pista
    // Rayas en el piso, de borde a borde: por acá cruza.
    const pos: number[] = [];
    const col: number[] = [];
    const hint = track.samples.findIndex((s) => s.s === h.s);
    const put = (along: number, lat: number): number[] => {
      const x = h.x + h.tx * along + h.tz * lat;
      const z = h.z + h.tz * along - h.tx * lat;
      surface.at(point, 0, hint, x, z);
      return [x, point.y + 0.015, z];
    };
    const [ca, cb] = [new THREE.Color(theme.a), new THREE.Color(theme.b)];
    for (const end of [-1, 1]) {
      const a0 = end * STRIPE_HALF - 0.35;
      const a1 = end * STRIPE_HALF + 0.35;
      const n = Math.round((h.half * 2) / (STRIPE / 2));
      for (let i = 0; i < n; i++) {
        const l0 = -h.half + (i * 2 * h.half) / n;
        const l1 = l0 + (2 * h.half) / n;
        const q = [put(a0, l0), put(a1, l0), put(a1, l1), put(a0, l1)];
        for (const k of [0, 1, 2, 0, 2, 3]) pos.push(...q[k]);
        const c = i % 2 ? ca : cb;
        for (let k = 0; k < 6; k++) col.push(c.r, c.g, c.b);
      }
    }
    const lines = new THREE.BufferGeometry();
    lines.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lines.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    lines.computeVertexNormals();
    own.push(lines);
    const paint = Object.assign(new THREE.Mesh(lines, flat), { name: 'hazard-lines' });
    paint.userData.noInk = true;
    group.add(paint);

    if (h.kind === 'bell' && bell) {
      if (gibbet) {
        const g = add(gibbet, 'gibbet');
        g.position.set(h.x, h.y, h.z);
        g.rotation.y = yaw;
      }
      const body = add(bell, 'pendulum');
      body.position.set(h.x, h.y + BELL.pivot, h.z);
      body.frustumCulled = false;
      const blob = Object.assign(new THREE.Mesh(blobGeo, shade), { name: 'bell-shadow' });
      group.add(blob);
      moving.push({ h, body, blob, yaw });
    }
    if (h.kind === 'truck' && truckGeo) {
      const face = h.half + SHOULDER_W + WALL_T + (theme.crab ? 0.75 : 0.05);
      for (const side of [1, -1]) {
        if (!gate) break;
        const g = new THREE.Group();
        g.position.set(h.x + h.tz * side * face, h.y, h.z - h.tx * side * face);
        g.rotation.y = Math.atan2(-side * h.tz, side * h.tx) + Math.PI; // la boca mira a la Pista
        add(gate, 'truck-gate', g);
        [-1.75, 1.75].forEach((x, i) => {
          const lamp = Object.assign(new THREE.Mesh(lampGeo, lampMats[i]), { name: 'truck-lamp' });
          lamp.position.set(x, theme.crab ? 4.12 : 4.5, theme.crab ? -0.05 : -0.1);
          g.add(lamp);
        });
        group.add(g);
      }
      const body = add(truckGeo, 'truck');
      if (walk) body.material = walk;
      moving.push({ h, body, blob: null, yaw });
    }
  }

  const pose = createHazardPose();
  return {
    group,
    update(raceTime, dt): void {
      clock.value += dt;
      for (const m of moving) {
        const { h, body, blob } = m;
        hazardAt(h, raceTime, pose);
        if (h.kind === 'bell') {
          body.rotation.set(0, m.yaw, -pose.angle, 'YXZ');
          if (blob) {
            const lat = Math.max(-h.half, Math.min(h.half, pose.lat));
            blob.position.set(h.x + h.tz * lat, h.y + 0.05, h.z - h.tx * lat);
            blob.scale.setScalar(1 - pose.y * 0.12);
          }
          continue;
        }
        const bump = pose.out ? Math.abs(Math.sin(raceTime * 13)) * 0.05 : 0;
        body.position.set(h.x + h.tz * pose.lat, h.y + bump, h.z - h.tx * pose.lat);
        body.rotation.y = theme.crab ? Math.atan2(h.tx, h.tz) : Math.atan2(pose.dir * h.tz, -pose.dir * h.tx) + Math.PI;
        body.visible = pose.out;
        const beat = Math.floor(raceTime * 7) % 2;
        lampMats.forEach((l, i) => l.color.copy(pose.warn && beat === i ? LAMP_ON : LAMP_OFF));
      }
    },
    dispose(): void {
      own.forEach((g) => g.dispose());
      [mat, flat, shade, ...lampMats].forEach((x) => x.dispose());
      walk?.dispose();
    },
  };
}
