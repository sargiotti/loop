import { describe, expect, it } from 'vitest';
import { audioConfig as c } from './audio-config';
import { createKartTracker, gearRpm, stepGear } from './drive-logic';
import type { DriveEvent, DriveInput } from './drive-logic';

const still: DriveInput = {
  x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, speed: 0, accelLong: 0, drifting: false, driftLevel: 0, boosting: false, nitro: false,
  impact: 0, offTrack: false, airborne: false, respawning: false, spinning: false,
};
const DT = 1 / 60;

// Pasa `seconds` de frames por un kart que avanza en z y devuelve los eventos. `at(t)` cambia lo que haga falta.
function run(seconds: number, at: (t: number) => Partial<DriveInput>, dt = DT): [DriveEvent, number][] {
  const events: [DriveEvent, number][] = [];
  const tr = createKartTracker();
  let z = 0;
  for (let i = 0; i * dt < seconds; i++) {
    const f = { ...still, speed: 20, vz: 20, ...at(i * dt) };
    z += f.vz * dt;
    tr.update({ ...f, z: z + f.z }, dt, c, (kind, v) => events.push([kind, v]));
  }
  return events;
}
const names = (e: [DriveEvent, number][]): DriveEvent[] => e.map(([k]) => k);
// `impact` como en la sim: salta y decae.
const bump = (t: number, t0: number, v: number): number => (t < t0 ? 0 : v * Math.exp(-35 * (t - t0)));

describe('motor a velocidad sostenida', () => {
  it('pasa a segundo plano a los pocos segundos y vuelve enseguida al derrapar', () => {
    const tr = createKartTracker();
    const go = (seconds: number, f: Partial<DriveInput>): void => {
      for (let i = 0; i < seconds * 60; i++) tr.update({ ...still, speed: 28, vz: 0, ...f }, DT, c, () => {});
    };
    go(6, { accelLong: 0 });
    expect(tr.cruise).toBeGreaterThan(0.9);
    go(0.5, { drifting: true });
    expect(tr.cruise).toBeLessThan(0.1);
  });
});

describe('marchas', () => {
  it('el tono crece dentro de cada marcha y cae al subir', () => {
    let gear = 0;
    let last = -1;
    const shifts: number[] = [];
    for (let v = 0; v < 45; v += 0.1) {
      const g = stepGear(gear, v, c);
      const rpm = gearRpm(g, v, c);
      if (g === gear) expect(rpm).toBeGreaterThan(last);
      else {
        shifts.push(g);
        expect(rpm).toBeLessThan(last);
      }
      gear = g;
      last = rpm;
    }
    expect(shifts).toEqual([1, 2, 3]);
  });

  it('no oscila en el límite entre dos marchas', () => {
    for (const top of [c.gear1, c.gear2, c.gear3]) {
      let gear = stepGear(0, top - 1, c);
      let changes = 0;
      for (let i = 0; i < 300; i++) {
        const g = stepGear(gear, top + 0.8 * Math.sin(i * 0.7), c);
        if (g !== gear) changes++;
        gear = g;
      }
      expect(changes).toBe(1);
    }
  });

  it('un choque a fondo baja todas las marchas de una vez', () => {
    expect(stepGear(3, 2, c)).toBe(0);
  });
});

describe('choques', () => {
  it('de frente: un solo golpe, con su fuerza', () => {
    const e = run(2, (t) => ({ impact: bump(t, 1, 18) }));
    expect(names(e)).toEqual(['hit']);
    expect(e[0][1]).toBeCloseTo(18, 0);
  });

  it('un toque suave es un raspón', () => {
    expect(names(run(2, (t) => ({ impact: bump(t, 1, 4) })))).toEqual(['scrape']);
  });

  it('el roce sostenido, que renueva impact en cada paso, no repite', () => {
    expect(names(run(4, (t) => ({ impact: t < 1 ? 0 : 3 + 1.2 * Math.sin(t * 40) })))).toEqual(['scrape']);
  });

  it('Invitado: el pico llega en varios frames y gastado, y sigue siendo un golpe', () => {
    // Snapshots cada 50 ms: impact sube hasta 3,2 (era 14) mientras la velocidad cambia 14 m/s.
    const ramp = (t: number): number => Math.max(0, Math.min(1, (t - 1) / 0.05));
    const e = run(2, (t) => ({ impact: t < 1.05 ? 3.2 * ramp(t) : 3.2 * Math.max(0, 1 - (t - 1.05) / 0.05), vx: 14 * (1 - ramp(t)) }));
    expect(names(e)).toEqual(['hit']);
  });

  it('dos choques separados son dos golpes', () => {
    expect(names(run(3, (t) => ({ impact: bump(t, 1, 15) + bump(t, 2, 12) })))).toEqual(['hit', 'hit']);
  });
});

describe('Derrape, turbo, aterrizaje y Trompo', () => {
  it('un aviso por nivel y un soplido al soltar', () => {
    const e = run(4, (t) => ({ drifting: t > 0.5 && t < 3, driftLevel: t < 1 || t >= 3 ? 0 : t < 1.7 ? 1 : t < 2.4 ? 2 : 3, boosting: t >= 3 && t < 3.6 }));
    expect(e).toEqual([['level', 1], ['level', 2], ['level', 3], ['boost', 3]]);
  });

  it('el Nitro es un solo evento y distinto', () => {
    expect(names(run(3, (t) => ({ boosting: t > 1 && t < 2, nitro: t > 1 && t < 2 })))).toEqual(['nitro']);
  });

  it('un aterrizaje suena una vez y su impact no cuenta como choque', () => {
    const fall = (t: number): Partial<DriveInput> => (t > 1 && t < 1.8 ? { airborne: true, vy: 6 - 20 * (t - 1) } : { impact: bump(t, 1.8, 5) });
    const e = run(3, fall);
    expect(names(e)).toEqual(['land']);
    expect(e[0][1]).toBeGreaterThan(9);
  });

  it('un Trompo, un sonido', () => {
    expect(names(run(3, (t) => ({ spinning: t > 1 && t < 2.2 })))).toEqual(['spin']);
  });

  it('nada al caer al foso, reaparecer o saltar de lugar', () => {
    // Cae 1 s, reaparece 60 m atrás con penalización y sale andando.
    const pit = run(6, (t) =>
      t < 1 ? {} : t < 2 ? { airborne: true, vy: -20 * (t - 1) } : t < 5 ? { respawning: true, speed: 0, vz: 0, z: -60, spinning: t < 3 } : { z: -60 },
    );
    expect(pit).toEqual([]);
    const jump = run(3, (t) => (t < 1 ? { airborne: true, vy: -9 } : { x: 300, driftLevel: 2, boosting: true, impact: 9 }));
    expect(jump).toEqual([]);
  });
});
