// Puerta de entrada: cada juego se descarga solo cuando se elige.
if (new URLSearchParams(location.search).has('golf')) void import('./golf').then((m) => m.startGolf(document.getElementById('app')!));
else void import('./main');
