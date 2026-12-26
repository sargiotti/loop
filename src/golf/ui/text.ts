import { t } from '../../ui/strings';
import type { StringKey } from '../../ui/strings';
import { CLUBS } from '../sim/clubs';
import type { Trick } from '../sim/ball';
import type { HoleDef, Surface } from '../sim/hole';
import type { ScoreTerm } from '../sim/round';

const LIE: Record<Surface, StringKey> = {
  tee: 'golfTee', green: 'golfGreen', fringe: 'golfFringe', fairway: 'golfFairway', semi: 'golfSemi', rough: 'golfRough', bunker: 'golfBunker', sand: 'golfSand', ice: 'golfIce', path: 'golfPath', stream: 'golfStream', water: 'golfWater',
};
const TERM: Record<ScoreTerm, StringKey> = {
  ace: 'golfAce', albatross: 'golfAlbatross', eagle: 'golfEagle', birdie: 'golfBirdie', par: 'golfParTerm', bogey: 'golfBogey', double: 'golfDouble', over: 'golfOver',
};
const HOLE: Record<string, StringKey> = {
  umbral: 'golfUmbral', anfiteatro: 'golfAnfiteatro', senda: 'golfSenda', coloso: 'golfColoso', columnas: 'golfColumnas', cascadas: 'golfCascadas', nidal: 'golfNidal', acueducto: 'golfAcueducto', ciudad: 'golfCiudad', islotes: 'golfIslotes', laberinto: 'golfLaberinto', gnomon: 'golfGnomon', tallo: 'golfTallo', trenza: 'golfTrenza', nubes: 'golfNubes', dormido: 'golfDormido', torre: 'golfTorre', campana: 'golfCampana',
  orilla: 'golfOrilla', galeon: 'golfGaleon', arroyo: 'golfArroyo', palafitos: 'golfPalafitos', faro: 'golfFaro', ballena: 'golfBallena', puente: 'golfPuente', ruinas: 'golfRuinas', feria: 'golfFeria', castillo: 'golfCastillo', arco: 'golfArco', molino: 'golfMolino', casa: 'golfCasa', caracola: 'golfCaracola', fosil: 'golfFosil', pulpo: 'golfPulpo', globos: 'golfGlobos', tortuga: 'golfTortuga', mirador: 'golfMirador', te: 'golfTe', serpiente: 'golfSerpiente', herradura: 'golfHerradura', chimeneas: 'golfChimeneas', nido: 'golfNido', reloj: 'golfReloj', espiral: 'golfEspiral', tren: 'golfTren', cascada: 'golfCascada', pasos: 'golfPasos', escalera: 'golfEscalera', canadon: 'golfCanadon', anillo: 'golfAnillo', olla: 'golfOlla', pueblo: 'golfPueblo', tobogan: 'golfTobogan', faroles: 'golfFaroles', lago: 'golfLago', refugio: 'golfRefugio', paso: 'golfPaso', cornisa: 'golfCornisa', rio: 'golfRio', pinguinos: 'golfPinguinos', garganta: 'golfGarganta', puerta: 'golfPuerta', observatorio: 'golfObservatorio', teleferico: 'golfTeleferico', salto: 'golfSalto', molinos: 'golfMolinos', mamut: 'golfMamut', escalones: 'golfEscalones', glaciar: 'golfGlaciar', termas: 'golfTermas', cristales: 'golfCristales', cumbre: 'golfCumbre' };

// Lo que en la playa es agua, en las mesetas es el barranco y en la montaña es lo que queda fuera de la cancha.
export const lieName = (s: Surface, def?: Pick<HoleDef, 'mesa' | 'place' | 'world'>): string => t(s !== 'water' || !def?.mesa ? LIE[s] : def.world === 'sky' ? 'golfVoid' : def.place ? 'golfOut' : 'golfAbyss');
export const trickName = (d: Trick): string => t(d > 0 ? 'golfFrontSpin' : 'golfBackspin');
export const holeName = (id: string): string => t(HOLE[id] ?? 'golfHole');
export const termName = (term: ScoreTerm, over: number): string => t(TERM[term]).replace('{n}', `+${over}`);
export function clubName(i: number): string {
  const { id } = CLUBS[i];
  if (id === 'PW' || id === 'SW' || id === 'PT') return t(`golf${id}`);
  return t(id[1] === 'W' ? 'golfWood' : 'golfIron').replace('{n}', id[0]);
}
export const toPar = (d: number): string => (d === 0 ? t('golfEven') : d > 0 ? `+${d}` : `−${-d}`);
