import * as THREE from 'three';
import { fxConfig } from './fx-config';
import { createMarkBuffer, VERTS } from './mark-buffer';
import type { MarkTrail } from './mark-buffer';
import { quality } from './quality';

// Marcas de Derrape: cuadriláteros sobre el asfalto en un buffer circular, compartido por todos los karts (un draw call).
const MARK_ORDER = 0.5; // sobre la Pista (0) y debajo de la sombra de contacto (1) y de los karts (2)

const VERT = /* glsl */ `
#include <common>
#include <fog_pars_vertex>
attribute vec3 info;
uniform float time;
uniform float life;
uniform float fade;
varying vec3 vMark; // opacidad por edad, lado, m desde el comienzo
void main() {
  float age = time - info.x;
  vMark = vec3(1.0 - smoothstep(life - fade, life, age), info.y, info.z);
  vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
  #include <fog_vertex>
  // Se acerca hasta 0,3 m a la cámara sin moverse en pantalla: gana al asfalto y a los bordes, pero no a lo que tiene delante.
  float d = max(length(mvPosition.xyz), 0.001);
  gl_Position = age > life ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * vec4(mvPosition.xyz * (1.0 - min(0.03, 0.3 / d)), 1.0);
}`;

const FRAG = /* glsl */ `
#include <common>
#include <fog_pars_fragment>
uniform float opacity;
varying vec3 vMark;
void main() {
  // Goma con borde definido y algo irregular, y un surco más claro en el medio.
  float wave = 0.09 * sin(vMark.z * 7.0) + 0.06 * sin(vMark.z * 17.0 + 1.7);
  float side = abs(vMark.y);
  float aa = max(fwidth(vMark.y), 0.001);
  float body = 1.0 - smoothstep(0.86 + wave - aa, 0.86 + wave + aa, side);
  float groove = 1.0 - 0.3 * (1.0 - smoothstep(0.16 - aa, 0.16 + aa, side));
  float a = opacity * vMark.x * body * groove * smoothstep(0.0, 0.8, vMark.z);
  gl_FragColor = vec4(0.012, 0.011, 0.012, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export function createSkidMarks(scene: THREE.Scene) {
  const capacity = quality.level === 'low' ? 3072 : 8192; // 8 karts derrapando, con los tramos de curva divididos en dos, durante toda la vida de la marca
  const buffer = createMarkBuffer(capacity);
  const index = new Uint16Array(capacity * 6);
  for (let i = 0; i < capacity; i++) index.set([i * 4, i * 4 + 1, i * 4 + 3, i * 4, i * 4 + 3, i * 4 + 2], i * 6);
  const pos = new THREE.BufferAttribute(buffer.pos, 3).setUsage(THREE.DynamicDrawUsage);
  const info = new THREE.BufferAttribute(buffer.info, 3).setUsage(THREE.DynamicDrawUsage);
  const attributes = [pos, info];
  const range = { start: 0, count: 0 }; // reutilizado: se sube solo lo que cambió
  const geo = new THREE.BufferGeometry();
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.setAttribute('position', pos);
  geo.setAttribute('info', info);
  // Como la sombra de contacto: se dibuja con los opacos, en el orden de `renderOrder`, sin tocar el alfa del destino.
  const mat = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: FRAG, fog: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), time: { value: 0 }, life: { value: 0 }, fade: { value: 0 }, opacity: { value: 0 } },
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'skid-marks';
  mesh.renderOrder = MARK_ORDER;
  mesh.frustumCulled = false;
  mesh.userData.noInk = true;
  mesh.visible = false;
  scene.add(mesh);
  let time = 0;
  let last = -Infinity; // instante de la última marca

  return {
    cut: buffer.cut,
    extend(trail: MarkTrail, lx: number, ly: number, lz: number, rx: number, ry: number, rz: number): void {
      buffer.extend(trail, lx, ly, lz, rx, ry, rz, time);
      last = time;
    },
    clear(): void {
      buffer.clear();
      last = -Infinity;
    },
    // Una vez por frame, después de todos los karts.
    update(dt: number): void {
      const life = fxConfig.markLife * quality.markLifeScale;
      time += dt;
      mat.uniforms.time.value = time;
      mat.uniforms.life.value = life;
      mat.uniforms.fade.value = Math.max(0.01, Math.min(fxConfig.markFade, life));
      mat.uniforms.opacity.value = fxConfig.markOpacity;
      mesh.visible = buffer.used > 0 && fxConfig.markOpacity > 0 && time - last < life;
      geo.setDrawRange(0, Math.max(1, buffer.used) * 6);
      if (buffer.hi < 0) return;
      range.start = buffer.lo * VERTS * 3;
      range.count = (buffer.hi - buffer.lo + 1) * VERTS * 3;
      for (const a of attributes) {
        a.updateRanges.length = 0;
        a.updateRanges.push(range);
        a.needsUpdate = true;
      }
      buffer.lo = Infinity;
      buffer.hi = -1;
    },
  };
}
