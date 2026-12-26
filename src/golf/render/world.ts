// Lo que se ve de un Hoyo de Bahía Tortuga: arma terreno, agua, plantas, utilería y fondo (carpeta beach), más la bandera y la grilla del green.
// Se arma entero al entrar al Hoyo y se libera al salir; el juego de piezas queda en memoria para los demás.
import * as THREE from 'three';
import { quality } from '../../render/quality';
import { px } from './resolution';
import { clamp, smooth } from '../sim/hole';
import type { Hole } from '../sim/hole';
import { CUP_R } from '../sim/ball';
import { fieldTextures, terrain } from './beach/ground';
import { air, loadKit } from './beach/kit';
import { life } from './beach/life';
import { layPlants, meadow, palms, plants } from './beach/plants';
import { landmark, layProps, props } from './beach/props';
import { sceneOf } from './beach/scenes';
import { sign } from './beach/sign';
import { beachStage, volcano } from './beach/sky';
import { sea, stream } from './beach/water';
import { canyon } from './canyon/build';
import { sky } from './sky/build';
import { snow } from './snow/build';
import type { Stage } from './stage';

export const CUP_DEPTH = 0.2;

export interface World {
  group: THREE.Group;
  stage: Stage; // cielo, sol y aire de esta Pista
  ground(x: number, z: number): number; // altura del suelo que se ve
  setGrid(ball: { x: number; z: number } | null): void; // caída del green alrededor del putt; null = apagada
  setWind(angle: number, speed: number): void;
  flare(): void; // la pelota pasó por un aro
  update(time: number, camera: THREE.Camera, ball: { x: number; z: number }, beat: number): void; // beat: el reloj de lo que se mueve a ritmo fijo
  dispose(): void;
}

// Caída del green: líneas suaves cada metro, tibias donde hay pendiente, y pocas cuentas que bajan despacio. Solo se ve alrededor del
// recorrido entre la pelota y la bandera: lo que importa para ese putt. En celular, la mitad.
function slopeGrid(hole: Hole, time: { value: number }): { group: THREE.Group; aim(x: number, z: number): void } {
  const low = quality.level === 'low';
  const line: number[] = [];
  const steepness: number[] = [];
  const from: number[] = [];
  const to: number[] = [];
  const pace: number[] = [];
  const R = 30;
  const every = low ? 2 : 1;
  const [cx, cz] = [Math.round(hole.pin.x), Math.round(hole.pin.z)];
  const at = (x: number, z: number): number => hole.height(x, z) + 0.02;
  for (let i = -R; i <= R; i++) {
    for (let j = -R; j <= R; j++) {
      const [x, z] = [cx + i, cz + j];
      if (hole.field('green', x, z) > -0.2) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        if ((dx ? j : i) % every || hole.field('green', x + dx, z + dz) > -0.2) continue;
        const [ya, yb] = [at(x, z), at(x + dx, z + dz)];
        const drop = ya - yb;
        const k = smooth(0.005, 0.034, Math.abs(drop));
        line.push(x, ya, z, x + dx, yb, z + dz);
        steepness.push(k, k);
        if (Math.abs(drop) < 0.008 || (i + j) % (2 * every)) continue;
        const [a, b] = [[x, ya, z], [x + dx, yb, z + dz]];
        from.push(...(drop > 0 ? a : b));
        to.push(...(drop > 0 ? b : a));
        pace.push(0.12 + Math.abs(drop) * 9);
      }
    }
  }
  // Se desvanece al alejarse del recorrido.
  const near = `uniform vec2 uBall, uPin; float nearLine(vec2 p) { vec2 d = uPin - uBall; float t = clamp(dot(p - uBall, d) / max(dot(d, d), 0.01), 0.0, 1.0);
    return 1.0 - smoothstep(${low ? '1.6, 4.5' : '2.5, 8.0'}, distance(p, uBall + d * t)); }`;
  const u = { uTime: time, uPx: px, uBall: { value: new THREE.Vector2() }, uPin: { value: new THREE.Vector2(hole.pin.x, hole.pin.z) } };
  const lines = new THREE.BufferGeometry();
  lines.setAttribute('position', new THREE.Float32BufferAttribute(line, 3));
  lines.setAttribute('aSteep', new THREE.Float32BufferAttribute(steepness, 1));
  const lineMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute float aSteep; varying float vS, vA; varying vec2 vP; ${near} void main() { vS = aSteep; vP = position.xz; vA = nearLine(position.xz); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `uniform vec2 uPin; varying vec2 vP; varying float vS, vA; void main() { if (distance(vP, uPin) < 0.2) discard; gl_FragColor = vec4(mix(vec3(0.95, 0.97, 0.9), vec3(0.85, 0.4, 0.2), vS), vA * mix(${low ? '0.28, 0.6' : '0.4, 0.85'}, vS)); }`,
  });
  const beads = new THREE.BufferGeometry();
  beads.setAttribute('position', new THREE.Float32BufferAttribute(from, 3));
  beads.setAttribute('aTo', new THREE.Float32BufferAttribute(to, 3));
  beads.setAttribute('aPace', new THREE.Float32BufferAttribute(pace, 1));
  const beadMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: u,
    vertexShader: `attribute vec3 aTo; attribute float aPace; uniform float uTime, uPx; varying float vA; ${near}
      void main() { float u = fract(uTime * aPace + position.x * 0.37 + position.z * 0.61); vec4 p = modelViewMatrix * vec4(mix(position, aTo, u) + vec3(0.0, 0.02, 0.0), 1.0);
      vA = smoothstep(0.0, 0.25, u) * (1.0 - smoothstep(0.75, 1.0, u)) * nearLine(position.xz) * ${low ? '0.6' : '0.85'};
      gl_Position = projectionMatrix * p; gl_PointSize = clamp(${low ? '24.0' : '34.0'} / -p.z, 2.0, ${low ? '5.0' : '6.5'}) * uPx; }`,
    fragmentShader: 'varying float vA; void main() { float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(d > 0.33 ? vec3(0.32, 0.2, 0.13) : vec3(1.0, 0.98, 0.9), vA); }',
  });
  const group = new THREE.Group();
  const points = new THREE.Points(beads, beadMat);
  points.frustumCulled = false;
  group.add(new THREE.LineSegments(lines, lineMat), points);
  group.visible = false;
  return { group, aim: (x, z) => void u.uBall.value.set(x, z) };
}

