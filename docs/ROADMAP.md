# Hoja de ruta

Cada hito termina cuando el usuario prueba el deploy y valida el criterio. Las rebanadas (`docs/specs/`) se listan bajo su hito a medida que se escriben.

## H0 Base: hay una URL pública con una escena 3D
- [x] H0-01 base: Vite + TS + Three.js, estructura de carpetas, deploy en GitHub Pages

## H1 POC manejo: manejar y derrapar ya se siente bien
1 kart, 1 Pista gris (definida como datos), Derrape y Mini-turbo, cámara, teclado.
- [ ] H1-01 Pista gris como datos (implementador)
- [ ] H1-02 manejo arcade, cámara y panel de ajuste (implementador-pro + revisor)
- [ ] H1-03 Derrape y Mini-turbo (implementador-pro + revisor)

## H2 Carrera: se puede correr una Carrera única completa solo
Largada, vueltas, posiciones, llegada, resultados.

## H3 Online: corrés con un amigo desde otra casa
Sala con Invitación, nombres, de 2 a 8 Jugadores, Espectador. P2P (ADR 0002). Si se va el Anfitrión, la Sala termina.

## H4 Ítems: los Ítems cambian el resultado de una Carrera
3 Ítems básicos (ataque, defensa, velocidad) y cajas en la Pista.

## H5 Bots + Torneo: un Torneo completo con Bots
Bots opcionales, Bot de reemplazo, Torneo de 4 Carreras con Puntos.

## H6 Móvil: se puede jugar una Carrera en el celular
Pad táctil y botones.

## H7+ Capas visuales: calidad PS3/Switch, de a una capa
Assets de Forma, iluminación, postprocesado, partículas, audio (fuente a decidir).

## Paralelo A: Arte
- [ ] A-01 3 Propuestas de Mundo (disenador-conceptual)
- [ ] A-02 Biblia de arte del Mundo aprobado
- [ ] A-03 Pipeline de Forma y primer kart modelado

## Paralelo B: Niveles
- [ ] B-01 Catálogo de patrones de Pistas clásicas y Pista gris de prueba (disenador-de-niveles)
- [ ] B-02 Primera Pista temática (requiere A-02)

## Después de la v1 (no planificado)
Estadísticas distintas por kart o personaje, migración de Anfitrión, personajes orgánicos.
