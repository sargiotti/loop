// Buffer circular de las marcas de Derrape (sin three): cuadriláteros sueltos, cada uno con sus cuatro vértices.
const SEGMENT = 0.7; // m por tramo: menos que la losa del asfalto, para seguir sus cambios de pendiente
const MIN_STEP = 0.1; // m: por debajo no se empieza un tramo (casi quieto)
const MAX_GAP = 3; // m entre dos frames: más que eso es un salto de posición (reaparición, reinicio), no una marca
export const VERTS = 4;

// Rastro de una rueda: el borde donde empieza el tramo abierto y cuál es ese tramo.
export interface MarkTrail {
  open: boolean;
  seg: number; // tramo que se estira hasta la rueda (-1: ninguno todavía)
  edge: Float32Array; // borde inicial: xyz izquierda, xyz derecha
  birth: number;
  dist: number; // m recorridos desde el comienzo de la marca
  epoch: number; // borrado del buffer al que pertenece
}
export const createMarkTrail = (): MarkTrail => ({ open: false, seg: -1, edge: new Float32Array(6), birth: 0, dist: 0, epoch: 0 });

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
      } else {
        if (trail.seg < 0) {
          if (step < MIN_STEP) return;
          trail.seg = buffer.head;
          buffer.head = (buffer.head + 1) % capacity;
          buffer.used = Math.min(capacity, buffer.used + 1);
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
        trail.dist += step;
      }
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
