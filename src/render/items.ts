import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { createBoxes, OIL_RADIUS } from '../sim/items';
import type { ItemObject } from '../sim/items';
import { loadModel } from './models';
import { loadBaked, paintGeometry } from './baked-model';
import type { BakedModel } from './baked-model';
import { applyKartLook } from './kart-look';
import type { Track } from '../sim/track';

const FLOAT_HEIGHT = 1.0; // m sobre el asfalto
const SPIN_RATE = 1.6; // rad/s
const BOX_TILT = 0.22; // rad: de atrás se ven la cara de arriba y dos costados
const BOX_NEAR = 3; // m delante de la cámara: ahí la Caja ya desapareció, así no tapa la Pista
const BOX_FAR = 7; // m: a partir de acá se ve entera
const POP_TIME = 0.16; // s que tarda en hincharse y apagarse al tomarla
const SHARDS = 10; // astillas por estallido
const BURSTS = 6; // estallidos a la vez
const SHARD_LIFE = 0.45; // s

// Versión procedural de la Caja: marco de hierro, esquineras de bronce, núcleo de brasa y dos aros en cada costado.
function simpleBox(): BakedModel {
  const solid: THREE.BufferGeometry[] = [];
  const add = (g: THREE.BufferGeometry, hex: number): void => {
    solid.push(paintGeometry(g, new THREE.Color(hex)));
    g.dispose();
  };
  const e = 0.46;
  for (const a of [-e, e]) {
    for (const b of [-e, e]) {
      add(new THREE.BoxGeometry(1.0, 0.15, 0.15).translate(0, a, b), 0x7c7169);
      add(new THREE.BoxGeometry(0.15, 1.0, 0.15).translate(a, 0, b), 0x7c7169);
      add(new THREE.BoxGeometry(0.15, 0.15, 1.0).translate(a, b, 0), 0x7c7169);
      for (const c of [-e, e]) add(new THREE.BoxGeometry(0.24, 0.24, 0.24).translate(a, b, c), 0xbd9c5e);
    }
  }
  for (let k = 0; k < 4; k++) {
    for (const x of [-0.15, 0.15]) add(new THREE.TorusGeometry(0.14, 0.045, 4, 10).translate(x, 0, 0.44).rotateY((k * Math.PI) / 2), 0xf8ecce);
  }
  const core = new THREE.BoxGeometry(0.86, 0.86, 0.86);
  const glow = paintGeometry(core, new THREE.Color(1, 0.5, 0.08));
  core.dispose();
  const out = { solid: mergeGeometries(solid), glow };
  solid.forEach((g) => g.dispose());
  return out;
}

// Vidrio con brasa adentro: claro en el centro de cada cara y más oscuro hacia el marco, en tres tonos, con un pulso lento.
function glowMaterial(time: { value: number }): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ vertexColors: true });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = 'varying vec3 vBox;\n' + shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvBox = position;');
    shader.fragmentShader =
      'uniform float uTime;\nvarying vec3 vBox;\n' +
      shader.fragmentShader.replace(
        '#include <color_fragment>',
        `{
  vec3 q = abs(vBox) / 0.43;
  float top = max(q.x, max(q.y, q.z));
  vec2 f = q.x >= top ? vBox.yz : q.y >= top ? vBox.xz : vBox.xy; // posición en la cara
  float ang = atan(f.y, f.x + 1e-5);
  float r = length(f) / 0.43 + 0.07 * sin(ang * 5.0 + uTime * 1.7) + 0.05 * sin(ang * 3.0 - uTime * 2.3) - 0.06 * sin(uTime * 3.0);
  float aa = fwidth(r) + 0.01;
  vec3 c = mix(vec3(1.0, 0.5, 0.06), vec3(0.95, 0.27, 0.015), smoothstep(0.42 - aa, 0.42 + aa, r));
  diffuseColor.rgb = mix(c, vec3(0.62, 0.13, 0.012), smoothstep(0.98 - aa, 0.98 + aa, r));
}`,
      );
  };
  m.customProgramCacheKey = () => 'item-box-glow';
  return m;
}

