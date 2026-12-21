import * as THREE from 'three';
import type { RoadPoint } from './road-surface';
import { motionConfig } from './kart-motion';

// Sombra de contacto: mancha oscura y suave en el piso, bajo la carrocería, con un núcleo más oscuro bajo cada rueda.
const W = 2.6; // m del rectángulo (el kart mide 1,6 x 2,0)
const L = 3.2;
const PULL = 0.9; // acerca la mancha a la cámara sin moverla en pantalla: gana a pads, bordes y lomos del asfalto

// La mancha se mezcla en la cola de opacos, después de la Pista y antes que los karts (que nunca se manchan).
const SHADOW_ORDER = 1;
export const KART_ORDER = 2;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
// 1 dentro del rectángulo (semilados hx, hz), 0 a `soft` m del borde.
const softBox = (x: number, z: number, hx: number, hz: number, soft: number): number =>
  1 - smooth(0, soft, Math.hypot(Math.max(0, Math.abs(x) - hx), Math.max(0, Math.abs(z) - hz)));

const WHEELS = [[0.62, -0.365], [0.69, 0.672]] as const; // |x|, z de los ejes (kart-model)

let texture: THREE.DataTexture | undefined;
function shadowTexture(): THREE.DataTexture {
  if (texture) return texture;
  const w = 64;
  const h = 80;
  const data = new Uint8Array(w * h * 4);
  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const x = ((c + 0.5) / w - 0.5) * W;
      const z = (0.5 - (r + 0.5) / h) * L; // v crece hacia -Z (el frente)
      let light = 1 - 0.88 * softBox(x, z, 0.56, 0.9, 0.6);
      for (const [wx, wz] of WHEELS) light *= 1 - 0.85 * softBox(Math.abs(x) - wx, z - wz, 0.12, 0.14, 0.24);
      data[(r * w + c) * 4 + 3] = Math.round(255 * (1 - light));
    }
  }
  texture = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

export function createContactShadow(scene: THREE.Scene) {
  // `transparent: false` con mezcla propia: se dibuja con los opacos, en el orden de `renderOrder`.
  // El alfa del destino no se toca: si baja, la página se ve a través del lienzo.
  const mat = new THREE.MeshBasicMaterial({
    color: 0x000000, map: shadowTexture(), depthWrite: false,
    blending: THREE.CustomBlending, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
  });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `#include <project_vertex>\ngl_Position = projectionMatrix * vec4( mvPosition.xyz * ${PULL.toFixed(3)}, 1.0 );`,
    );
  };
  mat.customProgramCacheKey = () => 'contact-shadow';
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(W, L).rotateX(-Math.PI / 2), mat);
  mesh.name = 'contact-shadow';
  mesh.renderOrder = SHADOW_ORDER;
  mesh.userData.noInk = true;
  mesh.visible = false;
  scene.add(mesh);

  return {
    hide(): void {
      mesh.visible = false;
    },
    // `height`: m del kart sobre el piso; `yaw`, `pitch` y `roll`: rumbo visual e inclinación del suelo en ese rumbo.
    update(x: number, z: number, ground: RoadPoint, height: number, yaw: number, pitch: number, roll: number): void {
      mesh.visible = ground.ok && height > -0.5;
      if (!mesh.visible) return;
      const c = motionConfig;
      const h = Math.max(0, height);
      mesh.position.set(x, ground.y + 0.005, z);
      mesh.rotation.set(pitch, yaw, roll, 'YXZ');
      mesh.scale.setScalar(Math.min(2.5, 1 + h * c.shadowSpread));
      mat.opacity = c.shadowOpacity / (1 + h * c.shadowFade);
    },
  };
}
