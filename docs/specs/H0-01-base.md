# H0-01 base

**Objetivo:** proyecto Vite + TypeScript + Three.js con la estructura acordada, que muestre una escena 3D mínima y se publique en GitHub Pages en cada push a `main`.

## Hacer
1. `npm create vite` con plantilla `vanilla-ts` en la raíz del repo (sin pisar `CLAUDE.md`, `CONTEXT.md` ni `docs/`). Dependencias: `three`, `@types/three`. Nada más por ahora.
2. `vite.config.ts` con `base: '/loop/'`.
3. Estructura (archivos mínimos, sin lógica de más):
   - `src/main.ts`: arranca el render y el loop.
   - `src/sim/loop.ts`: loop de paso fijo a 60 Hz (acumulador) que llama a `step(dt)`, desacoplado del render. Sin imports de `three` ni del DOM.
   - `src/render/scene.ts`: renderer de Three.js (`WebGLRenderer` por ahora), cámara en perspectiva, luz direccional y ambiente, un plano gris de piso y una caja que representa al kart. Ajusta el tamaño al redimensionar la ventana.
   - `src/net/README.md`: una línea: "Capa de red P2P (ADR 0002), llega en H3".
   - `src/ui/strings.ts`: objeto `{ en: {...}, es: {...} }` con `title: 'Loop'` y un helper `t(key)`, inglés por defecto.
4. La caja gira usando el estado de la simulación (un ángulo que actualiza `step`), no el delta del render. Así se prueba que sim y render están separados.
5. Overlay HTML chico arriba a la izquierda con `t('title')` y los fps.
6. `.github/workflows/deploy.yml`: en cada push a `main` → `npm ci`, `npm run build`, deploy de `dist/` con `actions/upload-pages-artifact` y `actions/deploy-pages`.
7. `.gitignore` con `node_modules`, `dist`.

## Verificación (implementador)
- `npm run build` sin errores.

## Cómo lo prueba el usuario
1. `npm install && npm run dev`: se ve el piso gris, la caja girando y "Loop" con los fps.
2. Después del push (con Pages activado en Settings → Pages → Source: GitHub Actions), entrar a https://sargiotti.github.io/loop/ y ver lo mismo.