interface Shard {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  spin: number;
  life: number;
}

// Cajas de Ítems: giran y flotan; las tomadas se hinchan, se apagan y sueltan astillas. Todas las de la Pista son dos
// InstancedMesh (marco y brasa), más uno de astillas.
export function createItemsRender(scene: THREE.Scene, initialTrack: Track) {
  let track = initialTrack;
  const uTime = { value: 0 };
  const solidMat = new THREE.MeshToonMaterial({ vertexColors: true });
  const glowMat = glowMaterial(uTime);
  let model = simpleBox();
  let settled = false;
  let boxes: { x: number; y: number; z: number }[] = [];
  let pop: number[] = []; // s desde que la tomaron (Infinity: sin estallido)
  let was: boolean[] = [];
  let meshes: THREE.InstancedMesh[] = [];
  const buildBoxes = (): void => {
    for (const m of meshes) {
      scene.remove(m);
      m.dispose();
    }
    boxes = createBoxes(track);
    pop = boxes.map(() => Infinity);
    was = boxes.map(() => false);
    meshes = [];
    if (!boxes.length) return;
    for (const [geo, mat] of [[model.solid, solidMat], [model.glow, glowMat]] as const) {
      if (!geo) continue;
      const im = new THREE.InstancedMesh(geo, mat, boxes.length);
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.frustumCulled = false;
      im.name = 'item-boxes';
      scene.add(im);
      meshes.push(im);
    }
  };
  buildBoxes();
  loadBaked('item_box.glb')
    .then((m) => {
      if (!m) return;
      model = m;
      buildBoxes();
    })
    .finally(() => (settled = true));

  const shardGeo = new THREE.TetrahedronGeometry(0.13);
  const shardMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const shardMesh = new THREE.InstancedMesh(shardGeo, shardMat, SHARDS * BURSTS);
  shardMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  shardMesh.frustumCulled = false;
  const ember = new THREE.Color(1, 0.42, 0.05);
  const metal = new THREE.Color(0.5, 0.33, 0.11);
  const shards: Shard[] = Array.from({ length: SHARDS * BURSTS }, (_, i) => {
    shardMesh.setColorAt(i, i % 3 === 0 ? metal : ember);
    return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, spin: 0, life: 0 };
  });
  scene.add(shardMesh);
  let nextShard = 0;
  let flying = true; // hay astillas que mover (la primera vez, para dejarlas en cero)
  const burst = (x: number, y: number, z: number): void => {
    for (let k = 0; k < SHARDS; k++) {
      const s = shards[nextShard++ % shards.length];
      const a = ((k + Math.random()) / SHARDS) * Math.PI * 2;
      const v = 2.5 + Math.random() * 3;
      Object.assign(s, { x, y, z, vx: Math.cos(a) * v, vy: 1.5 + Math.random() * 3.5, vz: Math.sin(a) * v, spin: 6 + Math.random() * 10, life: SHARD_LIFE });
    }
    flying = true;
  };

  let time = 0;
  const objs = createObjectsRender(scene);
  const m4 = new THREE.Matrix4();
  const pos = new THREE.Vector3();
  const quat = new THREE.Quaternion();
  const euler = new THREE.Euler();
  const size = new THREE.Vector3();
  const view = new THREE.Vector3();
  return {
    setTrack(t: Track): void {
      track = t;
      buildBoxes();
    },
    sample: (): THREE.Group => objs.sample(),
    loaded: (): boolean => settled && objs.loaded(), // la Caja y la lata cargaron (o fallaron)
    updateObjects(objects: ItemObject[], dt: number, karts: { x: number; z: number }[] = []): void {
      objs.update(objects, dt, time, karts);
    },
    update(active: boolean[], dt: number, camera: THREE.Camera): void {
      time += dt;
      uTime.value = time;
      camera.getWorldDirection(view);
      boxes.forEach((b, i) => {
        const on = active[i] === true;
        const y = b.y + FLOAT_HEIGHT + 0.15 * Math.sin(time * 2.2 + i);
        const depth = (b.x - camera.position.x) * view.x + (y - camera.position.y) * view.y + (b.z - camera.position.z) * view.z;
        const near = THREE.MathUtils.smoothstep(depth, BOX_NEAR, BOX_FAR); // detrás de la cámara también es 0
        if (was[i] && !on) {
          pop[i] = 0;
          if (depth > 0) burst(b.x, y, b.z);
        }
        was[i] = on;
        pop[i] = on ? Infinity : pop[i] + dt;
        const k = on ? 1 : pop[i] < POP_TIME ? (1 + 0.6 * (pop[i] / POP_TIME)) * (1 - (pop[i] / POP_TIME) ** 2) : 0;
        pos.set(b.x, y, b.z);
        quat.setFromEuler(euler.set(BOX_TILT, time * SPIN_RATE + i, 0));
        m4.compose(pos, quat, size.setScalar(k * near));
        for (const m of meshes) m.setMatrixAt(i, m4);
      });
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
      if (!flying) return;
      flying = false;
      shards.forEach((s, i) => {
        s.life = Math.max(0, s.life - dt);
        if (s.life > 0) flying = true;
        s.vy -= 14 * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        pos.set(s.x, s.y, s.z);
        quat.setFromEuler(euler.set(s.spin * s.life, s.spin * s.life * 1.3, i));
        shardMesh.setMatrixAt(i, m4.compose(pos, quat, size.setScalar(s.life / SHARD_LIFE)));
      });
      shardMesh.instanceMatrix.needsUpdate = true;
    },
  };
}

