// Registro de Pistas: sumar una Pista es agregarla acá (y a la lista del Torneo), sin tocar el Torneo.
import testLoop from './test-loop.json';
import naveQuemada from './nave-quemada.json';
import kuroCity from './kuro-city.json';
import bahiaCoral from './bahia-coral.json';
import islaMuestra from './isla-muestra.json';
import islaViaje from './isla-viaje.json';
import { buildTrack } from '../sim/track';
import type { Track, TrackData } from '../sim/track';

export const trackRegistry: Record<string, TrackData> = {
  'test-loop': testLoop as TrackData,
  'nave-quemada': naveQuemada as unknown as TrackData,
  'kuro-city': kuroCity as unknown as TrackData,
  'bahia-coral': bahiaCoral as unknown as TrackData,
  'isla-muestra': islaMuestra as unknown as TrackData,
  'isla-viaje': islaViaje as unknown as TrackData,
};
export const trackIds = Object.keys(trackRegistry);
export const DEFAULT_TRACK = 'test-loop';

// Pistas del Torneo, en orden: las tres temáticas y la primera otra vez, hasta que haya más.
export const tournamentTrackIds: string[] = ['nave-quemada', 'bahia-coral', 'kuro-city', 'nave-quemada'];

export const isTrackId = (id: unknown): id is string => typeof id === 'string' && Object.hasOwn(trackRegistry, id);

// Clave de texto (src/ui/strings.ts) del nombre de una Pista.
const LABELS = { 'test-loop': 'track_test_loop', 'nave-quemada': 'track_nave_quemada', 'kuro-city': 'track_kuro_city', 'bahia-coral': 'track_bahia_coral', 'isla-muestra': 'track_isla_muestra', 'isla-viaje': 'track_isla_viaje' } as const;
export const trackLabelKey = (id: string): (typeof LABELS)[keyof typeof LABELS] => LABELS[id as keyof typeof LABELS] ?? LABELS['test-loop'];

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
