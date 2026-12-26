// Las pelotas de los amigos que están en este Hoyo (G-11): una bolita de su color con su nombre arriba. Sus Golpes llegan ya calculados y acá solo se reproducen.
import * as THREE from 'three';
import { addCss, h } from '../../ui/theme';
import { BALL_R } from '../sim/ball';
import { flightAt, flightTime } from '../sim/flight';
import type { Flight } from '../sim/flight';
import type { Hole } from '../sim/hole';
import { SEAT_COLORS } from '../ui/style';
import { trickName } from '../ui/text';
import { createTrail } from './trail';

const CSS = `
.gr{position:fixed;inset:0;z-index:4;pointer-events:none;overflow:hidden;transition:opacity .25s}
.gr span{position:absolute;left:0;top:0;will-change:transform}
.gr b{display:block;max-width:130px;padding:2px 9px 2px 8px;border-radius:8px;border-bottom:3px solid var(--c);background:rgba(255,253,249,.92);color:var(--plum);font:800 15px/1.25 var(--gf);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;box-shadow:0 3px 8px rgba(84,66,92,.25)}
.gr b.trick{max-width:230px}
.gr i{position:absolute;left:50%;top:100%;width:2px;margin-left:-1px;background:var(--c)}
.touch .gr b{max-width:84px;padding:1px 7px;font-size:12.5px}.touch .gr b.trick{max-width:176px}
`;
const LINGER = 0.9; // s que se queda a la vista donde cayó, si ya no va a estar en ese lugar

interface Rival {
  slot: number;
  root: THREE.Group;
  ball: THREE.Mesh;
  shade: THREE.Mesh;
  trail: ReturnType<typeof createTrail>;
  tag: HTMLElement;
  text: HTMLElement;
  name: string;
  stem: HTMLElement; // une el nombre con la pelota cuando tuvo que subir
  wide: number; // px del cartelito
  flight: Flight | null;
  t: number;
  rest: { x: number; z: number } | null; // dónde quedó según su último aviso; null: no está en este Hoyo
  at: THREE.Vector3;
}

