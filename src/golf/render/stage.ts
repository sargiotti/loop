// Lo que cambia de una Pista a otra en la luz: cielo, sol, aire y el retoque de pantalla. Cada mundo trae el suyo.
import type * as THREE from 'three';
import type { Look } from '../../render/light-pass';

export interface Stage {
  sky: THREE.Mesh; // va con la cámara
  sun: THREE.Vector3; // hacia el sol
  sunColor: THREE.ColorRepresentation; sunPower: number;
  skyLight: THREE.ColorRepresentation; groundLight: THREE.ColorRepresentation; fill: number;
  fog: THREE.ColorRepresentation; fogNear: number; fogFar: number;
  ink: number; // color de la línea
  look: Look;
  place: 'beach' | 'canyon' | 'snow' | 'sky'; night: number; // para el sonido de fondo: dónde es y cuánto anocheció (0 a 1)
}
