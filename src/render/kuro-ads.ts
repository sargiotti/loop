import * as THREE from 'three';

// Dibujos de Kuro City hechos en canvas: signos inventados, íconos de carteles y anuncios de la pantalla gigante.

type G = CanvasRenderingContext2D;

// Signo inventado en un cuadro de lado s: trazos sobre una grilla de 3 x 3.
export function glyph(g: G, x: number, y: number, s: number, r: () => number): void {
  const at = (i: number, j: number): [number, number] => [x + (i * s) / 2, y + (j * s) / 2];
  g.beginPath();
  const n = 3 + Math.floor(r() * 3);
  for (let k = 0; k < n; k++) {
    const i = Math.floor(r() * 3);
    const j = Math.floor(r() * 3);
    g.moveTo(...at(i, j));
    if (r() < 0.5) g.lineTo(...at(i === 2 ? 0 : 2, j));
    else {
      g.lineTo(...at(i, j === 2 ? 0 : 2));
      if (r() < 0.5) g.lineTo(...at((i + 1) % 3, j === 2 ? 0 : 2));
    }
  }
  g.stroke();
}

// Íconos centrados en (x, y), de lado s; usan el color de trazo y de relleno vigentes.
export type Icon = 'bowl' | 'fish' | 'cat' | 'can' | 'bolt';
export const ICONS: Icon[] = ['bowl', 'fish', 'cat', 'can', 'bolt'];
export function icon(g: G, kind: Icon, x: number, y: number, s: number): void {
  g.save();
  g.translate(x, y);
  g.scale(s / 100, s / 100);
  g.lineWidth = 8;
  g.beginPath();
  if (kind === 'bowl') {
    g.arc(0, 0, 44, 0, Math.PI);
    g.closePath();
    g.fill();
    g.fillRect(-20, 42, 40, 8);
    g.beginPath();
    for (const k of [-22, 0, 22]) {
      g.moveTo(k, -12);
      g.bezierCurveTo(k - 14, -24, k + 14, -34, k, -48);
    }
    g.stroke();
  } else if (kind === 'fish') {
    g.ellipse(-8, 0, 34, 20, 0, 0, Math.PI * 2);
    g.moveTo(20, 0); g.lineTo(48, -22); g.lineTo(48, 22);
    g.closePath();
    g.fill();
  } else if (kind === 'cat') {
    g.arc(0, 8, 36, 0, Math.PI * 2);
    g.moveTo(-36, 0); g.lineTo(-34, -46); g.lineTo(-6, -24);
    g.moveTo(36, 0); g.lineTo(34, -46); g.lineTo(6, -24);
    g.fill();
    g.globalCompositeOperation = 'source-atop';
    g.strokeStyle = '#1a1024';
    g.beginPath();
    g.moveTo(-22, 4); g.quadraticCurveTo(-14, -8, -6, 4);
    g.moveTo(22, 4); g.quadraticCurveTo(14, -8, 6, 4);
    g.moveTo(-10, 22); g.quadraticCurveTo(-5, 30, 0, 22); g.quadraticCurveTo(5, 30, 10, 22);
    g.stroke();
  } else if (kind === 'can') {
    g.rect(-24, -38, 48, 76);
    g.fill();
    g.clearRect(-24, -8, 48, 12);
    g.strokeRect(-24, -38, 48, 76);
  } else {
    g.moveTo(10, -50); g.lineTo(-30, 8); g.lineTo(-4, 8); g.lineTo(-12, 50); g.lineTo(30, -10); g.lineTo(4, -10);
    g.closePath();
    g.fill();
  }
  g.restore();
}

