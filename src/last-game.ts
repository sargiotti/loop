// Qué juego se eligió en esta pestaña: al recargar (por ejemplo, al cambiar la calidad) se vuelve ahí y no al inicio.
const KEY = 'loop.game';
export function rememberKarts(): void {
  try {
    sessionStorage.setItem(KEY, 'karts');
  } catch {
    // Sin almacenamiento, recargar lleva al inicio.
  }
}
export function forgetGame(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Nada que olvidar.
  }
}
export function reloadedKarts(): boolean {
  try {
    const nav = performance.getEntriesByType('navigation')[0] as PerformanceNavigationTiming | undefined;
    return nav?.type === 'reload' && sessionStorage.getItem(KEY) === 'karts';
  } catch {
    return false;
  }
}
