import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { createBoxes, OIL_RADIUS } from '../sim/items';
import type { ItemObject } from '../sim/items';
import { loadModel } from './models';
import { applyKartLook } from './kart-look';
import type { Track } from '../sim/track';

const BOX_SIZE = 1.1; // m de lado
const FLOAT_HEIGHT = 1.0; // m sobre el asfalto
const SPIN_RATE = 1.6; // rad/s

// Cajas de Ítems: cubos biselados ámbar emisivos, girando y flotando; apagadas, invisibles.
export function createItemsRender(scene: THREE.Scene, initialTrack: Track) {
  let track = initialTrack;
  const geo = new RoundedBoxGeometry(BOX_SIZE, BOX_SIZE, BOX_SIZE, 3, 0.15);
  const mat = new THREE.MeshStandardMaterial({ color: 0xffb020, emissive: 0xff8a00, emissiveIntensity: 0.9, roughness: 0.4 });
  const boxGroup = new THREE.Group();
  scene.add(boxGroup);
  let boxY: number[] = [];
  let meshes: THREE.Mesh[] = [];
  const buildBoxes = (): void => {
    boxGroup.clear();
    const boxes = createBoxes(track);
    boxY = boxes.map((b) => b.y);
    meshes = boxes.map((b) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(b.x, b.y + FLOAT_HEIGHT, b.z);
      boxGroup.add(m);
      return m;
    });
  };
  buildBoxes();
  let time = 0;
  const objs = createObjectsRender(scene);
  return {
    setTrack(t: Track): void {
      track = t;
      buildBoxes();
    },
    sample: (): THREE.Group => objs.sample(),
    loaded: (): boolean => objs.loaded(), // la lata cargó (o falló)
    updateObjects(objects: ItemObject[], dt: number, karts: { x: number; z: number }[] = []): void {
      objs.update(objects, dt, time, karts);
    },
    update(active: boolean[], dt: number): void {
      time += dt;
      meshes.forEach((m, i) => {
        m.visible = active[i] === true;
        m.rotation.y = time * SPIN_RATE + i;
        m.rotation.x = 0.4;
        m.position.y = boxY[i] + FLOAT_HEIGHT + 0.15 * Math.sin(time * 2.2 + i);
      });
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

// Charco: disco de borde irregular; el shader pinta un negro aceitoso con reflejos de arcoíris según el ángulo de vista.
function puddleGeometry(): THREE.BufferGeometry {
  const seg = 40;
  const pos: number[] = [0, 0, 0];
  const ring: number[] = [0];
  for (let i = 0; i < seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    const r = 1.0 + 0.16 * Math.sin(a * 3 + 0.7) + 0.1 * Math.sin(a * 5 + 2.1) + 0.06 * Math.sin(a * 9 + 4.0);
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    ring.push(1);
  }
  const idx: number[] = [];
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i); // cara hacia +Y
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
        p.xz *= 1.0 + ring * 0.05 * sin(uTime * 1.6 + a * 3.0) + ring * 0.03 * sin(uTime * 2.7 + a * 7.0); // chorrea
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
        float fres = 1.0 - clamp(v.y, 0.0, 1.0);
        float swirl = sin(vLocal.x * 3.0 + uTime * 0.8) * 0.5 + sin(vLocal.y * 4.0 - uTime * 0.6) * 0.5;
        float t = fres * 1.6 + swirl * 0.25 + length(vLocal) * 0.35 + uTime * 0.05;
        vec3 rainbow = 0.55 + 0.45 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
        vec3 base = vec3(0.05, 0.04, 0.08);
        float sheen = 0.45 + 0.4 * fres;
        float spec = pow(max(0.0, 1.0 - length(vLocal + vec2(0.25, -0.2)) * 1.3), 3.0);
        vec3 col = mix(base, rainbow, sheen) + vec3(spec * 0.5);
        float edge = 1.0 - smoothstep(0.82, 1.0, length(vLocal) * 0.92);
        gl_FragColor = vec4(col, uFade * (0.8 + 0.2 * edge));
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
