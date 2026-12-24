// Cielo de verano, volcán al fondo y la luz de pantalla de la playa.
import * as THREE from 'three';
import { LOOKS } from '../../../render/light-pass';
import type { Look } from '../../../render/light-pass';
import type { Stage } from '../stage';
import { loadKit, shared, SUN } from './kit';

// Mediodía: claro, sombras celestes y sol apenas tibio.
export const BEACH_LOOK: Look = {
  ...LOOKS.bahia, ao: 0.55, aoTint: new THREE.Color(0.16, 0.22, 0.3), bloom: 0.3, threshold: 1.45, exposure: 1.02, contrast: 0.22, saturation: 1.17, vignette: 0.08,
  shadows: new THREE.Color(0.47, 0.495, 0.575), lights: new THREE.Color(0.515, 0.503, 0.478), // sombra azul violeta, luz tibia
  haze: new THREE.Color(1, 0.94, 0.8).multiplyScalar(0.05), hazeDir: new THREE.Vector3(-0.5, 0.35, -0.6).normalize(), hazeReach: 420,
};

// Uno solo para toda la Ronda: sigue a la cámara. Se pide junto con el juego de piezas, así ya está cuando se elige la Pista.
export function createSky(): THREE.Mesh {
  void loadKit();
  const mat = new THREE.MeshBasicMaterial({ color: 0x8fd0f2, side: THREE.BackSide, fog: false, depthWrite: false });
  const g = new THREE.SphereGeometry(2400, 48, 64); // la altura entra con raíz: hacen falta más filas cerca del horizonte
  const [p, uv] = [g.attributes.position, g.attributes.uv];
  // La pintura va del horizonte al cenit y da dos vueltas: las nubes conservan su forma.
  for (let i = 0; i < p.count; i++) uv.setXY(i, uv.getX(i) * 2, Math.sqrt(Math.max(0, Math.asin(p.getY(i) / 2400) / (Math.PI / 2))));
  new THREE.TextureLoader().load(`${import.meta.env.BASE_URL}models/golf/cielo.webp`, (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.generateMipmaps = false;
    t.minFilter = THREE.LinearFilter;
    mat.map = t;
    mat.color.set(0xffffff);
    mat.needsUpdate = true;
  });
  const sky = new THREE.Mesh(g, mat);
  sky.renderOrder = 1; // después de lo opaco: solo pinta donde quedó cielo a la vista
  sky.userData.noInk = true;
  return sky;
}

let sky: THREE.Mesh | null = null;
export function beachStage(): Stage {
  SUN.set(-60, 95, 40).normalize();
  return {
    sky: (sky ??= shared(createSky())), sun: SUN, sunColor: 0xfff0d4, sunPower: 2.9, skyLight: 0xcfe9ff, groundLight: 0xf0e2c0, fill: 1.45, fog: 0xcdeef5, fogNear: 200, fogFar: 1700, ink: 0x2a1c3a, look: BEACH_LOOK, place: 'beach', night: 0,
  };
}

// El volcán, solo de fondo: laderas con quebradas en dos tonos, faldas de selva y la bruma del mar comiéndole la base.
let cone: THREE.Mesh | null = null;
export function volcano(x: number, z: number): THREE.Mesh {
  if (!cone) {
    const [rings, around] = [20, 132];
    const wave = (a: number, k: number, s: number): number => Math.sin(a * k + s) * 0.6 + Math.sin(a * (k * 2 + 1) + s * 2.3) * 0.4;
    const [pos, col, idx]: number[][] = [[], [], []];
    const [rock, warm, forest, meadow, shore, c] = [0x9a90a8, 0xb9a3a4, 0x4f9e7a, 0x86c47a, 0xf3ead6, 0].map((h) => new THREE.Color(h));
    for (let i = 0; i <= rings; i++) {
      for (let j = 0; j <= around; j++) {
        const a = (j / around) * Math.PI * 2;
        const t = i / rings; // 0 = fondo de la boca, 1 = costa
        const u = Math.max(0, (t - 0.1) / 0.9);
        const gully = Math.abs(wave(a + 0.25 * Math.sin(u * 5), 9, 1.3)); // lomos anchos y zanjas angostas que bajan
        const deep = Math.sin(Math.min(1, u * 1.1) * Math.PI);
        const r = t < 0.1 ? (t / 0.1) * 46 : 46 + 340 * u ** 1.3 * (1 + 0.12 * wave(a, 2, 0.4));
        const rim = 214 + 16 * wave(a, 2, 2.1);
        const y = t < 0.1 ? rim - 30 * (1 - t / 0.1) : rim * (1 - u) ** 1.6 + (gully - 0.5) * 34 * deep - 2;
        pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
        const green = THREE.MathUtils.smoothstep(u + (0.5 - gully) * 0.3, 0.34, 0.44);
        c.copy(rock).lerp(warm, THREE.MathUtils.clamp(gully * 1.3 - 0.3, 0, 1)).lerp(forest, green).lerp(meadow, green * THREE.MathUtils.smoothstep(gully, 0.45, 0.7) * 0.7).lerp(shore, THREE.MathUtils.smoothstep(u, 0.97, 0.985));
        col.push(c.r, c.g, c.b);
        if (i && j) {
          const k = i * (around + 1) + j;
          const b = k - around - 1;
          idx.push(b - 1, b, k - 1, b, k, k - 1);
        }
      }
    }
    const g = shared(new THREE.BufferGeometry());
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    cone = new THREE.Mesh(g, shared(new THREE.ShaderMaterial({
      side: THREE.DoubleSide, vertexColors: true,
      vertexShader: 'varying vec3 vC, vN; varying float vY; void main() { vC = color; vN = normal; vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vC, vN; varying float vY;
void main() {
  float lit = smoothstep(0.08, 0.14, dot(normalize(vN), normalize(vec3(-60.0, 60.0, 40.0))) - 0.45);
  vec3 c = vC * mix(vec3(0.44, 0.52, 0.80), vec3(1.08, 1.05, 0.98), lit);
  gl_FragColor = vec4(mix(c, vec3(0.42, 0.78, 0.95), mix(0.78, 0.40, smoothstep(0.0, 130.0, vY))), 1.0);
  #include <colorspace_fragment>
}`,
    })));
    cone.userData.noInk = true;
    cone.name = 'volcan';
  }
  cone.position.set(x, 0, z);
  return cone;
}
