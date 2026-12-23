// Luz de dibujo del golf: dos tonos con el borde marcado, a mitad de camino entre el animé y el cómic. La sombra no es gris: la pinta el cielo.
import * as THREE from 'three';

const KEEP = 0.22; // cuánto queda de la luz suave de siempre, para que el terreno conserve sus lomas

export function celLight(): void {
  const chunk = THREE.ShaderChunk.lights_lambert_pars_fragment;
  const soft = 'float dotNL = saturate( dot( geometryNormal, directLight.direction ) );';
  if (!chunk.includes(soft)) return;
  THREE.ShaderChunk.lights_lambert_pars_fragment = chunk.replace(
    soft,
    `float dotL = dot( geometryNormal, directLight.direction );
	float dotNL = mix( 0.42 * smoothstep( 0.02, 0.09, dotL ) + 0.4 * smoothstep( 0.42, 0.5, dotL ), saturate( dotL ), ${KEEP} );`,
  );
}
