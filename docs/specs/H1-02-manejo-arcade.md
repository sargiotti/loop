# H1-02 Manejo arcade + cámara + panel de ajuste

**Objetivo:** manejar un kart (caja de 1.6×0.8×2.4 m) por la Pista gris con teclado y ajustar el manejo en vivo. Rebanada crítica: implementador-pro + revisor. Ver ADR 0001.

## Hacer
1. `src/sim/kartConfig.ts`: objeto mutable `kartConfig` con todos los parámetros (m, s, rad). Valores iniciales: `maxSpeed 28`, `accel 16`, `brake 30`, `reverseMax 8`, `drag 0.4`, `steerRate 2.2` (rad/s a baja velocidad), `steerAtMax 0.9` (factor de giro a maxSpeed), `grip 8` (amortiguación de velocidad lateral, 1/s), `offTrackMaxSpeed 12`, `wallBounce 0.3`.
2. `src/sim/kart.ts` (puro): estado `{ x, z, heading, vx, vz, trackHint }` y `stepKart(kart, input, track, cfg, dt)`.
   - `input = { throttle: 0|1, brake: 0|1, steer: -1..1, drift: boolean }` (`drift` se usa en H1-03).
   - Velocidad separada en componentes hacia adelante y lateral; la lateral se amortigua con `grip`. El giro escala con la velocidad (sin velocidad no gira) y se reduce hacia `steerAtMax`. Con marcha atrás, el giro se invierte.
   - Fuera de la Pista (`|lateral| > width/2`): `maxSpeed` baja a `offTrackMaxSpeed` (frenado suave, no instantáneo).
   - Pared invisible en `|lateral| > width/2 + 4`: reposicionar sobre el límite y reflejar la componente normal de la velocidad × `wallBounce`.
   - Sin aleatoriedad, sin `Date.now`, solo `dt`.
3. `src/input/keyboard.ts`: W/↑ acelerar, S/↓ frenar o ir marcha atrás, A/D y ←/→ girar, Shift o Espacio para Derrape. Devuelve un `input` por paso.
4. Cámara de persecución en `src/render/camera.ts`: detrás y arriba del kart (6 m atrás, 2.5 m arriba), con suavizado exponencial de posición y orientación; el FOV sube un poco con la velocidad (60° → 68°).
5. Panel de ajuste con `lil-gui` (nueva dependencia), que se muestra y oculta con la tecla `` ` ``: un slider por cada parámetro de `kartConfig`, más un botón **"Copiar config"** que copia el JSON al portapapeles y un botón **"Reset"**.
6. Overlay: velocidad en km/h, debajo de los fps.

## Verificación (implementador)
- `npm run build` sin errores.

## Cómo lo prueba el usuario
1. Recorrer la Pista: acelera, frena, gira con más precisión a baja velocidad y menos a alta, se frena en el pasto y rebota en las paredes.
2. Abrir el panel con `` ` ``, tocar los parámetros hasta que se sienta bien y mandarle al orquestador el JSON de "Copiar config" con tu feedback.
