// Palos del golf, armados por código con las formas de los de verdad. Espacio del palo: +y del puño a la cabeza, origen entre las dos manos,
// la cara mira a -z. Las cabezas se piensan apoyadas en el piso: x hacia la punta, y arriba, z hacia atrás; la vara apunta al origen.
import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { CLUBS, PUTTER } from '../sim/clubs';

export type ClubKind = 'wood' | 'iron' | 'putter';
const IRON = CLUBS.findIndex((c) => c.id === '4I');
export const kindOf = (club: number): ClubKind => (club === PUTTER ? 'putter' : club < IRON ? 'wood' : 'iron');
// Lugar dentro de su tipo, de 0 a 1: las maderas se achican, y en los hierros la hoja crece y se acuesta hasta el de arena.
const within = (club: number): number => (club === PUTTER ? 0 : club < IRON ? club / (IRON - 1) : (club - IRON) / (PUTTER - 1 - IRON));

// Acabado: color y brillo. De 0 (mate) a 1 (cromado); 2 es laca, oscura con el reflejo encima.
type Skin = readonly [hex: number, shine: number];
const CHROME: Skin = [0xeef2f5, 1];
const SATIN: Skin = [0xb4bbc2, 0.55];
const GROOVE: Skin = [0x4a4f58, 0];
const LACQUER: Skin = [0x1b1d23, 2];
const GRAPHITE: Skin = [0x3a3e47, 2];
const RUBBER: Skin = [0x24242a, 0];
const WHITE: Skin = [0xf4f4f0, 0];

type V = THREE.Vector3;
const v = (x: number, y: number, z: number): V => new THREE.Vector3(x, y, z);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const ease = (a: number, b: number, x: number): number => THREE.MathUtils.smoothstep(x, a, b);

function paint(g: THREE.BufferGeometry, [hex, shine]: Skin): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  const n = out.attributes.position.count;
  const c = new THREE.Color(hex);
  out.deleteAttribute('uv');
  out.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  out.setAttribute('shine', new THREE.Float32BufferAttribute(new Array(n).fill(shine), 1));
  return out;
}

// Una chapa que pasa por filas de puntos; suave por dentro y con canto vivo contra las demás. `inside`: un punto del lado de adentro.
function sheet(rows: V[][], skin: Skin, inside: V, closed = false): THREE.BufferGeometry {
  const w = rows[0].length;
  const g = new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(rows.flat().flatMap((p) => [p.x, p.y, p.z]), 3));
  const index: number[] = [];
  for (let r = 0; r + 1 < rows.length; r++) {
    for (let i = 0; i < (closed ? w : w - 1); i++) {
      const [a, b] = [r * w + i, r * w + ((i + 1) % w)];
      index.push(a, b, a + w, b, b + w, a + w);
    }
  }
  const all = rows.flat();
  let out = 0;
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [all[index[i]], all[index[i + 1]], all[index[i + 2]]];
    out += b.clone().sub(a).cross(c.clone().sub(a)).dot(a.clone().sub(inside));
  }
  g.setIndex(out < 0 ? index.reverse() : index);
  g.computeVertexNormals();
  return paint(g, skin);
}
const block = (x: [number, number], y: [number, number], z: [number, number], r: number, skin: Skin): THREE.BufferGeometry =>
  paint(new RoundedBoxGeometry(x[1] - x[0], y[1] - y[0], z[1] - z[0], 2, r).translate((x[0] + x[1]) / 2, (y[0] + y[1]) / 2, (z[0] + z[1]) / 2), skin);

interface Head { parts: THREE.BufferGeometry[]; top: number; r: number } // dónde termina el cuello sobre la vara, y con qué radio

