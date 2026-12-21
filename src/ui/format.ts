// Tiempo de Carrera como m:ss con milésimas (o décimas, para el reloj que corre).
export function formatTime(sec: number, decimals: 1 | 3 = 3): string {
  const ms = Math.floor(sec * 1000);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return `${m}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0').slice(0, decimals)}`;
}