export function createRivals(scene: THREE.Scene, root: HTMLElement) {
  addCss(CSS);
  const layer = h('div', 'gf gr');
  root.append(layer);
  const group = new THREE.Group();
  scene.add(group);
  const all = new Map<string, Rival>();
  const sphere = new THREE.SphereGeometry(1, 16, 12);
  const disc = new THREE.CircleGeometry(1, 16);
  const up = new THREE.Vector3(0, 0, 1);
  const n = new THREE.Vector3();
  const p = new THREE.Vector3();
  const placed: { x: number; y: number; w: number }[] = [];

  function get(key: string, slot: number, name: string): Rival {
    let r = all.get(key);
    if (!r) {
      const color = SEAT_COLORS[slot % SEAT_COLORS.length];
      const ball = new THREE.Mesh(sphere, new THREE.MeshBasicMaterial({ color }));
      ball.userData.noInk = true;
      const shade = new THREE.Mesh(disc, new THREE.MeshBasicMaterial({ color: 0x101418, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }));
      shade.renderOrder = 3;
      const trail = createTrail(90);
      trail.color.set(color);
      const g = new THREE.Group();
      g.add(ball, shade, trail.mesh);
      group.add(g);
      const [text, stem] = [h('b'), h('i')];
      const tag = h('span', '', text, stem);
      tag.style.setProperty('--c', color);
      layer.append(tag);
      r = { slot, root: g, ball, shade, trail, tag, text, name, stem, wide: 0, flight: null, t: 0, rest: null, at: new THREE.Vector3() };
      all.set(key, r);
    }
    r.name = name;
    label(r);
    return r;
  }
  // Mientras vuela un golpe especial, su nombre va al lado del de quien pegó.
  function label(r: Rival): void {
    const trick = r.flight?.trick;
    const text = trick ? `${r.name} · ${trickName(trick)}` : r.name;
    if (r.text.textContent === text) return;
    r.text.textContent = text;
    r.text.className = trick ? 'trick' : '';
    r.wide = 0;
  }
  function drop(key: string): void {
    const r = all.get(key);
    if (!r) return;
    all.delete(key);
    group.remove(r.root);
    r.tag.remove();
    (r.ball.material as THREE.Material).dispose();
    (r.shade.material as THREE.Material).dispose();
    r.trail.mesh.geometry.dispose();
    (r.trail.mesh.material as THREE.Material).dispose();
  }

  // Uno de muestra, nunca a la vista: así la placa de video ya tiene todo listo cuando vuela el primero.
  const sample = new THREE.Group();
  sample.visible = false;
  sample.add(new THREE.Mesh(sphere, new THREE.MeshBasicMaterial()), createTrail(2).mesh);
  scene.add(sample);

  return {
    // Dónde tiene quieta la pelota; null: no está en este Hoyo. Si todavía se la ve volar, espera a que caiga.
    place(key: string, slot: number, name: string, at: { x: number; z: number } | null): void {
      if (!at && !all.has(key)) return;
      get(key, slot, name).rest = at;
    },
    fly(key: string, slot: number, name: string, flight: Flight): void {
      const r = get(key, slot, name);
      Object.assign(r, { flight, t: 0, rest: null });
      label(r);
      r.trail.clear();
    },
    clear: (): void => [...all.keys()].forEach(drop),
    show(on: boolean): void {
      layer.style.visibility = on ? '' : 'hidden';
    },
    // `taken`: cartelitos de la bandera y de la caída, para no taparse con ellos.
    update(dt: number, hole: Hole, ground: (x: number, z: number) => number, camera: THREE.Camera, dim: boolean, taken: readonly ({ x: number; y: number; w: number } | null)[]): void {
      layer.style.opacity = dim ? '.25' : '';
      placed.length = 0;
      for (const r of taken) if (r) placed.push(r);
      for (const [key, r] of all) {
        let visible = true;
        const f = r.flight;
        if (f) {
          r.t += dt;
          const over = r.t - flightTime(f);
          flightAt(f, r.t, r.at);
          if (over >= 0) {
            visible = f.end === 'rest';
            // Cayó: queda donde dice su aviso, que llega al rato.
            if (r.rest || over > (f.end === 'rest' ? LINGER + 6 : LINGER)) {
              r.flight = null;
              label(r);
            }
          }
        } else if (r.rest) r.at.set(r.rest.x, hole.floor(r.rest.x, r.rest.z) + BALL_R, r.rest.z);
        else {
          drop(key);
          continue;
        }
        const flying = !!f && r.t < flightTime(f);
        const { at, ball, shade } = r;
        // Cerca del piso se apoya en el suelo que se ve, no en el de la física.
        const real = hole.height(at.x, at.z);
        const seen = ground(at.x, at.z) - real;
        const high = Math.max(0, at.y - real);
        ball.position.set(at.x, at.y + seen * (1 - Math.min(1, Math.max(0, high - 0.3) / 1.7)), at.z);
        const size = Math.max(0.05, camera.position.distanceTo(ball.position) * 0.0064);
        ball.position.y += size - BALL_R;
        ball.scale.setScalar(size);
        ball.visible = visible;
        hole.normal(at.x, at.z, n);
        const y = Math.max(0, ground(at.x, at.z), hole.decks.length ? hole.deck(at.x, at.z, at.y) : 0);
        if (y === 0) n.set(0, 1, 0);
        shade.visible = visible;
        shade.position.set(at.x + n.x * 0.02, y + n.y * 0.02, at.z + n.z * 0.02);
        shade.quaternion.setFromUnitVectors(up, n);
        shade.scale.setScalar(size * (1.15 + Math.min(2.2, high * 0.08)));
        if (flying) r.trail.push(at.x, ball.position.y, at.z);
        else r.trail.fade();
        r.trail.update(camera);

        // El nombre, arriba de la pelota; si se encima con otro, sube.
        p.copy(ball.position);
        p.y += size;
        p.project(camera);
        const on = visible && p.z < 1 && Math.abs(p.x) < 1.02 && Math.abs(p.y) < 1.02;
        r.tag.style.display = on ? '' : 'none';
        if (!on) continue;
        r.wide ||= r.tag.offsetWidth;
        const x = Math.min(innerWidth - r.wide / 2 - 4, Math.max(r.wide / 2 + 4, (p.x + 1) * 0.5 * innerWidth));
        const low = (1 - p.y) * 0.5 * innerHeight - 7;
        let py = low;
        for (let i = 0; i < placed.length; i++) {
          const o = placed[i];
          if (Math.abs(o.x - x) < (o.w + r.wide) / 2 + 3 && Math.abs(o.y - py) < 29) {
            py = o.y - 30;
            i = -1;
          }
        }
        placed.push({ x, y: py, w: r.wide });
        r.stem.style.height = `${Math.round(low - py)}px`;
        r.tag.style.transform = `translate(${x.toFixed(1)}px,${py.toFixed(1)}px) translate(-50%,-100%)`;
      }
    },
  };
}
export type Rivals = ReturnType<typeof createRivals>;
