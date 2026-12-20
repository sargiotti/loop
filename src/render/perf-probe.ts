import type * as THREE from 'three';

// Sonda de rendimiento (solo DEV, `?perf`): mide cada render y anota los frames lentos y los programas de
// shader que aparecen durante la Carrera. Resultado en `window.__perf` (lo lee una herramienta de captura).
export interface PerfLog {
  frames: number;
  slow: { frame: number; ms: number; x: number; z: number; programs: number; newPrograms: string[]; textures: number; calls: number; tris: number }[];
  programsAtStart: number;
  programs: number;
  maxMs: number;
  totalMs: number;
  t0: number;
  marks: Record<string, number>;
}

export function createPerfProbe(renderer: THREE.WebGLRenderer): { begin(): void; end(x: number, z: number): void; mark(name: string): void } {
  const log: PerfLog = { frames: 0, slow: [], programsAtStart: -1, programs: 0, maxMs: 0, totalMs: 0, t0: performance.now(), marks: {} };
  (window as unknown as { __perf: PerfLog }).__perf = log;
  (window as unknown as { __renderer: THREE.WebGLRenderer }).__renderer = renderer;
  let t = 0;
  let known = new Set<string>();
  let texCount = 0;
  return {
    mark(name: string): void {
      log.marks[name] = log.frames;
    },
    begin(): void {
      renderer.info.autoReset = false;
      renderer.info.reset();
      t = performance.now();
    },
    end(x: number, z: number): void {
      const ms = performance.now() - t;
      const progs = renderer.info.programs ?? [];
      if (log.programsAtStart < 0 && progs.length > 0) {
        log.programsAtStart = progs.length;
        known = new Set(progs.map((p) => p.cacheKey));
      }
      const fresh = progs.filter((p) => !known.has(p.cacheKey));
      for (const p of fresh) known.add(p.cacheKey);
      const tex = renderer.info.memory.textures;
      if (log.frames > 0 && (ms > 50 || fresh.length > 0 || tex > texCount)) {
        log.slow.push({ frame: log.frames, ms: Math.round(ms), x: Math.round(x), z: Math.round(z), programs: progs.length, newPrograms: fresh.map((p) => p.cacheKey), textures: tex, calls: renderer.info.render.calls, tris: renderer.info.render.triangles });
      }
      texCount = tex;
      log.frames++;
      log.programs = progs.length;
      log.maxMs = log.frames > 1 ? Math.max(log.maxMs, ms) : 0;
      log.totalMs += ms;
    },
  };
}
