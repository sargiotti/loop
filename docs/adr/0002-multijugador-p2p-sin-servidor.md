# Multijugador P2P sin servidor, detrás de una interfaz de red

Las Salas funcionan P2P en estrella: el navegador del Anfitrión simula la Carrera y los demás Jugadores le envían sus controles. La señalización usa redes públicas gratuitas (Trystero) y la web se sirve como estático gratis. Se eligió porque el público es chico, el costo debe ser $0 y las trampas no son una preocupación. Se descartó un servidor autoritativo (costo) y Cloudflare Durable Objects (riesgo de agotar la cuota gratuita con tráfico de 20 Hz).

## Consequences

- La red queda detrás de una interfaz de transporte para poder migrar a un servidor (por ejemplo Durable Objects) sin tocar la simulación.
- La simulación es de paso fijo y se maneja por controles desde el día 1, aunque la POC sea para un solo jugador.
- Si el Anfitrión se desconecta, su navegador deja de simular la Carrera para todos.
