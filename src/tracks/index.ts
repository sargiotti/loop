// Registro de Pistas: sumar una Pista es agregarla acá (y a la lista del Torneo), sin tocar el Torneo.
import testLoop from './test-loop.json';
import naveQuemada from './nave-quemada.json';
import { buildTrack } from '../sim/track';
import type { Track, TrackData } from '../sim/track';

export const trackRegistry: Record<string, TrackData> = {
  'test-loop': testLoop as TrackData,
  'nave-quemada': naveQuemada as unknown as TrackData,
};
export const trackIds = Object.keys(trackRegistry);
export const DEFAULT_TRACK = 'test-loop';

// Pistas del Torneo, en orden, hasta que haya más Pistas.
export const tournamentTrackIds: string[] = ['test-loop', 'nave-quemada', 'test-loop', 'nave-quemada'];

export const isTrackId = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(trackRegistry, id);

// Clave de texto (src/ui/strings.ts) del nombre de una Pista.
export const trackLabelKey = (id: string): 'track_test_loop' | 'track_nave_quemada' => (id === 'nave-quemada' ? 'track_nave_quemada' : 'track_test_loop');

const built = new Map<string, Track>();
export function getTrack(id: string): Track {
  const key = isTrackId(id) ? id : DEFAULT_TRACK;
  let t = built.get(key);
  if (!t) {
    t = buildTrack(trackRegistry[key]);
    built.set(key, t);
  }
  return t;
}
