// Terreno de un Hoyo de playa: pasto cortado en franjas, rough con matas, arena clara con ondas y orilla mojada donde llega el agua.
// Qué piso es cada punto sale de las mismas distancias que usa la simulación: lo que se ve es lo que se juega.
import * as THREE from 'three';
import { quality } from '../../../render/quality';
import { CUP_R } from '../../sim/ball';
import { clamp, smooth, SEMI, TEE_R } from '../../sim/hole';
import type { Hole, Tree } from '../../sim/hole';
import { AURORA } from '../snow/sky';
import { air, MOVE, SUN } from './kit';
import type { Kit } from './kit';

const TILE = 32;
const BLOCK = 2; // piezas de terreno por lado que se dibujan juntas

export interface Fields { a: THREE.DataTexture; b: THREE.DataTexture; box: THREE.Vector4; road?: THREE.DataTexture } // `road`: m hasta el borde de una calzada antigua, cada 2 m
// `spots`: dónde hay plantas o cosas apoyadas, para oscurecer el suelo debajo. `lamps`: dónde cae luz tibia de un farol.
export function fieldTextures(hole: Hole, spots: readonly { x: number; z: number; r: number }[], lamps: readonly { x: number; z: number; r: number }[] = [], extra: { trees: readonly Tree[]; road: ((x: number, z: number) => number) | null } = { trees: [], road: null }): Fields {
  const { nx, nz, x0, z0, fields, heights } = hole;
  const make = (channels: readonly (ArrayLike<number> | null)[]): THREE.DataTexture => {
    const data = new Uint16Array(nx * nz * 4);
    channels.forEach((f, c) => {
      if (f) for (let i = 0; i < f.length; i++) data[i * 4 + c] = THREE.DataUtils.toHalfFloat(clamp(f[i], -60, 60));
    });
    const t = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat, THREE.HalfFloatType);
    t.magFilter = t.minFilter = THREE.LinearFilter;
    t.needsUpdate = true;
    return t;
  };
  const shade = new Float32Array(nx * nz); // sombra de las palmeras: se usa lejos, donde no llega la sombra en vivo
  const hollow = new Float32Array(nx * nz); // hondonadas y apoyos: reciben menos cielo
  const at = (i: number, j: number): number => heights[clamp(j, 0, nz - 1) * nx + clamp(i, 0, nx - 1)];
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (fields.land[k] > 2) continue;
      const near = (at(i + 3, j) + at(i - 3, j) + at(i, j + 3) + at(i, j - 3)) / 4;
      const wide = (at(i + 8, j) + at(i - 8, j) + at(i, j + 8) + at(i, j - 8)) / 4;
      hollow[k] = clamp((near - heights[k]) * 0.9 + (wide - heights[k]) * 0.35, -0.25, 0.7);
    }
  }
  const blot = (map: Float32Array, x: number, z: number, r: number, k: number): void => {
    for (let j = Math.floor(z - r - z0); j <= z + r - z0 + 1; j++) {
      for (let i = Math.floor(x - r - x0); i <= x + r - x0 + 1; i++) {
        if (i < 0 || j < 0 || i >= nx || j >= nz) continue;
        const v = k * smooth(r, r * 0.35, Math.hypot(i + x0 - x, j + z0 - z));
        map[j * nx + i] = Math.max(map[j * nx + i], v);
      }
    }
  };
  for (const t of [...hole.trees, ...extra.trees]) {
    const [sx, sz] = [(-SUN.x / SUN.y) * t.h, (-SUN.z / SUN.y) * t.h];
    if (hole.world === 'snow') for (let u = 0; u < 0.95; u += 0.1) blot(shade, t.x + sx * u, t.z + sz * u, Math.max(1.1, t.r * 1.3 * (1 - u)), 0.8); // los pinos son un cono
    else {
      for (let u = 0.1; u < 0.9; u += 0.12) blot(shade, t.x + sx * u, t.z + sz * u, 1.1, 0.35);
      blot(shade, t.x + sx, t.z + sz, t.r * 1.35, 0.85);
    }
    blot(hollow, t.x, t.z, 1.7, 0.6);
  }
  for (const s of spots) blot(hollow, s.x, s.z, Math.max(1.2, s.r * 1.25), 0.55);
  // La luz va en el mismo canal que la sombra, en negativo.
  const warm = new Float32Array(nx * nz);
  for (const l of lamps) blot(warm, l.x, l.z, l.r, 1);
  if (lamps.length) for (let k = 0; k < warm.length; k++) if (warm[k] > 0.02) shade[k] = -warm[k];
  const y = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) y[j * nx + i] = hole.top(x0 + i, z0 + j);
  let road: THREE.DataTexture | undefined;
  if (extra.road) {
    const [w, h] = [Math.ceil(nx / 2) + 1, Math.ceil(nz / 2) + 1];
    const data = new Uint16Array(w * h);
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) data[j * w + i] = THREE.DataUtils.toHalfFloat(Math.min(60, extra.road(x0 + i * 2, z0 + j * 2)));
    road = new THREE.DataTexture(data, w, h, THREE.RedFormat, THREE.HalfFloatType);
    road.magFilter = road.minFilter = THREE.LinearFilter;
    road.needsUpdate = true;
  }
  return { road, a: make([fields.land, fields.fairway, fields.green, fields.bunker]), b: make([hole.world === 'snow' ? fields.ice : hole.world === 'sky' ? fields.path : fields.stream, shade, y, hollow]), box: new THREE.Vector4(x0, z0, nx, nz) };
}

