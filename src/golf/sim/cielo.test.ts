import { expect, it } from 'vitest';
import { CIELO_HOLES } from './cielo';
import { checkCourse } from './course.check';
import { YARD } from './hole';
import type { Hole } from './hole';
import { advance, startHole } from './round';
import type { PlayState } from './round';

checkCourse(CIELO_HOLES, (sky) => {
  it('cuatro par 5; el aro acelera, el caminito y el río de nube llevan al green, el puente aguanta y la campana suena', () => {
    expect(sky.filter((h) => h.def.par === 5).length).toBe(4);
    const hole = (id: string): Hole => sky.find((h) => h.def.id === id)!;
    // Suelta la pelota en un punto con una velocidad y anota lo que pasa.
    const drop = (h: Hole, ball: object, frames = 4000): { s: PlayState; kinds: string[] } => {
      const s = startHole(h, 1);
      const kinds: string[] = [];
      Object.assign(s, { wind: { speed: 0, angle: 0, x: 0, z: 0 } });
      Object.assign(s.ball, { mode: 'air', t: 0, vx: 0, vy: 0, vz: 0 }, ball);
      for (let i = 0; i < frames && advance(s, 1 / 60, (e) => kinds.push(e.kind)); i++);
      return { s, kinds };
    };
    const toPin = ({ s }: { s: PlayState }): number => Math.hypot(s.ball.x - s.hole.pin.x, s.ball.z - s.hole.pin.z) / YARD;

    const gate = hole('umbral');
    const ring = gate.rings[0];
    const through = drop(gate, { x: ring.x - ring.nx * 3, y: ring.y, z: ring.z - ring.nz * 3, vx: ring.nx * 25, vz: ring.nz * 25 }, 20);
    expect(through.kinds).toContain('ring');
    expect(Math.hypot(through.s.ball.vx, through.s.ball.vz)).toBeGreaterThan(27);

    const mount = hole('senda');
    const top = mount.chutes[0][0];
    expect(toPin(drop(mount, { x: top.x, y: top.y + 2, z: top.z }))).toBeLessThan(25);

    const stream = hole('acueducto');
    const from = stream.flumes[0].pts[4];
    const ride = drop(stream, { x: from.x, y: from.y + 3, z: from.z });
    expect(ride.kinds).toContain('cloud');
    expect(toPin(ride)).toBeLessThan(30);
    // Ningún río pasa por adentro de la tierra
    for (const h of sky) for (const { pts } of h.flumes) for (const p of pts) expect(h.height(p.x, p.z), h.def.id).toBeLessThan(p.y);

    // Donde el puente queda más alto sobre la garganta: arriba aguanta y por abajo se pasa.
    const gorge = hole('trenza');
    const gap = (p: { x: number; y: number; z: number }): number => p.y - gorge.height(p.x, p.z);
    const mid = gorge.decks[0].pts.reduce((a, p) => (gap(p) > gap(a) ? p : a));
    expect(gorge.floor(mid.x, mid.z)).toBeGreaterThan(gorge.height(mid.x, mid.z) + 5);
    expect(gorge.floor(mid.x, mid.z, mid.y - 3)).toBe(gorge.height(mid.x, mid.z));

    const last = hole('campana');
    const bell = last.blocks.find((b) => b.of === 'bell')!;
    expect(drop(last, { x: bell.x, y: (bell.base + bell.top) / 2, z: bell.z + bell.r + 3, vz: -20 }, 30).kinds).toContain('bell');
  });
});
