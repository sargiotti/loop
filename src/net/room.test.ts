import { describe, expect, it } from 'vitest';
import { createMemoryNetwork } from './memory-transport';
import { createRoom, generateRoomCode, isValidRoomCode, sanitizeName } from './room';

const tick = () => new Promise<void>((r) => setTimeout(r, 0));
const setup = () => {
  const net = createMemoryNetwork();
  const host = createRoom(net.join('host'), { code: 'ABC234', name: 'Hosty', host: true });
  const guest = (id: string, name = id) =>
    createRoom(net.join(id), { code: 'ABC234', name, host: false });
  return { net, host, guest };
};

describe('Sala', () => {
  it('el Anfitrión asigna slots 1, 2, 3 en orden y todos reciben el mismo roster', async () => {
    const { host, guest } = setup();
    const gs = [guest('a'), guest('b'), guest('c')];
    await tick();
    await tick();
    expect(host.state!.players.map((p) => p.slot)).toEqual([0, 1, 2, 3]);
    for (const g of gs) expect(g.state).toEqual(host.state);
    expect(gs[2].me?.slot).toBe(3);
  });

  it('el noveno Jugador recibe full', async () => {
    const { host, guest } = setup();
    for (let i = 0; i < 7; i++) guest(`g${i}`);
    await tick();
    await tick();
    expect(host.state!.players).toHaveLength(8);
    const ninth = guest('g9');
    await tick();
    await tick();
    expect(ninth.status).toBe('full');
    expect(host.state!.players).toHaveLength(8);
  });

  it('quien entra con la Sala en racing queda como Espectador y toma slot al terminar', async () => {
    const { host, guest } = setup();
    host.startRace();
    const g = guest('late');
    await tick();
    await tick();
    expect(g.me?.slot).toBe(-1);
    host.endRace();
    await tick();
    expect(g.me?.slot).toBe(1);
    expect(host.state!.phase).toBe('lobby');
  });

  it('si se va el Anfitrión, los demás ven la Sala cerrada; si se va un Jugador, sale del roster', async () => {
    const { host, guest } = setup();
    const a = guest('a');
    const b = guest('b');
    await tick();
    await tick();
    a.leave();
    await tick();
    await tick();
    expect(host.state!.players.map((p) => p.id)).toEqual(['host', 'b']);
    host.leave();
    await tick();
    expect(b.status).toBe('closed');
  });

  it('el Personaje viaja en el saludo, se puede cambiar en la Sala y uno inválido se ignora', async () => {
    const { net, host } = setup();
    const join = (id: string, character: unknown) => createRoom(net.join(id), { code: 'ABC234', name: id, host: false, character: character as 'nona' });
    const a = join('a', 'nona');
    join('b', '<img>');
    await tick();
    await tick();
    expect(host.state!.players.map((p) => p.character)).toEqual([undefined, 'nona', undefined]);
    host.setCharacter('sergio');
    a.setCharacter('dealer');
    await tick();
    await tick();
    expect(a.state!.players.slice(0, 2).map((p) => p.character)).toEqual(['sergio', 'dealer']);
  });

  it('nombres y códigos', () => {
    expect(sanitizeName('  <b>Hola</b> mundo muy largo de verdad ')).toHaveLength(16);
    expect(sanitizeName('<>')).toBe('Player');
    const code = generateRoomCode();
    expect(isValidRoomCode(code)).toBe(true);
    expect(isValidRoomCode('ABC0O1')).toBe(false);
  });
});
