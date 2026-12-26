// Lo que dice el cartel de la salida: número y nombre del Hoyo, pintados sobre la tabla clara.
import * as THREE from 'three';
import { CANON_HOLES } from '../../sim/canon';
import { ISLA_HOLES } from '../../sim/holes';
import { CIELO_HOLES } from '../../sim/cielo';
import { NIEVE_HOLES } from '../../sim/nieve';
import { YARD } from '../../sim/hole';
import type { Hole } from '../../sim/hole';
import { holeName } from '../../ui/text';

export function sign(hole: Hole, at: { x: number; y: number; turn: number; size: number }): THREE.Mesh {
  const { x: px, y: py, turn, size } = at;
  const [W, H] = [512, 186];
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [W, H];
  const g = canvas.getContext('2d')!;
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const paint = (): void => {
    g.clearRect(0, 0, W, H);
    [g.textAlign, g.textBaseline, g.lineJoin] = ['center', 'middle', 'round'];
    g.fillStyle = '#fa6258';
    g.strokeStyle = '#5c1e30';
    g.lineWidth = 7;
    g.beginPath();
    g.arc(92, H / 2, 66, 0, 7);
    g.fill();
    g.stroke();
    g.font = '800 104px Golf, sans-serif';
    g.lineWidth = 12;
    const n = String(({ beach: ISLA_HOLES, canyon: CANON_HOLES, snow: NIEVE_HOLES, sky: CIELO_HOLES }[hole.world]).findIndex((d) => d.id === hole.def.id) + 1);
    g.strokeText(n, 92, H / 2 + 8);
    g.fillStyle = '#fffaf0';
    g.fillText(n, 92, H / 2 + 8);
    // En un renglón si entra grande; si no, en dos.
    const name = holeName(hole.def.id);
    const fit = (lines: string[], most: number): number => {
      let k = most;
      do g.font = `800 ${k}px Golf, sans-serif`;
      while (lines.some((l) => g.measureText(l).width > W - 196) && (k -= 3) > 24);
      return k;
    };
    const cut = name.lastIndexOf(' ');
    const lines = fit([name], 82) < 58 && cut > 0 ? [name.slice(0, cut), name.slice(cut + 1)] : [name];
    const tall = fit(lines, lines.length > 1 ? 72 : 82);
    g.fillStyle = '#5c1e30';
    lines.forEach((l, i) => g.fillText(l, 172 + (W - 190) / 2, H / 2 + 6 + (i - (lines.length - 1) / 2) * tall * 0.98));
    map.needsUpdate = true;
  };
  paint();
  void document.fonts?.load('800 104px Golf').then(paint, () => undefined);
  const k = 2.4 * size; // el modelo mide 1 = 2,4 m
  const [x, z] = [px * YARD, -py * YARD];
  const m = new THREE.Mesh(new THREE.PlaneGeometry(0.65 * k, 0.236 * k).rotateZ(-0.026).translate(0, 0.42 * k, 0.058 * k), new THREE.MeshLambertMaterial({ map, transparent: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  m.position.set(x, Math.max(-0.1, hole.height(x, z)), z);
  m.rotation.y = (turn * Math.PI) / 180;
  m.receiveShadow = true;
  m.name = 'nombre';
  return m;
}
