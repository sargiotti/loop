import * as THREE from 'three';

// Borde de luz y brillo de los karts y Personajes: los despega del fondo. Los colores los pone cada Pista.
export const kartLight = { rim: { value: new THREE.Color(0.25, 0.25, 0.28) }, gloss: { value: 0.35 } };
export function addKartLight(shader: { fragmentShader: string; uniforms: Record<string, THREE.IUniform> }): void {
  shader.uniforms.uRim = kartLight.rim;
  shader.uniforms.uGloss = kartLight.gloss;
  shader.fragmentShader = 'uniform vec3 uRim;\nuniform float uGloss;\n' + shader.fragmentShader.replace(
    '#include <lights_fragment_end>',
    `#include <lights_fragment_end>
{
  vec3 eye = normalize( vViewPosition );
  float graze = 1.0 - max( dot( normal, eye ), 0.0 );
  float up = 0.5 + 0.5 * dot( normal, viewMatrix[ 1 ].xyz ); // viene de arriba
  reflectedLight.directDiffuse += uRim * smoothstep( 0.45, 0.8, graze ) * up * ( 0.25 + diffuseColor.rgb );
#if NUM_DIR_LIGHTS > 0
  float spec = max( dot( normal, normalize( directionalLights[ 0 ].direction + eye ) ), 0.0 );
  reflectedLight.directDiffuse += directionalLights[ 0 ].color * uGloss * smoothstep( 0.93, 0.99, spec ) * 0.12;
#endif
}`,
  );
}

// Luz de los materiales toon (L-01). Three da 70 % de luz a las caras que miran en contra del sol: los volúmenes no se leían.
// Acá la luz cae en tres escalones de borde blando y llega a cero de espaldas; el relleno lo pone la luz de cielo y suelo.
THREE.ShaderChunk.gradientmap_pars_fragment = /* glsl */ `
#ifdef USE_GRADIENTMAP
  uniform sampler2D gradientMap;
#endif
vec3 getGradientIrradiance( vec3 normal, vec3 lightDirection ) {
  float d = dot( normal, lightDirection );
  float steps = 0.34 * smoothstep( -0.02, 0.1, d ) + 0.33 * smoothstep( 0.3, 0.42, d ) + 0.33 * smoothstep( 0.66, 0.78, d );
  return vec3( mix( steps, max( d, 0.0 ), 0.35 ) );
}
`;