// Madera: contorno de pera visto de arriba, corona de laca, cara de acero con ranuras a los costados y cuello que sale del talón.
const PEAR: [number, number][] = [
  [-0.03, -0.012], [0.004, -0.021], [0.046, -0.026], [0.088, -0.022], [0.114, -0.009], [0.127, 0.018], [0.123, 0.054],
  [0.1, 0.088], [0.062, 0.107], [0.022, 0.096], [-0.012, 0.065], [-0.033, 0.032], [-0.041, 0.006],
];
function wood(k: number, lie: number): Head {
  const size = 1 - 0.16 * k;
  const low = 1 - 0.2 * k; // las de calle son más chatas
  const loft = 0.2 + 0.12 * k;
  const around = 64;
  const outline = new THREE.CatmullRomCurve3(PEAR.map(([x, z]) => v(x, 0, z)), true);
  const edge = Array.from({ length: around }, (_, i) => outline.getPoint(i / around));
  // Alto del borde de la corona y de la suela: adelante se abren y dejan la cara; atrás casi se tocan.
  const front = edge.map((p) => 1 - ease(-0.016, 0.022, p.z));
  const crown = edge.map((p, i) => v(p.x, mix(0.036, 0.066 - 5.2 * (p.x - 0.05) ** 2, front[i]) * low, p.z));
  const sole = edge.map((p, i) => {
    const y = mix(0.027, 0.003 + 4.4 * (p.x - 0.046) ** 2, front[i]) * low;
    return v(mix(0.046 + (p.x - 0.046) * 0.965, p.x, front[i]), y, mix(0.038 + (p.z - 0.038) * 0.965, p.z - (crown[i].y - y) * Math.tan(loft), front[i]));
  });
  const inside = v(0.046, 0.034 * low, 0.038);
  const dome = (rim: V[], x: number, y: number, z: number, power: number): V[][] =>
    Array.from({ length: 11 }, (_, r) => rim.map((p) => v(mix(x, p.x, r / 10), p.y + (y - p.y) * (1 - (r / 10) ** power), mix(z, p.z, r / 10))));
  const band = (a: number, b: number, from: number, to: number, out: number, skin: Skin): THREE.BufferGeometry => {
    const at = (t: number): V[] => Array.from({ length: 13 }, (_, i) => {
      const u = mix(from, to, i / 12) * around;
      const [i0, f] = [Math.floor(u), u % 1];
      const p = crown[i0].clone().lerp(crown[i0 + 1], f).lerp(sole[i0].clone().lerp(sole[i0 + 1], f), t);
      return p.add(v(0, 0, -out - Math.sin(Math.PI * t) * 0.0015));
    });
    return sheet(Array.from({ length: 5 }, (_, i) => at(mix(a, b, i / 4))), skin, inside);
  };
  const belt = Array.from({ length: 5 }, (_, r) => crown.map((p, i) => p.clone().lerp(sole[i], r / 4).add(v(0, 0, -Math.sin((Math.PI * r) / 4) * 0.0015 * front[i]))));
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const neck = new THREE.LatheGeometry([[0.002, 0.027], [0.013, 0.031], [0.0168, 0.038], [0.016, 0.044], [0.0135, 0.053], [0.0116, 0.066], [0.0108, 0.082], [0.0108, 0.1]].map(([r, d]) => new THREE.Vector2(r, d)), 20);
  neck.rotateZ(Math.atan2(c, s));
  const lines = [0.24, 0.37, 0.5, 0.63, 0.76].flatMap((t) => [[0.045, 0.105], [0.205, 0.265]].map(([a, b]) => band(t - 0.016, t + 0.016, a, b, 0.0014, GROOVE)));
  return {
    top: 0.1 * size,
    r: 0.0108 * size,
    parts: [
      sheet(dome(crown, 0.05, 0.083 * low, 0.032, 2.3), LACQUER, inside, true),
      sheet(belt, GRAPHITE, inside, true),
      sheet(dome(sole, 0.048, 0, 0.032, 3), SATIN, inside, true),
      band(0.1, 0.9, 0.022, 0.29, 0.0007, SATIN),
      ...lines,
      paint(neck, LACQUER),
      paint(new THREE.CylinderGeometry(0.0105, 0.0105, 0.004, 24).rotateX(-Math.atan(0.48 * low)).translate(0.056, 0.0094 * low, 0.0812), CHROME), // la medalla, acostada sobre la curva de la suela
    ].map((g) => g.scale(size, size, size)),
  };
}