function flag(hole: Hole, time: { value: number }, y: number) {
  const root = new THREE.Group();
  root.position.set(hole.pin.x, y, hole.pin.z);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 2.4 + CUP_DEPTH, 8).translate(0, 1.2 - CUP_DEPTH / 2, 0), new THREE.MeshLambertMaterial({ color: 0xf5f2ec }));
  const breeze = { value: 0.3 };
  const clothMat = new THREE.MeshLambertMaterial({ color: 0xf07a62, side: THREE.DoubleSide });
  clothMat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { uTime: time, uBreeze: breeze });
    sh.vertexShader = 'uniform float uTime, uBreeze;\n' + sh.vertexShader.replace(
      '#include <begin_vertex>',
      `vec3 transformed = position; float k = position.x / 0.85;
  transformed.z += sin(k * 6.0 - uTime * (3.0 + 6.0 * uBreeze)) * 0.09 * k; transformed.y -= k * k * 0.42 * (1.0 - uBreeze); transformed.x *= 0.72 + 0.28 * uBreeze;`,
    );
  };
  clothMat.userData.inkNormal = new THREE.MeshBasicMaterial({ visible: false });
  const cloth = new THREE.Mesh(new THREE.PlaneGeometry(0.85, 0.52, 14, 4).translate(0.425, 2.12, 0), clothMat);
  pole.castShadow = cloth.castShadow = true;
  pole.userData.noInk = true; // es tan fino que la línea se lo comía
  root.add(pole, cloth);

  const n = hole.normal(hole.pin.x, hole.pin.z, { x: 0, y: 1, z: 0 });
  const face = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n.x, n.y, n.z));
  const cup = new THREE.Group();
  cup.position.set(hole.pin.x + n.x * 0.012, y + n.y * 0.012, hole.pin.z + n.z * 0.012);
  cup.quaternion.copy(face);
  // Hueco: tierra arriba, tubo blanco adentro y fondo oscuro. Un lado recibe el sol y el otro queda en sombra.
  const wall = new THREE.CylinderGeometry(CUP_R + 0.003, CUP_R + 0.003, CUP_DEPTH, 48, 13, true).translate(0, -CUP_DEPTH / 2, 0).rotateX(Math.PI / 2);
  const at = wall.attributes.position;
  const tint = new Float32Array(at.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < at.count; i++) {
    const deep = -at.getZ(i) / CUP_DEPTH;
    const sun = 0.5 + 0.5 * ((at.getX(i) * 0.83 + at.getY(i) * 0.55) / CUP_R); // el sol viene del otro lado: pega en la pared de enfrente
    c.set(deep < 0.14 ? 0x6b5a45 : 0xf4f1ea).multiplyScalar((0.42 + 0.58 * sun * smooth(0.75, 0.1, deep)) * (1 - 0.72 * deep));
    c.toArray(tint, i * 3);
  }
  wall.setAttribute('color', new THREE.BufferAttribute(tint, 3));
  const rim = new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  cup.add(
    new THREE.Mesh(wall, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide })),
    new THREE.Mesh(new THREE.CircleGeometry(CUP_R + 0.003, 48).translate(0, 0, -CUP_DEPTH), new THREE.MeshBasicMaterial({ color: 0x1d2021 })),
    new THREE.Mesh(new THREE.RingGeometry(CUP_R - 0.003, CUP_R + 0.013, 48), rim),
  );
  cup.children.forEach((m) => (m.userData.noInk = true));
  return { root, pole, cup, cloth, breeze };
}

