import { createServer } from 'node:http';
import { once } from 'node:events';
import { Server } from 'socket.io';
import WebSocket from 'ws';

export const msfs = 'msfs-2024';
export const batc = 'beyondatc';
export const self = 'telemetry.ownship';
export const traffic = 'telemetry.traffic';
export const plan = 'flightplan.get';
export const atis = 'atis.get';
export const source = (id, events = [], commands = []) => ({ id, capabilities: { events, commands } });
export const sources = [source(msfs, [self, traffic], [plan]), source(batc, [traffic], [plan, atis])];
export const ok = value => ({ ok: true, value });
export const plane = (key, longitude, callsign = 'SIM-1') => ({
  key, aircraft: {
    callsign, type: 'TEST', category: { type: 'JET' }, position: { latitude: 0, longitude },
    altitude: { true: -3 }, speed: { gs: 0 }, heading: { true: 45 }, pilotName: 'omit-me'
  }
});
export const pilot = {
  aircraft: {
    ...plane('x', 0).aircraft, vertical_speed: -250, attitude: { pitch: 2, bank: -5 },
    turn_rate: 1, gforce: 0, track: { true: 90 }
  },
  simulation: { paused: false, slew: true, time: { timestamp: 0, tz_offset: 3600 } }
};

export function scenario(client) {
  client.emit(self, { source: msfs, data: pilot });
  client.emit(traffic, { source: msfs, data: [plane('wrong-source', 0)] });
  client.emit(traffic, { source: batc, data: [plane('obsolete', 0)] });
  const rows = Array.from({ length: 8 }, (_, i) => plane('key' + (8 - i), 8 - i));
  client.emit(traffic, { source: batc, data: rows });
  client.on('sources.list', ack => ack(ok(sources)));
  client.on(plan, ({ keys }, ack) => {
    client.emit(traffic, { source: batc, data: [] });
    ack(ok(Object.fromEntries(keys.map((key, i) => [key, i === 1 ? null : {
      key, origin: { ident: 'ZZZZ' }, destination: { ident: 'XXXX' }, aircraft: 'TEST',
      route: 'DCT', status: 'AIR', stats: { depDist: 3, toGoDist: 5, eta: '00:30' }, extra: 'omit-me'
    }]))));
  });
  client.on(atis, ({ icao }, ack) => ack(ok(['ARR', 'DEP'].map(type => ({
    icao, type, message: 'SYNTHETIC', arrivingRunways: ['01'], letter: 'A', other: 'omit-me'
  })))));
}

export async function simulator(t, setup = scenario) {
  const http = createServer();
  const io = new Server(http, { transports: ['websocket'] });
  const state = { active: 0, connections: 0, calls: [] };
  io.of('/v1/consumer').on('connection', socket => {
    state.active++;
    state.connections++;
    socket.on('disconnect', () => state.active--);
    socket.onAny((name, ...args) => state.calls.push([name, ...args.slice(0, -1)]));
    setup(socket);
  });
  http.listen(0, 'localhost');
  await once(http, 'listening');
  t.after(() => io.close());
  state.port = String(http.address().port);
  state.open = () => new WebSocket('ws://localhost:' + state.port +
    '/socket.io/?EIO=4&transport=websocket', { maxPayload: 2 ** 21, agent: false });
  return state;
}
