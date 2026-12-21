import * as THREE from 'three';
import { quality } from './quality';

// Parámetros ajustables en vivo (panel, carpeta Ink).
export const defaultInkConfig = {
  enabled: true,
  thickness: 1.5, // px CSS
  intensity: 0.85,
  depthThreshold: 0.02, // salto relativo de 1/z (segunda derivada)
  normalThreshold: 0.35, // 1 - dot(n1, n2)
  fadeDistance: 80, // m: a esa distancia la tinta desaparece
};
export const inkConfig = { ...defaultInkConfig };

const INK_COLOR = 0x1a1714;

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FRAG = /* glsl */ `
uniform sampler2D tColor;
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 texel; // grosor / resolución
uniform float cameraNear;
uniform float cameraFar;
uniform vec3 inkColor;
uniform float intensity;
uniform float depthThreshold;
uniform float normalThreshold;
uniform float fadeDistance;
varying vec2 vUv;

float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  float zn = d * 2.0 - 1.0;
  return 2.0 * cameraNear * cameraFar / (cameraFar + cameraNear - zn * (cameraFar - cameraNear));
}

void main() {
  vec4 col = texture2D(tColor, vUv);

  vec2 uvL = vUv - vec2(texel.x, 0.0);
  vec2 uvR = vUv + vec2(texel.x, 0.0);
  vec2 uvU = vUv + vec2(0.0, texel.y);
  vec2 uvD = vUv - vec2(0.0, texel.y);

  float zc = viewZ(vUv);
  float zl = viewZ(uvL);
  float zr = viewZ(uvR);
  float zu = viewZ(uvU);
  float zd = viewZ(uvD);

  // 1/z es lineal en pantalla para planos: la segunda derivada solo reacciona a cantos y siluetas.
  float wc = 1.0 / zc;
  float eh = abs(1.0 / zl + 1.0 / zr - 2.0 * wc);
  float ev = abs(1.0 / zu + 1.0 / zd - 2.0 * wc);
  float depthEdge = max(eh, ev) / wc;
  float dEdge = smoothstep(depthThreshold, depthThreshold * 2.0, depthEdge);

  vec3 nc = texture2D(tNormal, vUv).xyz * 2.0 - 1.0;
  vec3 nl = texture2D(tNormal, uvL).xyz * 2.0 - 1.0;
  vec3 nr = texture2D(tNormal, uvR).xyz * 2.0 - 1.0;
  vec3 nu = texture2D(tNormal, uvU).xyz * 2.0 - 1.0;
  vec3 nd = texture2D(tNormal, uvD).xyz * 2.0 - 1.0;
  float nDiff = max(max(1.0 - dot(nc, nl), 1.0 - dot(nc, nr)), max(1.0 - dot(nc, nu), 1.0 - dot(nc, nd)));
  // Sin normales en el fondo (cielo): no hay borde de normales allí.
  bool sky = zc > cameraFar * 0.99;
  float nEdge = sky ? 0.0 : smoothstep(normalThreshold, normalThreshold * 1.8, nDiff);

  float edge = max(dEdge, nEdge);
  edge *= 1.0 - smoothstep(fadeDistance * 0.5, fadeDistance, zc);

  col.rgb = mix(col.rgb, inkColor, clamp(edge * intensity, 0.0, 1.0));
  gl_FragColor = col;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export interface InkPass {
  render(): void;
}

export function createInkPass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
): InkPass {
  const size = new THREE.Vector2();
  renderer.getDrawingBufferSize(size);
  const scaled = (v: number): number => Math.max(1, Math.round(v * quality.inkScale));

  const colorTarget = new THREE.WebGLRenderTarget(scaled(size.x), scaled(size.y), {
    type: THREE.HalfFloatType,
    samples: quality.inkScale < 1 ? 2 : 4,
    magFilter: THREE.LinearFilter,
    minFilter: THREE.LinearFilter,
  });
  const depthTexture = new THREE.DepthTexture(scaled(size.x), scaled(size.y));
  depthTexture.type = THREE.UnsignedIntType;
  const normalTarget = new THREE.WebGLRenderTarget(scaled(size.x), scaled(size.y), { depthTexture });

  // Un material de normales por cara (Front/Back/Double): cada malla usa el de su propio material, así el pase de
  // normales dibuja exactamente las mismas caras que el de color (las mallas abiertas de doble cara de la ambientación
  // escriben normal y profundidad también de espaldas, y las de una cara no aparecen donde el color no las muestra).
  const normalMaterials = [THREE.FrontSide, THREE.BackSide, THREE.DoubleSide].map((side) => new THREE.MeshNormalMaterial({ side }));
  const toNormal = (m: THREE.Material): THREE.Material => normalMaterials[m.side];
  const quadMaterial = new THREE.ShaderMaterial({
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: colorTarget.texture },
      tNormal: { value: normalTarget.texture },
      tDepth: { value: depthTexture },
      texel: { value: new THREE.Vector2() },
      cameraNear: { value: camera.near },
      cameraFar: { value: camera.far },
      inkColor: { value: new THREE.Color(INK_COLOR) },
      intensity: { value: 1 },
      depthThreshold: { value: 1 },
      normalThreshold: { value: 1 },
      fadeDistance: { value: 1 },
    },
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), quadMaterial);
  quad.frustumCulled = false;
  const quadScene = new THREE.Scene();
  quadScene.add(quad);
  const quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  const hidden: THREE.Object3D[] = [];
  const swapped: THREE.Mesh[] = [];
  const original: (THREE.Material | THREE.Material[])[] = [];
  const clear = new THREE.Color();

  function resize(): void {
    renderer.getDrawingBufferSize(size);
    if (scaled(size.x) === colorTarget.width && scaled(size.y) === colorTarget.height) return;
    colorTarget.setSize(scaled(size.x), scaled(size.y));
    normalTarget.setSize(scaled(size.x), scaled(size.y));
  }

  return {
    render(): void {
      if (!inkConfig.enabled) {
        renderer.render(scene, camera);
        return;
      }
      resize();

      // 1) Color de la escena.
      renderer.setRenderTarget(colorTarget);
      renderer.clear();
      renderer.render(scene, camera);

      // 2) Normales + profundidad, sin contornos de casco, partículas ni transparentes.
      hidden.length = 0;
      swapped.length = 0;
      original.length = 0;
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        const mat = m.material as THREE.Material | undefined;
        const skip =
          o.userData.isOutline ||
          o.userData.noInk ||
          (o as THREE.Points).isPoints ||
          (o as THREE.Sprite).isSprite ||
          (o as THREE.Line).isLine ||
          (mat !== undefined && !Array.isArray(mat) && mat.transparent);
        if (skip) {
          if (o.visible) {
            o.visible = false;
            hidden.push(o);
          }
        } else if (m.isMesh) {
          swapped.push(m);
          original.push(m.material);
          m.material = Array.isArray(m.material) ? m.material.map(toNormal) : toNormal(m.material);
        }
      });
      const bg = scene.background;
      renderer.getClearColor(clear);
      const clearAlpha = renderer.getClearAlpha();
      scene.background = null;
      renderer.setClearColor(0x8080ff, 1);
      // El mapa de sombras ya se dibujó en el pase de color: sin esto se redibujaba con los materiales de normales
      // (otro pase de sombras por frame y programas de profundidad nuevos en plena Carrera).
      const shadowAuto = renderer.shadowMap.autoUpdate;
      renderer.shadowMap.autoUpdate = false;
      renderer.setRenderTarget(normalTarget);
      renderer.clear();
      renderer.render(scene, camera);
      renderer.shadowMap.autoUpdate = shadowAuto;
      swapped.forEach((m, i) => (m.material = original[i]));
      scene.background = bg;
      renderer.setClearColor(clear, clearAlpha);
      for (const o of hidden) o.visible = true;

      // 3) Pantalla completa: bordes + tonemapping + sRGB.
      const u = quadMaterial.uniforms;
      const px = inkConfig.thickness * renderer.getPixelRatio();
      (u.texel.value as THREE.Vector2).set(px / size.x, px / size.y);
      u.cameraNear.value = camera.near;
      u.cameraFar.value = camera.far;
      u.intensity.value = inkConfig.intensity;
      u.depthThreshold.value = inkConfig.depthThreshold;
      u.normalThreshold.value = inkConfig.normalThreshold;
      u.fadeDistance.value = inkConfig.fadeDistance;
      renderer.setRenderTarget(null);
      renderer.render(quadScene, quadCamera);
    },
  };
}