// Anuncios de la pantalla: 2 apaisados (1024 x 256) arriba y 4 verticales (256 x 341) debajo.
export function adsTexture(r: () => number): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d') as G;
  g.lineJoin = g.lineCap = 'round';
  const write = (x: number, y: number, s: number, n: number, color: string, down = false): void => {
    g.strokeStyle = color;
    g.lineWidth = s * 0.2;
    for (let i = 0; i < n; i++) glyph(g, x + (down ? 0 : i * s * 1.45), y + (down ? i * s * 1.45 : 0), s, r);
  };
  const burst = (x: number, y: number, w: number, h: number, a: string, b: string): void => {
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.fillStyle = a;
    g.fillRect(x, y, w, h);
    g.fillStyle = b;
    for (let i = 0; i < 12; i++) {
      const t = (i * Math.PI) / 6;
      g.beginPath();
      g.moveTo(x + w / 2, y + h / 2);
      g.arc(x + w / 2, y + h / 2, w, t, t + Math.PI / 12);
      g.fill();
    }
    g.restore();
  };
  // Apaisado 1: plato de fideos.
  burst(0, 0, 1024, 256, '#c2126b', '#e0247f');
  g.fillStyle = '#ffe23a';
  g.strokeStyle = '#fff6ea';
  icon(g, 'bowl', 150, 135, 210);
  icon(g, 'bowl', 874, 135, 210);
  write(310, 80, 96, 3, '#fff6ea');
  // Apaisado 2: flechas hacia el hueco y rayo.
  g.fillStyle = '#0d6f8c';
  g.fillRect(0, 256, 1024, 256);
  g.fillStyle = '#1fe0ee';
  for (let i = 0; i < 4; i++) for (const m of [1, -1]) {
    const x = 512 + m * (230 + i * 80);
    g.beginPath();
    g.moveTo(x + m * 60, 286); g.lineTo(x + m * 20, 286); g.lineTo(x - m * 30, 384); g.lineTo(x + m * 20, 482); g.lineTo(x + m * 60, 482); g.lineTo(x + m * 10, 384);
    g.fill();
  }
  g.fillStyle = '#ffe23a';
  icon(g, 'bolt', 512, 384, 210);
  // Verticales.
  const V: [Icon, string, string, string][] = [
    ['cat', '#3a1470', '#4d1c8f', '#ffe23a'],
    ['can', '#0a7f96', '#0c95ae', '#fff6ea'],
    ['fish', '#c2126b', '#d81e78', '#fff6ea'],
    ['bowl', '#d8a514', '#e8b820', '#7a1048'],
  ];
  V.forEach(([k, a, b, ink], i) => {
    const x = i * 256;
    burst(x, 512, 256, 341, a, b);
    g.fillStyle = g.strokeStyle = ink;
    if (k === 'can') {
      g.fillStyle = '#ff2f8e';
    }
    icon(g, k, x + 128, 640, 190);
    write(x + 42, 768, 46, 3, ink);
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// Pantalla: cambia de anuncio cada 3 s con un barrido en bloques. Atributos: uv 0..1 del panel y `slot` (0/1 vertical, 2 apaisado).
export function screenMaterial(map: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uMap: { value: map } },
    vertexShader: 'attribute float slot;\nvarying vec2 vP;\nvarying float vSlot;\nvoid main() { vP = uv; vSlot = slot; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform sampler2D uMap;
varying vec2 vP;
varying float vSlot;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
vec2 ad(float n, vec2 p) {
  if (vSlot > 1.5) return vec2(p.x, 1.0 - (mod(n, 2.0) + 1.0 - p.y) * 0.25);
  return vec2((mod(n + vSlot * 2.0, 4.0) + p.x) * 0.25, 0.5 - (1.0 - p.y) * 0.333);
}
void main() {
  float t = uTime / 3.0 + vSlot * 0.23;
  float n = floor(t);
  vec2 grid = vSlot > 1.5 ? vec2(28.0, 7.0) : vec2(9.0, 12.0);
  float turn = smoothstep(0.0, 0.16, fract(t)) * 1.3 - 0.3 * h(floor(vP * grid) + n);
  vec2 p = clamp(vP, 0.004, 0.996);
  vec3 c = texture2D(uMap, ad(turn > 0.8 ? n : n - 1.0 + 4.0, p)).rgb;
  c *= 0.9 + 0.1 * step(0.35, fract(vP.y * grid.y * 3.0));
  gl_FragColor = vec4(c, 1.0);
  #include <colorspace_fragment>
}`,
  });
}

// Agua del desagüe: oscura, con vetas claras que corren cuesta abajo. uv = (m desde la calle, s).
export function canalMaterial(fog: { value: THREE.Color }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFog: fog },
    vertexShader: 'varying vec2 vP;\nvarying float vD;\nvoid main() { vP = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vD = -m.z; gl_Position = projectionMatrix * m; }',
    fragmentShader: /* glsl */ `
uniform float uTime;
uniform vec3 uFog;
varying vec2 vP;
varying float vD;
float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main() {
  float lane = floor(vP.x / 0.8);
  float k = h(vec2(lane, 3.0));
  float run = vP.y / (7.0 + 6.0 * k) - uTime * (0.7 + 0.6 * k) + k * 9.0;
  float f = fract(run), e = abs(fract(vP.x / 0.8) - 0.5) * 2.0;
  float px = fwidth(vP.x / 0.8);
  float streak = step(h(vec2(lane, floor(run))), 0.55) * step(f, 0.55) * (1.0 - smoothstep(0.42 - px, 0.42 + px, e)) * (1.0 - smoothstep(0.4, 1.2, px));
  float foam = 1.0 - smoothstep(0.2, 0.3, min(vP.x, 8.0 - vP.x) + 0.12 * sin(vP.y * 1.7 + uTime * 3.0));
  vec3 c = mix(vec3(0.005, 0.10, 0.095), vec3(0.05, 0.62, 0.42), streak * 0.75);
  c = mix(c, vec3(0.42, 0.9, 0.7), foam * 0.7);
  gl_FragColor = vec4(mix(c, uFog, smoothstep(90.0, 720.0, vD)), 1.0);
  #include <colorspace_fragment>
}`,
  });
}