// Piedra en capas donde la nieve no se agarra. Necesita `vUp`, `vW`, `n` y `uRock`; pinta sobre `c`.
const stone = (dark: string, pale: string, vein: string, crack: string): string => `  vec3 steep = normalize(vUp);
  float wall = smoothstep(0.80, 0.70, steep.y + (n - 0.5) * 0.18);
  if (wall > 0.0) {
    float across = abs(steep.x) > abs(steep.z) ? vW.z : vW.x;
    vec2 q = vec2(across, vW.y) * 0.075;
    vec3 k = textureGrad(uRock, q, dFdx(q), dFdy(q)).rgb;
    float bed = vW.y + 2.2 * sin(across * 0.045 + n2 * 5.0) + 0.5 * sin(across * 0.19) + (n - 0.5) * 3.4;
    float cliff = smoothstep(0.66, 0.42, steep.y); // las capas se ven en la pared a pique; en la ladera la piedra es pareja
    vec3 stone = mix(vec3(${dark}), vec3(${pale}), mix(smoothstep(0.35, 0.65, n2 * 0.6 + n * 0.4), step(0.5, fract(bed / 6.7)), cliff));
    stone = mix(stone, vec3(${vein}), (1.0 - smoothstep(0.10, 0.17, abs(fract(bed / 3.3) - 0.5) * 3.3)) * 0.6 * cliff * step(0.44, texture2D(uFoam, vec2(across, vW.y) * 0.011).b));
    stone *= mix(1.0, k.r * 2.0, 0.62);
    stone = mix(stone, vec3(${crack}), smoothstep(0.35, 0.7, k.g) * 0.7);
    c = mix(c, stone, wall);
  }`;
export const STONE = stone('0.27, 0.34, 0.70', '0.45, 0.54, 0.86', '0.62, 0.70, 0.94', '0.10, 0.12, 0.34');
const SKY_STONE = stone('0.74, 0.58, 0.47', '0.90, 0.75, 0.56', '0.99, 0.90, 0.72', '0.40, 0.24, 0.30');
// Río de nube: espuma blanca que baja por el canal. Las franjas siguen la altura, así corren cuesta abajo sin saber el recorrido.
const CLOUD_RIVER = `if (S.r < 3.4) {
    float rim = S.r + (n - 0.5) * 0.9 + (blade.g - 1.0) * 0.25;
    c *= 1.0 - 0.34 * exp(-max(rim, 0.0) * 1.3);
    if (rim < aa) {
      float puff = texture2D(uFoam, P * 0.052 + vec2(0.0, uTime * 0.010)).b, curl = texture2D(uFoam, P.yx * 0.13 - uTime * 0.014).b;
      float run = fract(vW.y * 0.42 + uTime * 1.05 + (puff - 0.5) * 2.6 + n * 1.5);
      vec3 milk = mix(vec3(0.60, 0.79, 1.0), vec3(1.0, 1.02, 1.05), smoothstep(0.36, 0.56, puff * 0.6 + curl * 0.4 + 0.10 * smoothstep(0.0, 1.6, -rim)));
      milk = mix(milk, vec3(0.46, 0.70, 0.98), (1.0 - smoothstep(0.05, 0.16, abs(run - 0.5))) * smoothstep(0.35, 0.60, curl) * 0.75);
      milk = mix(milk, vec3(1.06), 1.0 - smoothstep(0.10, 0.75, -rim)); // copetes en la orilla
      c = mix(c, milk, IN(rim));
    }
  }`;
