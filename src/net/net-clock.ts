// Reloj del Invitado (N-01, sin DOM). Mide cuánto tardan los snapshots y qué tan parejo llegan, y con eso estima la hora del
// Anfitrión. Nunca persigue a un paquete suelto: se queda con los más rápidos de los últimos segundos.
const WINDOW = 40; // snapshots (2 s)
const PINGS = 8;

const pick = (sorted: number[], p: number): number => sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];

export function createNetClock() {
  let late: number[] = []; // hora local de llegada - hora del Anfitrión
  let trips: number[] = []; // ida y vuelta de los últimos pings
  let off = 0;
  let jitter = 0;
  return {
    get ready() { return late.length > 0; },
    get jitter() { return jitter; }, // ms entre los que llegan rápido y los que llegan tarde
    get rtt() { return trips.length ? Math.min(...trips) : 100; },
    reset(): void {
      late = [];
    },
    snap(now: number, t: number): void {
      late.push(now - t);
      if (late.length > WINDOW) late.shift();
      const s = [...late].sort((a, b) => a - b);
      off = pick(s, 0.1);
      jitter = Math.min(150, pick(s, 0.9) - off);
    },
    ping(ms: number): void {
      trips.push(ms);
      if (trips.length > PINGS) trips.shift();
    },
    // Hora del Anfitrión de lo más nuevo que ya debería haber llegado.
    seen: (now: number): number => now - off,
  };
}
export type NetClock = ReturnType<typeof createNetClock>;
