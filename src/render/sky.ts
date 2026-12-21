import * as THREE from 'three';
import { quality } from './quality';

// Cielo de Nave Quemada (P-02): domo procedural de ceniza y humo, sol rojizo velado, resplandor de la
// fundición y anillos de siluetas planas de una ciudad-catedral en ruinas. Está "en el infinito" (sigue la
// posición del kart) y todo es transparente a propósito: así el pase de tinta no lo contornea.

const R_DOME = 3000;

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const VERT = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uGlowDir;
uniform vec3 uHaze;
varying vec3 vDir;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// Ruido y copos que se repiten cada per celdas en x: envuelven el horizonte sin costura.
float vnoise(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float x0 = mod(i.x, per), x1 = mod(i.x + 1.0, per);
  return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), f.x), mix(hash(vec2(x0, i.y + 1.0)), hash(vec2(x1, i.y + 1.0)), f.x), f.y);
}
// Cerca del centro de un copo da 1 y baja hacia los bordes: al cortarlo quedan lóbulos redondos.
float puffs(vec2 p, float per) {
  vec2 i = floor(p), f = fract(p);
  float m = 1.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y));
    float h = hash(vec2(mod(i.x + c.x, per), i.y + c.y));
    vec2 o = c + 0.5 + 0.38 * vec2(cos(h * 6.283), sin(h * 6.283)) - f;
    m = min(m, dot(o, o));
  }
  return 1.0 - sqrt(m);
}
// Densidad de las nubes en (vuelta 0..1, altura): bancos anchos con el borde en copos de dos tamaños.
float clouds(vec2 q) {
  float s = 0.72 * vnoise(vec2(q.x * 11.0, q.y * 4.2 + 2.0), 11.0) + 0.24 * vnoise(vec2(q.x * 27.0, q.y * 9.0), 27.0);
  s += 0.2 * puffs(vec2(q.x * 46.0, q.y * 8.5), 46.0);
#if OCTAVES > 2
  s += 0.09 * puffs(vec2(q.x * 118.0, q.y * 21.0), 118.0);
#else
  s += 0.045;
#endif
  return s;
}

