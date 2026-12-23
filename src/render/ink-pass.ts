import * as THREE from 'three';
import { createLightPass, LOOKS } from './light-pass';
import type { Look } from './light-pass';
import { quality } from './quality';
import './toon-light';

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
uniform vec2 inkSize; // px del pase de normales y profundidad
uniform vec2 span; // grosor en texeles enteros: hacia la izquierda / abajo y hacia la derecha / arriba
uniform vec2 fogRange; // niebla de la escena (cerca, lejos)
uniform float cameraNear;
uniform float cameraFar;
uniform vec3 inkColor;
uniform float intensity;
uniform float depthThreshold;
uniform float normalThreshold;
uniform float fadeDistance;
uniform sampler2D tAo;
uniform sampler2D tBloom;
uniform vec4 light; // oclusión, resplandor, exposición, viñeta
uniform vec3 aoTint;
uniform vec2 curve; // contraste, saturación
uniform vec3 shadowTint;
uniform vec3 lightTint;
uniform vec3 haze;
uniform vec4 hazeDir; // dirección en el espacio de la cámara, alcance
uniform vec2 focal;
varying vec2 vUv;

const float GRAZE = 1.0; // cuánto puede crecer la pendiente de 1/z entre dos lados sin ser un borde
const float FOG_LOW = 1.4; // la niebla de altura pesa más cerca del suelo

// Quiebre de 1/z entre dos lados a span.x y span.y texeles: 0 en un plano, aunque los lados no midan lo mismo. En ángulo
// rasante la pendiente es enorme y cualquier faceta del asfalto la cambia un poco: solo cuenta lo que pasa de esa pendiente.
float bend(float wa, float wc, float wb) {
  float sa = (wc - wa) / span.x;
  float sb = (wb - wc) / span.y;
  float graze = sa * sb > 0.0 ? min(abs(sa), abs(sb)) : 0.0;
  float k = 2.0 * span.x * span.y / (span.x + span.y);
  return max(0.0, abs(sb - sa) - GRAZE * graze) * k;
}

float viewZ(vec2 uv) {
  float d = texture2D(tDepth, uv).x;
  float zn = d * 2.0 - 1.0;
  return 2.0 * cameraNear * cameraFar / (cameraFar + cameraNear - zn * (cameraFar - cameraNear));
}

