import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import mundo from '../tracks/isla-mundo.json';
import type { Track } from '../sim/track';
import { quality } from './quality';
import { isla, litMaterial, packBake } from './isla-light';

// Plantas y bichos de la isla (I-01). Las hojas son tarjetas curvadas con textura pintada que ya trae su contorno de
// tinta; dónde crece cada una lo decidió tools/isla/mundo.py según la roca, el cielo que ve y la distancia a la Pista.

type Spot = number[]; // x, y, z, normal y cielo que ve
const PLACE = mundo.place as Record<string, Spot[]>;
const CELL: Record<string, [number, number]> = { fern: [0, 0.5], leaf: [0.5, 0.5], vine: [0, 0], banana: [0.5, 0] };

// Hoja que sale del origen hacia +Z y se arquea. `cell`: rincón del atlas.
function frond(cell: [number, number], len: number, width: number, rise: number, droop: number, yaw: number, y0 = 0, fold = 0.25): THREE.BufferGeometry {
  const rows = 5;
  const pos: number[] = [];
  const uv: number[] = [];
  const sway: number[] = [];
  const idx: number[] = [];
  let [y, z] = [y0, 0];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const a = rise - droop * t;
    if (i) {
      y += (Math.sin(a) * len) / rows;
      z += (Math.cos(a) * len) / rows;
    }
    for (const u of [-0.5, 0, 0.5]) {
      pos.push(u * width, y + Math.abs(u) * width * fold, z);
      uv.push(cell[0] + (u + 0.5) * 0.5, cell[1] + t * 0.5);
      sway.push(t * t * len * 0.05);
    }
    if (i) for (const k of [0, 1]) {
      const p = (i - 1) * 3 + k;
      idx.push(p, p + 3, p + 1, p + 1, p + 3, p + 4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
  g.setIndex(idx);
  g.rotateY(yaw);
  g.computeVertexNormals();
  return g;
}

export function createIslaPlants(_track: Track, atlas: THREE.Texture, field: (x: number, y: number, z: number) => number[]): { group: THREE.Group; update(x: number, y: number, z: number): void; dispose(): void } {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  let seed = 5;
  const r = (): number => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const swayVert = 'attribute float sway;\nuniform float uTime;\n';
  const swayMain = `
    vec3 root = vec3(0.0);
    #ifdef USE_INSTANCING
      root = instanceMatrix[3].xyz;
    #endif
    float w = sin(uTime * 1.5 + root.x * 0.23 + root.z * 0.19) + 0.4 * sin(uTime * 3.7 + root.x);
    transformed += vec3(w, 0.35 * w, 0.6 * w) * sway;`;
  // Tarjetas: sin tinta del pase de pantalla (la traen pintada), pero tapan la de lo que queda atrás.
  const inkless = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: isla.time, map: { value: atlas } },
    vertexShader: `${swayVert}varying vec2 vUv; void main() { vUv = uv; vec3 transformed = position; ${swayMain} gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(transformed, 1.0); }`,
    fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { if (texture2D(map, vUv).a < 0.5) discard; gl_FragColor = vec4(0.5, 0.5, 1.0, 0.0); }',
  });
  own.push(inkless);
  const leafMat = litMaterial('hojas', { map: atlas, alphaTest: 0.5, side: THREE.DoubleSide }, {
    vert: swayVert, vertMain: swayMain,
    color: 'diffuseColor.rgb *= 1.15 + 0.4 * iNoise(vWP.xz * 0.21);',
    // A contraluz, las hojas dejan pasar el sol.
    glow: 'outgoingLight += diffuseColor.rgb * vec3(0.42, 0.50, 0.16) * vBake.a * vBake.a * smoothstep(0.1, 0.9, dot(normalize(vWP - cameraPosition), vec3(0.5, 0.2, 0.34)) + 0.4);',
  });
  leafMat.userData.inkNormal = inkless;
  own.push(leafMat);

  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const T = new THREE.Quaternion();
  const N = new THREE.Vector3();
  const UP = THREE.Object3D.DEFAULT_UP;
  const plant = (name: string, geo: THREE.BufferGeometry, mat: THREE.Material, spots: Spot[], size: (i: number) => number, lean: number, shadow = true): void => {
    if (!spots.length) return;
    const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
    const bake = new Float32Array(spots.length * 4);
    spots.forEach((p, i) => {
      N.set(p[3] * lean, 1, p[5] * lean).normalize();
      Q.setFromUnitVectors(UP, N).multiply(T.setFromAxisAngle(UP, r() * 6.283));
      const k = size(i);
      mesh.setMatrixAt(i, M.compose(new THREE.Vector3(p[0], p[1] - 0.1, p[2]), Q, new THREE.Vector3(k, k * (0.9 + 0.25 * r()), k)));
      const light = [...field(p[0], p[1], p[2])];
      light[0] = Math.max(p[6] ?? light[0], name === 'palma' ? 0.9 : 0);
      bake.set(packBake(light), i * 4);
    });
    geo.setAttribute('bake', new THREE.InstancedBufferAttribute(bake, 4));
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    mesh.name = name;
    mesh.computeBoundingSphere();
    group.add(mesh);
    own.push(geo);
  };
  const some = (k: string): Spot[] => (quality.level === 'low' ? PLACE[k].filter((_, i) => i % 2 === 0) : PLACE[k]);

  const fan = (n: number, f: (i: number, yaw: number) => THREE.BufferGeometry): THREE.BufferGeometry => mergeGeometries(Array.from({ length: n }, (_, i) => f(i, (i / n) * 6.283 + (i % 2) * 0.35)));
  plant('helecho', fan(7, (i, yaw) => frond(CELL.fern, 1.5 + 0.35 * (i % 3), 0.95, 1.05 - 0.2 * (i % 2), 1.35, yaw)), leafMat, some('fern'), () => 0.85 + 0.9 * r(), 0.5, false);
  const leaf = some('leaf');
  plant('monstera', fan(6, (i, yaw) => frond(CELL.leaf, 1.5 + 0.3 * (i % 3), 1.35, 1.15 - 0.3 * (i % 2), 1.5, yaw, 0.1, 0.12)), leafMat, leaf.filter((_, i) => i % 2 === 0), () => 0.95 + 0.9 * r(), 0.4);
  plant('banano', fan(6, (i, yaw) => frond(CELL.banana, 2.9 + 0.5 * (i % 3), 1.5, 1.35 - 0.2 * (i % 2), 1.45, yaw, 0.3)), leafMat, leaf.filter((_, i) => i % 2 === 1), () => 0.9 + 0.7 * r(), 0.2);

  // Lianas: tallos finos de distinto largo con hojitas alternadas.
  const strand = (x: number, z: number, len: number, turn: number): THREE.BufferGeometry => {
    const pos: number[] = [];
    const sway: number[] = [];
    const tint: number[] = [];
    const tri = (c: number, ...v: number[][]): void => v.forEach((p) => {
      pos.push(x + p[0], p[1], z + p[2]);
      sway.push(((p[1] / 6) ** 2) * 0.35);
      tint.push(c, c, c);
    });
    for (const [a, w] of [[turn, 0.05], [turn + 1.57, 0.05]]) {
      const [c, s] = [Math.cos(a) * w, Math.sin(a) * w];
      tri(0.45, [-c, 0.4, -s], [c, 0.4, s], [0, -len, 0]);
    }
    const n = Math.round(len * 2.3);
    for (let i = 0; i < n; i++) {
      const a = turn + i * 2.4;
      const y = -0.25 - (i / n) * (len - 0.2);
      const k = (0.34 + 0.16 * ((i * 7) % 5) / 4) * (1 - 0.35 * (i / n));
      const [dx, dz] = [Math.cos(a), Math.sin(a)];
      const tip = [dx * k * 1.7, y - k * 1.25, dz * k * 1.7];
      const mid = [dx * k * 0.8, y - k * 0.25, dz * k * 0.8];
      tri(0.82 + 0.25 * ((i * 3) % 4) / 3, [0, y, 0], [mid[0] - dz * k * 0.62, mid[1] - k * 0.2, mid[2] + dx * k * 0.62], tip);
      tri(1.12 + 0.2 * ((i * 5) % 3) / 2, [0, y, 0], tip, [mid[0] + dz * k * 0.62, mid[1] - k * 0.2, mid[2] - dx * k * 0.62]);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('sway', new THREE.Float32BufferAttribute(sway, 1));
    g.setAttribute('color', new THREE.Float32BufferAttribute(tint, 3));
    g.computeVertexNormals();
    return g;
  };
  const vineMat = litMaterial('liana', { color: 0x3f8f2c, vertexColors: true, side: THREE.DoubleSide }, {
    vert: swayVert, vertMain: swayMain,
    color: 'diffuseColor.rgb *= mix(vec3(0.75, 0.95, 0.9), vec3(1.25, 1.12, 0.7), iNoise(vWP.xz * 0.35 + vWP.y * 0.2));',
    glow: 'outgoingLight += diffuseColor.rgb * vec3(0.30, 0.36, 0.12) * vBake.a * vBake.a;',
  });
  own.push(vineMat);
  const vines = some('vine').map((p) => [p[0], p[1] + 0.6, p[2], 0, 1, 0, p[6]]);
  const bunches = [[[0, 0, 5.2, 0], [0.5, 0.2, 3.4, 2], [-0.35, 0.4, 2.3, 4]], [[0, 0, 3.0, 1], [0.45, -0.3, 4.4, 3]], [[0, 0, 6.4, 5], [0.4, 0.4, 2.6, 1], [-0.5, 0.1, 4.0, 2], [0.1, -0.5, 1.8, 3]]];
  bunches.forEach((b, k) => plant('liana', mergeGeometries(b.map(([x, z, l, a]) => strand(x, z, l, a))), vineMat, vines.filter((_, i) => i % 3 === k), () => 0.75 + 0.6 * r(), 0, false));

  // Palmeras en lo alto: tronco curvo con anillos y copa de hojas grandes.
  const H = 8.5;
  const curve = new THREE.CatmullRomCurve3([new THREE.Vector3(0, -0.6, 0), new THREE.Vector3(0.3, H * 0.35, 0), new THREE.Vector3(1.0, H * 0.72, 0), new THREE.Vector3(2.1, H, 0)]);
  const trunk = new THREE.TubeGeometry(curve, 14, 0.24, 7);
  trunk.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(trunk.attributes.position.count), 1));
  const trunkMat = litMaterial('tronco', { color: 0xb08a5c }, { color: 'diffuseColor.rgb *= mix(0.55, 1.1, smoothstep(0.12, 0.3, fract(vWP.y * 1.9 + 0.25 * iNoise(vWP.xz * 4.0))));' });
  own.push(trunkMat);
  const tree = PLACE.tree;
  const crown = fan(11, (i, yaw) => frond(CELL.fern, 4.2 + 0.5 * (i % 3), 1.9, 0.75 - 0.5 * (i % 3) * 0.5, 1.55, yaw, 0, 0.3)).translate(2.1, H - 0.1, 0);
  const keep = seed;
  plant('palma', trunk, trunkMat, tree, () => 0.85 + 0.5 * r(), 0.12);
  seed = keep; // misma medida y giro para la copa
  plant('palma', crown, leafMat, tree, () => 0.85 + 0.5 * r(), 0.12);

  // Árboles grandes de la selva: tronco con raíces y copa de hojas anchas en pisos.
  const big = PLACE.jungle;
  const roots = Array.from({ length: 5 }, (_, i) => new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[1.9, -0.8, 0], [0.8, 0.7, 0], [0.35, 3, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z).applyAxisAngle(UP, i * 1.257 + 0.3))), 5, 0.26, 5));
  const bole = mergeGeometries([new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, -0.5, 0], [0.2, 4, 0.1], [-0.2, 8, 0.2], [0.3, 12, 0]].map(([x, y, z]) => new THREE.Vector3(x, y, z))), 10, 0.55, 8), new THREE.TubeGeometry(new THREE.CatmullRomCurve3([[0, 7, 0.2], [1.6, 9, 0.6], [3.2, 10, 0.4]].map(([x, y, z]) => new THREE.Vector3(x, y, z))), 5, 0.26, 6), ...roots]);
  bole.setAttribute('sway', new THREE.Float32BufferAttribute(new Float32Array(bole.attributes.position.count), 1));
  const clump = (x: number, y: number, z: number, k: number, n: number): THREE.BufferGeometry => fan(n, (i, yaw) => frond(CELL.leaf, k * (0.8 + 0.12 * (i % 3)), k * 0.72, 0.95 - 0.5 * (i % 3), 1.25, yaw + x, 0, 0.1)).translate(x, y, z);
  const canopy = mergeGeometries([clump(0.3, 12, 0, 5, 12), clump(3.2, 9.9, 0.4, 3.6, 9), clump(-2, 10.6, -1.4, 3.4, 8)]);
  const keep2 = seed;
  plant('arbol', bole, trunkMat, big, () => 0.8 + 0.5 * r(), 0.05);
  seed = keep2;
  plant('arbol', canopy, leafMat, big, () => 0.8 + 0.5 * r(), 0.05);
  // Hongos que brillan en lo oscuro.
  const cap = new THREE.LatheGeometry([[0.0, 0.62], [0.16, 0.6], [0.3, 0.5], [0.36, 0.38], [0.3, 0.36], [0.07, 0.38], [0.06, 0.2], [0.09, -0.05]].map(([x, y]) => new THREE.Vector2(x, y)), 9).toNonIndexed();
  const trio = mergeGeometries([cap.clone(), cap.clone().scale(0.6, 0.7, 0.6).translate(0.42, 0, 0.1), cap.clone().scale(0.45, 0.5, 0.45).translate(-0.2, 0, 0.36)]);
  trio.computeVertexNormals();
  const shroomMat = litMaterial('hongo', { color: 0xffffff }, {
    vert: 'varying vec3 vLP;\nvarying float vPick;\n', vertMain: 'vLP = position; vPick = fract(instanceMatrix[3].x * 3.17 + instanceMatrix[3].z * 1.31);', pars: 'varying vec3 vLP;\nvarying float vPick;\nvec3 shine;\n',
    color: `vec3 hue = vPick < 0.5 ? vec3(0.16, 0.95, 0.90) : vPick < 0.8 ? vec3(0.62, 0.36, 1.0) : vec3(1.0, 0.45, 0.70);
      float under = smoothstep(0.40, 0.36, vLP.y); shine = hue * (0.35 + under * 1.1 * step(0.3, vLP.y) + 0.8 * step(0.80, sin(vLP.x * 31.0) * sin(vLP.z * 31.0 + 1.0)));
      diffuseColor.rgb = hue * 0.8;`,
    glow: 'outgoingLight += shine * (0.85 + 0.15 * sin(uTime * 1.3 + vPick * 40.0));',
  });
  own.push(shroomMat);
  plant('hongo', trio, shroomMat, some('shroom'), () => 0.9 + 1.5 * r() ** 2, 0.7, false);

  // Luciérnagas de la cueva y polen de afuera: puntos que vagan alrededor del kart.
  const count = Math.round(260 * quality.particleScale);
  const flies = new THREE.BufferGeometry();
  flies.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: count * 3 }, (_, i) => (i % 3 === 1 ? r() * 16 : r() * 90)), 3));
  const flyMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    uniforms: { uTime: isla.time, uC: { value: new THREE.Vector3() }, uScale: { value: 800 } },
    vertexShader: /* glsl */ `
      uniform float uTime, uScale; uniform vec3 uC; varying float vA; varying float vH;
      void main() {
        vec3 s = position; float h = fract(s.x * 1.37 + s.z * 2.11); vH = h;
        vec3 p = s + vec3(sin(uTime * (0.3 + h) + s.z), sin(uTime * (0.5 + h) + s.x) * 0.7, cos(uTime * 0.4 + s.x)) * 1.4;
        p.xz = uC.xz + mod(p.xz - uC.xz + 45.0, 90.0) - 45.0; p.y += uC.y - 1.0;
        vec4 m = viewMatrix * vec4(p, 1.0); vA = (0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (1.0 + 2.0 * h) + h * 40.0), 2.0)) * smoothstep(1.5, 6.0, -m.z) * smoothstep(45.0, 30.0, -m.z);
        gl_Position = projectionMatrix * m; gl_PointSize = clamp(uScale * 0.17 / -m.z, 1.5, 26.0);
      }`,
    fragmentShader: `varying float vA, vH; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.0, d); vec3 c = vH < 0.6 ? vec3(0.55, 1.0, 0.85) : vec3(1.0, 0.85, 0.45); gl_FragColor = vec4(c * (a * a * 0.6 + smoothstep(0.35, 0.2, d) * 1.2) * vA, 1.0);
      #include <colorspace_fragment>
    }`,
  });
  const swarm = new THREE.Points(flies, flyMat);
  swarm.frustumCulled = false;
  swarm.name = 'luciernagas';
  const size = new THREE.Vector2();
  swarm.onBeforeRender = (g) => (flyMat.uniforms.uScale.value = g.getDrawingBufferSize(size).y);
  own.push(flies, flyMat);
  group.add(swarm);

  // Guacamayos: planean en ronda sobre el cañón y el pozo.
  const wing = (s: number): THREE.BufferGeometry => {
    const g = new THREE.BufferGeometry();
    const pts = [[0, 0, 0.28], [0, 0, -0.32], [s * 0.8, 0, 0.2], [s * 0.8, 0, -0.34], [s * 1.55, 0, -0.42]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts.flat(), 3));
    g.setAttribute('flap', new THREE.Float32BufferAttribute(pts.map((p) => Math.abs(p[0])), 1));
    g.setAttribute('tone', new THREE.Float32BufferAttribute([0, 0, 1, 1, 2], 1));
    g.setIndex(s > 0 ? [0, 2, 1, 1, 2, 3, 2, 4, 3] : [0, 1, 2, 1, 3, 2, 2, 3, 4]);
    return g;
  };
  const body = new THREE.ConeGeometry(0.16, 1.7, 5).rotateX(-Math.PI / 2).translate(0, 0, -0.35);
  const flat = body.index ? body : body;
  flat.deleteAttribute('uv');
  flat.deleteAttribute('normal');
  flat.setAttribute('flap', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count), 1));
  flat.setAttribute('tone', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count), 1));
  const birdGeo = mergeGeometries([wing(1), wing(-1), flat]);
  const birdMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: isla.time },
    vertexShader: `attribute float flap, tone; uniform float uTime; varying float vT;
      void main() { vT = tone; float id = instanceColor.r * 40.0; float beat = sin(uTime * (7.0 + id * 0.05) + id) * smoothstep(-0.3, 0.4, sin(uTime * 0.7 + id)); vec3 p = position; p.y += flap * (0.18 + 0.55 * beat) * (0.6 + 0.4 * flap); gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(p, 1.0); }`,
    fragmentShader: `varying float vT; void main() { vec3 c = vT < 0.5 ? vec3(0.80, 0.10, 0.08) : vT < 1.35 ? vec3(0.95, 0.62, 0.08) : vec3(0.05, 0.32, 0.72); gl_FragColor = vec4(c, 1.0);
      #include <colorspace_fragment>
    }`,
  });
  const rounds = [[4, 44, 74, 24, 4], [150, 34, 40, 22, 4], [-150, 22, -30, 26, 5], [-2, 46, -30, 22, 3], [0, 32, 172, 26, 3]];
  const total = rounds.reduce((a, b) => a + b[4], 0);
  const birds = new THREE.InstancedMesh(birdGeo, birdMat, total);
  for (let i = 0; i < total; i++) birds.setColorAt(i, new THREE.Color(i / 40, 0, 0));
  birds.frustumCulled = false;
  birds.userData.noInk = true;
  birds.name = 'guacamayos';
  own.push(birdGeo, birdMat, birds);
  group.add(birds);
  const E = new THREE.Euler();

  return {
    group,
    update(x, y, z): void {
      const t = isla.time.value;
      flyMat.uniforms.uC.value.set(x, y, z);
      let i = 0;
      for (const [cx, cy, cz, rad, n] of rounds) for (let k = 0; k < n; k++, i++) {
        const a = t * (0.32 - rad * 0.004) + k * 0.33 + cz;
        const q = rad + 2.2 * Math.sin(k * 2.1 + t * 0.4);
        E.set(0, Math.atan2(-Math.sin(a), Math.cos(a)), -0.35, 'YXZ');
        birds.setMatrixAt(i, M.compose(new THREE.Vector3(cx + Math.cos(a) * q, cy + 1.6 * Math.sin(t * 0.5 + k * 2), cz + Math.sin(a) * q), Q.setFromEuler(E), new THREE.Vector3(1.15, 1.15, 1.15)));
      }
      birds.instanceMatrix.needsUpdate = true;
    },
    dispose: () => own.forEach((o) => o.dispose()),
  };
}
