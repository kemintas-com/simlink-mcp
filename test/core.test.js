import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readState, validInput } from '../src/core.js';
import { msfs, batc, self, traffic, atis, plan, source, sources, ok, plane, pilot } from './simulator.js';

const ns = '/v1/consumer,';
const both = { sections: ['traffic', 'flightplans'] };
const full = { sections: ['position', 'traffic', 'flightplans', 'atis'], icao: 'zzzz' };
const failed = reason => ({ ok: false, error: { code: 'COMMAND_FAILED', metadata: { reason }, message: 'omit-me' } });

// In-memory frames also exercise failures that a conforming Socket.IO server won't emit.
async function sample(args, options = {}) {
  const socket = new EventEmitter();
  let closed = 0;
  const calls = [];
  const frame = text => socket.emit('message', Buffer.from(text), false);
  const emit = (topic, payload) => frame('42' + ns + JSON.stringify([topic, payload]));
  const post = (topic, source, data) => emit(topic, { source, data });
  socket.terminate = () => closed++;
  socket.readyState = 1;
  socket.send = line => {
    if (line === '40' + ns) return frame(line);
    if (!line.startsWith('42')) return;
    const offset = line.indexOf('[');
    const [name, input] = JSON.parse(line.slice(offset));
    calls.push([name, input]);
    const ack = reply => frame('43' + line.slice(2, offset) + JSON.stringify([reply]));
    if (name === 'sources.list') {
      options.before?.({ post, emit, frame, socket });
      if (!options.silent) ack(ok(options.list ?? sources));
      if (options.after) setImmediate(() => options.after({ post, emit, frame, socket }));
    } else options.reply?.({ name, input, ack, socket, frame });
  };
  const value = await readState(args, () => {
    queueMicrotask(() => frame(options.first ?? '0{}'));
    return socket;
  }, options.signal, { command: 60, event: 30, total: options.total ?? 500 });
  assert.equal(closed, 1);
  assert.doesNotMatch(JSON.stringify(value), /omit-me/);
  return { ...value, calls };
}

test('input contract rejects unrecognized, contradictory or unbounded fields before opening', async () => {
  let count = 0;
  for (const input of [[], null, 1, { sections: ['position', 'position'] }, { sections: ['other'] },
    { sections: ['atis'], icao: 'AAA1' }, { icao: 'ZZZZ' }, { sections: ['traffic'], icao: 'ZZZZ' },
    { ...both, key: 'bad' }, { ...both, callsign: 'A B' }, { ...both, callsign: 'a'.repeat(17) },
    { ...both, callsign: [] }, ...[0, 21, true, 1.1, '2'].map(limit => ({ ...both, limit }))]) {
    assert.equal((await readState(input, () => count++)).state, 'invalid_input');
  }
  assert.ok(validInput({ ...both, limit: 20, callsign: 'a-12' }));
  assert.equal((await readState({}, () => count++, AbortSignal.abort())).state, 'cancelled');
  assert.equal(count, 0);
});

test('absence, ambiguous, disabled, unsupported, invalid and missing telemetry', async () => {
  for (const [list, state] of [[[], 'no_sources'], [[sources[1]], 'absent'],
    [[{ ...sources[0], enabled: false }], 'disabled'], [[source(msfs)], 'unsupported'],
    [[sources[0], source('msfs-2020', [self])], 'ambiguous'], [sources, 'not_received']]) {
    const r = await sample({}, { list });
    assert.equal(r.position.state, state);
    assert.equal(r.state, list.length ? 'partial' : 'no_sources');
  }
  for (const list of [[...sources, sources[0]], [{}], Array(33).fill(sources[0])]) {
    assert.equal((await sample({}, { list })).state, 'invalid');
  }
  const r = await sample({}, { before: ({ post }) => post(self, msfs, { aircraft: [] }) });
  assert.equal(r.speed.state, 'invalid');
});

test('valid empty traffic supersedes earlier observations and suppresses plans', async () => {
  const r = await sample(both, { before({ post }) {
    post(self, msfs, pilot);
    for (const id of [msfs, batc]) post(traffic, id, [plane('old', 1)]);
    post(traffic, batc, []);
  } });
  assert.equal(r.traffic.source, 'batc');
  assert.equal(r.traffic.total, 0);
  assert.equal(r.traffic.state, 'empty');
  assert.equal(r.flightplans.state, 'empty');
  assert.equal(r.calls.length, 1);
});

test('fallback on deadline, disabled, removal and missing capability keeps source-specific keys', async () => {
  for (const fallback of ['not_received', 'disconnected', 'unsupported', 'disabled', 'absent']) {
    const list = [sources[0]];
    if (fallback !== 'absent') list.push(fallback === 'unsupported' ? source(batc) :
      { ...sources[1], disabled: fallback === 'disabled' });
    const r = await sample(both, {
      list, before({ post }) {
        post(self, msfs, pilot);
        post(traffic, msfs, [plane('chosen', 0)]);
      },
      after({ emit }) {
        if (fallback === 'disconnected') emit('sources.removed', { source: { id: batc } });
      },
      reply({ ack }) { ack(ok({ chosen: null })); }
    });
    assert.equal(r.traffic.fallback, fallback);
    assert.equal(r.flightplans.items[0].state, 'unavailable');
    assert.deepEqual(r.calls[1], [plan, { sourceId: msfs, keys: ['chosen'] }]);
  }
});

