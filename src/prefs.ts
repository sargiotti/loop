// Preferencias guardadas en el navegador. Sin almacenamiento (modo privado, pruebas) valen hasta recargar.
export function readPref(key: string): string | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
export function writePref(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // No se pudo guardar.
  }
}