// Hierro: dos bordes, el de la suela y el del lomo, que van de la punta al talón y ahí se cierran en el cuello redondo.
function iron(k: number, lie: number): Head {
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const R = 0.0104;
  const top = 0.061 + 0.021 * k;
  const toe = 0.1 + 0.002 * k;
  const heel = 0.037 + 0.008 * k;
  const loft = Math.tan(0.34 + 0.42 * k);
  const on = (d: number, side: number): V => v(-c * d - s * R * side, s * d - c * R * side, 0);
  const spine = (x: number): number => mix(heel, top * 0.97, (x - 0.026) / (toe - 0.03 - 0.026)); // lomo de la hoja
  const sole = [v(toe, top * 0.52, 0), v(toe - 0.001, top * 0.3, 0), v(toe - 0.0065, top * 0.11, 0), v(toe - 0.02, 0.0014, 0), v(0.056, 0, 0), v(0.026, 0.0006, 0), v(0.007, 0.0026, 0), v(-0.01, 0.0085, 0), on(0.046, 1), on(0.07, 1), on(0.094, 1)];
  const back = [v(toe, top * 0.52, 0), v(toe - 0.0006, top * 0.74, 0), v(toe - 0.0065, top * 0.93, 0), v(toe - 0.019, top, 0), v(0.056, spine(0.056), 0), v(0.026, heel, 0), v(0.007, heel - 0.0035, 0), v(-0.0085, heel + 0.0015, 0), on(0.058, -1), on(0.075, -1), on(0.094, -1)];
  const [low, high] = [new THREE.CatmullRomCurve3(sole), new THREE.CatmullRomCurve3(back)];
  const steps = 5;
  const count = (sole.length - 1) * steps;
  const plane = (y: number): number => y * loft - 0.0085;
  // Cada chapa es un tramo de la vuelta: ángulos en el cuello, y en la hoja alto (0 a 1) y espesor detrás de la cara.
  const strip = (a: number, b: number, n: number, shape: (t: number, i: number) => [u: number, depth: number, out: number], skin: Skin, inside: V): THREE.BufferGeometry =>
    sheet(
      Array.from({ length: count + 1 }, (_, r) => {
        const i = r / steps;
        const [p, q] = [low.getPoint(r / count), high.getPoint(r / count)];
        const [mid, up] = [p.clone().add(q).multiplyScalar(0.5), q.clone().sub(p)];
        const half = up.length() / 2;
        if (half < 1e-6) up.set(0, 1, 0);
        up.normalize();
        const w = 1 - ease(5, 8, i);
        return Array.from({ length: n + 1 }, (_, j) => {
          const angle = mix(a, b, j / n);
          const round = mid.clone().addScaledVector(up, Math.sin(angle) * half).setZ(-Math.cos(angle) * mix(half, R, ease(6, 8, i)));
          const [u, depth, out] = shape(j / n, i);
          const flat = mid.clone().addScaledVector(up, (u * 2 - 1) * half + out);
          flat.z = plane(flat.y) + depth;
          return round.lerp(flat, w);
        });
      }),
      skin,
      inside,
    );
  const D = Math.PI / 180;
  const near = (i: number): number => ease(0, 2.6, i); // en la punta los espesores se juntan
  const [thin, muscle, base] = [(i: number) => mix(0.009, 0.0062, near(i)), (i: number) => mix(0.009, 0.0145, near(i)), (i: number) => mix(0.009, 0.0205 + 0.004 * k, near(i))];
  const [x0, x1] = [0.027, toe - 0.029];
  const face = (x: number, y: number, out: number): V => v(x, y, plane(y) - out);
  const patch = (a: number, b: number, y0: (x: number) => number, y1: (x: number) => number, out: number, skin: Skin): THREE.BufferGeometry => sheet([[face(a, y0(a), out), face(b, y0(b), out)], [face(a, y1(a), out), face(b, y1(b), out)]], skin, v(0.05, 0.02, 0.05));
  const lines: THREE.BufferGeometry[] = [];
  for (let y = 0.0075; y < spine(x1) - 0.008; y += 0.0066) {
    const from = Math.max(x0 + 0.002, x0 + ((y + 0.0065 - spine(x0)) / (spine(x1) - spine(x0))) * (x1 - x0));
    if (x1 - from > 0.014) lines.push(patch(from, x1 - 0.0015, () => y, () => y + 0.0017, 0.0009, GROOVE));
  }
  return {
    top: 0.094,
    r: R,
    parts: [
      strip(-60 * D, 60 * D, 8, (t) => [t, 0, 0], CHROME, v(0.04, 0.03, 0.5)),
      strip(60 * D, 120 * D, 4, (t, i) => [1, t * thin(i), Math.sin(Math.PI * t) * 0.0014 * near(i)], CHROME, v(0.05, -0.5, 0.01)),
      strip(120 * D, 175 * D, 3, (t, i) => [1 - 0.44 * t, thin(i), 0], SATIN, v(0.04, 0.03, -0.5)),
      strip(175 * D, 185 * D, 1, (t, i) => [0.56 - 0.07 * t, mix(thin(i), muscle(i), t), 0], CHROME, v(0.04, -0.1, -0.5)),
      strip(185 * D, 240 * D, 3, (t, i) => [0.49 * (1 - t), mix(muscle(i), base(i), t), 0], CHROME, v(0.04, 0.03, -0.5)),
      strip(240 * D, 300 * D, 5, (t, i) => [0, base(i) * (1 - t), -Math.sin(Math.PI * t) * 0.0028 * near(i)], CHROME, v(0.05, 0.5, 0.01)),
      patch(x0, x1, () => 0.0035, (x) => spine(x) - 0.0035, 0.0005, SATIN),
      ...lines,
    ],
  };
}

