# H1-03 Derrape y Mini-turbo

**Objetivo:** la mecánica central. Rebanada crítica: implementador-pro + revisor. Parámetros nuevos en `kartConfig` y en el panel.

## Reglas (en `src/sim/kart.ts`)
1. **Entrar:** `drift` presionado + `|steer| > 0.3` + velocidad > `driftMinSpeed` (10 m/s) + sobre la Pista → empieza el Derrape. La dirección (izquierda o derecha) queda fija según el signo de `steer` en ese momento. Pequeño salto visual (hop) solo en el render.
2. **Durante:** el kart gira siempre hacia la dirección fija. `steer` regula cuánto: hacia adentro = `driftTurnMax` (2.4 rad/s), hacia afuera = `driftTurnMin` (0.8 rad/s), neutro = intermedio. La orientación visual del kart se abre `driftVisualAngle` (0.35 rad) respecto de la dirección de avance. El agarre lateral baja a `driftGrip` (3).
3. **Carga:** se acumula con el tiempo en Derrape, más rápido girando hacia adentro (×1.5) que hacia afuera (×0.6). Tres niveles con umbrales `driftLevels: [0.7, 1.4, 2.3]` s de carga.
4. **Salir:** soltar `drift` → si hay nivel ≥ 1, Mini-turbo: `boostSpeed` (+8 m/s sobre `maxSpeed`) durante `boostTime: [0.5, 0.9, 1.4]` s según el nivel, y después vuelve suavemente a `maxSpeed`. Salirse de la Pista o bajar de `driftMinSpeed` cancela el Derrape sin Mini-turbo.
5. Estado expuesto para el render: `drifting`, `driftDir`, `driftLevel` (0 a 3), `boostTimeLeft`.

## Render
- Durante el Derrape: chispas simples (Points o pequeños quads) en las ruedas traseras, con un color distinto por nivel, configurable en `src/render/` (nivel 1 frío, nivel 2 cálido, nivel 3 intenso). Sin chispas en el nivel 0.
- Durante el Mini-turbo: FOV +6° y una llama simple detrás del kart.

## Verificación (implementador)
- `npm run build` sin errores.
- Un test mínimo en `src/sim/kart.test.ts` (vitest): con un Derrape de 2.5 s hacia adentro se llega al nivel 3, y al soltar, la velocidad supera `maxSpeed`.

## Cómo lo prueba el usuario
- Derrapar en las curvas cerradas de 180°: se ven los 3 niveles de chispas, el Mini-turbo empuja de forma notoria, y derrapar bien es más rápido que tomar la curva sin derrapar. Ajustar en el panel y mandar "Copiar config" con tu feedback.