void main() {
  vec4 col = texture2D(tColor, vUv);
  float raw = max(col.r, max(col.g, col.b));

  // Siempre en el centro de un texel: con medio texel, el redondeo de la GPU elegía uno u otro y tramaba el asfalto lejano.
  vec2 uvC = (floor(vUv * inkSize) + 0.5) / inkSize;
  vec2 uvL = uvC - vec2(span.x / inkSize.x, 0.0);
  vec2 uvR = uvC + vec2(span.y / inkSize.x, 0.0);
  vec2 uvU = uvC + vec2(0.0, span.y / inkSize.y);
  vec2 uvD = uvC - vec2(0.0, span.x / inkSize.y);

  float zc = viewZ(uvC);
  float zl = viewZ(uvL);
  float zr = viewZ(uvR);
  float zu = viewZ(uvU);
  float zd = viewZ(uvD);

  // 1/z es lineal en pantalla para planos: la segunda derivada solo reacciona a cantos y siluetas.
  float wc = 1.0 / zc;
  float eh = bend(1.0 / zl, wc, 1.0 / zr);
  float ev = bend(1.0 / zd, wc, 1.0 / zu);
  float depthEdge = max(eh, ev) / wc;
  // Calzada marcada con alfa 0 (ver kuro-road): entre dos puntos de calzada solo cuenta un salto grande, no sus facetas.
  float solid = max(max(texture2D(tNormal, uvC).a, max(texture2D(tNormal, uvL).a, texture2D(tNormal, uvR).a)), max(texture2D(tNormal, uvU).a, texture2D(tNormal, uvD).a));
  float limit = depthThreshold * (solid < 0.5 ? 12.0 : 1.0);
  float dEdge = smoothstep(limit, limit * 2.0, depthEdge);

  vec3 nc = texture2D(tNormal, uvC).xyz * 2.0 - 1.0;
  vec3 nl = texture2D(tNormal, uvL).xyz * 2.0 - 1.0;
  vec3 nr = texture2D(tNormal, uvR).xyz * 2.0 - 1.0;
  vec3 nu = texture2D(tNormal, uvU).xyz * 2.0 - 1.0;
  vec3 nd = texture2D(tNormal, uvD).xyz * 2.0 - 1.0;
  float nDiff = max(max(1.0 - dot(nc, nl), 1.0 - dot(nc, nr)), max(1.0 - dot(nc, nu), 1.0 - dot(nc, nd)));
  // Sin normales en el fondo (cielo): no hay borde de normales allí.
  bool sky = zc > cameraFar * 0.99 || solid < 0.5;
  float nEdge = sky ? 0.0 : smoothstep(normalThreshold, normalThreshold * 1.8, nDiff);

  float edge = max(dEdge, nEdge);
  edge *= 1.0 - smoothstep(fadeDistance * 0.5, fadeDistance, zc);
  edge *= 1.0 - smoothstep(fogRange.x, fogRange.y, zc * FOG_LOW); // lo que la niebla tapa no conserva su contorno

  // Rincones y contactos: menos luz, salvo en lo que brilla por sí mismo.
  #ifdef AO
  float shade = (1.0 - texture2D(tAo, vUv).x) * light.x * (1.0 - smoothstep(0.75, 1.3, raw));
  shade *= 1.0 - smoothstep(fogRange.x, fogRange.y, zc * FOG_LOW);
  col.rgb *= mix(vec3(1.0), aoTint, shade);
  #endif
  col.rgb = mix(col.rgb, inkColor, clamp(edge * intensity, 0.0, 1.0));

  // Aire iluminado: mirando hacia la luz, lo lejano se llena de su color.
  if (zc < cameraFar * 0.99) {
    vec3 ray = normalize(vec3((vUv * 2.0 - 1.0) / focal, -1.0));
    float toward = max(dot(ray, hazeDir.xyz), 0.0);
    col.rgb += haze * (toward * toward * toward) * (1.0 - exp(-max(0.0, zc - 8.0) / hazeDir.w));
  }
  col.rgb += texture2D(tBloom, vUv).rgb * light.y;

  // Exposición, y hombro: lo muy brillante se acerca a blanco sin cortarse.
  col.rgb *= light.z;
  float peak = max(col.r, max(col.g, col.b));
  if (peak > 0.8 && light.y > 0.0) {
    float soft = 0.8 + 0.2 * (1.0 - exp(-(peak - 0.8) / 0.4));
    col.rgb = mix(col.rgb * (soft / peak), vec3(soft), 0.45 * smoothstep(1.0, 3.5, peak));
  }
  gl_FragColor = col;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  // Revelado: curva de contraste, sombras hacia un color y luces hacia otro, saturación y viñeta.
  vec3 g = clamp(gl_FragColor.rgb, 0.0, 1.0);
  g = mix(g, g * g * (3.0 - 2.0 * g), curve.x);
  float lum = dot(g, vec3(0.299, 0.587, 0.114));
  g *= 2.0 * mix(shadowTint, lightTint, smoothstep(0.08, 0.7, lum));
  g = mix(vec3(lum), g, curve.y);
  vec2 q = vUv - 0.5;
  g *= 1.0 - light.w * smoothstep(0.18, 0.62, dot(q, q) * 1.6);
  gl_FragColor.rgb = g;
}`;

export interface InkPass {
  look: Look; // luz de pantalla de la Pista
  render(): void;
}

export function createInkPass(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  color = INK_COLOR,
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
  // Las piezas con niveles de detalle (`userData.lodCut`, ver scenery) solo existen entre dos distancias: el color las funde
  // con un tramado y acá se cortan en la mitad del fundido. Sin esto, los niveles que no se ven dejaban su contorno.
  const lodMaterials = new Map<string, THREE.Material>();
  const lodNormal = (side: THREE.Side, cut: [number, number]): THREE.Material => {
    const key = `${side}:${cut[0]}:${cut[1]}`;
    let m = lodMaterials.get(key);
    if (!m) {
      m = new THREE.MeshNormalMaterial({ side });
      m.onBeforeCompile = (shader) => {
        shader.uniforms.uCut = { value: new THREE.Vector2(cut[0], cut[1]) };
        shader.vertexShader = 'varying float vCutD;\n' + shader.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCutD = length(mvPosition.xyz);');
        shader.fragmentShader =
          'uniform vec2 uCut;\nvarying float vCutD;\n' +
          shader.fragmentShader.replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\nif (vCutD < uCut.x || vCutD > uCut.y) discard;');
      };
      m.customProgramCacheKey = () => 'normal-lod-cut';
      lodMaterials.set(key, m);
    }
    return m;
  };
  const toNormal = (m: THREE.Material): THREE.Material => {
    const own = m.userData.inkNormal as THREE.Material | undefined; // piezas que se mueven en el shader (live-model)
    if (own) return own;
    const cut = m.userData.lodCut as [number, number] | undefined;
    return cut ? lodNormal(m.side, cut) : normalMaterials[m.side];
  };
  const lightPass = createLightPass(renderer, colorTarget.texture, normalTarget.texture, depthTexture);
  const toView = new THREE.Vector3();
  const quadMaterial = new THREE.ShaderMaterial({
    defines: lightPass.ao ? { AO: 1 } : {},
    vertexShader: VERT,
    fragmentShader: FRAG,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      tColor: { value: colorTarget.texture },
      tNormal: { value: normalTarget.texture },
      tDepth: { value: depthTexture },
      inkSize: { value: new THREE.Vector2() },
      span: { value: new THREE.Vector2() },
      fogRange: { value: new THREE.Vector2() },
      cameraNear: { value: camera.near },
      cameraFar: { value: camera.far },
      inkColor: { value: new THREE.Color(color) },
      intensity: { value: 1 },
      depthThreshold: { value: 1 },
      normalThreshold: { value: 1 },
      fadeDistance: { value: 1 },
      tAo: { value: lightPass.ao },
      tBloom: { value: lightPass.bloom },
      light: { value: new THREE.Vector4() },
      aoTint: { value: new THREE.Color() },
      curve: { value: new THREE.Vector2() },
      shadowTint: { value: new THREE.Color() },
      lightTint: { value: new THREE.Color() },
      haze: { value: new THREE.Color() },
      hazeDir: { value: new THREE.Vector4() },
      focal: { value: new THREE.Vector2() },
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
    look: LOOKS.base,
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
          (mat !== undefined && !Array.isArray(mat) && mat.transparent && !o.userData.inkSolid); // inkSolid: el agua tapa el contorno de lo que hay debajo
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

      // 3) Oclusión y resplandor.
      const look = this.look;
      lightPass.resize(colorTarget.width, colorTarget.height);
      lightPass.render(look, camera);

      // 4) Pantalla completa: bordes, luz de pantalla y revelado.
      const u = quadMaterial.uniforms;
      (u.light.value as THREE.Vector4).set(look.ao, look.bloom, look.exposure, look.vignette);
      (u.aoTint.value as THREE.Color).copy(look.aoTint);
      (u.curve.value as THREE.Vector2).set(look.contrast, look.saturation);
      (u.shadowTint.value as THREE.Color).copy(look.shadows);
      (u.lightTint.value as THREE.Color).copy(look.lights);
      (u.haze.value as THREE.Color).copy(look.haze);
      toView.copy(look.hazeDir).transformDirection(camera.matrixWorldInverse);
      (u.hazeDir.value as THREE.Vector4).set(toView.x, toView.y, toView.z, look.hazeReach);
      (u.focal.value as THREE.Vector2).set(camera.projectionMatrix.elements[0], camera.projectionMatrix.elements[5]);
      // Ancho total de la línea en texeles enteros del pase de normales (impar: un lado mide uno más).
      const total = Math.max(2, Math.floor(2 * inkConfig.thickness * renderer.getPixelRatio() * (normalTarget.width / size.x) + 1e-3));
      (u.span.value as THREE.Vector2).set(Math.floor(total / 2), Math.ceil(total / 2));
      (u.inkSize.value as THREE.Vector2).set(normalTarget.width, normalTarget.height);
      const fog = scene.fog as THREE.Fog | null;
      (u.fogRange.value as THREE.Vector2).set(fog?.near ?? 1e8, fog?.far ?? 2e8);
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
