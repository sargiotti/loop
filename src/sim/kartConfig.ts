// Parámetros de manejo del kart (m, s, rad). Objeto mutable: el panel de ajuste lo edita en vivo.
export interface KartConfig {
  maxSpeed: number;
  accel: number;
  brake: number;
  reverseMax: number;
  drag: number;
  steerRate: number;
  steerAtMax: number;
  grip: number;
  offTrackMaxSpeed: number;
  wallBounce: number;
}

export const defaultKartConfig: Readonly<KartConfig> = {
  maxSpeed: 28,
  accel: 16,
  brake: 30,
  reverseMax: 8,
  drag: 0.4,
  steerRate: 2.2,
  steerAtMax: 0.5,
  grip: 8,
  offTrackMaxSpeed: 12,
  wallBounce: 0.3,
};

export const kartConfig: KartConfig = { ...defaultKartConfig };