const NUT_FLOAT = 0.4; // m sobre el asfalto
const NUT_SPIN = 9; // rad/s sobre el eje vertical
const SPARK_COUNT = 48;
const PUDDLE_Y = 0.075; // apenas sobre el asfalto (0.06)

// Tuerca hexagonal con agujero, tendida (plana) y con eje vertical.
function nutGeometry(): THREE.BufferGeometry {
  const hex = new THREE.Shape();
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    const p = [Math.cos(a) * 0.5, Math.sin(a) * 0.5] as const;
    if (i === 0) hex.moveTo(p[0], p[1]);
    else hex.lineTo(p[0], p[1]);
  }
  hex.closePath();
  const hole = new THREE.Path();
  hole.absarc(0, 0, 0.2, 0, Math.PI * 2, true);
  hex.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(hex, { depth: 0.26, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.04, bevelSegments: 2, curveSegments: 12 });
  g.rotateX(-Math.PI / 2); // la cara hacia arriba: vuela plana
  g.translate(0, -0.13, 0);
  return g;
}

// Charco: mancha de borde quebrado con gotas salpicadas; el shader la pinta negra, con borde de tinta y un brillo sobrio.
function puddleGeometry(): THREE.BufferGeometry {
  const pos: number[] = [];
  const ring: number[] = [];
  const idx: number[] = [];
  // Abanico con centro (cx, cz): cara hacia +Y.
  const blot = (cx: number, cz: number, seg: number, radius: (i: number, a: number) => number): void => {
    const c = pos.length / 3;
    pos.push(cx, 0, cz);
    ring.push(0);
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const r = radius(i, a);
      pos.push(cx + Math.cos(a) * r, 0, cz + Math.sin(a) * r);
      ring.push(1);
      idx.push(c, c + 1 + ((i + 1) % seg), c + 1 + i);
    }
  };
  const jag = (i: number): number => Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1); // quiebre fijo por vértice
  blot(0, 0, 48, (i, a) => 0.86 + 0.19 * Math.sin(a * 3 + 0.7) + 0.13 * Math.sin(a * 5 + 2.1) + 0.14 * (jag(i) - 0.5) + (i % 16 === 5 ? 0.22 : 0));
  for (const [a, d, r] of [[0.5, 1.28, 0.13], [1.9, 1.2, 0.09], [2.7, 1.36, 0.07], [3.9, 1.18, 0.15], [5.3, 1.3, 0.1]]) {
    blot(Math.cos(a) * d, Math.sin(a) * d, 9, (i) => r * (0.75 + 0.5 * jag(i + a * 9)));
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('ring', new THREE.Float32BufferAttribute(ring, 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function puddleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uFade: { value: 1 } },
    transparent: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
    vertexShader: `
      attribute float ring;
      uniform float uTime;
      varying vec3 vWorld;
      varying vec2 vLocal;
      varying float vRing;
      void main() {
        vec3 p = position;
        float a = atan(p.z, p.x);
        p.xz *= 1.0 + ring * 0.04 * sin(uTime * 1.6 + a * 3.0) + ring * 0.02 * sin(uTime * 2.7 + a * 7.0); // chorrea
        vLocal = p.xz;
        vRing = ring;
        vec4 w = modelMatrix * vec4(p, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }`,
    fragmentShader: `
      uniform float uTime;
      uniform float uFade;
      varying vec3 vWorld;
      varying vec2 vLocal;
      varying float vRing;
      void main() {
        vec3 v = normalize(cameraPosition - vWorld);
        float graze = 1.0 - clamp(v.y, 0.0, 1.0);
        float r = length(vLocal);
        float wob = 0.06 * sin(vLocal.x * 5.0 + uTime * 0.9) + 0.05 * sin(vLocal.y * 7.0 - uTime * 0.7);
        vec3 col = vec3(0.045, 0.03, 0.024);
        // Reflejo del cielo, en un escalón, solo de costado.
        col = mix(col, vec3(0.13, 0.085, 0.05), 0.6 * smoothstep(0.80, 0.82, graze + wob * 0.5));
        // Dos brillos de cómic en media luna y un resto de tornasol, apenas.
        float arc = smoothstep(0.035, 0.015, abs(length(vLocal - vec2(0.12, -0.1)) - 0.55 - wob)) * smoothstep(0.1, 0.5, dot(normalize(vLocal + 0.001), vec2(-0.7, 0.7)));
        float dotGlint = smoothstep(0.1, 0.07, length((vLocal - vec2(0.3, -0.32)) * vec2(1.0, 1.7)));
        vec3 tint = 0.5 + 0.5 * cos(6.28318 * (r * 1.3 + wob * 2.0 + graze + vec3(0.0, 0.33, 0.67)));
        col += tint * 0.07 * smoothstep(0.25, 0.45, r) * smoothstep(0.85, 0.6, r);
        col = mix(col, vec3(0.62, 0.5, 0.36), max(arc, dotGlint));
        col = mix(col, vec3(0.008, 0.005, 0.004), smoothstep(0.86, 0.9, vRing)); // tinta en el borde
        gl_FragColor = vec4(col, uFade * 0.94);
      }`,
  });
}

