import * as THREE from 'three';
import { liveMaterial } from './live-model';
import type { LiveKind } from './live-model';

// Reparto de piezas repetidas de Bahía Coral (M-00): cada pieza se agrupa por zona y cada grupo es un InstancedMesh, que
// se apaga al quedar lejos. Con `far`, los grupos lejanos usan la versión liviana.

export interface PropOpts { kind: LiveKind; maxD: number; far?: THREE.BufferGeometry; farD?: number; shadow?: boolean; span?: number; double?: boolean }
interface Prop { geo: THREE.BufferGeometry; o: PropOpts; items: { m: THREE.Matrix4; x: number; z: number; tint: THREE.Color | null }[] }

export class Props {
  readonly group = new THREE.Group();
  private readonly props = new Map<string, Prop>();
  private readonly mats = new Map<string, THREE.MeshToonMaterial>();
  private readonly groups: { near: THREE.InstancedMesh; far: THREE.InstancedMesh | null; x: number; z: number; r: number; o: PropOpts }[] = [];

  private readonly clock: { value: number };
  constructor(clock: { value: number }) { this.clock = clock; }

  define(name: string, geo: THREE.BufferGeometry | null, o: PropOpts): void {
    if (geo) this.props.set(name, { geo, o, items: [] });
  }
  has(name: string): boolean { return this.props.has(name); }

  add(name: string, x: number, y: number, z: number, yaw: number, scale: number | [number, number, number] = 1, tint: THREE.Color | null = null, tilt = 0): void {
    const s = typeof scale === 'number' ? new THREE.Vector3(scale, scale, scale) : new THREE.Vector3(...scale);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, yaw, 0, 'YXZ'));
    this.props.get(name)?.items.push({ m: new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, s), x, z, tint });
  }

  material(kind: LiveKind, double: boolean): THREE.MeshToonMaterial {
    const key = `${kind}${double ? 2 : ''}`;
    let m = this.mats.get(key);
    if (!m) {
      m = liveMaterial(kind, this.clock);
      if (double) m.side = (m.userData.inkNormal as THREE.Material).side = THREE.DoubleSide;
      this.mats.set(key, m);
    }
    return m;
  }

  build(): void {
    for (const [name, p] of this.props) {
      const span = p.o.span ?? 130;
      const cells = new Map<string, Prop['items']>();
      for (const it of p.items) {
        const key = `${Math.floor(it.x / span)},${Math.floor(it.z / span)}`;
        (cells.get(key) ?? cells.set(key, []).get(key)!).push(it);
      }
      const mat = this.material(p.o.kind, p.o.double ?? false);
      for (const items of cells.values()) {
        const near = new THREE.InstancedMesh(p.geo, mat, items.length);
        items.forEach((it, i) => {
          near.setMatrixAt(i, it.m);
          if (it.tint) near.setColorAt(i, it.tint);
        });
        near.name = name;
        near.castShadow = p.o.shadow ?? false;
        near.receiveShadow = true;
        near.computeBoundingSphere();
        const c = near.boundingSphere!;
        let far: THREE.InstancedMesh | null = null;
        if (p.o.far) {
          far = new THREE.InstancedMesh(p.o.far, mat, items.length);
          far.instanceMatrix = near.instanceMatrix;
          far.boundingSphere = c.clone();
          far.name = name;
          far.visible = false;
          this.group.add(far);
        }
        this.group.add(near);
        this.groups.push({ near, far, x: c.center.x, z: c.center.z, r: c.radius, o: p.o });
      }
    }
  }

  // Con `all` todo queda visible: para la primera imagen, que compila los shaders.
  update(x: number, z: number, all: boolean): void {
    for (const g of this.groups) {
      const d = Math.hypot(g.x - x, g.z - z) - g.r;
      const far = !!g.far && !all && d > (g.o.farD ?? 90);
      g.near.visible = all || (d < g.o.maxD && !far);
      if (g.far) g.far.visible = all || (far && d < g.o.maxD);
    }
  }

  dispose(): void {
    this.mats.forEach((m) => m.dispose());
    this.groups.forEach((g) => { g.near.dispose(); g.far?.dispose(); });
  }
}
