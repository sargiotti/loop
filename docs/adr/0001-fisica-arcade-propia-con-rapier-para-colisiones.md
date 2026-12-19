# Física arcade propia para el kart; Rapier solo para colisiones

El manejo del kart (agarre, Derrape, Mini-turbo) se programa a mano con un raycast por rueda contra la Pista, en vez de usar el vehículo "realista" de un motor de física. En un juego de karts la sensación de manejo se diseña, no se simula, y un modelo propio y determinista facilita sincronizar la simulación en red. Rapier (WASM) se usa solo para las colisiones entre Corredores y contra objetos.