const CAN_HEIGHT = 0.45; // m
const CAN_OFFSET = 0.3; // m del centro del charco
const STEP_NEAR = 3.5; // m: una mancha que desaparece con un kart tan cerca fue pisada

// Lata de aceite (oil_can.glb): se carga y normaliza una vez, con look toon. Las latas del juego son clones
// que comparten geometría y materiales: nada que liberar. Hasta que cargue, no se dibuja lata.
function loadCanTemplate(): Promise<THREE.Group> {
  return loadModel('oil_can.glb').then((model) => {
    applyKartLook(model);
    const box = new THREE.Box3().setFromObject(model);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    const k = CAN_HEIGHT / size.y;
    model.position.set(-center.x * k, -center.y * k, -center.z * k);
    model.scale.setScalar(k);
    const lying = new THREE.Group(); // acostada: el pico (+Y) apunta a +X
    lying.add(model);
    lying.rotation.z = -Math.PI / 2;
    const root = new THREE.Group();
    root.add(lying);
    lying.position.y = (Math.max(size.x, size.z) * k) / 2; // apoyada en el asfalto
    return root;
  });
}

interface NutVis {
  group: THREE.Group;
  mesh: THREE.Mesh;
  lastHeading: number;
  spin: number;
}
interface OilVis {
  group: THREE.Group;
  puddle: THREE.Mesh;
  can: THREE.Group | null;
  x: number;
  z: number;
  life: number;
}
interface FlyingCan {
  can: THREE.Group;
  vx: number;
  vy: number;
  vz: number;
  age: number;
}
interface Spark {
  mesh: THREE.Mesh;
  vx: number;
  vy: number;
  vz: number;
  life: number;
}

