// Worker de Cloudflare: sirve el juego (dist/) y entrega credenciales TURN de corta duración.
// TURN = relevo para cuando dos navegadores no pueden conectarse directo (NAT estricto, datos móviles).
// Secretos (Settings → Variables and Secrets del Worker): TURN_KEY_ID y TURN_KEY_API_TOKEN,
// de Cloudflare Realtime → TURN Server. Sin ellos, /api/turn responde 204 y el juego conecta sin relevo.

const TTL = 6 * 60 * 60; // 6 h: alcanza para una sesión de juego

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/api/turn') return turn(env);
    return env.ASSETS.fetch(request);
  },
};

async function turn(env) {
  if (!env.TURN_KEY_ID || !env.TURN_KEY_API_TOKEN) return new Response(null, { status: 204 });
  const res = await fetch(
    `https://rtc.live.cloudflare.com/v1/turn/keys/${env.TURN_KEY_ID}/credentials/generate-ice-servers`,
    {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.TURN_KEY_API_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ttl: TTL }),
    },
  );
  if (!res.ok) return new Response(null, { status: 502 });
  const data = await res.json();
  const list = Array.isArray(data.iceServers) ? data.iceServers : [data.iceServers];
  // El puerto 53 suele estar bloqueado en navegadores: se descarta.
  const iceServers = list.map((s) => ({
    ...s,
    urls: [].concat(s.urls).filter((u) => !/:53(\?|$)/.test(u)),
  }));
  return Response.json({ iceServers }, { headers: { 'Cache-Control': 'no-store' } });
}
