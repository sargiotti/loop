// Buffer circular de las marcas de Derrape (sin three): cuadriláteros sueltos, cada uno con sus cuatro vértices.
const SEGMENT = 0.7; // m por tramo: menos que la losa del asfalto, para seguir sus cambios de pendiente
const MIN_STEP = 0.1; // m: por debajo no se empieza un tramo (casi quieto)
const MAX_GAP = 3; // m entre dos frames: más que eso es un salto de posición (reaparición, reinicio), no una marca
export const VERTS = 4;
const BEND = 0.05; // rad de giro acumulado en las dos puntas de un tramo desde los que se redondea
const SPLIT = 2; // partes en que se divide un tramo de curva

// Rastro de una rueda: el borde donde empieza el tramo abierto y cuál es ese tramo.
export interface MarkTrail {
  open: boolean;
  seg: number; // tramo que se estira hasta la rueda (-1: ninguno todavía)
  edge: Float32Array; // borde inicial: xyz izquierda, xyz derecha
  birth: number;
  dist: number; // m recorridos desde el comienzo de la marca
  epoch: number; // borrado del buffer al que pertenece
  past: Float32Array; // los dos bordes anteriores a `edge` (el más viejo primero), para redondear el tramo ya cerrado
  steps: number; // tramos cerrados de esta marca
  lastSeg: number; // último tramo cerrado, con su nacimiento y distancia iniciales
  lastBirth: number;
  lastDist: number;
}
export const createMarkTrail = (): MarkTrail => ({ open: false, seg: -1, edge: new Float32Array(6), birth: 0, dist: 0, epoch: 0, past: new Float32Array(12), steps: 0, lastSeg: -1, lastBirth: 0, lastDist: 0 });

export function createMarkBuffer(capacity: number) {
  const pos = new Float32Array(capacity * VERTS * 3);
  const info = new Float32Array(capacity * VERTS * 3); // por vértice: nacimiento (s), lado (-1..1), m desde el comienzo
  const buffer = {
    pos,
    info,
    head: 0, // próximo tramo a escribir
    used: 0, // tramos escritos alguna vez (hasta `capacity`)
    epoch: 0,
    lo: Infinity, // tramos tocados desde la última subida a la GPU
    hi: -1,
    // Corta la marca: lo que siga con este rastro empieza una nueva.
    cut(trail: MarkTrail): void {
      trail.open = false;
      trail.seg = -1;
    },
    // Lleva la marca hasta el borde (l, r) en el instante `time`.
    extend(trail: MarkTrail, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number, time: number): void {
      if (trail.epoch !== buffer.epoch) buffer.cut(trail); // el buffer se borró con la marca abierta
      trail.epoch = buffer.epoch;
      const e = trail.edge;
      const step = trail.open ? Math.hypot((lx + rx - e[0] - e[3]) / 2, (ly + ry - e[1] - e[4]) / 2, (lz + rz - e[2] - e[5]) / 2) : Infinity;
      if (step > MAX_GAP) {
        trail.open = true;
        trail.dist = 0;
        trail.steps = 0;
      } else {
        if (trail.seg < 0) {
          if (step < MIN_STEP) return;
          trail.seg = take();
          const s = trail.seg * VERTS;
          vertex(s, e[0], e[1], e[2], trail.birth, -1, trail.dist);
          vertex(s + 1, e[3], e[4], e[5], trail.birth, 1, trail.dist);
        }
        const s = trail.seg * VERTS;
        vertex(s + 2, lx, ly, lz, time, -1, trail.dist + step);
        vertex(s + 3, rx, ry, rz, time, 1, trail.dist + step);
        buffer.lo = Math.min(buffer.lo, trail.seg);
        buffer.hi = Math.max(buffer.hi, trail.seg);
        if (step < SEGMENT) return;
        if (trail.steps > 0) round(trail, lx, ly, lz, rx, ry, rz);
        trail.lastSeg = trail.seg;
        trail.lastBirth = trail.birth;
        trail.lastDist = trail.dist;
        trail.steps++;
        trail.dist += step;
      }
      trail.past.copyWithin(0, 6);
      trail.past.set(e, 6);
      e[0] = lx;
      e[1] = ly;
      e[2] = lz;
      e[3] = rx;
      e[4] = ry;
      e[5] = rz;
      trail.birth = time;
      trail.seg = -1;
    },
    clear(): void {
      buffer.epoch++;
      buffer.head = 0;
      buffer.used = 0;
      buffer.lo = Infinity;
      buffer.hi = -1;
    },
  };
  function take(): number {
    const seg = buffer.head;
    buffer.head = (buffer.head + 1) % capacity;
    buffer.used = Math.min(capacity, buffer.used + 1);
    return seg;
  }
  // Redondea el tramo anterior (de `past[6..]` a `edge`) ahora que se conoce el que sigue: Catmull-Rom por los bordes, en
  // SPLIT partes. En línea recta queda como está. En la primera unión no hay borde previo: se usa el propio.
  function round(trail: MarkTrail, ...next: number[]): void {
    const { past, edge } = trail;
    const a = trail.steps > 1 ? 0 : 6;
    const angle = (x0: number, z0: number, x1: number, z1: number, x2: number, z2: number): number =>
      Math.abs(Math.atan2((x1 - x0) * (z2 - z1) - (z1 - z0) * (x2 - x1), (x1 - x0) * (x2 - x1) + (z1 - z0) * (z2 - z1)));
    const bend = angle(past[6], past[8], edge[0], edge[2], next[0], next[2]) + (a === 0 ? angle(past[0], past[2], past[6], past[8], edge[0], edge[2]) : 0);
    if (bend < BEND) return;
    const at = (c: number, t: number): number => {
      const p1 = past[6 + c];
      const p2 = edge[c];
      const m1 = (p2 - past[a + c]) / (a === 0 ? 2 : 1);
      const m2 = (next[c] - p1) / 2;
      const t2 = t * t;
      const t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * p1 + (t3 - 2 * t2 + t) * m1 + (3 * t2 - 2 * t3) * p2 + (t3 - t2) * m2;
    };
    for (let k = 0; k < SPLIT; k++) {
      const seg = k === 0 ? trail.lastSeg : take();
      for (let v = 0; v < 2; v++) {
        const t = (k + v) / SPLIT;
        const birth = trail.lastBirth + (trail.birth - trail.lastBirth) * t;
        const dist = trail.lastDist + (trail.dist - trail.lastDist) * t;
        vertex(seg * VERTS + v * 2, at(0, t), at(1, t), at(2, t), birth, -1, dist);
        vertex(seg * VERTS + v * 2 + 1, at(3, t), at(4, t), at(5, t), birth, 1, dist);
      }
      buffer.lo = Math.min(buffer.lo, seg);
      buffer.hi = Math.max(buffer.hi, seg);
    }
  }
  function vertex(i: number, x: number, y: number, z: number, birth: number, side: number, dist: number): void {
    pos[i * 3] = x;
    pos[i * 3 + 1] = y;
    pos[i * 3 + 2] = z;
    info[i * 3] = birth;
    info[i * 3 + 1] = side;
    info[i * 3 + 2] = dist;
  }
  return buffer;
}
