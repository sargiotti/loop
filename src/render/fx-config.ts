// Efectos de rodado (solo render): chispas y marcas de Derrape. El panel de ajuste los edita en vivo; en 0 se apagan.
export const fxConfig = {
  sparkRate: 30, // chispas por segundo y por rueda trasera
  sparkSize: 0.07, // m
  markOpacity: 0.62, // 0 = sin marcas
  markLife: 20, // s que dura una marca
  markFade: 4, // s finales en los que se desvanece
  markWidth: 0.2, // m
};
export const defaultFxConfig = Object.freeze({ ...fxConfig });
