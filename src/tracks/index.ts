// Registro de Pistas: sumar una Pista es agregarla acá (y a la lista del Torneo), sin tocar el Torneo.
import testLoop from './test-loop.json';
import { buildTrack } from '../sim/track';
import type { Track } from '../sim/track';

export const trackRegistry: Record<string, unknown> = { 'test-loop': testLoop };

// Pistas del Torneo, en orden. Hoy hay una sola: se repite.
export const tournamentTrackIds: string[] = ['test-loop', 'test-loop', 'test-loop', 'test-loop'];

const built = new Map<string, Track>();
export function getTrack(id: string): Track {
  let t = built.get(id);
  if (!t) {
    t = buildTrack((trackRegistry[id] ?? testLoop) as Parameters<typeof buildTrack>[0]);
    built.set(id, t);
  }
  return t;
}
