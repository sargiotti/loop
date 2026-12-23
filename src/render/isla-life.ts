import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import mundo from '../tracks/isla-mundo.json';
import type { Track } from '../sim/track';
import { isla, litMaterial, packBake } from './isla-light';
import { quality } from './quality';

// Lo vivo de la isla (I-01): ballena con cría en el caracol, cardúmenes, corales, aros de piedra que marcan el camino del mar,
// burbujas y antorchas. Todo se mueve en el shader; por frame solo se reubican las ballenas.

type Field = (x: number, y: number, z: number) => number[];
const MAR = 5;
const CENTER = [-170, 86]; // eje del caracol

const rng = (() => {
  let a = 11;
  return () => ((a = (a * 16807) % 2147483647) / 2147483647);
})();

export function createIslaLife(track: Track, whale: THREE.Group, field: Field, torches: { x: number; y: number; z: number }[]): { group: THREE.Group; update(): void; dispose(): void } {
  const group = new THREE.Group();
  const own: { dispose(): void }[] = [];
  const M = new THREE.Matrix4();
  const Q = new THREE.Quaternion();
  const P = new THREE.Vector3();
  const K = new THREE.Vector3();
  const UP = THREE.Object3D.DEFAULT_UP;
  const bakeOf = (mesh: THREE.InstancedMesh, geo: THREE.BufferGeometry, at: number[][]): void => {
    const b = new Float32Array(at.length * 4);
    at.forEach((p, i) => b.set(packBake(field(p[0], p[1], p[2])), i * 4));
    geo.setAttribute('bake', new THREE.InstancedBufferAttribute(b, 4));
    mesh.name = 'vida';
    group.add(mesh);
    own.push(geo, mesh);
  };
  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const n = g.index ? g.toNonIndexed() : g;
    n.deleteAttribute('uv');
    n.computeVertexNormals();
    return n;
  };

  // Para el pase de tinta: la misma deformación y sin raya propia (el dibujo ya trae las suyas).
  const inkless = (pars: string, swim: string): THREE.ShaderMaterial => {
    const m = new THREE.ShaderMaterial({ uniforms: { uTime: isla.time }, vertexShader: `uniform float uTime;\n${pars}void main() { vec3 transformed = position; ${swim} gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(transformed, 1.0); }`, fragmentShader: 'void main() { gl_FragColor = vec4(0.5, 0.5, 1.0, 0.0); }' });
    own.push(m);
    return m;
  };

  // Ballena: el cuerpo se arquea sobre la vuelta que da y la cola sube y baja.
  const whales: THREE.InstancedMesh[] = [];
  whale.updateMatrixWorld(true);
  whale.traverse((o) => {
    const src = o as THREE.Mesh;
    if (!src.isMesh) return;
    const shine = o.name === 'brillo';
    const geo = src.geometry.clone();
    const swim = `{ float k = instanceMatrix[3].y > -7.0 ? 0.6 : 1.0; float u = position.z / 11.0; float w = sin(uTime * 1.25 * (2.0 - k) - u * 2.1);
      transformed.y += w * (0.12 + 0.95 * smoothstep(0.1, -1.0, u)) + 0.25 * sin(uTime * 0.6); transformed.x -= u * u * 1.9;
      float fin = smoothstep(2.0, 5.5, abs(position.x)) * step(-0.5, u); transformed.y += fin * 1.3 * sin(uTime * 0.9 + 1.0); }`;
    const map = (src.material as THREE.MeshStandardMaterial).map;
    const mat = litMaterial(`ballena${shine}`, shine ? { color: 0x000000 } : { map }, { flip: false, vertMain: swim, vert: 'uniform float uTime;\n', glow: shine ? 'outgoingLight += vec3(0.5, 2.2, 2.0) * (0.75 + 0.35 * sin(uTime * 2.0 + vWP.x));' : 'outgoingLight += diffuseColor.rgb * vec3(0.10, 0.22, 0.24);' });
    mat.userData.inkNormal = inkless('', swim);
    const mesh = new THREE.InstancedMesh(geo, mat, 2);
    mesh.frustumCulled = false;
    own.push(mat);
    bakeOf(mesh, geo, [[CENTER[0] + 20, -10, CENTER[1]], [CENTER[0] + 20, -10, CENTER[1]]]);
    whales.push(mesh);
  });

  // Cardúmenes: cada pez sigue la ronda de su grupo con un poco de desorden.
  const body = new THREE.OctahedronGeometry(1, 1).scale(0.16, 0.34, 0.62);
  const tail = new THREE.ConeGeometry(0.34, 0.5, 4).scale(0.18, 1, 1).rotateX(Math.PI / 2).translate(0, 0, -0.78);
  const fin = new THREE.ConeGeometry(0.2, 0.34, 4).scale(0.2, 1, 1).translate(0, 0.4, -0.05);
  const fishGeo = mergeGeometries([flat(body), flat(tail), flat(fin)]);
  const schools: [number, number, number, number, number][] = [[-170, -4, 86, 15, 0xffb02e], [-170, -13, 86, 17, 0xff5f6d], [-212, -6, 74, 9, 0x54e0d8], [-206, -8, 112, 10, 0xffd84a], [-160, -5, 130, 9, 0xff8a3c], [-134, -7, 84, 7, 0x8fd4ff], [-196, -4, 44, 7, 0xff6fb0]];
  const per = Math.round(26 * Math.max(0.5, quality.particleScale));
  const swimFish = `{ float a = trip.w * 6.283 + uTime * trip.z * 0.09; float s = sin(uTime * 9.0 + trip.w * 80.0);
      transformed.x += s * 0.16 * (0.3 - position.z); float c = cos(-a), n = sin(-a); transformed.xz = mat2(c, n, -n, c) * transformed.xz;
      transformed += vec3(cos(a) * trip.x, trip.y + 0.7 * sin(uTime * 0.7 + trip.w * 50.0), sin(a) * trip.x) / length(instanceMatrix[0].xyz); }`;
  const fishMat = litMaterial('pez', {}, {
    flip: false, vert: 'attribute vec4 trip;\nuniform float uTime;\nvarying vec3 vLP;\n', pars: 'varying vec3 vLP;\n', vertMain: `vLP = position; ${swimFish}`,
    color: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.94, 0.86), step(0.55, fract(vLP.z * 2.6 + 0.2)) * step(-0.5, vLP.z)); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.03), step(length(vec2(vLP.z - 0.36, vLP.y - 0.05)), 0.055));',
    glow: 'outgoingLight += diffuseColor.rgb * 0.22;',
  });
  fishMat.userData.inkNormal = inkless('attribute vec4 trip;\n', swimFish);
  own.push(fishMat);
  const total = schools.length * per;
  const fish = new THREE.InstancedMesh(fishGeo, fishMat, total);
  const trip = new Float32Array(total * 4);
  const spots: number[][] = [];
  schools.forEach(([x, y, z, r, col], g) => {
    for (let k = 0; k < per; k++) {
      const i = g * per + k;
      const size = 0.75 + 0.6 * rng();
      fish.setMatrixAt(i, M.compose(P.set(x, y, z), Q.identity(), K.setScalar(size)));
      fish.setColorAt(i, new THREE.Color(col));
      trip.set([r + (rng() - 0.5) * 4, (rng() - 0.5) * 3.4, (g % 2 ? 1 : 1.5) * (14 / r) + 0.6, (rng() * 0.32 + (k % 2) * 0.5)], i * 4);
      spots.push([x, y, z]);
    }
  });
  fishGeo.setAttribute('trip', new THREE.InstancedBufferAttribute(trip, 4));
  fish.frustumCulled = false;
  bakeOf(fish, fishGeo, spots);

  // Corales: ramas, tubos y cerebros, y algas que se mecen.
  const cone = (x: number, z: number, lean: number, yaw: number, h: number, r: number, y = 0): THREE.BufferGeometry => new THREE.CylinderGeometry(r * 0.7, r, h, 6).translate(0, h / 2, 0).rotateZ(lean).rotateY(yaw).translate(x, y, z);
  const branchy = mergeGeometries(Array.from({ length: 9 }, (_, i) => flat(cone(0, 0, 0.25 + 0.6 * rng(), i * 2.4, 1.1 + 0.8 * rng(), 0.13, i > 5 ? 0.5 : 0))));
  const tubes = mergeGeometries(Array.from({ length: 6 }, (_, i) => flat(new THREE.CylinderGeometry(0.26, 0.17, 0.7 + 1.2 * rng(), 8, 1, true).translate(0, 0.6, 0).rotateZ(0.2 * rng()).translate(Math.cos(i) * 0.4 * (i % 3), 0, Math.sin(i * 1.7) * 0.45))));
  const brain = flat(new THREE.IcosahedronGeometry(0.85, 2).scale(1, 0.72, 1).translate(0, 0.25, 0));
  const hues = [0xff5d6c, 0xffa23a, 0xb65cff, 0xff7fc0, 0x35d6b8, 0xffd24a];
  const coral = (mundo.place.coral as number[][]);
  [branchy, tubes, brain].forEach((geo, k) => {
    const mine = coral.filter((_, i) => i % 3 === k);
    const mat = litMaterial(`coral${k}`, { side: THREE.DoubleSide }, {
      vert: 'varying vec3 vLP;\n', vertMain: 'vLP = position;', pars: 'varying vec3 vLP;\n',
      color: k === 2 ? 'float a = iNoise(vLP.xz * 5.0 + vLP.y * 3.0); diffuseColor.rgb *= 0.55 + 0.6 * smoothstep(0.10, 0.22, abs(fract(a * 5.0) - 0.5));' : 'diffuseColor.rgb *= 0.55 + 0.75 * smoothstep(0.0, 1.5, vLP.y); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.95, 0.85), smoothstep(1.35, 1.7, vLP.y) * 0.6);',
      glow: 'outgoingLight += diffuseColor.rgb * 0.20;',
    });
    own.push(mat);
    const mesh = new THREE.InstancedMesh(geo, mat, mine.length);
    mine.forEach((p, i) => {
      Q.setFromUnitVectors(UP, P.set(p[3] * 0.6, 1, p[5] * 0.6).normalize()).multiply(new THREE.Quaternion().setFromAxisAngle(UP, rng() * 6.28));
      mesh.setMatrixAt(i, M.compose(P.set(p[0], p[1] - 0.15, p[2]), Q, K.setScalar(1.1 + 1.7 * rng() ** 2)));
      mesh.setColorAt(i, new THREE.Color(hues[Math.floor(rng() * hues.length)]));
    });
    bakeOf(mesh, geo, mine);
  });

  // Aros del camino del mar: arcos de piedra con una gema; la luz los recorre hacia adelante.
  const sea = track.branches[MAR];
  const at: number[] = [];
  for (let s = 58; s < 316; s += 22) {
    // Donde otra vuelta del caracol pasa cerca por arriba o por abajo, el aro la atravesaría: ahí no va.
    const m = sea.samples[Math.round((s / sea.length) * (sea.samples.length - 1))];
    if (!sea.samples.some((o) => Math.abs(o.s - s) > 45 && Math.abs(o.y - m.y) < 10 && Math.hypot(o.x - m.x, o.z - m.z) < o.w / 2 + 11)) at.push(s);
  }
  const arch = (R: number, r: number): THREE.BufferGeometry => flat(new THREE.TorusGeometry(R, r, 6, 26, Math.PI * 1.24).rotateZ(-Math.PI * 0.12));
  const ringGeo = arch(8.6, 0.55);
  const glowGeo = arch(8.02, 0.12);
  const ringMat = litMaterial('aro', { color: 0xc9b48c }, { color: 'float a = atan(vWP.y, length(vWP.xz)); diffuseColor.rgb *= 0.72 + 0.5 * iNoise(vWP.xz * 1.7 + vWP.y * 2.0); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.42, 0.36), smoothstep(0.55, 0.65, iNoise(vWP.zy * 0.9 + vWP.x)) * 0.7);' });
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uTime: isla.time },
    vertexShader: 'varying float vS; void main() { vS = instanceColor.r * 400.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform float uTime; varying float vS; void main() { float w = pow(0.5 + 0.5 * sin(vS * 0.075 - uTime * 3.6), 6.0); gl_FragColor = vec4(vec3(0.10, 0.85, 0.85) + vec3(0.7, 1.9, 1.7) * w, 1.0);
      #include <colorspace_fragment>
    }`,
  });
  own.push(ringMat, beamMat);
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, at.length);
  const beams = new THREE.InstancedMesh(glowGeo, beamMat, at.length);
  const where = at.map((s, i) => {
    const m = sea.samples[Math.round((s / sea.length) * (sea.samples.length - 1))];
    Q.setFromAxisAngle(UP, Math.atan2(m.tx, m.tz));
    M.compose(P.set(m.x, m.y - 0.2, m.z), Q, K.set(1, 0.86, 1));
    rings.setMatrixAt(i, M);
    beams.setMatrixAt(i, M);
    beams.setColorAt(i, new THREE.Color(s / 400, 0, 0));
    return [m.x, m.y, m.z];
  });
  rings.castShadow = false;
  bakeOf(rings, ringGeo, where);
  beams.name = 'vida';
  group.add(beams);
  own.push(glowGeo, beams);

  // Burbujas que suben del fondo.
  const count = Math.round(240 * quality.particleScale);
  const bub = new THREE.BufferGeometry();
  bub.setAttribute('position', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [CENTER[0] + (rng() - 0.5) * 110, -18, CENTER[1] + (rng() - 0.5) * 110]).flat(), 3));
  bub.setAttribute('seed', new THREE.Float32BufferAttribute(Array.from({ length: count }, () => rng()), 1));
  const bubMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { uTime: isla.time, uSea: isla.sea, uScale: { value: 800 } },
    vertexShader: `attribute float seed; uniform float uTime, uScale; varying float vA; void main() { float t = fract(uTime * (0.06 + 0.07 * seed) + seed * 9.0); vec3 p = position; p.y += t * 19.0; p.x += sin(uTime * 1.5 + seed * 60.0) * 0.5; vec4 m = viewMatrix * vec4(p, 1.0); vA = smoothstep(1.0, 0.93, t) * smoothstep(2.0, 6.0, -m.z) * smoothstep(80.0, 30.0, -m.z); gl_Position = projectionMatrix * m; gl_PointSize = uScale * (0.16 + 0.3 * seed * seed) / -m.z; }`,
    fragmentShader: `uniform float uSea; varying float vA; void main() { float d = length(gl_PointCoord - 0.5) * 2.0; float a = smoothstep(1.0, 0.92, d) * (0.16 + 0.8 * smoothstep(0.70, 0.86, d)) + smoothstep(0.24, 0.12, length(gl_PointCoord - vec2(0.34, 0.32))); gl_FragColor = vec4(vec3(0.70, 1.0, 0.96), min(a, 1.0) * vA * 0.75 * uSea);
      #include <colorspace_fragment>
    }`,
  });
  const bubbles = Object.assign(new THREE.Points(bub, bubMat), { name: 'burbujas', frustumCulled: false });
  const size = new THREE.Vector2();
  bubbles.onBeforeRender = (r) => (bubMat.uniforms.uScale.value = r.getDrawingBufferSize(size).y);
  own.push(bub, bubMat);
  group.add(bubbles);

  // Antorchas: caña con cuenco y llama de dibujo, que siempre mira a la cámara.
  const pole = mergeGeometries([flat(new THREE.CylinderGeometry(0.11, 0.15, 3, 6).translate(0, 1.2, 0)), flat(new THREE.CylinderGeometry(0.42, 0.2, 0.5, 7).translate(0, 2.9, 0)), flat(new THREE.CylinderGeometry(0.2, 0.2, 0.16, 6).translate(0, 2.2, 0))]);
  const poleMat = litMaterial('antorcha', { color: 0x7a4c2a }, { color: 'diffuseColor.rgb *= 0.7 + 0.5 * iNoise(vec2(vWP.x + vWP.z, vWP.y) * vec2(7.0, 1.6));' });
  own.push(poleMat);
  const poles = new THREE.InstancedMesh(pole, poleMat, torches.length);
  const flameGeo = new THREE.PlaneGeometry(1.5, 2.3).translate(0, 0.95, 0);
  const flameMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide, uniforms: { uTime: isla.time },
    vertexShader: 'varying vec2 vUv; varying float vS; void main() { vUv = uv; vec3 c = (modelMatrix * instanceMatrix * vec4(0.0, 3.0, 0.0, 1.0)).xyz; vS = c.x * 0.7 + c.z; vec3 r = normalize(cross(vec3(0.0, 1.0, 0.0), cameraPosition - c)); gl_Position = projectionMatrix * viewMatrix * vec4(c + r * position.x + vec3(0.0, position.y, 0.0), 1.0); }',
    fragmentShader: `uniform float uTime; varying vec2 vUv; varying float vS;
      float h(vec2 p) { return fract(sin(dot(p, vec2(12.9, 78.2))) * 43758.5); }
      float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + 1.0), f.x), f.y); }
      void main() { vec2 p = vec2((vUv.x - 0.5) * 2.0, vUv.y); p.x += (n(vec2(p.x * 1.5 + vS, p.y * 3.0 - uTime * 4.0)) - 0.5) * 0.9 * p.y; float w = 0.72 * sqrt(max(0.0, 1.0 - p.y)) * smoothstep(0.0, 0.22, p.y + 0.05); float d = w - abs(p.x) - 0.35 * n(vec2(p.x * 3.0 + vS, p.y * 4.0 - uTime * 6.0)) * p.y; if (d < 0.0) discard;
        vec3 c = d < 0.09 ? vec3(0.9, 0.14, 0.02) : d < 0.27 ? vec3(1.9, 0.62, 0.05) : vec3(2.4, 1.7, 0.5); gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
  const flames = new THREE.InstancedMesh(flameGeo, flameMat, torches.length);
  torches.forEach((t, i) => {
    M.makeTranslation(t.x, t.y, t.z);
    poles.setMatrixAt(i, M);
    flames.setMatrixAt(i, M);
  });
  flames.userData.noInk = true;
  flames.frustumCulled = false;
  flames.name = 'llamas';
  poles.castShadow = true;
  bakeOf(poles, pole, torches.map((t) => [t.x, t.y + 2, t.z]));
  group.add(flames);
  own.push(flameGeo, flameMat, flames);

  return {
    group,
    update(): void {
      const t = isla.time.value;
      for (const [i, r, y, k, off, v] of [[0, 9, -9.5, 0.86, 0, 0.16], [1, 13.5, -5.2, 0.4, 0.75, 0.16]]) {
        const a = t * v + off;
        // Gira en el sentido en que mira: la tangente de la ronda.
        M.compose(P.set(CENTER[0] + Math.cos(a) * r, y + 1.4 * Math.sin(t * 0.23 + off), CENTER[1] + Math.sin(a) * r), Q.setFromAxisAngle(UP, Math.atan2(-Math.sin(a), Math.cos(a))), K.setScalar(k));
        for (const m of whales) m.setMatrixAt(i, M);
      }
      for (const m of whales) m.instanceMatrix.needsUpdate = true;
    },
    dispose: () => own.forEach((o) => o.dispose()),
  };
}
