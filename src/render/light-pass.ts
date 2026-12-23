import * as THREE from 'three';
import { quality } from './quality';

// Luz de pantalla (L-01): oclusión en rincones y contactos, y resplandor de lo que brilla. Usa la profundidad y las normales
// que el pase de tinta ya dibujó. `Look`: cómo se compone todo en cada Pista (lo aplica el pase de tinta).
export interface Look {
  ao: number; // 0..1, cuánto oscurecen los rincones
  aoTint: THREE.Color; // color de lo ocluido: nunca negro puro
  bloom: number; // fuerza del resplandor
  threshold: number; // luz a partir de la cual algo resplandece
  exposure: number;
  contrast: number; // 0 = sin curva
  saturation: number;
  shadows: THREE.Color; // tinte de las sombras (gris medio = neutro)
  lights: THREE.Color; // tinte de las luces
  haze: THREE.Color; // luz dispersa en el aire mirando hacia `hazeDir`
  hazeDir: THREE.Vector3;
  hazeReach: number; // m en los que el aire se llena de luz
  vignette: number;
}

const base = (): Look => ({
  ao: 0.7, aoTint: new THREE.Color(0.12, 0.1, 0.12), bloom: 0, threshold: 1, exposure: 1, contrast: 0, saturation: 1,
  shadows: new THREE.Color(0.5, 0.5, 0.5), lights: new THREE.Color(0.5, 0.5, 0.5),
  haze: new THREE.Color(0, 0, 0), hazeDir: new THREE.Vector3(0, 1, 0), hazeReach: 200, vignette: 0,
});
export const LOOKS = {
  base: base(),
  // Atardecer entre humo: sol bajo y cálido, sombras frías.
  nave: {
    ...base(), ao: 0.85, aoTint: new THREE.Color(0.1, 0.075, 0.09), bloom: 0.42, threshold: 1.35, exposure: 1.22, contrast: 0.24, saturation: 1.05,
    shadows: new THREE.Color(0.485, 0.5, 0.545), lights: new THREE.Color(0.52, 0.503, 0.462),
    haze: new THREE.Color(1.0, 0.42, 0.12).multiplyScalar(0.3), hazeDir: new THREE.Vector3(-0.55, 0.12, 0.45).normalize(), hazeReach: 190, vignette: 0.22,
  } as Look,
  // Noche de neón: luna fría, resplandor fuerte.
  kuro: {
    ...base(), ao: 0.8, aoTint: new THREE.Color(0.05, 0.04, 0.12), bloom: 0.42, threshold: 1.3, exposure: 1.06, contrast: 0.34, saturation: 1.05,
    shadows: new THREE.Color(0.46, 0.48, 0.58), lights: new THREE.Color(0.53, 0.5, 0.49),
    haze: new THREE.Color(0.75, 0.16, 0.6).multiplyScalar(0.22), hazeDir: new THREE.Vector3(0.6, 0.05, 0.75).normalize(), hazeReach: 260, vignette: 0.26,
  } as Look,
  // Mediodía de verano: claro y saturado, sombras celestes.
  bahia: {
    ...base(), ao: 0.6, aoTint: new THREE.Color(0.16, 0.2, 0.3), bloom: 0.3, threshold: 1.45, exposure: 1.0, contrast: 0.2, saturation: 1.12,
    shadows: new THREE.Color(0.48, 0.505, 0.55), lights: new THREE.Color(0.508, 0.503, 0.485),
    haze: new THREE.Color(1.0, 0.9, 0.65).multiplyScalar(0.1), hazeDir: new THREE.Vector3(0.52, 0.2, -0.42).normalize(), hazeReach: 300, vignette: 0.12,
  } as Look,
  // Mañana de selva y cueva de cristales: sol dorado, sombras turquesas. La ambientación mueve exposición y bruma al entrar.
  isla: {
    ...base(), ao: 0.95, aoTint: new THREE.Color(0.06, 0.1, 0.16), bloom: 0.5, threshold: 1.15, exposure: 1.06, contrast: 0.3, saturation: 1.12,
    shadows: new THREE.Color(0.465, 0.505, 0.55), lights: new THREE.Color(0.525, 0.505, 0.465),
    haze: new THREE.Color(1.0, 0.78, 0.42).multiplyScalar(0.2), hazeDir: new THREE.Vector3(0.5, 0.3, 0.34).normalize(), hazeReach: 220, vignette: 0.24,
  } as Look,
};

