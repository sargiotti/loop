// La barra de tres toques: función pura del tiempo, así el toque se mide con la hora del evento y no con la del cuadro.
export const swingConfig = {
  upTime: 1250, // ms del impacto (0) a la potencia máxima (1)
  downTime: 1150, // ms de vuelta
  overrun: 0.16, // lo que sigue de largo después del impacto
  white: 0.03, // medio ancho de la zona blanca: ±35 ms
  pink: 0.105, // medio ancho de la zona tolerada
};

// Dónde está el cursor a los `ms` del primer toque. `power`: la que se fijó (la barra sigue hasta arriba igual y vuelve).
export function cursorAt(ms: number): { x: number; going: 'up' | 'down' | 'done' } {
  const { upTime, downTime, overrun } = swingConfig;
  if (ms < upTime) return { x: Math.max(0, ms / upTime), going: 'up' };
  const x = 1 - (ms - upTime) / downTime;
  return x > -overrun ? { x, going: 'down' } : { x: -overrun, going: 'done' };
}

export type Quality = 'perfect' | 'good' | 'bad';
export interface Impact { quality: Quality; offset: number; angle: number; curve: number; power: number } // angle: grados (+ = derecha)
// `x`: dónde quedó el cursor (+ = temprano). Temprano cierra el palo y sale a la izquierda; tarde, a la derecha. Sin azar.
export function judge(x: number, zone: number): Impact {
  const white = swingConfig.white * zone;
  const { pink } = swingConfig;
  const a = Math.abs(x);
  const side = x > 0 ? -1 : 1;
  if (a <= white) return { quality: 'perfect', offset: x, angle: 0, curve: 0, power: 1 };
  if (a <= pink) {
    const u = (a - white) / (pink - white);
    return { quality: 'good', offset: x, angle: side * (0.8 + 4.2 * u), curve: side * 0.4 * u, power: 0.98 - 0.09 * u };
  }
  const u = Math.min(1, (a - pink) / 0.15);
  return { quality: 'bad', offset: x, angle: side * (7 + 6 * u), curve: side * 0.7, power: 0.78 - 0.18 * u };
}