void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 ash = vec3(0.169, 0.161, 0.149);      // #2b2926
  vec3 bronze = vec3(0.541, 0.416, 0.18);    // #8a6a2e
  vec3 amber = vec3(0.91, 0.56, 0.16);
  // Degradé: bruma (igual a la niebla) en el horizonte, ámbar-bronce, ceniza arriba.
  float up = clamp(h, 0.0, 1.0);
  vec3 haze = pow(uHaze, vec3(1.0 / 2.2));
  vec3 col = mix(haze, bronze, smoothstep(0.0, 0.05, h));
  col = mix(col, amber * 0.8, smoothstep(0.02, 0.1, h) * (1.0 - smoothstep(0.1, 0.3, h)) * 0.5);
  col = mix(col, ash, smoothstep(0.08, 0.7, h));

  // Resplandor de la fundición: lóbulo naranja en el horizonte, del lado de las chimeneas.
  float az = clamp(dot(normalize(d.xz), normalize(uGlowDir.xz)), -1.0, 1.0);
  float lobe = pow(max(az, 0.0), 6.0) * exp(-max(h, 0.0) * 7.0);
  col += vec3(1.0, 0.42, 0.08) * lobe * 0.75 * step(-0.02, h);

  // Sol rojizo velado.
  float sd = max(dot(d, uSunDir), 0.0);
  vec3 sunCol = vec3(1.0, 0.32, 0.14);
  col += sunCol * pow(sd, 6.0) * 0.28;
  float disc = smoothstep(0.9965, 0.9985, sd);

  // Bancos de nubes de cómic: borde irregular de copos y tres tonos sacados del propio cielo, así acompañan sin competir con
  // la Pista. Son anchos y pegados entre sí: sueltos y oscuros se leían como objetos en el aire.
  vec2 q = vec2(atan(d.x, d.z + 1e-5) / 6.28318 + 0.5 + uTime * 0.0006, h);
  float edge = clouds(q) - COVER;
  float mask = smoothstep(0.05, 0.2, h) * (1.0 - smoothstep(0.45, 0.8, h));
  float aa = clamp(fwidth(edge), 0.002, 0.03);
  float body = smoothstep(-aa, aa, edge);
  // Panza en sombra y borde iluminado del lado del sol y la fundición.
  float sunSide = dot(normalize(vec2(uSunDir.z, -uSunDir.x)), normalize(d.xz)); // a qué lado queda el sol
  float rim = smoothstep(-aa, aa, edge - clouds(q + vec2(-sunSide * 0.006, 0.03)) + COVER - 0.05);
  float belly = smoothstep(-aa, aa, edge - 0.13);
  float warm = clamp(pow(sd, 2.0) * 0.9 + lobe * 0.8, 0.0, 1.0);
  vec3 tone = mix(col * vec3(0.88, 0.82, 0.8), col * vec3(0.76, 0.68, 0.66), belly);
  tone = mix(tone, col * vec3(1.06, 1.0, 0.94) + vec3(0.045, 0.022, 0.01) * (1.0 + 2.0 * warm), rim * (1.0 - smoothstep(0.07, 0.16, edge)));
  float line = smoothstep(-0.018 - aa, -0.018, edge) * (1.0 - smoothstep(0.0, aa, edge)); // contorno fino, apenas más oscuro
  col = mix(col, vec3(1.0, 0.3, 0.14) * 0.55, disc * (1.0 - body * mask) * 0.9);
  col = mix(col, tone, body * mask * 0.85);
  col = mix(col, col * 0.7, line * mask * 0.7);

  gl_FragColor = vec4(pow(clamp(col, 0.0, 1.0), vec3(2.2)), 1.0);
  #include <colorspace_fragment>
}`;

interface Poly { pts: [number, number][] }

// Edificio plano en coordenadas locales (u a lo ancho, v hacia arriba); devuelve polígonos convexos.
function building(r: () => number, kind: number, w: number, h: number): Poly[] {
  const hw = w / 2;
  const out: Poly[] = [];
  const rect = (x0: number, x1: number, y0: number, y1: number): void => {
    out.push({ pts: [[x0, y0], [x1, y0], [x1, y1], [x0, y1]] });
  };
  if (kind === 0) {
    // Aguja de catedral: nave baja con torre y flecha.
    rect(-hw, hw, 0, h * 0.55);
    rect(-hw * 0.32, hw * 0.32, 0, h * 0.85);
    out.push({ pts: [[-hw * 0.32, h * 0.85], [hw * 0.32, h * 0.85], [0, h * 1.25]] });
    out.push({ pts: [[-hw, h * 0.55], [-hw * 0.5, h * 0.55], [-hw * 0.75, h * 0.8]] });
    out.push({ pts: [[hw, h * 0.55], [hw * 0.5, h * 0.55], [hw * 0.75, h * 0.8]] });
  } else if (kind === 1) {
    // Chimenea de fundición, con boca quebrada.
    rect(-hw * 0.22, hw * 0.22, 0, h);
    out.push({ pts: [[-hw * 0.34, h], [hw * 0.34, h], [hw * 0.22, h * 0.94], [-hw * 0.22, h * 0.94]] });
    rect(-hw * 0.6, hw * 0.6, 0, h * 0.18);
  } else if (kind === 2) {
    // Cúpula rota.
    const n = 8;
    const arc: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI;
      const cut = i > 4 && i < 7 ? 0.75 : 1;
      arc.push([-Math.cos(a) * hw * 0.8, h * 0.45 + Math.sin(a) * h * 0.45 * cut]);
    }
    out.push({ pts: [[-hw * 0.8, 0], [hw * 0.8, 0], ...arc.reverse()] });
    rect(-hw, hw, 0, h * 0.4);
  } else if (kind === 3) {
    // Muro roto con almenas y arco.
    const steps = 5;
    const top: [number, number][] = [];
    for (let i = 0; i <= steps; i++) top.push([-hw + (i / steps) * w, h * (0.6 + r() * 0.4)]);
    out.push({ pts: [[-hw, 0], [hw, 0], ...top.reverse()] });
  } else {
    // Torre cuadrada ruinosa de dos cuerpos.
    rect(-hw * 0.7, hw * 0.7, 0, h * 0.7);
    rect(-hw * 0.45, hw * 0.45, h * 0.7, h * (0.9 + r() * 0.1));
    out.push({ pts: [[-hw * 0.45, h * 0.95], [-hw * 0.2, h * 1.0], [-hw * 0.2, h * 0.9]] });
  }
  return out;
}

function skylineRing(seed: number, radius: number, count: number, scale: number, base: number, color: THREE.Color, haze: THREE.Color, mix: number): THREE.Mesh {
  const r = rng(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const c0 = color.clone().lerp(haze, mix);
  const c1 = color.clone().lerp(haze, Math.min(1, mix + 0.3)); // la base se funde con la bruma
  const push = (x: number, y: number, z: number, t: number): void => {
    pos.push(x, y, z);
    const c = c0.clone().lerp(c1, 1 - t);
    col.push(c.r, c.g, c.b, 1);
  };
  const tri = (a: [number, number], b: [number, number], c: [number, number], th: number, hMax: number): void => {
    for (const p of [a, b, c]) {
      const ang = th + p[0] / radius;
      push(Math.sin(ang) * radius, base + p[1], Math.cos(ang) * radius, Math.min(1, p[1] / hMax));
    }
  };
  const step = (Math.PI * 2) / count;
  for (let i = 0; i < count; i++) {
    const th = i * step + (r() - 0.5) * step * 0.4;
    const kind = Math.floor(r() * 5);
    const w = (30 + r() * 50) * scale;
    const h = (60 + r() * 140) * scale * (kind === 1 ? 1.2 : 1);
    for (const poly of building(r, kind, w, h)) {
      for (let k = 1; k + 1 < poly.pts.length; k++) tri(poly.pts[0], poly.pts[k], poly.pts[k + 1], th, h * 1.3 + 1);
    }
    // base continua: manzana de edificios bajos entre torres
    const bw = step * radius * 0.55;
    const bh = (10 + r() * 25) * scale;
    for (const [a, b, c] of [[[-bw, 0], [bw, 0], [bw, bh]], [[-bw, 0], [bw, bh], [-bw, bh]]] as [number, number][][]) tri(a, b, c, th, bh);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  return m;
}

// Columnas de humo que suben de chimeneas del anillo: tiras onduladas que se ensanchan y se desvanecen.
function smokeColumns(seed: number, radius: number, count: number, color: THREE.Color, scale: number, base: number): THREE.Mesh {
  const r = rng(seed);
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const SEG = 8;
  for (let i = 0; i < count; i++) {
    const th = r() * Math.PI * 2;
    const h0 = (120 + r() * 60) * scale;
    const hLen = (380 + r() * 260) * scale;
    const w0 = 14 * scale;
    const drift = (r() - 0.5) * 180 * scale;
    const ph = r() * 6;
    const v0 = pos.length / 3;
    for (let k = 0; k <= SEG; k++) {
      const t = k / SEG;
      const y = base + h0 + t * hLen;
      const u = drift * t * t + Math.sin(t * 5 + ph) * 18 * scale * t;
      const w = w0 + t * 90 * scale;
      const a = 0.62 * Math.pow(1 - t, 1.2) * Math.min(1, t * 6 + 0.25);
      for (const side of [-1, 1]) {
        const ang = th + (u + side * w) / radius;
        pos.push(Math.sin(ang) * radius, y, Math.cos(ang) * radius);
        col.push(color.r, color.g, color.b, a);
      }
      if (k < SEG) {
        const o = v0 + k * 2;
        idx.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  geo.setIndex(idx);
  const mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide, transparent: true, depthWrite: false, fog: false });
  const m = new THREE.Mesh(geo, mat);
  m.frustumCulled = false;
  return m;
}

export interface Sky {
  group: THREE.Group;
  update(dt: number, x: number, z: number): void;
  veil(color: THREE.Color, amount: number): void; // 0..1: cuánto tapa la niebla al cielo entero
  dispose(): void;
}

export function createSky(opts: { sunDir: THREE.Vector3; glowDir: THREE.Vector3; haze: THREE.Color }): Sky {
  const low = quality.level === 'low';
  const group = new THREE.Group();
  const geo = new THREE.SphereGeometry(R_DOME, low ? 24 : 40, low ? 12 : 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    side: THREE.BackSide,
    transparent: true, // el pase de tinta no dibuja transparentes: el cielo queda sin contorno
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uSunDir: { value: opts.sunDir.clone().normalize() },
      uGlowDir: { value: opts.glowDir.clone().normalize() },
      uHaze: { value: opts.haze.clone() },
    },
    defines: { OCTAVES: low ? 2 : 3, COVER: '0.63' },
  });
  const dome = new THREE.Mesh(geo, mat);
  dome.renderOrder = -10;
  dome.frustumCulled = false;
  group.add(dome);

  // Anillos de siluetas: más lejos = más grande y más claro (perspectiva atmosférica).
  const ash = new THREE.Color(0x2b2926);
  const rings: THREE.Mesh[] = [];
  const specs = low
    ? [{ r: 1800, n: 46, s: 2.2, mix: 0.45 }]
    : [
        { r: 1300, n: 52, s: 1.5, mix: 0.2 },
        { r: 1900, n: 70, s: 2.3, mix: 0.45 },
        { r: 2500, n: 88, s: 3.2, mix: 0.68 },
      ];
  specs.forEach((sp, k) => {
    const ring = skylineRing(101 + k * 17, sp.r, sp.n, sp.s, -60, ash, opts.haze, sp.mix);
    rings.push(ring);
    group.add(ring);
    const sm = smokeColumns(7 + k, sp.r - 5, low ? 3 : 4, ash.clone().lerp(opts.haze, sp.mix + 0.1), sp.s, -60);
    rings.push(sm);
    group.add(sm);
  });
  // Los anillos más lejanos se dibujan primero, así los cercanos los tapan.
  rings.forEach((m, i) => (m.renderOrder = -9 - (i + 1) * 0.01));

  // Velo de niebla sobre todo el cielo (solo dentro de la cripta; apagado no se dibuja).
  const veilMat = new THREE.MeshBasicMaterial({ side: THREE.BackSide, transparent: true, opacity: 0, depthWrite: false, fog: false });
  const veil = new THREE.Mesh(new THREE.SphereGeometry(900, 16, 8), veilMat);
  veil.renderOrder = -8;
  veil.frustumCulled = false;
  veil.visible = false;
  group.add(veil);

  let clock = 0;
  return {
    group,
    veil(color: THREE.Color, amount: number): void {
      veil.visible = amount > 0.001;
      veilMat.color.copy(color);
      veilMat.opacity = amount;
    },
    update(dt: number, x: number, z: number): void {
      clock += dt;
      mat.uniforms.uTime.value = clock;
      group.position.set(x, 0, z);
    },
    dispose(): void {
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        m.geometry.dispose();
        (m.material as THREE.Material).dispose();
      });
    },
  };
}
