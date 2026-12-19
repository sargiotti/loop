# Guía de assets 3D (rendimiento)

Objetivo: 60 fps en una PC media y 30+ en un celular de gama media, con 8 Corredores en pantalla. Ante la duda, gana el rendimiento.

## Presupuestos (escena completa, en el peor momento)
| | PC | Móvil |
|---|---|---|
| Triángulos visibles | ≤ 500k | ≤ 150k |
| Draw calls | ≤ 300 | ≤ 100 |
| Memoria de texturas | ≤ 256 MB | ≤ 96 MB |
| Descarga inicial | ≤ 15 MB | ≤ 15 MB |

## Por asset
| Asset | Triángulos (LOD0) | Textura máxima |
|---|---|---|
| Kart + Corredor | 8–12k | 1024² (un atlas) |
| Prop chico | ≤ 1k | compartida (atlas) |
| Prop grande o edificio | ≤ 5k | 512–1024² |
| Tramo de Pista (por chunk) | ≤ 20k | atlas del Mundo |

## Reglas
- **Formato:** glTF binario (`.glb`), con geometría comprimida por meshopt y texturas en KTX2 (Basis). Nada de PNG/JPG en el juego.
- **Materiales:** pocos y compartidos. Un atlas de texturas por Mundo, con color por vértice o paleta donde se pueda. El estilo caricatura se presta a texturas chicas y planas.
- **Instancing:** los props repetidos (conos, vallas, árboles, público) se dibujan con `InstancedMesh`. Nunca como copias de malla.
- **LOD:** 2–3 niveles para karts y props grandes. Lo lejano puede ser un billboard o impostor.
- **Iluminación:** horneada (lightmap o AO por vértice) en el escenario estático. Luces dinámicas solo para lo imprescindible, y sombras en tiempo real solo para los karts.
- **Pista:** se divide en chunks para hacer frustum culling. La colisión usa una malla simplificada separada de la visual.
- **Escala y ejes:** 1 unidad = 1 metro, Y hacia arriba, el frente del kart en −Z, el pivote en la base.
- **Texturas:** potencias de 2, con mipmaps, de 1024² como máximo salvo excepciones justificadas en la Biblia de arte.
- **Medir antes de agregar una capa visual:** cada capa de H7+ se justifica con fps medidos en PC y en móvil.
