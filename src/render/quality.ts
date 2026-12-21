// Calidad gráfica: baja en celular (puntero táctil o pantalla chica); `?quality=low|high` la fuerza.
export type QualityLevel = 'low' | 'high';

function detect(): QualityLevel {
  const forced = new URLSearchParams(location.search).get('quality');
  if (forced === 'low' || forced === 'high') return forced;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const small = Math.min(window.screen.width, window.screen.height) <= 600;
  return coarse || small ? 'low' : 'high';
}

const level = detect();
const low = level === 'low';

export const quality = {
  level,
  maxPixelRatio: low ? 1.5 : 2,
  sceneryScale: low ? 0.6 : 1, // multiplica las distancias de dibujo de la ambientación
  inkScale: low ? 0.5 : 1, // resolución del pase de tinta
  particleScale: low ? 0.5 : 1, // multiplica la cantidad de partículas
  markLifeScale: low ? 0.4 : 1, // multiplica la duración de las marcas de Derrape (20 s -> 8 s)
  ownShadowsOnly: low, // solo el kart propio proyecta sombra
};