const nextPaint = (): Promise<void> => new Promise((r) => (document.hidden ? setTimeout(r, 0) : requestAnimationFrame(() => setTimeout(r, 0))));

export async function buildWorld(hole: Hole, step: (k: number) => void): Promise<World> {
  const group = new THREE.Group();
  const scene = sceneOf(hole.def.id);
  const snowy = hole.world === 'snow' ? await snow(hole) : null;
  const heaven = hole.world === 'sky' ? await sky(hole) : null;
  const around = snowy ?? heaven ?? (hole.mesa ? await canyon(hole) : null);
  const stage = around?.stage ?? beachStage();
  const kit = around?.kit ?? (await loadKit());
  const own = around ? null : await landmark(hole, scene, kit);
  step(0.25);
  const lay = around ? { near: [], far: [], keep: around.keep } : layProps(hole, scene, hole.def.seed);
  const spots = snowy ? [] : layPlants(hole, hole.def.seed, lay.keep, heaven?.road);
  const tex = fieldTextures(hole, [...spots, ...lay.keep], snowy?.lamps, heaven ?? undefined);
  step(0.45);
  await nextPaint();
  const land = terrain(hole, tex, kit, stage.night);
  group.add(land.group);
  step(0.8);
  await nextPaint();
  const river = stream(hole, kit);
  if (river) group.add(river);
  const field = snowy ? null : meadow(hole, tex, kit);
  if (field) group.add(...plants(hole, kit, spots), field.mesh);
  const things = around ? [] : props(kit, lay);
  const animals = around ? null : life(hole, scene, kit, hole.def.seed);
  if (around) group.add(around.group);
  else {
    // El volcán, lejos y solo de fondo: esta Pista es toda de playa.
    group.add(sea(hole, tex, kit), ...palms(kit, hole.trees, hole.def.seed), ...things, animals!.group, volcano(hole.pin.x + 330, hole.pin.z - 1180));
    if (own) group.add(own.group);
  }
  const post = scene.props.find((p) => p[0] === 'cartel');
  const plank = around ? around.board : post && { x: post[1], y: post[2], turn: post[3], size: post[4] ?? 1 };
  const board = plank ? sign(hole, plank) : null;
  if (board) group.add(board);
  const f = flag(hole, air.time, land.ground(hole.pin.x, hole.pin.z));
  group.add(f.root, f.cup);
  const grid = slopeGrid(hole, air.time);
  group.add(grid.group);
  step(0.95);
  return {
    group,
    stage,
    ground: land.ground,
    setGrid(ball) {
      grid.group.visible = ball !== null;
      if (ball) grid.aim(ball.x, ball.z);
    },
    flare: () => heaven?.flare(),
    setWind(angle, speed) {
      f.cloth.rotation.y = Math.PI / 2 - angle; // la tela (eje +x) mira hacia donde sopla
      f.breeze.value = clamp(speed / 9, 0.12, 1);
      air.wind.value.set(Math.sin(angle), 0.4 + speed * 0.08, -Math.cos(angle)); // las hojas se inclinan para el mismo lado
    },
    update(t, camera, ball, beat) {
      air.time.value = t;
      field?.update(camera, ball);
      animals?.update(t, camera);
      around?.update(t, beat);
      // La utilería lejana no lleva línea de pantalla (ya la tiene pintada): se dibuja una sola vez.
      for (const m of things) if (m.name === 'utileria') m.userData.noInk = camera.position.distanceTo(m.geometry.boundingSphere!.center) - m.geometry.boundingSphere!.radius > 110;
      own?.update(t);
      // De lejos la bandera se agranda para que se siga viendo.
      const away = camera.position.distanceTo(f.root.position);
      f.root.scale.setScalar(clamp(away / 42, 1, 3.6));
      f.pole.scale.x = f.pole.scale.z = clamp(away / 20, 1, 2.4); // y el mástil, para que no desaparezca
    },
    dispose() {
      const drop = (x: { userData: Record<string, unknown>; dispose(): void } | null | undefined): void => {
        if (x && !x.userData.shared) x.dispose();
      };
      group.traverse((o) => {
        const m = o as THREE.Mesh;
        drop(m.geometry);
        for (const x of [m.material].flat()) drop(x);
        (o as THREE.InstancedMesh).isInstancedMesh && (o as THREE.InstancedMesh).dispose();
      });
      group.clear();
      if (!stage.sky.userData.shared) {
        stage.sky.geometry.dispose();
        (stage.sky.material as THREE.Material).dispose();
      }
      if (board) (board.material as THREE.MeshLambertMaterial).map?.dispose();
      tex.a.dispose();
      tex.b.dispose();
    },
  };
}