// Putter de hoja: frente macizo, escalón atrás con los dos contrapesos y cuello acodado.
function putter(lie: number): Head {
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const on = (d: number): V => v(-c * d, s * d, 0);
  const path = [v(-0.004, 0.026, 0.006), v(-0.012, 0.05, 0.006), on(0.066), on(0.076)];
  const rows = path.map((p, i) => {
    const along = path[Math.min(i + 1, 3)].clone().sub(path[Math.max(i - 1, 0)]).normalize();
    const side = v(0, 0, 1).cross(along).normalize();
    const deep = along.clone().cross(side);
    return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => p.clone().addScaledVector(side, a * 0.0072).addScaledVector(deep, b * 0.0072));
  });
  const neck = [0, 1, 2, 3].map((i) => sheet(rows.map((r) => [r[i], r[(i + 1) % 4]]), CHROME, v(-0.012, 0.045, 0.004)));
  const sleeve = new THREE.CylinderGeometry(0.0106, 0.0106, 0.028, 18).translate(0, 0.082, 0).rotateZ(Math.atan2(c, s));
  const [x0, x1] = [-0.034, 0.1];
  return {
    top: 0.096,
    r: 0.0106,
    parts: [
      block([x0, x1], [0.001, 0.031], [-0.011, 0.004], 0.0035, CHROME),
      block([x0 + 0.001, x1 - 0.001], [0.001, 0.012], [-0.004, 0.03], 0.0035, SATIN),
      block([x0, x0 + 0.032], [0.001, 0.023], [-0.004, 0.031], 0.0045, CHROME),
      block([x1 - 0.032, x1], [0.001, 0.023], [-0.004, 0.031], 0.0045, CHROME),
      block([x0 + 0.009, x1 - 0.009], [0.006, 0.026], [-0.0118, -0.009], 0.001, SATIN),
      block([0.0315, 0.0345], [0.0118, 0.0128], [0.005, 0.028], 0.0004, WHITE),
      block([0.0315, 0.0345], [0.03, 0.0316], [-0.009, 0.003], 0.0004, GROOVE),
      ...neck,
      paint(sleeve, CHROME),
    ],
  };
}

// `length`: de las manos a la cabeza; `lie`: ángulo del palo con el piso, para que la cabeza apoye plana.
export function clubGeometry(club: number, length: number, lie: number): THREE.BufferGeometry {
  const [kind, k] = [kindOf(club), within(club)];
  const head = kind === 'wood' ? wood(k, lie) : kind === 'iron' ? iron(k, lie) : putter(lie);
  const tube = (r0: number, r1: number, from: number, to: number, skin: Skin): THREE.BufferGeometry =>
    paint(new THREE.CylinderGeometry(r1, r0, to - from, 14).translate(0, (from + to) / 2, 0), skin);
  const [c, s] = [Math.cos(lie), Math.sin(lie)];
  const flat = new THREE.Matrix4().makeBasis(v(-s, c, 0), v(-c, -s, 0), v(0, 0, 1)).setPosition(0, length, 0);
  const end = length - head.top;
  const shaft = kind === 'wood' ? [tube(0.0128, 0.0086, 0.12, end, GRAPHITE)] : [];
  // Vara de acero: baja de a escalones, como las de verdad.
  if (kind !== 'wood') {
    const n = Math.max(1, Math.round((end - 0.12) / 0.055));
    for (let i = 0; i < n; i++) shaft.push(tube(0.0128 - (0.0042 * i) / n, 0.0128 - (0.0042 * i) / n, mix(0.12, end, i / n), mix(0.12, end, (i + 1) / n), CHROME));
  }
  return mergeGeometries([
    tube(0.0168, 0.0138, -0.12, 0.12, RUBBER),
    tube(0.0155, 0.0172, -0.127, -0.119, RUBBER),
    ...[-0.08, -0.04, 0, 0.04, 0.08].map((y) => tube(0.0166 - (y + 0.12) * 0.0125, 0.0166 - (y + 0.12) * 0.0125, y - 0.002, y + 0.002, GROOVE)),
    ...shaft,
    tube(0.0092, head.r, end - 0.026, end, LACQUER),
    tube(head.r + 0.0002, head.r + 0.0002, end - 0.0085, end - 0.0055, CHROME),
    ...head.parts.map((h) => h.applyMatrix4(flat)),
  ]);
}

