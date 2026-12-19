# H1-01 Pista gris como datos

**Objetivo:** una Pista de prueba definida en un JSON, que la simulación puede consultar y el render dibuja en gris. Es descartable: B-01 la reemplaza más adelante.

## Hacer
1. `src/tracks/test-loop.json`: `{ "name": "test-loop", "width": 14, "points": [[x,z], ...] }`, con 10 a 14 puntos de control de un spline **cerrado** (Catmull-Rom). Trazado de ~600 m: una recta larga de largada, 2 curvas cerradas de 180°, 1 chicana en S y 2 curvas amplias. Plano (y = 0).
2. `src/sim/track.ts` (puro, sin three ni DOM):
   - `buildTrack(json)` → muestrea el spline cada ~1 m y devuelve `{ samples: {x, z, tx, tz, s}[], length, width }` (posición, tangente unitaria, distancia acumulada).
   - `queryTrack(track, x, z)` → `{ index, lateral, s }`: muestra más cercana, distancia lateral con signo al centro (+ = izquierda) y distancia recorrida. Búsqueda local a partir de un índice previo (`hint`) para que sea O(1) por paso.
   - Posición de largada: muestra 0, mirando en la dirección de la tangente.
3. `src/render/track.ts`: a partir de `samples`, una cinta (BufferGeometry) gris oscura con el ancho de la Pista, un borde de cada lado (franjas de 1 m alternando blanco y rojo cada 4 m) y una línea de largada blanca. Piso de pasto gris verdoso de 2000×2000.
4. Sacar la caja que gira y el `angle` de `SimState`. `SimState` pasa a tener `track` (resultado de `buildTrack`). Cámara fija, alta, mirando la Pista entera (temporal hasta H1-02).

## Verificación (implementador)
- `npm run build` sin errores.

## Cómo lo prueba el usuario
- `npm run dev`: se ve la Pista gris entera desde arriba, cerrada, sin cortes ni triángulos rotos, con bordes a rayas y línea de largada.
