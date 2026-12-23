// La barra de tres toques, en un canvas. Se dobla hacia el lado al que se va a ir la pelota.
import { swingConfig } from '../sim/swing';
import type { Quality, Zone } from '../sim/swing';

export interface BarView {
  x: number | null; // cursor; null = todavía no se tocó
  power: number | null; // la que se fijó
  impact: number | null; // dónde cayó el tercer toque
  quality: Quality | null; // cómo salió
  zone: Zone; // tamaño de las zonas
  pin: number | null; // dónde está la bandera (o el punto al que se apunta) en la barra
  reach: number; // yardas a tope
  bend: number; // grados de desvío por el desnivel (+ = derecha)
}
const L = 0.17; // dónde está el impacto a lo largo de la barra
export function createBar() {
  const canvas = document.createElement('canvas');
  canvas.className = 'gbar';
  const g = canvas.getContext('2d')!;
  return {
    canvas,
    draw(v: BarView): void {
      const dpr = Math.min(2, window.devicePixelRatio);
      const [w, h] = [canvas.clientWidth, canvas.clientHeight];
      if (!w) return;
      if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) [canvas.width, canvas.height] = [Math.round(w * dpr), Math.round(h * dpr)];
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      const pad = 12;
      const X = (x: number): number => pad + (L + x * (1 - L)) * (w - pad * 2);
      const mid = h * 0.52;
      const T = Math.min(24, h * 0.26); // grosor
      const curve = Math.max(-1, Math.min(1, v.bend / 8)) * h * 0.22;
      const Y = (px: number): number => mid + curve * (1 - ((px - w / 2) / (w / 2)) ** 2) * -1 + curve * 0.5;
      const strip = (a: number, b: number, color: string, half = T / 2): void => {
        g.beginPath();
        const n = Math.max(2, Math.ceil(Math.abs(b - a) / 12));
        for (let i = 0; i <= n; i++) g.lineTo(a + ((b - a) * i) / n, Y(a + ((b - a) * i) / n) - half);
        for (let i = n; i >= 0; i--) g.lineTo(a + ((b - a) * i) / n, Y(a + ((b - a) * i) / n) + half);
        g.closePath();
        g.fillStyle = color;
        g.fill();
      };
      const font = (px: number): string => `600 ${px}px Loop, "Arial Narrow", sans-serif`;
      strip(pad - 4, w - pad + 4, 'rgba(14,16,18,.78)', T / 2 + 4);
      strip(X(0), X(1), 'rgba(245,242,236,.16)');
      // Fuerza: lo recorrido o lo que se fijó
      const fill = v.power ?? (v.x !== null ? Math.max(0, v.x) : 0);
      if (fill > 0) strip(X(0), X(fill), v.power === null ? 'rgba(245,242,236,.55)' : 'rgba(245,242,236,.4)');
      const pink = swingConfig.pink * v.zone.pink;
      const white = swingConfig.white * v.zone.white;
      strip(X(-pink), X(pink), '#f08ba0');
      strip(X(-white), X(white), '#ffffff');
      g.textAlign = 'center';
      g.textBaseline = 'top';
      for (const q of [0.25, 0.5, 0.75, 1]) {
        const x = X(q);
        strip(x - 1, x + 1, 'rgba(245,242,236,.6)');
        g.fillStyle = 'rgba(245,242,236,.9)';
        g.font = font(15);
        const label = v.reach * q;
        g.fillText(label < 10 ? label.toFixed(1).replace('.0', '') : String(Math.round(label)), Math.min(x, w - 16), Y(x) + T / 2 + 7);
      }
      if (v.pin !== null && v.pin <= 1.001) {
        const x = X(v.pin);
        const y = Y(x) - T / 2;
        g.fillStyle = '#d8413a';
        g.beginPath();
        g.moveTo(x, y - 19);
        g.lineTo(x + 13, y - 13);
        g.lineTo(x, y - 7);
        g.fill();
        g.fillStyle = '#f5f2ec';
        g.fillRect(x - 1, y - 19, 2, 19 + T);
      }
      const own = Math.max(6, swingConfig.cursor * 2 * (X(1) - X(0))); // la barrita ocupa en pantalla lo mismo que cuenta la regla
      const mark = (x: number, color: string, over: number, width: number): void => strip(X(x) - width / 2, X(x) + width / 2, color, T / 2 + over);
      if (v.power !== null) mark(v.power, '#3fd6c0', 4, 4);
      if (v.impact !== null) mark(v.impact, v.quality === 'perfect' ? '#ffd45c' : '#0e1012', 8, own);
      else if (v.x !== null) {
        mark(v.x, '#0e1012', 9, own + 4);
        mark(v.x, '#ffffff', 7, own);
      }
    },
  };
}