// Tuercas y manchas de Aceite, identificadas por el id del objeto (sim local o snap).
function createObjectsRender(scene: THREE.Scene) {
  const nutGeo = nutGeometry();
  // Verde con aristas de acero: cuerpo verde y bisel metálico claro (grupos de la extrusión: 0 = caras, 1 = lados).
  const nutFace = new THREE.MeshStandardMaterial({ color: 0x4fe05a, metalness: 0.2, roughness: 0.5, emissive: 0x1f8a2a, emissiveIntensity: 1.0 });
  const nutSide = new THREE.MeshStandardMaterial({ color: 0xc9d1d9, metalness: 0.95, roughness: 0.25 });
  const trailMat = new THREE.MeshBasicMaterial({ color: 0x7dff8a, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const trailGeo = new THREE.PlaneGeometry(0.5, 3.2);
  trailGeo.rotateX(-Math.PI / 2);
  trailGeo.translate(0, 0, -(1.6 + 0.4)); // detrás de la Tuerca (adelante = +Z local)
  const nuts = new Map<number, NutVis>();

  const puddleGeo = puddleGeometry();
  const puddleMat = puddleMaterial(); // plantilla: cada mancha clona la suya y la libera al borrarse
  const oils = new Map<number, OilVis>();
  const flying: FlyingCan[] = [];
  let canTemplate: THREE.Group | null = null;
  let canSettled = false;
  loadCanTemplate()
    .then((c) => void (canTemplate = c))
    .catch((e) => console.error('No cargó la lata de aceite', e))
    .finally(() => (canSettled = true));

  const sparkMat = new THREE.MeshBasicMaterial({ color: 0xfff2a0, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  const sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.09);
  const sparks: Spark[] = Array.from({ length: SPARK_COUNT }, () => {
    const mesh = new THREE.Mesh(sparkGeo, sparkMat);
    mesh.visible = false;
    scene.add(mesh);
    return { mesh, vx: 0, vy: 0, vz: 0, life: 0 };
  });
  let sparkNext = 0;
  const burst = (x: number, z: number): void => {
    for (let i = 0; i < 8; i++) {
      const sp = sparks[sparkNext++ % SPARK_COUNT];
      const a = Math.random() * Math.PI * 2;
      const v = 3 + Math.random() * 4;
      sp.mesh.position.set(x, NUT_FLOAT, z);
      sp.vx = Math.cos(a) * v;
      sp.vz = Math.sin(a) * v;
      sp.vy = 1 + Math.random() * 3;
      sp.life = 0.35;
      sp.mesh.visible = true;
    }
  };

  function makeNut(): NutVis {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(nutGeo, [nutFace, nutSide]);
    mesh.scale.setScalar(1.15);
    const trail = new THREE.Mesh(trailGeo, trailMat);
    trail.position.y = -0.02;
    group.add(mesh, trail);
    scene.add(group);
    return { group, mesh, lastHeading: 0, spin: 0 };
  }

  // Lata en el charco con el pico hacia afuera (ángulo `phi` desde el centro).
  function placeCan(v: OilVis, phi: number): void {
    if (!canTemplate || v.can) return;
    const can = canTemplate.clone(); // comparte geometría y materiales
    can.position.set(Math.cos(phi) * CAN_OFFSET, 0, Math.sin(phi) * CAN_OFFSET);
    can.rotation.y = -phi;
    v.group.add(can);
    v.can = can;
  }

  function makeOil(o: ItemObject): OilVis {
    const group = new THREE.Group();
    group.position.set(o.x, o.y ?? 0, o.z);
    const puddle = new THREE.Mesh(puddleGeo, puddleMat.clone());
    puddle.scale.setScalar(OIL_RADIUS * 1.15);
    puddle.position.y = PUDDLE_Y;
    puddle.rotation.y = (o.id * 2.399) % (Math.PI * 2);
    group.add(puddle);
    scene.add(group);
    return { group, puddle, can: null, x: o.x, z: o.z, life: o.life };
  }

  return {
    loaded: (): boolean => canSettled,
    // Muestra de cada objeto (Tuerca con estela, mancha y lata) para precompilar sus shaders al cargar la Pista.
    sample(): THREE.Group {
      const g = new THREE.Group();
      const nut = new THREE.Mesh(nutGeo, [nutFace, nutSide]);
      const trail = new THREE.Mesh(trailGeo, trailMat);
      const puddle = new THREE.Mesh(puddleGeo, puddleMat);
      g.add(nut, trail, puddle);
      if (canTemplate) g.add(canTemplate.clone());
      return g;
    },
    update(objects: ItemObject[], dt: number, time: number, karts: { x: number; z: number }[]): void {
      // Tuercas
      const seenNuts = new Set<number>();
      for (const o of objects) {
        if (o.kind !== 'bolt') continue;
        seenNuts.add(o.id);
        let n = nuts.get(o.id);
        if (!n) {
          n = makeNut();
          n.lastHeading = o.heading;
          nuts.set(o.id, n);
        }
        let dh = o.heading - n.lastHeading;
        dh = Math.atan2(Math.sin(dh), Math.cos(dh));
        if (Math.abs(dh) > 0.2) burst(o.x, o.z); // rebote
        n.lastHeading = o.heading;
        n.group.position.set(o.x, (o.y ?? NUT_FLOAT) + 0.04 * Math.sin(time * 9 + o.id), o.z);
        n.group.rotation.y = o.heading; // la estela queda detrás
        n.spin += NUT_SPIN * dt;
        n.mesh.rotation.y = n.spin;
      }
      for (const [id, n] of nuts) {
        if (seenNuts.has(id)) continue;
        nuts.delete(id);
        scene.remove(n.group); // geometría y materiales compartidos: nada que liberar
      }

      // Manchas
      const seen = new Set<number>();
      for (const o of objects) {
        if (o.kind !== 'oil') continue;
        seen.add(o.id);
        let v = oils.get(o.id);
        if (!v) {
          v = makeOil(o);
          oils.set(o.id, v);
        }
        placeCan(v, o.heading + 0.6); // si el glb cargó tarde, la lata aparece después
        v.life = o.life;
        const u = (v.puddle.material as THREE.ShaderMaterial).uniforms;
        u.uTime.value = time;
        u.uFade.value = Math.min(1, o.life); // se apaga el último segundo
      }
      for (const [id, v] of oils) {
        if (seen.has(id)) continue;
        oils.delete(id);
        scene.remove(v.group);
        (v.puddle.material as THREE.Material).dispose(); // propio: siempre se libera
        const stepped = v.life > 1.2 && karts.some((k) => Math.hypot(k.x - v.x, k.z - v.z) < STEP_NEAR);
        if (v.can && stepped) {
          // Pisada: la lata sale volando en arco (solo visual). Si se borró por tope o tiempo, solo desaparece.
          const can = v.can;
          can.position.add(v.group.position);
          scene.add(can);
          const a = Math.random() * Math.PI * 2;
          flying.push({ can, vx: Math.cos(a) * 4, vy: 8, vz: Math.sin(a) * 4, age: 0 });
        }
      }
      for (let i = flying.length - 1; i >= 0; i--) {
        const f = flying[i];
        f.age += dt;
        f.vy -= 22 * dt;
        f.can.position.x += f.vx * dt;
        f.can.position.y += f.vy * dt;
        f.can.position.z += f.vz * dt;
        f.can.rotation.x += 9 * dt;
        f.can.rotation.z += 6 * dt;
        if (f.age > 1 || f.can.position.y < -1) {
          scene.remove(f.can);
          flying.splice(i, 1);
        }
      }
      for (const sp of sparks) {
        if (!sp.mesh.visible) continue;
        sp.life -= dt;
        sp.vy -= 12 * dt;
        sp.mesh.position.x += sp.vx * dt;
        sp.mesh.position.y = Math.max(0.05, sp.mesh.position.y + sp.vy * dt);
        sp.mesh.position.z += sp.vz * dt;
        if (sp.life <= 0) sp.mesh.visible = false;
      }
    },
  };
}
