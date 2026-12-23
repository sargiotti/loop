import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import mundo from '../tracks/isla-mundo.json';
import type { Track } from '../sim/track';
import { quality } from './quality';
import { isla, SUN } from './isla-light';

// Agua y lava de la isla (I-01): el mar con su orilla, que también se ve desde abajo; el lago de la cueva, que refleja los cristales;
// las cascadas; el lago de lava del cráter con sus chorros; la bruma donde rompen, los haces de sol y el humo del volcán.

export interface Glow { p: THREE.Vector3; c: THREE.Color; size: number }
interface Fall { p: number[]; d: number[]; w: number; bottom: number; v: number; lava?: boolean }
const FALLS = mundo.falls as Fall[];
const NOISE = /* glsl */ `
float iHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float iNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iHash(i), iHash(i + vec2(1.0, 0.0)), f.x), mix(iHash(i + vec2(0.0, 1.0)), iHash(i + 1.0), f.x), f.y);
}
float net(vec2 p, float t) {
  vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(float(x), float(y)); float h = iHash(i + c) * 6.283;
    vec2 o = c + 0.5 + 0.36 * vec2(sin(h + t), cos(h * 1.7 + t * 0.8)) - f; float d = dot(o, o);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return sqrt(b) - sqrt(a);
}
`;
const LIGHTS = quality.level === 'low' ? 6 : 14;
const [KX, KZ] = mundo.lago;
const [VX, VZ, VR] = mundo.volcan;