// La cáscara del contorno: el mismo palo con los cantos soldados, para que al inflarse no se abra en las aristas.
export function clubShell(club: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = mergeVertices(new THREE.BufferGeometry().setAttribute('position', club.attributes.position.clone()), 1e-4);
  g.computeVertexNormals();
  return g;
}

export const CLUB_INK = 0x2f2340;
const LINE = 1.5; // px CSS de la línea del palo en una pantalla de 720 de alto
const THICKEST = 0.009; // m: de lejos la línea se afina en vez de comerse la vara
// Contorno del palo que lleva el jugador. El pase de tinta trabaja por píxeles enteros y a algo así de fino le dejaba una línea escalonada,
// despegada y más gorda que la vara: el palo trae la suya, dibujada con la geometría, y le avisa al pase que no la toque (alfa 0,75).
export function outlineClub(club: THREE.Mesh<THREE.BufferGeometry, THREE.Material>): void {
  const pixel = { value: 0 }; // m por px, a 1 m de la cámara
  const inflate = (m: THREE.Material): void => {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uPixel = pixel;
      sh.vertexShader = 'uniform float uPixel;\n' + sh.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
	mvPosition.xyz += normalize( normalMatrix * normal ) * min( - mvPosition.z * uPixel, ${THICKEST} );
	mvPosition.z -= 0.016; // que no asome por los escalones de la vara
	gl_Position = projectionMatrix * mvPosition;`,
      );
    };
  };
  const mark = (side: THREE.Side): THREE.Material => new THREE.ShaderMaterial({
    side,
    transparent: true, // con las plantas y el piso, que van últimos: si no, le escriben encima
    blending: THREE.NoBlending,
    depthWrite: false, // la línea de lo que está detrás no cambia porque pase el palo
    vertexShader: '#include <common>\nvoid main() {\n#include <beginnormal_vertex>\n#include <begin_vertex>\n#include <project_vertex>\n}',
    fragmentShader: 'void main() { gl_FragColor = vec4( 0.5, 0.5, 1.0, 0.75 ); }',
  });
  const line = new THREE.MeshBasicMaterial({ color: CLUB_INK, side: THREE.BackSide });
  const lineMark = mark(THREE.BackSide);
  inflate(line);
  inflate(lineMark);
  line.userData.inkNormal = lineMark;
  club.material.userData.inkNormal ??= mark(THREE.FrontSide);
  const hull = new THREE.Mesh(clubShell(club.geometry), line);
  hull.frustumCulled = false;
  hull.onBeforeRender = (renderer, _, camera) => {
    const target = renderer.getRenderTarget();
    const [w, h] = [target?.width ?? renderer.domElement.width, target?.height ?? renderer.domElement.height];
    const small = THREE.MathUtils.clamp(Math.min(w, h) / renderer.getPixelRatio() / 720, 0.68, 1.25);
    pixel.value = (LINE * small * renderer.getPixelRatio() * 2) / (h * camera.projectionMatrix.elements[5]);
  };
  club.renderOrder = hull.renderOrder = 1; // después de todo lo que lo puede tapar
  club.add(hull);
}

// Reflejo dibujado, con cielo, horizonte y piso: el metal se lee como metal sin depender de un entorno. `level` = cuánta luz hay en la escena.
export function clubMaterial(level: number): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float shine;\nvarying float vShine;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvShine = shine;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vShine;').replace(
      '#include <opaque_fragment>',
      `float tilt = normal.y + 0.35 * normal.x;
	vec3 mirror = mix( vec3( 0.5, 0.5, 0.54 ), vec3( 0.42, 0.45, 0.52 ), smoothstep( - 0.75, - 0.35, tilt ) );
	mirror = mix( mirror, vec3( 0.76, 0.78, 0.81 ), smoothstep( - 0.3, - 0.14, tilt ) );
	mirror = mix( mirror, vec3( 0.98, 1.0, 1.02 ), smoothstep( 0.12, 0.3, tilt ) );
	mirror = mix( mirror, vec3( 0.6, 0.72, 0.86 ), smoothstep( 0.62, 0.95, tilt ) );
	mirror *= ${level.toFixed(3)};
	float lacquer = step( 1.5, vShine );
	float glint = smoothstep( 0.5, 0.62, tilt ) * ( 1.0 - smoothstep( 0.74, 0.86, tilt ) );
	outgoingLight = mix( mix( outgoingLight, diffuseColor.rgb * mirror, min( vShine, 1.0 ) ), outgoingLight + mirror * ( 0.03 + 0.42 * glint ), lacquer );
	#include <opaque_fragment>`,
    );
  };
  return m;
}
