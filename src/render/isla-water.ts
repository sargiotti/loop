import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import mundo from '../tracks/isla-muestra-mundo.json';
import type { Track } from '../sim/track';
import { quality } from './quality';
import { isla } from './isla-light';

// Agua de la muestra de la isla (I-00): el lago de la cueva, que refleja los cristales; la cascada grande por la que se cae y las
// que bajan por las paredes del pozo; la bruma donde rompen, y los haces de sol que entran por los agujeros del techo.

export interface Glow { p: THREE.Vector3; c: THREE.Color; size: number }
const NOISE = /* glsl */ `
float iHash(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
float iNoise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(iHash(i), iHash(i + vec2(1.0, 0.0)), f.x), mix(iHash(i + vec2(0.0, 1.0)), iHash(i + 1.0), f.x), f.y);
}
`;
const LIGHTS = quality.level === 'low' ? 8 : 16;
export const WELL = new THREE.Vector4(0, 305, 30, 38); // pozo: centro y radios

const SIDE_FALLS: [number, number, number][] = [[0.35, 7, 45], [1.0, 3.2, 47], [2.35, 9, 44], [-0.42, 4, 46], [2.9, 3, 47]]; // ángulo en el pozo, ancho y altura

export function createIslaWater(track: Track, shore: THREE.Texture, glows: Glow[]): { group: THREE.Group; update(dt: number, x: number, y: number, z: number): void; dispose(): void } {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  const add = (geo: THREE.BufferGeometry, mat: THREE.Material, name: string): THREE.Mesh => {
    const m = new THREE.Mesh(geo, mat);
    m.name = name;
    own.push(geo, mat);
    group.add(m);
    return m;
  };

  // Lago ----------------------------------------------------------------------------------------------------------
  const lamps = glows.filter((g) => g.p.z > 255 && g.p.z < 425).sort((a, b) => b.size - a.size).slice(0, LIGHTS);
  const [x0, z0, sx, sz] = mundo.shore;
  const lakeMat = new THREE.ShaderMaterial({
    uniforms: {
      uTime: isla.time, tShore: { value: shore }, uShore: { value: new THREE.Vector4(x0, z0, sx, sz) }, uWell: { value: WELL }, uFeet: { value: SIDE_FALLS.map(([a, w]) => new THREE.Vector3(WELL.x + Math.cos(a) * 28, WELL.y + Math.sin(a) * 35, w * 0.6 + 1.6)) },
      uP: { value: lamps.map((g) => g.p) }, uC: { value: lamps.map((g) => new THREE.Vector4(g.c.r, g.c.g, g.c.b, g.size)) },
    },
    vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: /* glsl */ `
      uniform float uTime; uniform sampler2D tShore; uniform vec4 uShore, uWell; uniform vec3 uFeet[5]; uniform vec3 uP[${lamps.length}]; uniform vec4 uC[${lamps.length}];
      varying vec3 vW;
      ${NOISE}
      float net(vec2 p, float t) {
        vec2 i = floor(p), f = fract(p); float a = 9.0, b = 9.0;
        for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
          vec2 c = vec2(float(x), float(y)); float h = iHash(i + c) * 6.283;
          vec2 o = c + 0.5 + 0.36 * vec2(sin(h + t), cos(h * 1.7 + t * 0.8)) - f; float d = dot(o, o);
          if (d < a) { b = a; a = d; } else if (d < b) b = d;
        }
        return sqrt(b) - sqrt(a);
      }
      void main() {
        float d = texture2D(tShore, vec2((vW.x - uShore.x) / uShore.z, (vW.z - uShore.y) / uShore.w)).r * 8.0;
        vec2 p = vW.xz; vec3 e = normalize(cameraPosition - vW); float dist = length(cameraPosition - vW);
        vec2 wv = vec2(iNoise(p * 0.55 + uTime * 0.5), iNoise(p * 0.55 + 31.0 - uTime * 0.45)) - 0.5;
        wv += 0.6 * (vec2(iNoise(p * 1.7 - uTime * 0.9), iNoise(p * 1.7 + 11.0 + uTime * 0.8)) - 0.5);
        vec3 n = normalize(vec3(wv.x * 0.16, 1.0, wv.y * 0.16));
        float open = smoothstep(1.35, 0.75, length((p - uWell.xy) / uWell.zw));
        vec3 c = mix(vec3(0.012, 0.10, 0.15), vec3(0.03, 0.50, 0.56), open);
        c = mix(c * 1.9 + vec3(0.0, 0.05, 0.05), c, smoothstep(0.4, 4.5, d));
        float lines = 1.0 - smoothstep(0.05, 0.12, net(p * 0.24 + wv * 0.3, uTime * 0.8));
        vec3 r = reflect(-e, n); vec3 lit = vec3(0.0), mirror = vec3(0.0);
        for (int i = 0; i < ${lamps.length}; i++) {
          vec3 q = uP[i] - vW; float s = uC[i].w; float l2 = dot(q, q);
          lit += uC[i].rgb / (1.0 + l2 / (s * s * 1.1));
          // Reflejo: el rayo reflejado pasa cerca del cristal; la mancha se estira hacia la cámara y tiembla.
          float a = max(dot(q, r), 0.0); vec3 m = q - r * a; m.y *= 0.42; float w = s * 0.17 + 0.012 * a;
          mirror += uC[i].rgb * smoothstep(w * 1.35, w * 0.7, length(m)) * step(1.0, a);
        }
        float fres = 0.22 + 0.78 * pow(1.0 - max(e.y, 0.0), 3.0);
        c += lit * vec3(0.30, 0.42, 0.42) + lines * (lit * 0.55 + vec3(0.02, 0.10, 0.10) + open * vec3(0.10, 0.36, 0.33)) * smoothstep(110.0, 30.0, dist);
        c += mirror * fres * 1.15;
        // Donde cae la cascada: anillos de espuma que se abren.
        float fall = length((p - vec2(0.0, uWell.y - 21.0)) * vec2(0.75, 1.0)); float ring = sin(fall * 1.1 - uTime * 4.5 + 2.0 * iNoise(p * 0.4));
        float foam = smoothstep(15.0, 5.0, fall + 4.0 * iNoise(p * 0.5 - uTime * 0.4)); foam = max(foam, smoothstep(0.72, 0.9, ring) * smoothstep(30.0, 12.0, fall) * 0.7);
        for (int i = 0; i < 5; i++) {
          float l = length(p - uFeet[i].xy) / uFeet[i].z + 0.5 * (iNoise(p * 0.7 - uTime * 0.7) - 0.5);
          foam = max(foam, smoothstep(1.05, 0.55, l)); foam = max(foam, smoothstep(0.7, 0.92, sin(l * 6.0 - uTime * 5.0)) * smoothstep(2.6, 1.0, l) * 0.6);
        }
        float edge = d + 0.35 * (iNoise(p * 0.8 + uTime * 0.2) - 0.5); float ea = fwidth(edge) + 0.02;
        foam = max(foam, smoothstep(0.42 + ea, 0.42 - ea, edge)); foam = max(foam, 0.5 * smoothstep(0.09 + ea, 0.09, abs(edge - 1.0 - 0.3 * sin(uTime * 0.9 + p.x * 0.1))));
        c = mix(c, vec3(0.85, 1.0, 0.98) * (0.22 + 0.78 * open) + lit * 0.7, foam * 0.92);
        c = mix(c, vec3(0.035, 0.125, 0.19), smoothstep(60.0, 260.0, dist) * 0.6);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const lake = add(new THREE.PlaneGeometry(190, 175).rotateX(-Math.PI / 2), lakeMat, 'lago');
  lake.position.set(-46, mundo.water, 340);

  // Cascadas: chapa curva por la trayectoria del agua, cada hilo con su velocidad ------------------------------------
  const sheet = (ox: number, oy: number, oz: number, dx: number, dz: number, w: number, v: number, bottom: number, grow: number, back = 0): THREE.BufferGeometry => {
    const T = Math.sqrt((2 * (oy - bottom)) / 14);
    const rows = 26;
    const nx = 16;
    const pos: number[] = [];
    const run: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= rows; i++) {
      const t = (i / rows) * T;
      for (let j = 0; j <= nx; j++) {
        const u = j / nx - 0.5;
        const bulge = Math.cos(u * Math.PI) * 0.9;
        const f = v * t + bulge * (i / rows) - back;
        const l = u * w * (1 + (grow * i) / rows);
        pos.push(ox + dx * f + dz * l, oy - 7 * t * t, oz + dz * f - dx * l);
        run.push(j / nx, (oy - (oy - 7 * t * t)) + v * t * 0.5, w, i / rows);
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
  const lipM = track.samples[Math.floor((mundo.lip / track.length) * track.samples.length)];
  const falls = [sheet(lipM.x + lipM.tx * 0.4, lipM.y + 0.02, lipM.z + lipM.tz * 0.4, lipM.tx, lipM.tz, lipM.w + 3.6, 9.5, mundo.water - 0.3, 0.1)];
  for (const [a, w, y] of SIDE_FALLS) {
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const R = 34.5;
    falls.push(sheet(WELL.x + cx * R, y, WELL.y + cz * (R + 7), -cx, -cz, w, 2.6, mundo.water - 0.3, 0.35));
  }
  const fallMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { uTime: isla.time },
    vertexShader: 'attribute vec4 run; varying vec4 vRun; varying vec3 vN; varying vec3 vW; void main() { vRun = run; vN = normal; vW = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float uTime; varying vec4 vRun; varying vec3 vN, vW;
      ${NOISE}
      void main() {
        float x = vRun.x * vRun.z, y = vRun.y, e = min(vRun.x, 1.0 - vRun.x) * vRun.z;
        float strand = iNoise(vec2(x * 1.1, 3.0)); y += 1.5 * iNoise(vec2(x * 1.6, 8.0)); float v = y * 0.10 - uTime * (1.5 + 0.7 * strand);
        float n = 0.55 * iNoise(vec2(x * 1.0, v)) + 0.45 * iNoise(vec2(x * 2.7 + 9.0, v * 1.7));
        float rag = 0.15 + 1.1 * iNoise(vec2(vRun.x > 0.5 ? 9.0 : 2.0, y * 0.35 - uTime * 2.4)) * smoothstep(0.0, 0.25, vRun.w);
        if (e < rag) discard;
        float gap = 0.6 * iNoise(vec2(x * 2.2, y * 0.09 - uTime * 1.3)) + 0.4 * iNoise(vec2(x * 5.0, y * 0.2 - uTime * 2.2));
        if (gap < 0.44 * smoothstep(0.25, 1.0, vRun.w)) discard; // abajo la cortina se abre en hilos
        float aa = fwidth(n) + 0.01;
        vec3 c = mix(vec3(0.015, 0.24, 0.34), vec3(0.05, 0.42, 0.50), smoothstep(0.34 - aa, 0.34 + aa, n));
        c = mix(c, vec3(0.13, 0.52, 0.58), smoothstep(0.48 - aa, 0.48 + aa, n));
        c = mix(c, vec3(0.46, 0.74, 0.76), smoothstep(0.62 - aa, 0.62 + aa, n + 0.10 * vRun.w));
        float foam = max(smoothstep(0.75, 1.0, vRun.w + 0.18 * iNoise(vec2(x * 1.3, uTime * 2.0))), smoothstep(0.5, 0.15, e - rag));
        foam = max(foam, smoothstep(0.10, 0.0, vRun.w) * 0.7);
        c = mix(c, vec3(0.56, 0.78, 0.78), foam * 0.8);
        c *= mix(0.62, 1.12, smoothstep(6.0, 34.0, vW.y));
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const cascade = add(mergeGeometries(falls), fallMat, 'cascada');
  cascade.userData.noInk = true;
  cascade.frustumCulled = false;

  // Bruma donde rompen ---------------------------------------------------------------------------------------------
  const spots: [number, number, number, number][] = [];
  const rand = (() => { let a = 7; return () => ((a = (a * 16807) % 2147483647) / 2147483647); })();
  const n = Math.round(210 * quality.particleScale);
  for (let i = 0; i < n; i++) {
    const big = i < n * 0.62;
    const k = Math.floor(rand() * 5);
    const a = SIDE_FALLS[k][0];
    spots.push(big ? [(rand() - 0.5) * 24, rand(), WELL.y - 38 + 13 + rand() * 9, 5 + rand() * 6] : [Math.cos(a) * 28 + (rand() - 0.5) * 7, rand(), WELL.y + Math.sin(a) * 35 + (rand() - 0.5) * 7, 3 + rand() * 3]);
  }
  const mistGeo = new THREE.BufferGeometry();
  mistGeo.setAttribute('position', new THREE.Float32BufferAttribute(spots.flatMap((s) => [s[0], mundo.water, s[2]]), 3));
  mistGeo.setAttribute('seed', new THREE.Float32BufferAttribute(spots.flatMap((s) => [s[1], s[3]]), 2));
  const mistMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    uniforms: { uTime: isla.time, uScale: { value: 800 } },
    vertexShader: /* glsl */ `
      attribute vec2 seed; uniform float uTime, uScale; varying float vA, vS;
      void main() {
        float t = fract(uTime * (0.16 + 0.1 * seed.x) + seed.x * 7.0); vec3 p = position;
        p.y += t * (2.0 + seed.y); p.x += sin(seed.x * 40.0) * t * 5.0; p.z += cos(seed.x * 31.0) * t * 5.0;
        vec4 m = viewMatrix * vec4(p, 1.0); vA = smoothstep(0.0, 0.15, t) * (1.0 - t) * smoothstep(4.0, 16.0, -m.z); vS = seed.x;
        gl_Position = projectionMatrix * m; gl_PointSize = uScale * seed.y * (0.5 + t) / -m.z;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA, vS; uniform float uTime;
      ${NOISE}
      void main() {
        vec2 q = gl_PointCoord - 0.5; float d = length(q) * 2.0 + 0.45 * (iNoise(q * 5.0 + vS * 50.0 + uTime * 0.3) - 0.5);
        gl_FragColor = vec4(vec3(0.55, 0.76, 0.76), smoothstep(1.0, 0.25, d) * vA * 0.5);
        #include <colorspace_fragment>
      }`,
  });
  const mist = new THREE.Points(mistGeo, mistMat);
  mist.frustumCulled = false;
  mist.name = 'bruma';
  own.push(mistGeo, mistMat);
  group.add(mist);

  // Haces de sol: conos huecos que solo suman luz, con polvo que baja -------------------------------------------------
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
  const dir = new THREE.Vector3(0.5, 0.74, 0.34).normalize();
  for (const [x, y, z, top, bot, len] of [[-72, 44, 352, 7.5, 10, 56], [6, 48, 309, 17, 19, 62]]) {
    const cone = new THREE.CylinderGeometry(top, bot, len, 40, 1, true).translate(0, -len / 2, 0);
    const m = add(cone, beamMat, 'haz');
    m.quaternion.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, dir);
    m.position.set(x, y, z);
    m.renderOrder = 3;
  }

  const size = new THREE.Vector2();
  mist.onBeforeRender = (r) => (mistMat.uniforms.uScale.value = r.getDrawingBufferSize(size).y * 0.8);
  return { group, update: () => {}, dispose: () => own.forEach((o) => o.dispose()) };
}
