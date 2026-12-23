// Hoyo visto de arriba: para la pantalla de carga y el mapita.
import { BEACH, TEE_R } from '../sim/hole';
import type { Hole } from '../sim/hole';

export interface HoleMap { canvas: HTMLCanvasElement; x0: number; z0: number; w: number; h: number }
const RGB: Record<string, [number, number, number]> = {
  water: [0, 0, 0], sand: [222, 214, 196], rough: [112, 124, 112], fairway: [176, 190, 168], green: [226, 240, 216], bunker: [250, 246, 234], stream: [120, 160, 176], tee: [245, 242, 236],
};
export function drawMap(hole: Hole): HoleMap {
  const { nx, nz, x0, z0, fields: f } = hole;
  // Recorte a la tierra
  let [a, b, c, d] = [nx, 0, nz, 0];
  for (let j = 0; j < nz; j += 2) for (let i = 0; i < nx; i += 2) if (f.land[j * nx + i] < 3) [a, b, c, d] = [Math.min(a, i), Math.max(b, i), Math.min(c, j), Math.max(d, j)];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [b - a + 1, d - c + 1];
  const g = canvas.getContext('2d')!;
  const img = g.createImageData(canvas.width, canvas.height);
  for (let j = c; j <= d; j++) {
    for (let i = a; i <= b; i++) {
      const k = j * nx + i;
      const land = f.land[k];
      const tee = Math.hypot(x0 + i - hole.tee.x, z0 + j - hole.tee.z) < TEE_R;
      const kind = land > 0 ? 'water' : f.stream[k] < 0 ? 'stream' : f.green[k] < 0 ? 'green' : f.bunker[k] < 0 ? 'bunker' : tee ? 'tee' : f.fairway[k] < 0 ? 'fairway' : land > -BEACH ? 'sand' : 'rough';
      const o = ((j - c) * canvas.width + i - a) * 4;
      img.data.set([...RGB[kind], land > 0 ? 0 : 255], o);
    }
  }
  g.putImageData(img, 0, 0);
  return { canvas, x0: x0 + a, z0: z0 + c, w: canvas.width, h: canvas.height };
}
