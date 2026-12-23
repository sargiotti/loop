import type { Branch, EdgeSpan, EdgeStyle } from '../sim/track';

// Qué se ve en el borde de la Pista, por tramo (dato `edges` de la Pista). Es solo dibujo: la pared que frena al kart es
// invisible y está siempre en el mismo lugar. Dos reglas:
// 1. Siempre se ve un límite: el estilo más liviano es el cordón, no existe "nada".
// 2. En las curvas cerradas y en lo alto, un cordón pasa a ser baranda: ahí el borde ayuda a leer la curva y el vacío.
const TIGHT_R = 32; // m de radio
const HIGH_Y = 6; // m
const REACH = 6; // m que la baranda se estira a cada lado, para que no aparezca de a pedacitos

export type { EdgeStyle } from '../sim/track';

// Estilo de cada tramo i -> i+1 de la rama; [0] = lado izquierdo, [1] = derecho.
export function edgeStyles(br: Branch, spans: readonly EdgeSpan[]): EdgeStyle[][] {
  const n = br.samples.length;
  const count = br.closed ? n : n - 1;
  const ds = br.length / count;
  const own = spans.filter((e) => (e.route ?? '') === (br.closed ? '' : br.id));
  const near = (i: number): number => (br.closed ? (i + n) % n : Math.max(0, Math.min(n - 1, i)));
  const k = Math.max(1, Math.round(4 / ds));
  const strict = br.samples.map((sm, i) => {
    const [p, q] = [br.samples[near(i - k)], br.samples[near(i + k)]];
    const turn = Math.abs(Math.atan2(p.tx * q.tz - p.tz * q.tx, p.tx * q.tx + p.tz * q.tz));
    return sm.y > HIGH_Y || turn / (2 * k * ds) > 1 / TIGHT_R;
  });
  const reach = Math.round(REACH / ds);
  return (['left', 'right'] as const).map((side) =>
    Array.from({ length: count }, (_, i) => {
      const s = br.samples[i].s;
      const span = own.find((e) => s >= e.s[0] && s < e.s[1] && (!e.side || e.side === side));
      const style = span?.style ?? 'wall';
      if (style !== 'curb' || span?.firm) return style;
      for (let d = -reach; d <= reach; d++) if (strict[near(i + d)]) return 'rail';
      return 'curb';
    }),
  );
}