const VERT = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

// Oclusión: puntos en espiral alrededor de cada píxel; los que asoman por encima de su plano le tapan luz. Guarda (luz, distancia).
const AO = /* glsl */ `
uniform sampler2D tNormal;
uniform sampler2D tDepth;
uniform vec2 focal;
uniform vec2 clip;
varying vec2 vUv;
const float R = 2.2; // m
float viewZ(vec2 uv) {
  float zn = texture2D(tDepth, uv).x * 2.0 - 1.0;
  return 2.0 * clip.x * clip.y / (clip.y + clip.x - zn * (clip.y - clip.x));
}
vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * z / focal, -z); }
void main() {
  vec3 p = viewPos(vUv);
  float z = -p.z;
  if (z > 110.0) { gl_FragColor = vec4(1.0, z, 0.0, 1.0); return; }
  vec3 n = normalize(texture2D(tNormal, vUv).xyz * 2.0 - 1.0);
  vec2 reach = min(R / z, 0.32) * focal * 0.5;
  float a = 6.28318 * fract(52.9829189 * fract(dot(floor(gl_FragCoord.xy), vec2(0.06711056, 0.00583715))));
  float sum = 0.0;
  for (int i = 0; i < SAMPLES; i++) {
    float r = (float(i) + 0.5) / float(SAMPLES);
    vec3 v = viewPos(vUv + vec2(cos(a), sin(a)) * reach * r * sqrt(r)) - p;
    a += 2.39996;
    float d2 = dot(v, v);
    sum += max(0.0, dot(v, n) - 0.025 - 0.004 * z) / sqrt(d2 + 0.01) * max(0.0, 1.0 - d2 / (R * R));
  }
  float ao = clamp(1.0 - 2.3 * sum / float(SAMPLES), 0.0, 1.0);
  gl_FragColor = vec4(mix(ao, 1.0, smoothstep(50.0, 110.0, z)), z, 0.0, 1.0);
}`;

// Promedio de 4 x 4 que no cruza saltos de distancia.
const AO_BLUR = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  float z = texture2D(tMap, vUv).y;
  float s = 0.0, w = 0.0;
  for (int y = 0; y < 4; y++) for (int x = 0; x < 4; x++) {
    vec2 q = texture2D(tMap, vUv + (vec2(float(x), float(y)) - 1.5) * texel).xy;
    float k = max(0.001, 1.0 - abs(q.y - z) / (0.06 * z + 0.05));
    s += q.x * k;
    w += k;
  }
  gl_FragColor = vec4(s / w, z, 0.0, 1.0);
}`;

const DOWN = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 texel;
uniform float threshold;
varying vec2 vUv;
vec3 tap(vec2 o) {
  vec3 c = min(texture2D(tMap, vUv + o * texel).rgb, vec3(6.0));
  if (threshold <= 0.0) return c;
  float m = max(c.r, max(c.g, c.b));
  return c * smoothstep(threshold, threshold + 0.6, m);
}
void main() { gl_FragColor = vec4(0.25 * (tap(vec2(-1.0)) + tap(vec2(1.0, -1.0)) + tap(vec2(-1.0, 1.0)) + tap(vec2(1.0))), 1.0); }`;

