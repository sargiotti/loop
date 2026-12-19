# Loop — instrucciones para agentes

Juego de karts original en el navegador. Todo el idioma de dominio está en `CONTEXT.md`: usá esos términos.

## Al empezar una sesión
1. Leé `docs/STATUS.md` (dónde estamos y cuál es la próxima acción).
2. Leé solo la spec activa que indica STATUS (`docs/specs/...`). No leas más salvo que la spec lo pida.

## Al terminar una rebanada
- Commit con el id de la spec (por ejemplo `H1-02: derrape`). Una rebanada, un commit.
- Actualizá `docs/STATUS.md` (máximo 30 líneas, sin historia) y marcá la rebanada en `docs/ROADMAP.md`.

## Reglas
- Specs de hasta ~60 líneas, cada una con pasos que el usuario pueda probar a mano.
- Tests y tipado: lo mínimo necesario. El "feel" lo valida el usuario jugando.
- `src/sim` no importa Three.js ni el DOM: simulación de paso fijo que recibe controles.
- Textos de la interfaz solo en `src/ui/strings.ts` (en inglés por defecto, también en español).
- Assets 3D: seguir `docs/art/asset-guidelines.md`.
- Decisiones difíciles de revertir: `docs/adr/`. Solo el orquestador edita `CONTEXT.md` y las ADRs.

## Equipo (`.claude/agents/`)
orquestador (sesión principal, Opus): specs y decisiones · implementador (Haiku) · implementador-pro (Sonnet: física, red, shaders, o después de 2 fallos de Haiku) · archivista (Haiku) · revisor (Sonnet, solo rebanadas críticas) · disenador-conceptual · disenador-de-niveles (Sonnet).