export function createIslaWater(track: Track, shore: THREE.Texture, glows: Glow[], haze: { value: THREE.Color }): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    own.push(geo, mat);
    group.add(m);
    return m;
  };

  // Mar y lago: un solo plano. La textura dice dónde hay roca, qué hondura hay y dónde un túnel pasa en seco bajo el nivel ---------
  const lamps = glows.filter((g) => Math.hypot(g.p.x - KX, g.p.z - KZ) < 66 && g.p.y > 0).sort((a, b) => b.size - a.size).slice(0, LIGHTS);
  const feet = FALLS.filter((f) => !f.lava && f.bottom < mundo.water + 1).slice(0, 8).map((f) => {
    const t = Math.sqrt((2 * (f.p[1] - f.bottom)) / 14);
    return new THREE.Vector3(f.p[0] + f.d[0] * f.v * t, f.p[2] + f.d[1] * f.v * t, f.w * 0.6 + 1.6);
  });
  const [x0, z0, sx, sz] = mundo.shore;
  shore.wrapS = shore.wrapT = THREE.ClampToEdgeWrapping;
  const seaMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: {
      uTime: isla.time, uHaze: haze, uSun: { value: SUN }, tShore: { value: shore }, uShore: { value: new THREE.Vector4(x0, z0, sx, sz) }, uFeet: { value: feet },
      uP: { value: lamps.map((g) => g.p) }, uC: { value: lamps.map((g) => new THREE.Vector4(g.c.r, g.c.g, g.c.b, g.size)) },
    },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform vec3 uHaze, uSun; uniform sampler2D tShore; uniform vec4 uShore; uniform vec3 uFeet[${feet.length}]; uniform vec3 uP[${lamps.length}]; uniform vec4 uC[${lamps.length}];
      varying vec3 vW;
      ${NOISE}
      void main() {
        vec3 map = texture2D(tShore, vec2((vW.x - uShore.x) / uShore.z, (vW.z - uShore.y) / uShore.w)).rgb;
        if (map.b > 0.8) discard;
        float d = map.r * 10.0 - 2.0, deep = map.g * 20.0, lake = smoothstep(0.2, 0.4, map.b);
        vec2 p = vW.xz; vec3 e = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW), near = smoothstep(150.0, 30.0, dist);
        vec2 wv = vec2(iNoise(p * 0.55 + uTime * 0.5), iNoise(p * 0.55 + 31.0 - uTime * 0.45)) - 0.5;
        wv += 0.6 * (vec2(iNoise(p * 1.7 - uTime * 0.9), iNoise(p * 1.7 + 11.0 + uTime * 0.8)) - 0.5);
        if (!gl_FrontFacing) { // desde abajo: techo de luz que se mueve, con el sol roto en el medio
          float web = 1.0 - smoothstep(0.03, 0.16, net(p * 0.13 + wv * 0.35, uTime * 0.9));
          float up = max(-e.y, 0.0);
          vec3 c = mix(vec3(0.02, 0.30, 0.38), vec3(0.10, 0.62, 0.66), smoothstep(0.12, 0.7, up));
          c += web * vec3(0.30, 0.62, 0.55) * smoothstep(0.08, 0.5, up);
          float s = max(dot(-e, normalize(uSun + vec3(wv.x, 0.0, wv.y) * 0.35)), 0.0);
          c += vec3(1.0, 0.95, 0.70) * (smoothstep(0.90, 0.985, s) * 1.6 + pow(s, 8.0) * 0.35);
          c = mix(c, vec3(0.012, 0.20, 0.27), smoothstep(25.0, 110.0, dist));
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
          return;
        }
        float lines = 1.0 - smoothstep(0.05, 0.12, net(p * 0.24 + wv * 0.3, uTime * 0.8));
        vec3 n = normalize(vec3(wv.x * 0.16, 1.0, wv.y * 0.16)), r = reflect(-e, n), lit = vec3(0.0);
        float fres = pow(1.0 - max(e.y, 0.0), 3.0), sunny = 1.0;
        // Mar: escalones de color por hondura, arena que se trasluce en la orilla y chispas de sol.
        float h = deep + 1.6 * (iNoise(p * 0.10 + uTime * 0.05) - 0.5);
        vec3 c = mix(vec3(0.33, 0.78, 0.66), vec3(0.06, 0.56, 0.58), smoothstep(0.6, 2.6, h));
        c = mix(c, vec3(0.012, 0.36, 0.47), smoothstep(3.0, 7.0, h)); c = mix(c, vec3(0.008, 0.20, 0.36), smoothstep(9.0, 16.0, h));
        c *= 0.92 + 0.16 * iNoise(p * 0.035 + uTime * 0.03);
        c += lines * vec3(0.10, 0.24, 0.20) * near * smoothstep(12.0, 2.0, h);
        c = mix(c, uHaze * vec3(0.75, 0.95, 1.05), fres * 0.55);
        float sp = max(dot(normalize(vec3(wv.x * 0.9, 1.0, wv.y * 0.9)), normalize(e + uSun)), 0.0);
        c += vec3(1.0, 0.93, 0.72) * smoothstep(0.986, 0.993, sp) * 0.9 * smoothstep(260.0, 60.0, dist);
        if (lake > 0.0) {
          float open = smoothstep(1.35, 0.75, length((p - vec2(6.0, 74.0)) / vec2(33.0, 47.0)));
          vec3 k = mix(vec3(0.012, 0.10, 0.15), vec3(0.03, 0.50, 0.56), open), mirror = vec3(0.0);
          k = mix(k * 1.9 + vec3(0.0, 0.05, 0.05), k, smoothstep(0.4, 4.5, d));
          for (int i = 0; i < ${lamps.length}; i++) {
            vec3 q = uP[i] - vW; float s = uC[i].w; float l2 = dot(q, q);
            lit += uC[i].rgb / (1.0 + l2 / (s * s * 1.1));
            // Reflejo: el rayo reflejado pasa cerca del cristal; la mancha se estira hacia la cámara y tiembla.
            float a = max(dot(q, r), 0.0); vec3 m = q - r * a; m.y *= 0.42; float w = s * 0.17 + 0.012 * a;
            mirror += uC[i].rgb * smoothstep(w * 1.35, w * 0.7, length(m)) * step(1.0, a);
          }
          k += lit * vec3(0.30, 0.42, 0.42) + lines * (lit * 0.55 + vec3(0.02, 0.10, 0.10) + open * vec3(0.10, 0.36, 0.33)) * near;
          k += mirror * (0.22 + 0.78 * fres) * 1.15;
          c = mix(c, k, lake); sunny = mix(1.0, open, lake);
        }
        // Espuma: donde caen las cascadas, anillos que se abren; en la orilla, una línea y su eco.
        float foam = 0.0;
        for (int i = 0; i < ${feet.length}; i++) {
          float l = length(p - uFeet[i].xy) / uFeet[i].z; if (l > 3.0) continue;
          l += 0.5 * (iNoise(p * 0.7 - uTime * 0.7) - 0.5);
          foam = max(foam, smoothstep(1.05, 0.55, l)); foam = max(foam, smoothstep(0.7, 0.92, sin(l * 6.0 - uTime * 5.0)) * smoothstep(2.6, 1.0, l) * 0.6);
        }
        float edge = d + 0.35 * (iNoise(p * 0.8 + uTime * 0.2) - 0.5) + 0.25 * sin(uTime * 0.8 + p.x * 0.07 + p.y * 0.05) * (1.0 - lake); float ea = fwidth(edge) + 0.02;
        foam = max(foam, smoothstep(0.5 + ea, 0.5 - ea, edge)); foam = max(foam, 0.6 * smoothstep(0.11 + ea, 0.09, abs(edge - 1.3 - 0.4 * sin(uTime * 0.9 + p.x * 0.1))) * smoothstep(120.0, 40.0, dist));
        // Crestas sueltas mar adentro.
        foam = max(foam, smoothstep(0.80, 0.84, iNoise(vec2(p.x * 0.05 + uTime * 0.12, p.y * 0.22)) * 0.7 + iNoise(p * 0.6 + uTime * 0.4) * 0.3) * smoothstep(5.0, 9.0, h) * (1.0 - lake) * 0.7);
        // Adentro de la isla, donde ninguna calle ve la roca: sombra de selva en vez de espuma.
        float inside = smoothstep(-0.7, -1.5, d); foam *= 1.0 - inside; c = mix(c, vec3(0.045, 0.10, 0.03), inside);
        c = mix(c, vec3(0.85, 1.0, 0.98) * (0.22 + 0.72 * sunny) + lit * 0.7, foam * 0.92);
        c = mix(c, mix(uHaze, vec3(0.035, 0.125, 0.19), lake), smoothstep(mix(180.0, 60.0, lake), mix(900.0, 260.0, lake), dist) * 0.8);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const sea = add(new THREE.PlaneGeometry(5200, 5200).rotateX(-Math.PI / 2), seaMat, 'mar');
  sea.position.set(-20, mundo.water, -40);

  // Cascadas: chapa curva por la trayectoria del agua, cada hilo con su velocidad ------------------------------------
  const sheet = ({ p: [ox, oy, oz], d: [dx, dz], w, v, bottom }: Fall, grow: number): THREE.BufferGeometry => {
    const T = Math.sqrt((2 * (oy - bottom)) / 14);
    const rows = 24;
    const nx = 14;
    const pos: number[] = [];
    const run: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const t = (i / rows) * T;
      for (let j = 0; j <= nx; j++) {
        const u = j / nx - 0.5;
        const f = v * t + Math.cos(u * Math.PI) * 0.9 * (i / rows);
        const l = u * w * (1 + (grow * i) / rows);
        pos.push(ox + dx * f + dz * l, oy - 7 * t * t, oz + dz * f - dx * l);
        run.push(j / nx, 7 * t * t + v * t * 0.5, w, i / rows);
      }
      if (i) for (let j = 0; j < nx; j++) {
        const a = (i - 1) * (nx + 1) + j;
        idx.push(a, a + nx + 1, a + 1, a + 1, a + nx + 1, a + nx + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('run', new THREE.Float32BufferAttribute(run, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  };
  const fallMat = (lava: boolean): THREE.ShaderMaterial => new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: isla.time },
    vertexShader: 'attribute vec4 run; varying vec4 vRun; varying vec3 vW; void main() { vRun = run; vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec4 vRun; varying vec3 vW;
      ${NOISE}
      void main() {
        float x = vRun.x * vRun.z, y = vRun.y, e = min(vRun.x, 1.0 - vRun.x) * vRun.z;
        float strand = iNoise(vec2(x * 1.1, 3.0)); y += 1.5 * iNoise(vec2(x * 1.6, 8.0)); float v = y * 0.10 - uTime * ${lava ? '0.35' : '(1.5 + 0.7 * strand)'};
        float n = 0.55 * iNoise(vec2(x * 1.0, v)) + 0.45 * iNoise(vec2(x * 2.7 + 9.0, v * 1.7));
        float rag = 0.15 + 1.1 * iNoise(vec2(vRun.x > 0.5 ? 9.0 : 2.0, y * 0.35 - uTime * ${lava ? '0.5' : '2.4'})) * smoothstep(0.0, 0.25, vRun.w);
        if (e < rag) discard;
        float aa = fwidth(n) + 0.01;
${lava ? `
        vec3 c = mix(vec3(0.75, 0.07, 0.01), vec3(1.7, 0.42, 0.04), smoothstep(0.36 - aa, 0.36 + aa, n));
        c = mix(c, vec3(2.6, 1.25, 0.20), smoothstep(0.55 - aa, 0.55 + aa, n)); c = mix(c, vec3(0.16, 0.03, 0.02), smoothstep(0.5, 0.0, e - rag) * 0.8);` : `
        float gap = 0.6 * iNoise(vec2(x * 2.2, y * 0.09 - uTime * 1.3)) + 0.4 * iNoise(vec2(x * 5.0, y * 0.2 - uTime * 2.2));
        if (gap < 0.44 * smoothstep(0.25, 1.0, vRun.w)) discard; // abajo la cortina se abre en hilos
        vec3 c = mix(vec3(0.015, 0.24, 0.34), vec3(0.05, 0.42, 0.50), smoothstep(0.34 - aa, 0.34 + aa, n));
        c = mix(c, vec3(0.13, 0.52, 0.58), smoothstep(0.48 - aa, 0.48 + aa, n));
        c = mix(c, vec3(0.46, 0.74, 0.76), smoothstep(0.62 - aa, 0.62 + aa, n + 0.10 * vRun.w));
        float foam = max(smoothstep(0.75, 1.0, vRun.w + 0.18 * iNoise(vec2(x * 1.3, uTime * 2.0))), smoothstep(0.5, 0.15, e - rag));
        foam = max(foam, smoothstep(0.10, 0.0, vRun.w) * 0.7);
        c = mix(c, vec3(0.56, 0.78, 0.78), foam * 0.8) * 1.05;`}
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const lip = track.samples[Math.floor((mundo.lip / track.length) * track.samples.length)];
  const main: Fall = { p: [lip.x + lip.tx * 0.4, lip.y + 0.02, lip.z + lip.tz * 0.4], d: [lip.tx, lip.tz], w: lip.w + 3.6, v: 9.5, bottom: mundo.water - 0.3 };
  for (const lava of [false, true]) {
    const list = FALLS.filter((f) => !!f.lava === lava).map((f) => sheet(f, 0.35));
    if (!lava) list.push(sheet(main, 0.1));
    if (!list.length) continue;
    const m = add(mergeGeometries(list), fallMat(lava), lava ? 'chorros' : 'cascada');
    m.userData.noInk = true;
    m.frustumCulled = false;
  }

  // Lago de lava: placas que se corren y grietas que laten ------------------------------------------------------------
  const lavaMat = new THREE.ShaderMaterial({
    uniforms: { uTime: isla.time },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec3 vW;
      ${NOISE}
      void main() {
        vec2 p = vW.xz - vec2(${VX.toFixed(1)}, ${VZ.toFixed(1)}); float r = length(p), a = uTime * 0.012; p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
        vec2 q = p * 0.11 + 0.5 * vec2(iNoise(p * 0.07 + uTime * 0.05), iNoise(p * 0.07 + 9.0 - uTime * 0.04));
        float g = net(q, uTime * 0.16), g2 = net(q * 2.7 + 4.0, uTime * 0.2), hot = iNoise(p * 0.05 + uTime * 0.06);
        float aa = fwidth(g) + 0.01, w = 0.10 + 0.22 * smoothstep(0.4, 0.8, hot);
        vec3 crust = mix(vec3(0.05, 0.022, 0.025), vec3(0.15, 0.045, 0.03), iNoise(p * 0.6)) + vec3(0.30, 0.05, 0.0) * smoothstep(0.10, 0.02, g2);
        vec3 c = mix(crust, vec3(1.35, 0.24, 0.02), smoothstep(w + 0.05 + aa, w + 0.05 - aa, g));
        c = mix(c, vec3(2.3, 0.85, 0.08), smoothstep(w * 0.7 + aa, w * 0.7 - aa, g)); c = mix(c, vec3(2.9, 1.9, 0.55), smoothstep(w * 0.28 + aa, w * 0.28 - aa, g));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const lava = add(new THREE.CircleGeometry(VR - 4, 40).rotateX(-Math.PI / 2), lavaMat, 'lava');
  lava.position.set(VX, mundo.lava, VZ);

  // Bruma, brasas y humo: puntos que suben ---------------------------------------------------------------------------
  const rand = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const points = (spots: number[][], name: string, vert: string, frag: string, additive = false): void => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap((s) => s.slice(0, 3)), 3));
    g.setAttribute('seed', new THREE.Float32BufferAttribute(spots.flatMap((s) => s.slice(3)), 2));
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uTime: isla.time, uScale: { value: 800 } },
      vertexShader: `attribute vec2 seed; uniform float uTime, uScale; varying float vA, vS, vT; void main() { vS = seed.x; vec3 p = position; float t, k; ${vert} vT = t; vec4 m = viewMatrix * vec4(p, 1.0); vA *= smoothstep(4.0, 16.0, -m.z); gl_Position = projectionMatrix * m; gl_PointSize = uScale * k / -m.z; }`,
      fragmentShader: `varying float vA, vS, vT; uniform float uTime; ${NOISE} void main() { vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0 + 0.45 * (iNoise(q * 5.0 + vS * 50.0 + uTime * 0.3) - 0.5); ${frag}
        #include <colorspace_fragment>
      }`,
    });
    const m = new THREE.Points(g, mat);
    const size = new THREE.Vector2();
    m.onBeforeRender = (r) => (mat.uniforms.uScale.value = r.getDrawingBufferSize(size).y * 0.8);
    m.frustumCulled = false;
    m.name = name;
    own.push(g, mat);
    group.add(m);
  };
  const mist: number[][] = [];
  const n = Math.round(quality.particleScale * 34);
  const T = Math.sqrt((2 * (main.p[1] - main.bottom)) / 14);
  for (let i = 0; i < n * 3; i++) mist.push([main.p[0] + main.d[0] * main.v * T + (rand() - 0.5) * 24, mundo.water, main.p[2] + main.d[1] * main.v * T + (rand() - 0.5) * 9, rand(), 5 + rand() * 6]);
  for (const f of FALLS) if (!f.lava) for (let i = 0; i < n * 0.6; i++) {
    const t = Math.sqrt((2 * (f.p[1] - f.bottom)) / 14);
    mist.push([f.p[0] + f.d[0] * f.v * t + (rand() - 0.5) * f.w * 1.3, f.bottom, f.p[2] + f.d[1] * f.v * t + (rand() - 0.5) * f.w * 1.3, rand(), 3 + rand() * 3.5]);
  }
  points(mist, 'bruma', 't = fract(uTime * (0.16 + 0.1 * seed.x) + seed.x * 7.0); p.y += t * (2.0 + seed.y); p.x += sin(seed.x * 40.0) * t * 5.0; p.z += cos(seed.x * 31.0) * t * 5.0; vA = smoothstep(0.0, 0.15, t) * (1.0 - t); k = seed.y * (0.5 + t);',
    'gl_FragColor = vec4(vec3(0.55, 0.76, 0.76), smoothstep(1.0, 0.25, d) * vA * 0.5);');
  const embers = Array.from({ length: Math.round(220 * quality.particleScale) }, () => {
    const [a, q] = [rand() * 6.283, Math.sqrt(rand()) * (VR - 6)];
    return [VX + Math.cos(a) * q, mundo.lava, VZ + Math.sin(a) * q, rand(), 0.14 + rand() * 0.2];
  });
  points(embers, 'brasas', 't = fract(uTime * (0.07 + 0.09 * seed.x) + seed.x * 11.0); p.y += t * 42.0; p.x += sin(uTime * 0.9 + seed.x * 60.0) * 3.0 * t; p.z += cos(uTime * 0.7 + seed.x * 44.0) * 3.0 * t; vA = (1.0 - t) * smoothstep(0.0, 0.05, t); k = seed.y * (0.6 + 0.4 * sin(uTime * 9.0 + seed.x * 90.0));',
    'gl_FragColor = vec4(vec3(2.6, 0.8, 0.12) * smoothstep(1.0, 0.3, d) * vA, 1.0);', true);
  // Surtidores: cada boca escupe un arco de lava, se apaga y vuelve.
  const mouths = [[VX - 34, VZ + 22], [VX + 4, VZ + 44], [VX - 22, VZ - 34], [VX + 46, VZ + 26], [VX - 48, VZ - 8]];
  const spouts: number[][] = [];
  mouths.forEach(([x, z], k) => { for (let i = 0; i < 46 * Math.max(0.5, quality.particleScale); i++) spouts.push([x, mundo.lava - 0.5, z, k + rand() * 0.98, 0.7 + rand() * 1.1]); });
  points(spouts, 'surtidores', 'float g = floor(seed.x), q = fract(seed.x); float on = smoothstep(0.25, 0.7, sin(uTime * 0.55 + g * 1.9)); t = fract(uTime * 0.42 + q * 13.0); float a = q * 80.0, hgt = (12.0 + 9.0 * fract(q * 37.0)) * on; p.y += hgt * 4.0 * t * (1.0 - t); p.xz += vec2(cos(a), sin(a)) * t * (3.0 + 5.0 * fract(q * 91.0)); vA = on * smoothstep(0.0, 0.05, t); k = seed.y * (1.1 - 0.6 * t);',
    'if (d > 0.9) discard; gl_FragColor = vec4(d > 0.62 ? vec3(0.8, 0.10, 0.01) : d > 0.36 ? vec3(2.0, 0.55, 0.05) : vec3(2.8, 1.5, 0.35), step(0.05, vA));');
  // Humo del volcán y fumarolas: bolas de dibujo que miran a la cámara (con puntos, la placa recorta las grandes).
  const puffs = (spots: { p: number[]; seed: number; size: number; rise: number; drift: number; speed: number }[], hot: number): void => {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute('spot', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => [...s.p, s.seed])), 4));
    g.setAttribute('move', new THREE.InstancedBufferAttribute(new Float32Array(spots.flatMap((s) => [s.size, s.rise, s.drift, s.speed])), 4));
    g.instanceCount = spots.length;
    const mat = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { uTime: isla.time, uHot: { value: hot } },
      vertexShader: `attribute vec4 spot, move; uniform float uTime; varying vec2 vQ; varying float vT, vA, vS; void main() {
        float t = fract(uTime * move.w + spot.w); vT = t; vS = spot.w; vQ = position.xy * 1.25;
        vec3 p = spot.xyz; p.y += t * move.y; p.x -= t * t * move.z + sin(spot.w * 50.0) * move.x * 0.35 * t; p.z += cos(spot.w * 70.0) * move.x * 0.5 * t;
        vec4 m = viewMatrix * vec4(p, 1.0); vA = smoothstep(0.0, 0.08, t) * smoothstep(1.0, 0.62, t) * smoothstep(3.0, 12.0, -m.z);
        m.xy += vQ * move.x * (0.35 + 0.95 * sqrt(t)) * 0.5; gl_Position = projectionMatrix * m; }`,
      fragmentShader: `varying vec2 vQ; varying float vT, vA, vS; uniform float uTime, uHot; ${NOISE} void main() {
        float a = atan(vQ.y, vQ.x), lobe = 0.10 * abs(sin(a * 2.5 + vS * 40.0)) + 0.22 * (iNoise(vQ * 1.7 + vS * 90.0 + uTime * 0.08) - 0.5);
        float d = length(vQ) + 0.12 - lobe; if (d > 1.0) discard;
        float lit = dot(vQ, vec2(-0.45, 0.75)) + 0.35 * (iNoise(vQ * 2.6 + vS * 30.0) - 0.5);
        vec3 c = mix(mix(vec3(0.30, 0.20, 0.21), vec3(0.50, 0.46, 0.50), smoothstep(0.0, 0.45, vT)), vec3(0.72, 0.68, 0.66), 1.0 - uHot);
        c *= lit > 0.28 ? 1.22 : lit > -0.22 ? 1.0 : 0.80;
        c += uHot * vec3(0.9, 0.24, 0.04) * smoothstep(0.20, 0.0, vT);
        gl_FragColor = vec4(c, vA * smoothstep(1.0, 0.93, d) * mix(0.55, 0.85, uHot));
        #include <colorspace_fragment>
      }`,
    });
    const m = new THREE.Mesh(g, mat);
    m.frustumCulled = false;
    m.name = 'humo';
    own.push(g, mat);
    group.add(m);
  };
  const some = Math.max(0.6, quality.particleScale);
  const N = Math.round(34 * some);
  puffs(Array.from({ length: N }, (_, i) => ({ p: [VX + (rand() - 0.5) * 22, 34, VZ + (rand() - 0.5) * 22], seed: (i + 0.6 * rand()) / N, size: 26 + rand() * 16, rise: 135, drift: 80, speed: 0.014 })), 1);
  // Fumarolas al borde del camino del cráter: resoplan de a ratos.
  const main0 = track.branches[0];
  const vents: { p: number[]; seed: number; size: number; rise: number; drift: number; speed: number }[] = [];
  for (let s = 528, k = 0; s < 780; s += 27, k++) {
    const m = main0.samples[Math.round((s / main0.length) * main0.samples.length)];
    const lat = m.w / 2 + 2.4 + (k % 2) * 1.2; // del lado del cráter, donde no hay pared que las corte
    const n = Math.round(13 * some);
    for (let i = 0; i < n; i++) vents.push({ p: [m.x + m.tz * lat, m.y - 0.3, m.z - m.tx * lat], seed: (i + 0.5 * rand()) / n, size: 0.9 + rand() * 1.3, rise: 6.5, drift: 1.8, speed: 0.26 });
  }
  puffs(vents, 0);

  // Haces de sol: conos huecos que solo suman luz ---------------------------------------------------------------------
  const beamMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    uniforms: { uTime: isla.time },
    vertexShader: 'varying vec2 vUv; varying vec3 vN, vV; void main() { vUv = uv; vec4 m = modelViewMatrix * vec4(position, 1.0); vN = normalMatrix * normal; vV = -m.xyz; gl_Position = projectionMatrix * m; }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec2 vUv; varying vec3 vN, vV;
      ${NOISE}
      void main() {
        float f = abs(dot(normalize(vN), normalize(vV))); float a = pow(f, 1.8);
        float ray = 0.35 + 0.65 * smoothstep(0.3, 0.75, iNoise(vec2(vUv.x * 26.0, uTime * 0.12)));
        a *= ray * smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.8, vUv.y) * smoothstep(3.0, 16.0, length(vV));
        gl_FragColor = vec4(vec3(1.0, 0.86, 0.56) * a * 0.30, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  for (const [x, y, z, top, bot, len] of [[KX - 26, 46, KZ + 6, 7.5, 10, 56], [6, 50, 74, 17, 19, 62]]) {
    const m = add(new THREE.CylinderGeometry(top, bot, len, 40, 1, true).translate(0, -len / 2, 0), beamMat, 'haz');
    m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, SUN);
    m.position.set(x, y, z);
    m.renderOrder = 3;
  }
  return { group, dispose: () => own.forEach((o) => o.dispose()) };
}
