# Estado

**Hito actual:** H1 POC manejo (H0 validado: deploy en https://sargiotti.github.io/loop/)
**Spec activa:** `docs/specs/H1-02-manejo-arcade.md`
**Próxima acción:** implementar H1-02 (implementador-pro + revisor); después H1-03 (implementador-pro + revisor).

## Hecho recientemente
- H1-01: Pista gris como datos. `src/tracks/test-loop.json` (spline cerrado de ~600 m, 14 de ancho) se muestrea en `src/sim/track.ts` (`buildTrack`, `queryTrack` con `hint`). El render (`src/render/track.ts`) dibuja cinta gris, bordes a rayas, línea de largada y piso de pasto. Cámara fija y alta. Se sacaron la caja y `angle`; `SimState` tiene `track`.
- `tsconfig.json`: `resolveJsonModule` para importar la Pista como JSON.

## Pendientes del usuario
- Al terminar H1-02 y H1-03: probar el manejo, ajustarlo en el panel (`` ` ``) y mandar "Copiar config" con feedback.
- Revisar H1-01 con `npm run dev`: forma de la Pista, bordes y largada. Si el trazado no le gusta, se ajustan los puntos del JSON.

## Bloqueos
Ninguno.

## En paralelo (sin empezar)
- A-01 Propuestas de Mundo
- B-01 Patrones de Pistas y Pista gris
