// Puerta de entrada: se elige karts o golf, y cada juego se descarga solo cuando se elige.
import { rememberKarts, reloadedKarts } from './last-game';

const app = document.getElementById('app')!;
const params = new URLSearchParams(location.search);
const karts = (): Promise<unknown> => {
  rememberKarts();
  return import('./main');
};
const golf = (): Promise<unknown> => import('./golf').then((m) => m.startGolf(app));

if (params.has('golf')) void golf();
// Un link a una Sala, a una Pista o a una herramienta va derecho a los karts.
else if (['room', 'track', 'karts', 'kart', 'nettest'].some((k) => params.has(k)) || reloadedKarts()) void karts();
else {
  void import('./ui/start').then((m) =>
    m.showStart(document.body, (game) => {
      if (game === 'karts') return karts();
      history.replaceState(null, '', '?golf');
      return golf();
    }),
  );
}
