// La barra de tres toques, en un canvas: marco claro, relleno azul, zona roja y blanca. Es de la familia de los menús, igual en todas las Pistas.
// Se dobla hacia el lado al que se va a ir la pelota. La del putter es solo la fuerza, en pies: sube una vez y no tiene zona de impacto.
import { FEET } from '../sim/clubs';
import { swingConfig } from '../sim/swing';
import type { Quality, Zone } from '../sim/swing';

export interface BarView {
  putt: boolean;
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
const [PAPER, PLUM, RED, SUN] = ['#fffdf9', '#54425c', '#ef5b6e', '#ffd166'];
const TOP = 34; // lugar para la bandera y la marca de fuerza
const T = 30; // grosor

export function createBar(tap: (at: number) => void) {
  const canvas = document.createElement('canvas');
  canvas.className = 'gbar';
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    tap(e.timeStamp);
  });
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
      const pad = 11;
      const zero = v.putt ? 0 : L;
      const X = (x: number): number => pad + (zero + x * (1 - zero)) * (w - pad * 2);
      const mid = TOP + T / 2;
      const curve = Math.max(-1, Math.min(1, v.bend / 8)) * 15;
      const Y = (px: number): number => mid + curve * (((px - w / 2) / (w / 2)) ** 2 - 0.5);
      // Franja de `a` a `b` que sigue la curva, de `up` por encima del medio a `down` por debajo.
      const path = (a: number, b: number, up: number, down: number): void => {
        g.beginPath();
        const n = Math.max(1, Math.ceil(Math.abs(b - a) / 12));
        for (let i = 0; i <= n; i++) g.lineTo(a + ((b - a) * i) / n, Y(a + ((b - a) * i) / n) - up);
        for (let i = n; i >= 0; i--) g.lineTo(a + ((b - a) * i) / n, Y(a + ((b - a) * i) / n) + down);
        g.closePath();
      };
      const strip = (a: number, b: number, color: string | CanvasGradient, up = T / 2, down = up): void => {
        path(a, b, up, down);
        g.fillStyle = color;
        g.fill();
      };
      // Con esquinas de radio `r`: el borde redondeado se come el mismo ancho que se achica la franja.
      const plate = (a: number, b: number, half: number, r: number, color: string): void => {
        strip(a + r, b - r, color, half - r);
        g.strokeStyle = color;
        g.lineWidth = r * 2;
        g.lineJoin = 'round';
        g.stroke();
      };
      const shine = (a: number, b: number, alpha: number): void => strip(a, b, `rgba(255,255,255,${alpha})`, T / 2 - 3, -T * 0.13);

      g.translate(0, 4);
      plate(pad - 8, w - pad + 8, T / 2 + 7, 8, 'rgba(84,66,92,.24)');
      g.translate(0, -4);
      plate(pad - 8, w - pad + 8, T / 2 + 7, 8, PAPER);
      plate(pad, w - pad, T / 2, 3, '#dde3ed');
      // Fuerza: lo recorrido o lo que se fijó
      const fill = v.power ?? (v.x !== null ? Math.max(0, v.x) : 0);
      if (fill > 0) {
        const blue = g.createLinearGradient(X(0), 0, X(1), 0);
        blue.addColorStop(0, '#7cc0f7');
        blue.addColorStop(1, '#2f84de');
        g.globalAlpha = v.power === null ? 1 : 0.78;
        strip(X(0), X(fill), blue);
        g.globalAlpha = 1;
        shine(X(0), X(fill), 0.3);
      }
      const feet = Math.round(v.reach * FEET);
      const parts = !v.putt ? 4 : feet > 10 ? 6 : 5; // de a 1, 2 y 5 pies
      const marks = Array.from({ length: parts }, (_, i) => (i + 1) / parts);
      for (const q of marks.slice(0, -1)) strip(X(q) - 1.5, X(q) + 1.5, q < fill ? '#fff' : '#b7c0d0', T * 0.22);
      const [late, early] = [-swingConfig.pink * v.zone.left, swingConfig.pink * v.zone.right];
      const white = swingConfig.white * v.zone.white;
      if (!v.putt) {
        strip(X(late), X(early), RED);
        shine(X(late), X(early), 0.26);
        strip(X(-white), X(white), '#fff', T / 2 + 1);
        g.strokeStyle = '#c23a52';
        g.lineWidth = 2;
        g.stroke();
      }

      g.font = '700 17px Golf, sans-serif';
      g.textBaseline = 'top';
      g.lineJoin = 'round';
      const hidden = w > window.innerWidth - 40 ? 104 : 0; // en celular parado, la pelota tapa la punta izquierda
      for (const q of marks) {
        if (X(q) < hidden) continue;
        const text = v.putt ? `${Math.round(feet * q)}${q === 1 ? ' ft' : ''}` : String(Math.round(v.reach * q));
        g.textAlign = q === 1 ? 'right' : 'center';
        const [x, y] = [q === 1 ? w - pad - 2 : X(q), Y(X(q)) + T / 2 + 11];
        g.strokeStyle = PLUM;
        g.lineWidth = 4;
        g.strokeText(text, x, y);
        g.fillStyle = PAPER;
        g.fillText(text, x, y);
      }
      if (v.pin !== null && v.pin <= 1.001) {
        const x = X(v.pin);
        const y = Y(x) - T / 2;
        strip(x - 1.5, x + 1.5, PLUM, T / 2 + 21, T / 2);
        g.beginPath();
        const s = x + 20 > w ? -1 : 1; // contra el borde, la tela va para el otro lado
        g.moveTo(x + s, y - 22);
        g.quadraticCurveTo(x + 9 * s, y - 26, x + 18 * s, y - 20);
        g.quadraticCurveTo(x + 13 * s, y - 15, x + 17 * s, y - 10);
        g.quadraticCurveTo(x + 9 * s, y - 7, x + s, y - 10);
        g.closePath();
        g.fillStyle = '#ff8f7a';
        g.fill();
        g.strokeStyle = PLUM;
        g.lineWidth = 2.5;
        g.stroke();
      }
      if (v.power !== null) {
        const x = X(v.power);
        const y = Y(x) - T / 2;
        g.beginPath();
        g.moveTo(x - 8, y - 15);
        g.lineTo(x + 8, y - 15);
        g.lineTo(x, y - 4);
        g.closePath();
        g.strokeStyle = '#fff';
        g.lineWidth = 5;
        g.stroke();
        g.fillStyle = '#1f66b8';
        g.fill();
      }
      // La barrita ocupa en pantalla lo mismo que cuenta la regla; en la Clavada queda amarilla.
      const at = v.putt ? (v.power ?? v.x) : (v.impact ?? v.x);
      if (at !== null) {
        const half = Math.max(9, swingConfig.cursor * 2 * (X(1) - X(0))) / 2;
        plate(X(at) - half - 3.5, X(at) + half + 3.5, T / 2 + 10.5, 4, PLUM);
        plate(X(at) - half - 0.5, X(at) + half + 0.5, T / 2 + 7.5, 2, !v.putt && v.impact !== null && v.quality === 'perfect' ? SUN : '#fff');
      }
    },
  };
}