// Jardín de los dioses: praderas de flores que cambian de color de una loma a otra, y calzadas de losas comidas por el pasto.
const GARDEN = (road: boolean): string => `float bloom = smoothstep(0.52, 0.61, n2 * 0.6 + n * 0.4) * smoothstep(${(SEMI + 0.5).toFixed(1)}, ${(SEMI + 2).toFixed(1)}, F.y) * smoothstep(3.6, 6.0, F.z) * smoothstep(1.0, 2.4, S.r) * smoothstep(-1.2, -3.0, F.x);
  if (bloom > 0.0) {
    vec2 g = P * 3.1, id = floor(g);
    float h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5), kind = texture2D(uFoam, P * 0.0037 + 0.61).b + (h - 0.5) * 0.10;
    vec3 meadow = kind < 0.47 ? vec3(1.0, 0.42, 0.64) : kind < 0.53 ? vec3(1.0, 0.84, 0.30) : vec3(0.74, 0.50, 1.0);
    vec3 petal = mix(meadow, vec3(1.0, 0.98, 0.94), step(0.72, fract(h * 13.7)));
    float w = aa * 3.1, near = 1.0 - smoothstep(0.35, 1.1, w);
    vec2 to = fract(g) - 0.30 - 0.40 * vec2(fract(h * 17.0), fract(h * 91.0));
    float away = length(to), size = (0.19 + 0.09 * fract(h * 7.3)) * (0.78 + 0.22 * cos(atan(to.y, to.x) * 5.0 + h * 40.0)); // cinco pétalos
    float dot_ = 1.0 - smoothstep(size - w, size + w, away);
    petal = mix(petal, vec3(1.0, 0.72, 0.16), (1.0 - smoothstep(0.045, 0.045 + w, away)) * near);
    float clump = smoothstep(0.47, 0.60, texture2D(uFoam, P * 0.045 + 0.2).b * 0.75 + n * 0.25) * bloom; // de lejos se ven manchas de color, no un gris
    c = mix(c, mix(meadow * vec3(1.0, 1.02, 1.0), petal, near), mix(clump * 0.86, max(dot_ * step(fract(h * 5.9), bloom * 0.7), clump * 0.18), near));
  }
  ${road ? `float way = texture2D(uRoad, ((vW.xz - uBox.xy) * 0.5 + 0.5) / uRoadN).r;
  if (way < 1.0) {
    vec2 q = P / vec2(1.7, 1.15); q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 id = floor(q), f = fract(q), w = vec2(aa / 1.7, aa / 1.15) + 0.03;
    float h = fract(sin(dot(id, vec2(26.65, 47.13))) * 43758.5), near = 1.0 - smoothstep(0.35, 1.0, aa);
    float there = step(h, 0.93 - 0.75 * smoothstep(-1.3, 0.5, way + (n - 0.5) * 1.4));
    vec2 e = min(f, 1.0 - f) - 0.05 - 0.05 * fract(h * 9.0);
    float slab = smoothstep(-w.x, w.x, e.x) * smoothstep(-w.y, w.y, e.y) * there;
    vec3 tile = mix(vec3(0.84, 0.76, 0.64), vec3(0.97, 0.91, 0.78), fract(h * 31.0));
    c *= 1.0 - 0.22 * IN(way) * near;
    c = mix(c, tile * mix(1.0, grain.g, 0.5), mix(0.72 * IN(way + 0.4), slab, near));
  }` : ''}`;
// Paredes de sillares: hiladas derechas, alguna piedra más oscura y enredaderas que cuelgan.
const ASHLAR = `if (wall > 0.0) {
    float along = abs(steep.x) > abs(steep.z) ? vW.z : vW.x;
    vec2 q = vec2(along / 2.1, vW.y / 1.05); q.x += 0.5 * mod(floor(q.y), 2.0);
    vec2 id = floor(q), f = fract(q), w = fwidth(q) * 1.1 + vec2(0.022, 0.045);
    float h = fract(sin(dot(id, vec2(12.99, 78.23))) * 43758.5), near = 1.0 - smoothstep(0.25, 0.7, max(w.x, w.y));
    float joint = 1.0 - smoothstep(0.0, w.x, min(f.x, 1.0 - f.x)) * smoothstep(0.0, w.y, min(f.y, 1.0 - f.y));
    vec3 block = mix(vec3(1.02, 0.88, 0.68), vec3(1.16, 1.04, 0.84), h);
    block = mix(block, vec3(0.84, 0.70, 0.60), step(0.88, h) * near);
    block = mix(block, vec3(0.34, 0.20, 0.26), joint * near * 0.6);
    float ivy = texture2D(uFoam, vec2(along * 0.045, vW.y * 0.012)).b * 0.7 + blade.g * 0.15;
    block = mix(block, vec3(0.26, 0.58, 0.24) * mix(0.8, 1.25, blade.g - 0.5), smoothstep(0.52, 0.56, ivy));
    c = mix(c, block, smoothstep(0.25, 0.6, wall));
  }`;