test('filter before limiting, no inferred distance, missing keys, null and mismatched plans', async () => {
  const r = await sample({ ...both, limit: 4, callsign: 'sim-1' }, {
    list: [sources[1]], before({ post }) {
      post(traffic, batc, [plane('skip', 0, 'SIM-12'), ...['x', null, 'y', 'z', 'q'].map((key, i) => plane(key, 5 - i))]);
    },
    reply({ ack }) { ack(ok({ x: { key: 'z' }, z: null })); }
  });
  assert.deepEqual(r.calls[1][1].keys, ['x', 'y', 'z']);
  assert.deepEqual(r.flightplans.items.map(x => x.state), ['invalid', 'missing_key', 'missing', 'unavailable']);
  assert.deepEqual([r.traffic.total, r.traffic.matched, r.traffic.returned, r.traffic.truncated], [6, 5, 4, true]);
  assert.equal('distance_nm' in r.traffic.aircraft[0], false);
});

test('unknown sources never supply telemetry or receive commands', async () => {
  const r = await sample(full, {
    list: [source('example', [self, traffic], [plan, atis])],
    before({ post }) { post(self, 'example', pilot); }
  });
  assert.equal(r.calls.length, 1);
  assert.equal(r.state, 'partial');
  assert.equal(r.position.state, 'absent');
  assert.equal(r.atis.state, 'unsupported');
});

function early({ post }) {
  post(self, msfs, pilot);
  post(traffic, batc, [plane('a', 1)]);
}

test('independent failures preserve received sections, hide raw reasons and never retry', async () => {
  for (const state of ['timeout', 'invalid', 'unavailable', 'command_failed']) {
    const r = await sample(full, { before: early, reply({ name, ack }) {
      if (state === 'invalid') ack(ok(name === atis ? {} : []));
      if (state === 'unavailable') ack(failed(name === plan ? 'FLIGHTPLAN_NOT_AVAILABLE' : 'ATIS_NOT_AVAILABLE'));
      if (state === 'command_failed') ack(failed('omit-me'));
    } });
    assert.equal(r.state, 'partial');
    assert.equal(r.flightplans.state, state);
    assert.equal(r.atis.state, state);
    assert.equal(r.position.state, 'ok');
    assert.equal(r.traffic.total, 1);
    assert.equal(r.calls.length, 3);
  }
});

test('single ATIS or plan command, field limits and untrusted text', async () => {
  const r = await sample(full, { before: early, reply({ name, ack }) {
    if (name === plan) ack(ok({ a: { route: 'a'.repeat(641) } }));
    else ack(ok(Array(7).fill({ icao: 'ZZZZ', message: '\n' + 'a'.repeat(1500) })));
  } });
  assert.ok(r.atis.truncated && r.flightplans.truncated);
  assert.equal(r.flightplans.items[0].route.length, 640);
  assert.equal(r.atis.reports.length, 6);
  assert.equal(r.atis.reports[0].message[0], ' ');
  assert.equal(r.atis.reports[0].message.length, 1500);
});

test('lost connection, user cancellation, total timeout, oversized frame and malformed protocol', async () => {
  const lost = await sample(full, { before: early, reply({ name, socket }) {
    if (name === plan) socket.emit('close');
  } });
  assert.equal(lost.state, 'disconnected');
  assert.equal(lost.position.state, 'ok');
  assert.equal(lost.atis.state, 'disconnected');
  const abort = new AbortController();
  assert.equal((await sample({}, { signal: abort.signal, after: () => abort.abort() })).state, 'cancelled');
  assert.equal((await sample({}, { silent: true, total: 10 })).state, 'timeout');
  assert.equal((await sample({}, { first: '0{bad' })).state, 'invalid');
  assert.equal((await sample({}, { first: 'a'.repeat(2 ** 21 + 1) })).state, 'too_large');
  const unreachable = await readState({}, () => {
    const socket = new EventEmitter();
    socket.terminate = () => {};
    queueMicrotask(() => socket.emit('error', new Error('omit-me')));
    return socket;
  });
  assert.equal(unreachable.state, 'unreachable');
  assert.doesNotMatch(JSON.stringify(unreachable), /omit-me/);
});

test('a replacement source cannot complete an older plan batch', async () => {
  const r = await sample(both, { before: early, reply({ frame, ack }) {
    for (const kind of ['removed', 'added']) {
      frame('42' + ns + JSON.stringify(['sources.' + kind, { source: sources[1] }]));
    }
    ack(ok({ a: { route: 'omit-me' } }));
  } });
  assert.equal(r.traffic.state, 'ok');
  assert.equal(r.flightplans.state, 'disconnected');
  assert.equal(r.state, 'partial');
});

test('invalid source flags, traffic shape and excessive counts fail closed', async () => {
  const r = await sample({}, { list: [{ ...sources[0], enabled: 'false' }] });
  assert.equal(r.state, 'invalid');
  for (const data of [[{ aircraft: [] }], Array(10001).fill({ aircraft: {} })]) {
    const value = await sample(both, { list: [sources[1]], before: ({ post }) => post(traffic, batc, data) });
    assert.equal(value.traffic.state, 'invalid');
    assert.equal(value.calls.length, 1);
  }
});

test('a live flight plan key named history remains opaque', async () => {
  const result = await sample(both, {
    before: ({ post }) => post(traffic, batc, [plane('history', 0)]),
    reply: ({ ack }) => ack(ok({ history: { route: 'DCT' } }))
  });
  assert.equal(result.flightplans.items[0].route, 'DCT');
});
