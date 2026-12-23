import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import mundo from '../tracks/isla-muestra-mundo.json';
import type { Track, TrackSample } from '../sim/track';
import { createBahiaSky } from './bahia-sky';
import { createIslaPlants } from './isla-plants';
import { createIslaWater } from './isla-water';
import { isla, islaTexture, litMaterial, nearestS, packBake, probeAt, SUN } from './isla-light';
import { LOOKS } from './light-pass';
import { loadModel } from './models';
import type { Scenery, SceneryRig } from './scenery';
import { aimSun, setupSunShadow } from './sun-shadow';
import { kartLight } from './toon-light';

// Muestra de la isla (I-00): cañón, pozo de la cascada, cueva de cristales y túnel. La roca viene tallada y con la luz horneada
// (tools/isla/roca.py), las piedras del templo pintadas (tools/isla/modelos.py), y los cristales, el agua y las plantas van acá.

interface Crystal { p: number[]; n: number[]; size: number; col: number; seed: number }
const CRYSTALS = mundo.crystals as Crystal[];
export const CRYSTAL_COLORS = [0x2be6f0, 0x3f7dff, 0xff4fae, 0xffa53a];

const rng = (seed: number): (() => number) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

// Roca: trozos con posiciones de 16 bits, normales de 8 y la luz horneada.
async function loadRock(material: THREE.Material): Promise<THREE.Group> {
  const buf = await (await fetch(`${import.meta.env.BASE_URL}models/isla/roca.bin`)).arrayBuffer();
  const len = new DataView(buf).getUint32(0, true);
  const chunks = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 4, len))) as { lo: number[]; sc: number; v: number; i: number; at: number }[];
  const group = new THREE.Group();
  for (const c of chunks) {
    const at = 4 + len + c.at;
    const raw = buf.slice(at, at + c.v * 16);
    const half = new THREE.InterleavedBuffer(new Uint16Array(raw), 8);
    const bytes = new THREE.InterleavedBuffer(new Uint8Array(raw), 16);
    const signed = new THREE.InterleavedBuffer(new Int8Array(raw), 16);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.InterleavedBufferAttribute(half, 3, 0));
    g.setAttribute('normal', new THREE.InterleavedBufferAttribute(signed, 3, 8, true));
    g.setAttribute('bake', new THREE.InterleavedBufferAttribute(bytes, 4, 12, true));
    g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf.slice(at + c.v * 16, at + c.v * 16 + c.i * 2)), 1));
    const m = new THREE.Mesh(g, material);
    m.position.fromArray(c.lo);
    m.scale.setScalar(c.sc);
    m.castShadow = m.receiveShadow = true;
    m.name = 'roca';
    group.add(m);
  }
  return group;
}

// Racimo de cristales de alto 1: prismas de seis caras con punta, uno grande y varios caídos a los lados.
function clusterGeometry(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const parts: THREE.BufferGeometry[] = [];
  const count = 7;
  for (let i = 0; i < count; i++) {
    const h = i === 0 ? 1 : 0.3 + 0.38 * r();
    const w = h * (i === 0 ? 0.15 : 0.14 + 0.06 * r());
    const pos: number[] = [];
    const along: number[] = [];
    const ring = Array.from({ length: 6 }, (_, k) => {
      const a = (k / 6) * Math.PI * 2 + r() * 0.35;
      const q = w * (0.85 + 0.3 * r());
      return [Math.cos(a) * q, Math.sin(a) * q, h * (0.68 + 0.13 * r())];
    });
    const tip = [w * 0.3 * (r() - 0.5), h, w * 0.3 * (r() - 0.5)];
    for (let k = 0; k < 6; k++) {
      const [ax, az, ay] = ring[k];
      const [bx, bz, by] = ring[(k + 1) % 6];
      const [a0, b0, a1, b1] = [[ax * 0.72, -0.12, az * 0.72], [bx * 0.72, -0.12, bz * 0.72], [ax, ay, az], [bx, by, bz]];
      for (const v of [a0, a1, b0, b0, a1, b1, a1, tip, b1]) {
        pos.push(...v);
        along.push(Math.max(0, v[1]));
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('along', new THREE.Float32BufferAttribute(along, 1));
    if (i) {
      const a = (i / (count - 1)) * Math.PI * 2 + r();
      const lean = 0.35 + 0.65 * r();
      g.applyMatrix4(new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)), -lean).setPosition(Math.cos(a) * 0.1, 0, Math.sin(a) * 0.1));
    }
    g.computeVertexNormals();
    parts.push(g);
  }
  return mergeGeometries(parts);
}

function crystalMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: isla.time, uSun: { value: SUN }, fogColor: { value: new THREE.Color() }, fogNear: { value: 1 }, fogFar: { value: 100 } },
    fog: true,
    vertexShader: /* glsl */ `
      attribute float along;
      varying float vAlong; varying vec3 vC, vN, vV, vL; varying float vPhase, vFogDepth;
      void main() {
        vAlong = along; vC = instanceColor; vL = position;
        vPhase = instanceMatrix[3].x * 0.31 + instanceMatrix[3].z * 0.17;
        vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
        vN = normalize(mat3(instanceMatrix) * normal);
        vV = cameraPosition - w.xyz;
        vec4 m = viewMatrix * w; vFogDepth = -m.z;
        gl_Position = projectionMatrix * m;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uTime, fogNear, fogFar; uniform vec3 uSun, fogColor;
      varying float vAlong; varying vec3 vC, vN, vV, vL; varying float vPhase, vFogDepth;
      void main() {
        vec3 n = normalize(vN), e = normalize(vV);
        float f = 1.0 - abs(dot(n, e));
        // Cada cara, un tono: así se lee la talla. Adentro, la luz sube desde la base y late despacio.
        float face = 0.5 + 0.5 * dot(n, normalize(vec3(0.45, 0.6, -0.4)));
        float beat = 0.9 + 0.1 * sin(uTime * 1.1 + vPhase);
        vec3 deep = vC * vC * 0.42 + vC * 0.05;
        vec3 c = mix(deep, vC * 1.02, smoothstep(0.32, 0.36, face) * 0.55 + smoothstep(0.66, 0.70, face) * 0.45);
        c += vC * 1.5 * beat * pow(clamp(1.0 - vAlong * 1.15, 0.0, 1.0), 2.0);
        // Vetas internas que se corren con el ángulo de vista.
        float v = sin(vL.x * 34.0 + vL.y * 19.0 + dot(e, vec3(3.0, 5.0, 2.0)) * 4.0) * sin(vL.z * 29.0 - vL.y * 23.0 + e.x * 7.0);
        c += mix(vC, vec3(1.0), 0.5) * smoothstep(0.72, 0.80, v) * 0.5;
        c = mix(c, mix(vC, vec3(1.0), 0.62) * 1.5, smoothstep(0.62, 0.92, f) * 0.75);
        c += vec3(1.0) * smoothstep(0.90, 0.95, vAlong) * 0.35;
        c = mix(c, fogColor, smoothstep(fogNear, fogFar, vFogDepth) * 0.6);
        gl_FragColor = vec4(c, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const P = new THREE.Vector3();
const K = new THREE.Vector3();
const E = new THREE.Euler();

export async function createIslaScenery(track: Track, rig: SceneryRig, onPiece?: (k: number) => void): Promise<Scenery> {
  const { scene, ambient, hemi, sun, rim, renderer } = rig;
  const group = new THREE.Group();
  let done = 0;
  const step = <T>(p: Promise<T>): Promise<T> => p.then((v) => (onPiece?.(++done / 9), v));
  const [roca, musgo, hojas, guardian, totem, columna, portal, shore] = await Promise.all([
    step(islaTexture('roca.webp')), step(islaTexture('musgo.webp')), step(islaTexture('hojas.webp', false)),
    step(loadModel('isla/guardian.glb')), step(loadModel('isla/totem.glb')), step(loadModel('isla/columna.glb')), step(loadModel('isla/portal.glb')), step(islaTexture('orilla.png', false, false)),
  ]);

  // Roca: textura por las tres caras del mundo, musgo donde da el cielo, vetas de color por altura y piedra mojada junto al agua.
  const rockMat = litMaterial('roca', { shadowSide: THREE.DoubleSide }, {
    flip: false,
    pars: 'uniform sampler2D tRoca, tMusgo;\n',
    uniforms: { tRoca: { value: roca }, tMusgo: { value: musgo } },
    color: /* glsl */ `
      vec3 n = normalize(vWN), b = pow(abs(n), vec3(5.0));
      b /= b.x + b.y + b.z;
      vec3 q = vWP / 10.5;
      vec3 c = texture2D(tRoca, q.zy).rgb * b.x + texture2D(tRoca, q.xz * 1.1).rgb * b.y + texture2D(tRoca, q.xy + 0.37).rgb * b.z;
      float open = vBake.a * vBake.a;
      float big = iNoise(vWP.xz * 0.045 + vWP.y * 0.03), mid = iNoise(vec2(vWP.x + vWP.z, vWP.y * 1.4) * 0.16);
      // Vetas: ocre, coral y crema, onduladas.
      float h = vWP.y * 0.115 + 1.4 * big + 0.35 * mid;
      vec3 vein = mix(vec3(1.06, 0.86, 0.70), vec3(1.10, 1.03, 0.92), smoothstep(0.42, 0.58, abs(fract(h) - 0.5) * 2.0));
      vein = mix(vein, vec3(0.98, 0.66, 0.54), smoothstep(0.80, 0.86, fract(h * 0.5 + 0.2)) * 0.75);
      c *= mix(vec3(0.74, 0.80, 0.98), vein, smoothstep(0.0, 0.10, open));
      c *= 0.80 + 0.4 * iNoise(vWP.xz * 0.11 + vWP.y * 0.17);
      // Musgo en lo que mira arriba, que chorrea por los cantos.
      float top = n.y + 0.55 * (mid - 0.5) + 0.35 * (iNoise(vWP.xz * 0.9 + vWP.y) - 0.5);
      float green = smoothstep(0.50, 0.56, top) * smoothstep(0.012, 0.05, open);
      vec3 m = texture2D(tMusgo, vWP.xz / 5.5).rgb * b.y + texture2D(tMusgo, q.zy * 1.9).rgb * b.x + texture2D(tMusgo, q.xy * 1.9).rgb * b.z;
      c *= 1.0 - 0.45 * smoothstep(0.38, 0.50, top) * smoothstep(0.012, 0.05, open);
      c = mix(c, m * (0.9 + 0.5 * big), green);
      // Línea de agua.
      float wet = smoothstep(${(mundo.water + 1.1).toFixed(2)}, ${(mundo.water + 0.5).toFixed(2)}, vWP.y + 0.5 * iNoise(vWP.xz * 0.6));
      c = mix(c, c * vec3(0.42, 0.62, 0.64), wet);
      diffuseColor.rgb = c;`,
  });
  const rock = await step(loadRock(rockMat));
  group.add(rock);

  // Piedras del templo --------------------------------------------------------------------------------------------
  const own: (THREE.Material | THREE.BufferGeometry)[] = [rockMat];
  const at = (s: number): TrackSample => track.samples[Math.round(((((s / track.length) % 1) + 1) % 1) * track.samples.length) % track.samples.length];
  interface Spot { x: number; y: number; z: number; yaw: number; k: number; tilt?: [number, number]; s: number; light?: number[] }
  const eyes: THREE.MeshBasicMaterial[] = [];
  const place = (model: THREE.Group, key: string, spots: Spot[], eye = 0x7ffcff): void => {
    model.updateMatrixWorld(true);
    model.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const geo = src.geometry.clone();
      const bake = new Float32Array(spots.length * 4);
      const map = (src.material as THREE.MeshStandardMaterial).map;
      if (map) map.anisotropy = 8;
      const shine = o.name === 'brillo';
      const mat = shine ? new THREE.MeshBasicMaterial({ color: eye }) : litMaterial(`talla-${key}`, { map }, { flip: false });
      if (shine) eyes.push(mat as THREE.MeshBasicMaterial);
      const mesh = new THREE.InstancedMesh(geo, mat, spots.length);
      spots.forEach((p, i) => {
        E.set(p.tilt?.[0] ?? 0, p.yaw, p.tilt?.[1] ?? 0, 'YXZ');
        mesh.setMatrixAt(i, M.compose(P.set(p.x, p.y, p.z), Q.setFromEuler(E), K.setScalar(p.k)));
        bake.set(packBake(p.light ?? probeAt(track, p.s)), i * 4);
      });
      geo.setAttribute('bake', new THREE.InstancedBufferAttribute(bake, 4));
      mesh.castShadow = mesh.receiveShadow = !shine;
      mesh.name = `talla-${key}`;
      mesh.computeBoundingSphere();
      group.add(mesh);
      own.push(geo, mat);
    });
  };
  const beside = (s: number, lat: number, y: number, k: number, face = 0, tilt?: [number, number]): Spot => {
    const m = at(s);
    return { x: m.x + m.tz * lat, y: y, z: m.z - m.tx * lat, yaw: Math.atan2(-m.tx, -m.tz) + face, k, tilt, s };
  };
  const side = (s: number, sign: number, out: number, sink: number, k: number, face = 0, tilt?: [number, number]): Spot => beside(s, sign * (at(s).w / 2 + out), at(s).y - sink, k, face, tilt);
  const g = at(mundo.guard);
  place(guardian, 'guardian', [{ x: g.x, y: g.y - 0.15, z: g.z, yaw: Math.atan2(-g.tx, -g.tz), k: 1, s: mundo.guard, light: [0.16, 0.86, 0.72, 0.56] }]);
  place(portal, 'portal', [beside(3, 0, at(3).y - 0.3, 1.1)]);
  place(totem, 'totem', [
    side(-34, 1, 5, 1, 1.15, 0.5), side(-34, -1, 5, 1, 1.15, -0.5), side(26, 1, 4.6, 1, 1.35, 0.45), side(26, -1, 4.6, 1, 1.35, -0.45),
    side(mundo.guard - 52, 1, 5.5, 3.5, 1.5, 0.4), side(mundo.guard - 52, -1, 5.5, 3.5, 1.5, -0.4),
  ]);
  const r = rng(12);
  const cols: Spot[] = [];
  for (let s = mundo.lip + 48; s < mundo.guard - 62; s += 21) for (const sg of [1, -1]) {
    if (r() < 0.24) continue;
    cols.push({ ...side(s + 6 * (r() - 0.5), sg, 5.2 + 3.5 * r(), 0, 1 + 0.35 * r(), r() * 6.28, [(r() - 0.5) * 0.22, (r() - 0.5) * 0.22]), y: mundo.water - 2.2 - 2.4 * r() });
  }
  cols.push(side(-16, 1, 7, 1, 0.8, 1), side(-20, -1, 9, 1, 0.9, 2, [0.05, 0.08]), side(12, 1, 8, 1, 0.7, 3));
  place(columna, 'columna', cols);

  // Cristales -----------------------------------------------------------------------------------------------------
  const crystalMat = crystalMaterial();
  own.push(crystalMat);
  const crystals = new THREE.Group();
  for (let k = 0; k < 3; k++) {
    const mine = CRYSTALS.filter((c) => c.seed % 3 === k);
    const geo = clusterGeometry(k * 17 + 5);
    const mesh = new THREE.InstancedMesh(geo, crystalMat, mine.length);
    mine.forEach((c, i) => {
      Q.setFromUnitVectors(THREE.Object3D.DEFAULT_UP, P.fromArray(c.n).normalize());
      Q.multiply(new THREE.Quaternion().setFromAxisAngle(THREE.Object3D.DEFAULT_UP, c.seed));
      const fat = c.size > 20 ? 1.15 : 1.25;
      mesh.setMatrixAt(i, M.compose(P.fromArray(c.p), Q, K.set(c.size * fat, c.size, c.size * fat)));
      mesh.setColorAt(i, new THREE.Color(CRYSTAL_COLORS[c.col]));
    });
    mesh.name = 'cristales';
    mesh.computeBoundingSphere();
    crystals.add(mesh);
    own.push(geo);
  }
  group.add(crystals);

  const water = createIslaWater(track, shore, CRYSTALS.map((c) => ({ p: new THREE.Vector3().fromArray(c.p).addScaledVector(P.fromArray(c.n), c.size * 0.5), c: new THREE.Color(CRYSTAL_COLORS[c.col]), size: c.size })));
  const plants = createIslaPlants(track, hojas);
  group.add(water.group, plants.group);

  // Cielo y luces -------------------------------------------------------------------------------------------------
  const outFog = new THREE.Color(0.62, 0.72, 0.68);
  const inFog = new THREE.Color(0.012, 0.05, 0.095);
  const sky = createBahiaSky(SUN, outFog);
  group.add(sky.mesh);
  const fog = new THREE.Fog(outFog.clone(), 60, 620);
  scene.fog = fog;
  scene.background = new THREE.Color(0x8fd0e6);
  ambient.color.set(0xffffff);
  sun.color.set(0xffd596);
  sun.intensity = 4.6;
  rim.intensity = 0;
  setupSunShadow(sun, renderer);
  scene.add(sun.target);
  const look = LOOKS.isla;
  const openHaze = new THREE.Color(1.0, 0.78, 0.42).multiplyScalar(0.2);
  const caveHaze = new THREE.Color(0.1, 0.55, 0.62).multiplyScalar(0.1);
  const probe: number[] = [];
  const shade = { sky: 1, r: 0, g: 0, b: 0 };
  const glow = new THREE.Color();
  let first = true;

  return {
    group,
    update(dt, fx, fy, fz): void {
      isla.time.value += dt;
      const t = isla.time.value;
      // Lo que rodea al kart: cuánto cielo y qué cristales. Cambia con una fracción de demora, como la vista al entrar a oscuras.
      probeAt(track, nearestS(track, fx, fy, fz), probe);
      const k = first ? 1 : 1 - Math.exp(-dt * 2.6);
      first = false;
      shade.sky += (Math.min(1, probe[0] * 2.2) - shade.sky) * k;
      shade.r += (probe[1] - shade.r) * k;
      shade.g += (probe[2] - shade.g) * k;
      shade.b += (probe[3] - shade.b) * k;
      const open = shade.sky;
      fog.color.copy(inFog).lerp(outFog, open);
      fog.near = 20 + 50 * open;
      fog.far = 260 + 440 * open;
      glow.setRGB(shade.r, shade.g, shade.b);
      ambient.color.copy(isla.dark.value).multiplyScalar(2).add(glow);
      ambient.intensity = 1.9;
      hemi.color.copy(isla.sky.value);
      hemi.groundColor.copy(isla.bounce.value);
      hemi.intensity = 2.5 * open;
      kartLight.rim.value.copy(glow).multiplyScalar(1.6).addScalar(0.12 + 0.5 * open);
      look.haze.copy(caveHaze).lerp(openHaze, open);
      look.exposure = 1.22 - 0.16 * open;
      look.contrast = 0.2 + 0.1 * open;
      sky.update(t, fx, fz);
      water.update(dt, fx, fy, fz);
      plants.update(dt, fx, fz);
      for (const e of eyes) e.color.setRGB(0.5, 2.0, 2.1).multiplyScalar(1.0 + 0.18 * Math.sin(t * 1.7));
      aimSun(sun, SUN, fx, fy, fz);
    },
    dispose(): void {
      scene.fog = null;
      scene.remove(sun.target);
      sun.castShadow = false;
      renderer.shadowMap.enabled = false;
      ambient.color.set(0xffffff);
      ambient.intensity = 0.6;
      hemi.intensity = rim.intensity = 0;
      sun.color.set(0xffffff);
      sun.intensity = 1.2;
      sun.position.set(5, 10, 7);
      water.dispose();
      plants.dispose();
      rock.children.forEach((o) => (o as THREE.Mesh).geometry.dispose());
      sky.mesh.geometry.dispose();
      (sky.mesh.material as THREE.Material).dispose();
      own.forEach((o) => o.dispose());
      [roca, musgo, hojas, shore].forEach((x) => x.dispose());
    },
  };
}