export const DRIFT = `float drift = smoothstep(0.34, 0.62, n * 0.45 + n2 * 0.55);
  vec3 c = c_rough * mix(vec3(0.80, 0.87, 1.02), vec3(1.0), drift)`;

const v3 = (hex: number): THREE.Color => new THREE.Color(hex);
export const VARYING_W = (sh: { vertexShader: string }): void => {
  sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix * vec4(transformed, 1.0)).xyz;');
};

// `dark`: 1 = noche cerrada, para el reflejo de la aurora en el hielo.
export function terrain(hole: Hole, tex: Fields, kit: Kit, dark = 0): { group: THREE.Group; ground(x: number, z: number): number } {
  const group = new THREE.Group();
  const low = quality.level === 'low';
  const snow = hole.world === 'snow';
  const sky = hole.world === 'sky';
  const steep = snow || sky; // donde se empina asoma la piedra
  const edged = hole.mesa && !snow; // la meseta se corta en el borde; la montaña sigue
  const u = {
    uDark: { value: dark }, uRock: { value: kit.roca ?? null },
    uA: { value: tex.a }, uB: { value: tex.b }, uBox: { value: tex.box }, uGrass: { value: kit.grass }, uSand: { value: kit.sand }, uFoam: { value: kit.foam }, uTime: air.time,
    uBeach: { value: snow ? -90 : hole.mesa ? 0.9 : hole.beach }, // en las mesetas, una orla de tierra al borde del precipicio
    ...(tex.road ? { uRoad: { value: tex.road }, uRoadN: { value: new THREE.Vector2(tex.road.image.width, tex.road.image.height) } } : {}),
    uTee: { value: new THREE.Vector2(hole.tee.x, hole.tee.z) },
    uCup: { value: new THREE.Vector2(hole.pin.x, hole.pin.z) },
    ...Object.fromEntries(Object.entries(kit.palette).map(([k, c]) => [`c_${k}`, { value: v3(c) }])),
  };
  // La pieza donde está el Hoyo lleva un agujero de verdad; el resto no paga ese recorte.
  const groundMat = (cup: boolean): THREE.MeshLambertMaterial => {
    const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    mat.customProgramCacheKey = () => `golf-ground${cup ? '-cup' : ''}${hole.mesa ? '-mesa' : ''}${snow ? '-snow' : sky ? `-sky-${!!tex.road}-${!!hole.def.walled}` : ''}`;
    // Alfa 0 en el pase de normales: la tinta no marca las lomas del propio terreno, solo lo que está parado encima.
    const inkless = new THREE.MeshNormalMaterial({ transparent: true, opacity: 0, blending: THREE.NoBlending });
    mat.userData.inkNormal = inkless;
    const pierce = cup ? `\n  if (distance(vW.xz, uCup) < ${CUP_R.toFixed(3)}) discard;` : '';
    const brink = '\n  if (texture2D(uA, (vW.xz - uBox.xy + 0.5) / uBox.zw).r > 0.0) discard;'; // la meseta termina justo donde empieza la pared
    if (cup || edged) {
      inkless.customProgramCacheKey = () => `golf-ink-${cup}-${edged}`;
      inkless.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, { uCup: u.uCup, uA: u.uA, uBox: u.uBox });
        VARYING_W(sh);
        sh.fragmentShader = 'varying vec3 vW; uniform vec2 uCup; uniform sampler2D uA; uniform vec4 uBox;\n' + sh.fragmentShader.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>${pierce}${edged ? brink : ''}`);
      };
    }
    mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      VARYING_W(sh);
      if (steep) sh.vertexShader = 'varying vec3 vUp;\n' + sh.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUp = objectNormal;');
      sh.fragmentShader =
        `${steep ? `varying vec3 vUp; uniform float uDark; uniform sampler2D uRock;${low || sky ? '' : AURORA}
` : ''}varying vec3 vW; uniform sampler2D uA, uB, uGrass, uSand, uFoam; uniform vec4 uBox; uniform vec2 uTee, uCup; uniform float uTime, uBeach;${tex.road ? ' uniform sampler2D uRoad; uniform vec2 uRoadN;' : ''}
uniform vec3 ${Object.keys(kit.palette).map((k) => `c_${k}`).join(', ')};
` +
        sh.fragmentShader.replace(
          '#include <color_fragment>',
          `#include <color_fragment>${pierce}
  vec2 P = vec2(vW.x, -vW.z);
  vec2 fuv = (vW.xz - uBox.xy + 0.5) / uBox.zw;
  vec4 F = texture2D(uA, fuv); // orilla, calle, green, búnker
  ${edged ? 'if (F.x > 0.0) discard;' : ''}
  vec4 S = texture2D(uB, fuv); // corriente, sombra, altura, hondonada
  float aa = clamp((fwidth(vW.x) + fwidth(vW.z)) * 0.5, 0.03, 2.0);
  #define IN(d) (1.0 - smoothstep(-aa, aa, d))
  float n = texture2D(uFoam, P * 0.019).b;
  float n2 = texture2D(uFoam, P.yx * 0.0061 + 0.3).b;
  vec3 blade = texture2D(uGrass, P * 0.21).rgb * 2.0;
  ${low ? 'vec3 blades = blade;' : 'vec3 blades = blade * mix(vec3(1.0), texture2D(uGrass, P * mat2(0.8, 0.6, -0.6, 0.8) * 0.067).rgb * 2.0, 0.6);'}
  vec3 grain = texture2D(uSand, P * 0.17).rgb * 2.0;
  vec2 gx = dFdx(P), gy = dFdy(P); // las texturas de la orilla se leen solo en la orilla
  ${low ? '' : 'grain *= mix(vec3(1.0), texture2D(uSand, P * mat2(0.94, 0.34, -0.34, 0.94) * 0.043).rgb * 2.0, 0.8);'}
  // Rough: verde que cambia de a manchones, con matas pintadas
  vec3 tone = mix(vec3(0.80, 0.93, 0.80), vec3(1.16, 1.06, 0.74), smoothstep(0.28, 0.72, n * 0.6 + n2 * 0.4));
  ${snow ? `// Nieve: ondas del viento, hondonadas celestes y algún destello
  ${DRIFT} * mix(vec3(1.0), grain, 0.30);
  float glint = fract(sin(dot(floor(P * 6.0), vec2(12.99, 78.23))) * 43758.5);
  c += vec3(0.9) * step(0.9965, glint) * (1.0 - smoothstep(0.05, 0.16, aa)) * step(0.55, fract(glint * 311.0 + uTime * 0.15));` : 'vec3 c = c_rough * tone * mix(vec3(1.0), blades, 0.85);'}
  ${sky ? GARDEN(!!tex.road) : ''}
  // Arena: el pasto la muerde en flecos y le hace sombra al borde
  float e = F.x + uBeach + (n - 0.5) * 2.4 + (blade.g - 1.0) * 1.5;
  vec3 sand = c_sand * mix(vec3(0.95, 0.96, 1.0), vec3(1.03, 1.0, 0.95), n2) * mix(vec3(1.0), grain, 0.95);
  sand *= 1.0 - 0.26 * exp(-max(e, 0.0) * 1.6);
  c *= 1.0 + 0.16 * exp(min(e, 0.0) * 1.1);
  c = mix(c, sand, smoothstep(-aa, aa, e));
  float band = smoothstep(-0.10, 0.10, sin(vW.x * 0.42));
  vec3 mown = mix(vec3(1.0), blade, 0.30);
  // Entre la calle y el pasto alto va una franja a media altura, con la sombra del alto encima; contra la arena, un borde de matas con flecos y su sombra.
  float shore = smoothstep(-0.4, 0.4, e);
  float ragged = F.y + shore * ((n - 0.5) * 1.1 + (blade.g - 1.0) * 1.7);
  c *= 1.0 - 0.24 * shore * IN(ragged - 1.0);
  c *= 1.0 - 0.22 * (1.0 - shore) * (1.0 - smoothstep(${SEMI.toFixed(1)}, ${(SEMI + 0.9).toFixed(1)}, F.y));
  c = mix(c, mix(c_semi * mix(0.96, 1.05, n) * mix(vec3(1.0), blade, 0.55), c_rough * 0.96 * blade, shore), IN(mix(F.y - ${SEMI.toFixed(1)}, ragged - 0.45, shore)));
  c = mix(c, c_fairway * mix(0.93, 1.06, band) * mix(0.96, 1.05, n) * mown, IN(mix(F.y, ragged + 0.35, shore)));
  c = mix(c, c_tee * (0.95 + 0.09 * step(0.5, fract(vW.x * 0.5))) * mown, IN(length(vW.xz - uTee) - ${TEE_R.toFixed(1)}));
  c = mix(c, c_fringe * mix(vec3(1.0), blade, 0.22), IN(F.z - 2.6));
  ${snow ? `// Escarcha en el borde de la calle, piedra en las paredes y el hielo
  float frost = smoothstep(0.52, 0.64, n * 0.42 + blade.g * 0.26 + 0.22 * smoothstep(-0.6, ${SEMI.toFixed(1)}, F.y));
  c = mix(c, c_rough * 0.98, frost * smoothstep(-0.8, 0.4, F.y) * IN(F.y - ${SEMI.toFixed(1)}) * smoothstep(1.0, 4.0, F.z));
${STONE}
  if (S.r < 5.0) {
    float rim = S.r + (n - 0.5) * 0.9;
    c = mix(c, c * vec3(0.66, 0.78, 1.0), exp(-max(rim, 0.0) * 0.9) * 0.8);
    if (rim < aa) {
      vec3 V = normalize(vW - cameraPosition);
      vec2 deep = P + vec2(V.x, -V.z) / max(-V.y, 0.12) * 0.35; // las vetas de abajo se corren al mirar de costado: se nota el espesor
      vec3 ice = mix(vec3(0.66, 0.96, 1.0), vec3(0.20, 0.64, 0.88), smoothstep(0.0, 9.0, -S.r + (n2 - 0.5) * 7.0));
      float under = textureGrad(uFoam, deep * 0.031 + 0.2, gx * 0.031, gy * 0.031).g;
      ice = mix(ice, vec3(0.42, 0.84, 0.97), smoothstep(0.30, 0.62, under) * 0.55);
      float crack = textureGrad(uFoam, P * 0.017 + n * 0.05, gx * 0.017, gy * 0.017).g;
      ice = mix(ice, vec3(0.90, 0.98, 1.0), smoothstep(0.52, 0.64, crack) * 0.85);
      float slip = fract((P.x * 0.55 + P.y) * 0.047 + n2 * 0.35);
      ice = mix(ice, vec3(0.94, 0.99, 1.0), (1.0 - smoothstep(0.016, 0.028, abs(slip - 0.5))) * step(0.52, textureGrad(uFoam, P * 0.009 + 0.7, gx * 0.009, gy * 0.009).b) * 0.7);
      vec3 R = reflect(V, normalize(vec3((n - 0.5) * 0.06, 1.0, (n2 - 0.5) * 0.06)));
      float shine = pow(1.0 - max(R.y, 0.0), 2.6);
      ice = mix(ice, mix(vec3(0.70, 0.66, 0.96), vec3(0.34, 0.46, 0.90), smoothstep(0.02, 0.3, R.y)), shine * 0.55);
      ${low ? '' : `ice += aurora(R, uTime * ${MOVE.toFixed(1)}, uFoam) * uDark * 0.75;`}
      ice = mix(ice, c_rough, smoothstep(0.62, 0.70, n2 * 0.55 + n * 0.45) * 0.85); // nieve que voló encima
      ice = mix(ice, vec3(0.93, 0.98, 1.0), 1.0 - smoothstep(0.25, 0.55, -rim));
      c = mix(c, ice, IN(rim));
    }
  }` : ''}
  ${sky ? `${SKY_STONE}
  ${hole.def.walled ? ASHLAR : ''}
  ${CLOUD_RIVER}` : ''}
  // Orilla del arroyo: el pasto se deshace en una franja angosta de arena mojada
  if (${steep ? 'false' : 'S.r < 4.0 && F.x < 0.0'}) {
    float bank = S.r - 1.5 + (n - 0.5) * 2.2 + (blade.g - 1.0) * 1.3;
    c *= 1.0 - 0.30 * IN(bank - 0.7);
    c = mix(c, c_sand * mix(vec3(0.70, 0.66, 0.62), vec3(0.93), smoothstep(-1.4, 0.1, bank)) * mix(vec3(1.0), grain, 0.9), IN(bank));
  }
  // Búnker: labio de pasto con sombra y arena rastrillada
  float lip = IN(F.w - mix(0.35, 0.6, shore)) * (1.0 - IN(F.w));
  c = mix(c, ${snow ? 'c_rough * vec3(0.56, 0.66, 0.92)' : 'mix(c_rough * 0.82, c_sand * vec3(0.56, 0.50, 0.53), shore)'}, lip * 0.8); // en plena playa el labio es de arena
  c = mix(c, c_bunker * mix(vec3(1.0), grain, ${snow ? '0.45) * 1.22' : '0.8)'} * (1.0 - mix(0.20, 0.34, shore) * smoothstep(-1.2, 0.0, F.w)), IN(F.w));
  c = mix(c, c_green * (0.98 + 0.045 * step(0.5, fract(vW.x * 0.4))) * mix(vec3(1.0), blade, 0.10), IN(F.z));
  ${hole.mesa ? '' : `// Orilla: arena mojada y una lámina de agua que sube y baja
  float wet = smoothstep(-3.6, -1.3, F.x + (n - 0.5) * 2.0) * step(S.r * -1.0, 0.5) * smoothstep(-0.2, 0.6, F.w);
  c *= mix(vec3(1.0), vec3(0.80, 0.75, 0.69), wet);
  float film = F.x + 1.5 + 1.1 * sin(uTime * 0.5 + n * 7.0 + n2 * 5.0);
  if (film > -0.6 && F.w > 0.0) {
    float lace = textureGrad(uFoam, P * 0.21 + vec2(0.0, uTime * 0.012), gx * 0.21, gy * 0.21).r;
    float cover = smoothstep(0.0, 0.6, film);
    c = mix(c, vec3(0.50, 0.86, 0.80) * mix(1.0, 1.15, grain.g - 0.5), cover * 0.42);
    float foam = (1.0 - smoothstep(0.02, 0.24 + 0.2 * lace, abs(film - 0.16))) + smoothstep(0.30, 0.62, lace) * cover * smoothstep(2.6, 0.2, film) * 0.8;
    c = mix(c, vec3(0.97, 1.0, 0.98), clamp(foam, 0.0, 1.0) * 0.92);
  }
  // Fondo: arena que se pone turquesa, con la red de luz del sol
  float under = smoothstep(0.0, 11.0, F.x);
  c = mix(c, c_bed * mix(vec3(1.0), grain, 0.6), max(under, IN(S.r) * step(F.x, 0.0) * 0.85));
  if (F.x > 0.6) {
    float net = textureGrad(uFoam, P * 0.10 + vec2(uTime * 0.013, n * 0.3), gx * 0.10, gy * 0.10).g * textureGrad(uFoam, P.yx * 0.083 - uTime * 0.011, gx.yx * 0.083, gy.yx * 0.083).g;
    c += vec3(0.42, 0.48, 0.38) * net * smoothstep(0.6, 3.0, F.x);
  }`}
  // Lejos de la cámara no hay sombra en vivo: la reemplaza la horneada
  float live = 0.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0
    vec3 sc = vDirectionalShadowCoord[0].xyz / vDirectionalShadowCoord[0].w;
    vec2 edge = min(sc.xy, 1.0 - sc.xy);
    live = smoothstep(0.0, 0.04, min(edge.x, edge.y));
  #endif
  c *= mix(vec3(1.0), ${snow ? 'vec3(0.56, 0.64, 0.90)' : 'vec3(0.52, 0.62, 0.66)'}, max(S.g, 0.0) * (1.0 - live));
  c *= ${snow ? 'mix(vec3(1.0), vec3(0.50, 0.62, 0.92), clamp(S.a, -0.1, 0.7))' : '1.0 - 0.42 * S.a'};${snow ? '\n  c *= 1.0 + vec3(1.15, 0.50, 0.02) * max(-S.g, 0.0);' : ''}
  diffuseColor.rgb = max(c, 0.0);`,
        );
    };
    return mat;
  };
  const [plain, pierced] = [groundMat(false), groundMat(true)];
  const [cx, cz] = [Math.ceil((hole.nx - 1) / TILE), Math.ceil((hole.nz - 1) / TILE)];
  const steps = new Uint8Array(cx * cz);
  const n = { x: 0, y: 1, z: 0 };
  const add = (pos: number[], nor: number[], index: number[], mat: THREE.Material): void => {
    if (!index.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setIndex(index);
    const m = new THREE.Mesh(g, mat);
    m.receiveShadow = true;
    group.add(m);
  };
  for (let bj = 0; bj < cz; bj += BLOCK) {
    for (let bi = 0; bi < cx; bi += BLOCK) {
      const [pos, nor, index]: [number[], number[], number[]] = [[], [], []];
      for (let tj = bj; tj < Math.min(cz, bj + BLOCK); tj++) {
        for (let ti = bi; ti < Math.min(cx, bi + BLOCK); ti++) {
          const w = Math.min(TILE, hole.nx - 1 - ti * TILE);
          const d = Math.min(TILE, hole.nz - 1 - tj * TILE);
          const [ax, az] = [hole.x0 + ti * TILE, hole.z0 + tj * TILE];
          let wet = true; // mar abierto: no hace falta dibujar el fondo
          let step = 4; // m entre puntos: fino solo donde se juega de cerca o el suelo se quiebra
          const need = (s: number, when: boolean): void => void (when && s < step && (step = s));
          for (let j = 0; j <= d; j += 4) {
            for (let i = 0; i <= w; i += 4) {
              const [x, z] = [ax + i, az + j];
              const land = hole.field('land', x, z);
              wet &&= !snow && land > (hole.mesa ? 5 : 24);
              const [green, tee] = [hole.field('green', x, z), Math.hypot(x - hole.tee.x, z - hole.tee.z)];
              need(1, green < (low ? 4 : 14) || tee < (low ? 6 : 20) || (!low && hole.field('bunker', x, z) < 4));
              if (snow && hole.normal(x, z, n).y < 0.88) { // en la pared, fino solo al lado del corredor
                const near = Math.min(land, hole.field('land', x + 8, z), hole.field('land', x - 8, z), hole.field('land', x, z + 8), hole.field('land', x, z - 8));
                if (near < (low ? -10 : 0)) need(low || near > -24 ? 2 : 1, true);
              }
              if (sky) {
                need(1, hole.field('path', x, z) < (low ? 1 : 4));
                need(1, hole.wall(x, z) < 5);
                need(2, hole.field('path', x, z) < 10 || (land < 4 && hole.normal(x, z, n).y < 0.94));
              }
              need(2, hole.field('ice', x, z) < 8 || green < 14 || tee < 20 || hole.field('bunker', x, z) < 4 || hole.field('stream', x, z) < 12 || hole.field('fairway', x, z) < (low ? 0 : 14));
            }
          }
          steps[tj * cx + ti] = step;
          if (wet) continue;
          const over = hole.pin.x > ax - CUP_R && hole.pin.x < ax + w + CUP_R && hole.pin.z > az - CUP_R && hole.pin.z < az + d + CUP_R;
          const [P, N, I]: [number[], number[], number[]] = over ? [[], [], []] : [pos, nor, index];
          const base = P.length / 3;
          const [ni, nj] = [Math.ceil(w / step), Math.ceil(d / step)];
          const row = ni + 1;
          for (let j = 0; j <= nj; j++) {
            for (let i = 0; i <= ni; i++) {
              const x = ax + Math.min(w, i * step);
              const z = az + Math.min(d, j * step);
              hole.normal(x, z, n);
              P.push(x, hole.top(x, z), z);
              N.push(n.x, n.y, n.z);
              if (i < ni && j < nj) {
                const a = base + j * row + i;
                I.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
              }
            }
          }
          // Faldón: tapa la rendija entre una pieza fina y una gruesa.
          const rim = [
            ...Array.from({ length: ni + 1 }, (_, i) => i), ...Array.from({ length: nj }, (_, j) => (j + 1) * row + ni),
            ...Array.from({ length: ni }, (_, i) => nj * row + ni - 1 - i), ...Array.from({ length: nj }, (_, j) => (nj - 1 - j) * row),
          ].map((k) => k + base);
          const first = P.length / 3;
          for (const k of rim) {
            P.push(P[k * 3], P[k * 3 + 1] - 0.3 * step, P[k * 3 + 2]);
            N.push(N[k * 3], N[k * 3 + 1], N[k * 3 + 2]);
          }
          for (let k = 0; k < rim.length - 1; k++) I.push(rim[k], rim[k + 1], first + k, rim[k + 1], first + k + 1, first + k);
          if (over) add(P, N, I, pierced);
        }
      }
      add(pos, nor, index, plain);
    }
  }
  // Altura del suelo que se ve: los triángulos no pasan justo por la curva de la física, y sin esto la pelota se hundía o flotaba.
  const ground = (x: number, z: number): number => {
    if (hole.mesa && hole.field('land', x, z) > 0) return snow ? hole.far(x, z) : hole.height(x, z);
    const ti = clamp(Math.floor((x - hole.x0) / TILE), 0, cx - 1);
    const tj = clamp(Math.floor((z - hole.z0) / TILE), 0, cz - 1);
    const step = steps[tj * cx + ti] || 1;
    const [ax, az] = [hole.x0 + ti * TILE, hole.z0 + tj * TILE];
    const cell = (v: number, size: number): [number, number, number] => {
      const lo = clamp(Math.floor(v / step) * step, 0, Math.max(0, size - 1));
      const hi = Math.min(size, lo + step);
      return [lo, hi, clamp((v - lo) / (hi - lo || 1), 0, 1)];
    };
    const [x0, x1, u] = cell(x - ax, Math.min(TILE, hole.nx - 1 - ti * TILE));
    const [z0, z1, v] = cell(z - az, Math.min(TILE, hole.nz - 1 - tj * TILE));
    const [b, c] = [hole.top(ax + x1, az + z0), hole.top(ax + x0, az + z1)];
    if (u + v <= 1) {
      const a = hole.top(ax + x0, az + z0);
      return a + (b - a) * u + (c - a) * v;
    }
    const e = hole.top(ax + x1, az + z1);
    return e + (c - e) * (1 - u) + (b - e) * (1 - v);
  };
  return { group, ground };
}
