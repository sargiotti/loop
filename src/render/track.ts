import * as THREE from 'three';
import type { Track } from '../sim/track';

const ROAD_Y = 0.02;
const CURB_Y = 0.03;
const LINE_Y = 0.04;
const CURB_WIDTH = 1;
const STRIPE_LENGTH = 4;
const START_LINE_DEPTH = 1;
const GROUND_SIZE = 2000;

const COLOR_ROAD = new THREE.Color(0x3a3a3a);
const COLOR_WHITE = new THREE.Color(0xf2f2f2);
const COLOR_RED = new THREE.Color(0xd02020);
const COLOR_GRASS = new THREE.Color(0x6b7f5a);

type V3 = [number, number, number];

// Piso de pasto y Pista (cinta gris, bordes a rayas, línea de largada).
export function createTrackMesh(track: Track): THREE.Group {
  const group = new THREE.Group();

  const ground = new THREE.Mesh(
    new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE),
    new THREE.MeshStandardMaterial({
      color: COLOR_GRASS,
      // Empuja el pasto hacia atrás en profundidad: sin esto, de lejos se mezcla con el asfalto.
      polygonOffset: true,
      polygonOffsetFactor: 4,
      polygonOffsetUnits: 4,
    }),
  );
  ground.rotation.x = -Math.PI / 2;
  group.add(ground);

  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const { samples, width } = track;
  const n = samples.length;
  const half = width / 2;

  // Punto a `off` metros a la izquierda de la muestra i (y = height).
  const at = (i: number, off: number, height: number): V3 => {
    const sm = samples[i];
    return [sm.x + sm.tz * off, height, sm.z - sm.tx * off];
  };

  // Cuadrilátero (a, b, c, d) en orden antihorario visto desde arriba: dos triángulos.
  const quad = (a: V3, b: V3, c: V3, d: V3, color: THREE.Color): void => {
    for (const v of [a, b, d, b, c, d]) {
      positions.push(v[0], v[1], v[2]);
      colors.push(color.r, color.g, color.b);
      normals.push(0, 1, 0);
    }
  };

  // Franja entre los offsets lo y hi, de la muestra i a la siguiente.
  const strip = (i: number, lo: number, hi: number, height: number, color: THREE.Color): void => {
    const j = (i + 1) % n;
    quad(at(i, hi, height), at(i, lo, height), at(j, lo, height), at(j, hi, height), color);
  };

  for (let i = 0; i < n; i++) {
    strip(i, -half, half, ROAD_Y, COLOR_ROAD);

    // Bordes: franja de CURB_WIDTH a cada lado, color que cambia cada STRIPE_LENGTH.
    const stripeColor =
      Math.floor(samples[i].s / STRIPE_LENGTH) % 2 === 0 ? COLOR_WHITE : COLOR_RED;
    strip(i, half, half + CURB_WIDTH, CURB_Y, stripeColor);
    strip(i, -half - CURB_WIDTH, -half, CURB_Y, stripeColor);
  }

  // Línea de largada: franja blanca atravesando la Pista en la muestra 0.
  const d = START_LINE_DEPTH / 2;
  const sm0 = samples[0];
  const along = (off: number, a: number): V3 => [
    sm0.x + sm0.tz * off + sm0.tx * a,
    LINE_Y,
    sm0.z - sm0.tx * off + sm0.tz * a,
  ];
  quad(along(half, -d), along(-half, -d), along(-half, d), along(half, d), COLOR_WHITE);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));

  const road = new THREE.Mesh(
    geometry,
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide }),
  );
  group.add(road);

  return group;
}
