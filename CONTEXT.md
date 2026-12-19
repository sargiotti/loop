# Project Loop

Juego de karts original en el navegador, con estética propia (caricatura madura/edgy, público ~30 años), donde los jugadores corren copas entre amigos que entran por invitación.

## Language

### Salas y jugadores

**Sala**:
Espacio privado de juego al que se entra solo por invitación (link o código); agrupa hasta 8 Jugadores y los Bots que se agreguen.
_Avoid_: Lobby, partida, servidor, match

**Anfitrión**:
El Jugador que creó la Sala y comparte la invitación.
_Avoid_: Host, admin, dueño

**Invitación**:
Link o código que permite entrar a una Sala concreta, sin cuenta ni registro.
_Avoid_: Matchmaking, invite code

**Jugador**:
Persona humana dentro de una Sala, identificada solo por el nombre que escribe al entrar.
_Avoid_: Usuario, cuenta, player

**Bot**:
Corredor controlado por el juego, que se agrega a una Sala de forma opcional para completar la parrilla.
_Avoid_: CPU, IA, NPC

**Bot de reemplazo**:
Bot que toma el lugar de un Jugador desconectado a mitad de un Torneo: hereda su Corredor y sus Puntos y sigue sumando.
_Avoid_: Bot sustituto, AFK bot

**Espectador**:
Jugador que entró a la Sala con una Carrera única o un Torneo en curso; mira sin correr hasta que eso termine. Nunca se entra a correr a mitad de un Torneo.
_Avoid_: Observador, spectator

**Corredor**:
Cualquier participante de una Carrera, sea Jugador o Bot.
_Avoid_: Piloto, racer

### Carreras

**Carrera**:
Una competencia de varias vueltas en una sola Pista.
_Avoid_: Race, partida

**Pista**:
Circuito cerrado donde se corre una Carrera.
_Avoid_: Mapa, nivel, track

**Carrera única**:
Modo en el que la Sala elige una Pista y corre una sola Carrera.
_Avoid_: Carrera libre, quick race

**Torneo**:
Modo de 4 Carreras seguidas en las que cada Corredor suma Puntos según su posición final; gana quien acumula más.
_Avoid_: Copa, campeonato, grand prix

**Puntos**:
Lo que un Corredor gana en cada Carrera de un Torneo según la posición en que termina.
_Avoid_: Score

### Mecánicas

**Derrape**:
Maniobra de giro deslizado que, sostenida, acumula carga para un Mini-turbo.
_Avoid_: Drift

**Mini-turbo**:
Impulso de velocidad que se recibe al soltar un Derrape cargado.
_Avoid_: Boost (a secas)

**Ítem**:
Objeto de un solo uso que un Corredor recoge en la Pista y usa para atacar, defenderse o acelerar.
_Avoid_: Power-up, arma

### Dirección de arte

**Mundo**:
El universo estético y temático propio del juego (la IP): tono, lugares, Corredores y vehículos. Está en exploración hasta que se aprueba.
_Avoid_: Estética, tema, skin

**Propuesta de Mundo**:
Un candidato a Mundo que entrega el diseñador conceptual para que se apruebe o se descarte.
_Avoid_: Concepto, moodboard (a secas)

**Biblia de arte**:
El registro de las decisiones visuales aprobadas del Mundo; es la fuente de verdad para modelar.
_Avoid_: Style guide, art doc
