// Minimapa (U-02): silueta de la Pista con sus rutas y un punto por kart. La silueta se dibuja una vez por Pista;
// por frame solo se mueven los puntos.
import type { Branch, Track } from '../sim/track';
import type { KartFrame } from '../render/scene';
import { KART_ACCENTS } from '../render/kart-model';
import { cssColor, h } from './theme';

// Unidades del dibujo; el tamaño en pantalla lo pone el CSS con la misma proporción.
const W = 200;
const H = 140;
const PAD = 11;
const STEP = 4; // una de cada tantas muestras (~1 m)

export function createMinimap(parent: HTMLElement) {
  const box = h('div', 'map');
  const art = h('div', 'map-art');
  box.append(art);
  parent.append(box);
  const dots: { el: HTMLElement; x: number; y: number; own: boolean; on: boolean }[] = [];
  let k = 1; // m -> unidades del dibujo
  let ox = 0;
  let oy = 0;
  let px = 1; // unidades del dibujo -> px
  const measure = (): void => {
    px = box.clientWidth / W || 1;
  };
  window.addEventListener('resize', measure);

  const line = (b: Branch): string => {
    const pts = b.samples.filter((_, i) => i % STEP === 0 || i === b.samples.length - 1);
    return `M${pts.map((s) => `${(s.x * k + ox).toFixed(1)} ${(s.z * k + oy).toFixed(1)}`).join('L')}${b.closed ? 'z' : ''}`;
  };

  return {
    setTrack(track: Track): void {
      let x0 = Infinity;
      let x1 = -Infinity;
      let z0 = Infinity;
      let z1 = -Infinity;
      for (const b of track.branches) {
        for (const s of b.samples) {
          x0 = Math.min(x0, s.x);
          x1 = Math.max(x1, s.x);
          z0 = Math.min(z0, s.z);
          z1 = Math.max(z1, s.z);
        }
      }
      k = Math.min((W - 2 * PAD) / (x1 - x0), (H - 2 * PAD) / (z1 - z0));
      ox = W - PAD - x1 * k; // pegado arriba a la derecha
      oy = PAD - z0 * k;
      const [main, ...routes] = track.branches.map(line);
      const stroke = (d: string, color: string, w: number): string => `<path d="${d}" stroke="${color}" stroke-width="${w}"/>`;
      const s = track.samples[0];
      const sx = s.x * k + ox;
      const sy = s.z * k + oy;
      const start = `M${sx - s.tz * 9} ${sy + s.tx * 9}L${sx + s.tz * 9} ${sy - s.tx * 9}`;
      art.innerHTML =
        `<svg viewBox="0 0 ${W} ${H}" aria-hidden="true"><g fill="none" stroke-linejoin="round" stroke-linecap="round">` +
        routes.map((d) => stroke(d, '#0e1012', 7)).join('') + stroke(main, '#0e1012', 9.5) +
        routes.map((d) => stroke(d, '#a5a5a1', 3)).join('') + stroke(main, '#f5f2ec', 4.5) +
        `</g><path d="${start}" stroke="#0e1012" stroke-width="7"/><path d="${start}" stroke="#3fd6c0" stroke-width="3.5"/></svg>`;
      for (const d of dots) d.x = NaN; // el próximo frame los ubica
      measure();
    },
    update(frames: readonly KartFrame[], focus: number): void {
      while (dots.length < frames.length) {
        const el = h('i', 'dot');
        el.style.background = cssColor(KART_ACCENTS[dots.length % KART_ACCENTS.length]);
        box.append(el);
        dots.push({ el, x: NaN, y: NaN, own: false, on: true });
      }
      for (let i = 0; i < dots.length; i++) {
        const d = dots[i];
        const f = frames[i];
        if (d.on !== !!f) {
          d.on = !!f;
          d.el.style.display = f ? '' : 'none';
        }
        if (!f) continue;
        if (d.own !== (i === focus)) {
          d.own = i === focus;
          d.el.classList.toggle('own', d.own);
        }
        // Medio px de resolución: un kart quieto o lento no escribe nada.
        const x = Math.round((f.x * k + ox) * px * 2) / 2;
        const y = Math.round((f.z * k + oy) * px * 2) / 2;
        if (x === d.x && y === d.y) continue;
        d.x = x;
        d.y = y;
        d.el.style.transform = `translate(${x}px,${y}px)`;
      }
    },
  };
}
