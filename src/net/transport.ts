// Interfaz de transporte (ADR 0002). Nada de Trystero afuera de trystero-transport.ts.
// Pensada para H3-03: `send` sirve tanto para controles a 60 Hz (kind 'input', to = Anfitrión)
// como para snapshots a 20 Hz (kind 'snap', sin `to` = difusión). Los datos son JSON.
export type PeerId = string;

export interface Transport {
  readonly selfId: PeerId;
  // `to` omitido: a todos los demás. Fire-and-forget: los errores de envío se ignoran.
  send(kind: string, data: unknown, to?: PeerId): void;
  // Un solo callback por `kind` (el último gana). Registrar antes de que entren los demás.
  on(kind: string, cb: (data: unknown, fromId: PeerId) => void): void;
  // Los callbacks reciben también a los pares que ya estaban conectados (replay).
  onPeerJoin(cb: (id: PeerId) => void): void;
  onPeerLeave(cb: (id: PeerId) => void): void;
  leave(): void;
}
