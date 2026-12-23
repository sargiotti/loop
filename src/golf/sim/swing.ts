// La barra de tres toques: función pura del tiempo, así el toque se mide con la hora del evento y no con la del cuadro.
export const swingConfig = {
  upTime: 1250, // ms del impacto (0) a la potencia máxima (1)
  downTime: 1150, // ms de vuelta
  overrun: 0.16, // lo que sigue de largo después del impacto
  white: 0.02, // medio ancho de la zona blanca: ±18 ms para clavarla con la zona normal
  pink: 0.105, // medio ancho de la zona tolerada
  cursor: 0.0085, // medio ancho de la barrita que se mueve: para clavarla tiene que quedar casi entera adentro del blanco
};

// Dónde está el cursor a los `ms` del primer toque. `power`: la que se fijó (la barra sigue hasta arriba igual y vuelve).
export function cursorAt(ms: number): { x: number; going: 'up' | 'down' | 'done' } {
  const { upTime, downTime, overrun } = swingConfig;
  if (ms < upTime) return { x: Math.max(0, ms / upTime), going: 'up' };
  const x = 1 - (ms - upTime) / downTime;
  return x > -overrun ? { x, going: 'down' } : { x: -overrun, going: 'done' };
}

export type Quality = 'perfect' | 'good' | 'bad';
// Tamaño de cada zona contra lo normal (1). La blanca es la Clavada y la rosa, el error que se perdona.
export interface Zone { white: number; pink: number }
export interface Impact { quality: Quality; offset: number; angle: number; curve: number; power: number } // angle: grados (+ = derecha)
// `x`: dónde quedó el cursor (+ = temprano, a la derecha de la zona). La pelota sale para el lado de la barra en que se tocó: temprano llega con
// la cara abierta y se va a la derecha; tarde, a la izquierda. Sin azar.
export function judge(x: number, zone: Zone): Impact {
  const white = swingConfig.white * zone.white - swingConfig.cursor * 0.5;
  const pink = swingConfig.pink * zone.pink;
  const a = Math.abs(x);
  const side = x > 0 ? 1 : -1;
  if (a <= white) return { quality: 'perfect', offset: x, angle: 0, curve: 0, power: 1 };
  if (a <= pink) {
    const u = (a - white) / (pink - white);
    return { quality: 'good', offset: x, angle: side * (1.4 + 5.1 * u), curve: side * (0.1 + 0.5 * u), power: 0.98 - 0.1 * u };
  }
  const u = Math.min(1, (a - pink) / 0.15);
  return { quality: 'bad', offset: x, angle: side * (9 + 9 * u), curve: side * 0.9, power: 0.78 - 0.18 * u };
}