const UP = /* glsl */ `
uniform sampler2D tMap;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = 4.0 * texture2D(tMap, vUv).rgb;
  for (int i = 0; i < 4; i++) {
    float s = i < 2 ? -1.0 : 1.0;
    vec2 e = mod(float(i), 2.0) < 0.5 ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
    c += 2.0 * texture2D(tMap, vUv + s * e * texel).rgb;
    c += texture2D(tMap, vUv + (s * e + s * vec2(-e.y, e.x)) * texel).rgb;
  }
  gl_FragColor = vec4(c / 16.0, 1.0);
}`;

export interface LightPass {
  readonly ao: THREE.Texture | null;
  readonly bloom: THREE.Texture;
  resize(w: number, h: number): void;
  render(look: Look, camera: THREE.PerspectiveCamera): void;
}

export function createLightPass(renderer: THREE.WebGLRenderer, color: THREE.Texture, normal: THREE.Texture, depth: THREE.Texture): LightPass {
  const low = quality.level === 'low';
  const target = (): THREE.WebGLRenderTarget => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, extra: THREE.ShaderMaterialParameters = {}): THREE.ShaderMaterial =>
    new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra });
  const aoRaw = low ? null : target(); // en celular no hay oclusión: queda la sombra de contacto
  const aoSoft = low ? null : target();
  const mips = Array.from({ length: low ? 3 : 4 }, target);
  const first = 4; // el primer nivel del resplandor, en fracción de la pantalla
  const aoMat = material(AO, { tNormal: { value: normal }, tDepth: { value: depth }, focal: { value: new THREE.Vector2() }, clip: { value: new THREE.Vector2() } }, { defines: { SAMPLES: 7 } });
  const blurMat = material(AO_BLUR, { tMap: { value: aoRaw?.texture ?? null }, texel: { value: new THREE.Vector2() } });
  const downMat = material(DOWN, { tMap: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } });
  const upMat = material(UP, { tMap: { value: null }, texel: { value: new THREE.Vector2() } }, { blending: THREE.AdditiveBlending, transparent: true });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), aoMat);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget): void => {
    quad.material = m;
    renderer.setRenderTarget(to);
    renderer.render(scene, flat);
  };
  let width = 0;
  let height = 0;
  return {
    ao: aoSoft?.texture ?? null,
    bloom: mips[0].texture,
    resize(w, h): void {
      if (w === width && h === height) return;
      width = w;
      height = h;
      for (const t of [aoRaw, aoSoft]) t?.setSize(Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(h / 3)));
      mips.forEach((t, i) => t.setSize(Math.max(1, Math.round(w / (first << i))), Math.max(1, Math.round(h / (first << i)))));
    },
    render(look, camera): void {
      const auto = renderer.autoClear;
      renderer.autoClear = false; // cada pase tapa todo su destino, o suma sobre lo que ya hay
      if (aoRaw && aoSoft && look.ao > 0) {
        const e = camera.projectionMatrix.elements;
        aoMat.uniforms.focal.value.set(e[0], e[5]);
        aoMat.uniforms.clip.value.set(camera.near, camera.far);
        draw(aoMat, aoRaw);
        blurMat.uniforms.texel.value.set(1 / aoRaw.width, 1 / aoRaw.height);
        draw(blurMat, aoSoft);
      }
      if (look.bloom > 0) {
        let from: THREE.Texture = color;
        let w = width;
        let h = height;
        mips.forEach((t, i) => {
          downMat.uniforms.tMap.value = from;
          downMat.uniforms.texel.value.set(1 / w, 1 / h);
          downMat.uniforms.threshold.value = i === 0 ? look.threshold : 0;
          draw(downMat, t);
          from = t.texture;
          w = t.width;
          h = t.height;
        });
        for (let i = mips.length - 1; i > 0; i--) {
          upMat.uniforms.tMap.value = mips[i].texture;
          upMat.uniforms.texel.value.set(1 / mips[i].width, 1 / mips[i].height);
          draw(upMat, mips[i - 1]);
        }
      }
      renderer.autoClear = auto;
    },
  };
}
