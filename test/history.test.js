import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { history, writer } from '../src/history.js';
import { validInput, readState } from '../src/core.js';
import { observations } from '../src/collect.js';
import { fields } from '../src/selection.js';
import { sources, source, msfs, batc, pilot, self, traffic } from './simulator.js';

function profile(t) {
  const dir = mkdtempSync(join(tmpdir(), 'simlink-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const start = '2026-03-01T00:00:00Z';
const first = Date.parse(start) / 1000;
const request = { start, seconds: 301, fields: ['gs_kt', 'vertical_min_fpm', 'load_max_g', 'paused'] };

test('strict history-only input, no live fallback or paths', async () => {
  let opens = 0;
  const open = () => opens++;
  for (const h of [null, [], {}, { start, path: 'anything' }, { start, sql: 'x' }, { start, enable: true },
    ...['2026-02-29T00:00:00Z', '2026-03-01', '2026-03-01T24:00:00Z', '2026-03-01T00:00:00',
      '2026-03-01T01:30:00-24:00', start + ' '].map(start => ({ start })),
    ...[0, 86401, 3.2, '1', null].map(seconds => ({ start, seconds })),
    ...[[], ['gs_kt', 'gs_kt'], ['*'], fields.slice(0, 7), null].map(fields => ({ start, fields }))]) {
    assert.equal((await readState({ history: h }, open)).state, 'invalid_input');
  }
  assert.equal(validInput({ history: request, sections: ['status'] }), false);
  assert.equal((await readState({ history: request }, open)).state, 'history_unavailable');
  assert.equal(opens, 0);
});

test('read-only missing, corrupt and future history, bounded day and explicit offsets', t => {
  const dir = profile(t);
  const day = history(dir, { start: '2026-02-28T18:30:00-05:30' }, first);
  assert.equal(day.state, 'no_samples');
  assert.equal(day.start_utc, '2026-03-01T00:00:00.000Z');
  assert.equal(day.step_seconds, 288);
  assert.deepEqual(day.columns[0].values, Array(300).fill(null));
  assert.deepEqual(day.columns[0].counts, Array(300).fill(0));
  assert.equal(history(dir, request, first - 1).state, 'future_start');
  assert.deepEqual(readdirSync(dir), []);
  const file = join(dir, 'history.sqlite');
  writeFileSync(file, 'broken');
  assert.equal(history(dir, request, first).state, 'history_unavailable');
  assert.equal(readFileSync(file, 'utf8'), 'broken');
});

test('concurrent reads, disjoint intervals, last/min/max/count, duplicate, expiry on start and while running', t => {
  const dir = profile(t);
  const db = writer(dir, 1, first);
  db.add(first - 1, { gs_kt: -1 });
  db.add(first, { gs_kt: 3, vertical_min_fpm: -30, load_max_g: 2, paused: 1 });
  db.add(first + 1, { gs_kt: 0, vertical_min_fpm: -10, load_max_g: 1, paused: 0 });
  db.add(first + 1, { gs_kt: 99 });
  db.add(first + 300, { gs_kt: 23 });
  db.add(first + 301, { gs_kt: 99 });
  const read = () => history(dir, { ...request, start: '2026-03-01T09:00:00+09:00' }, first + 400);
  const h = read();
  assert.deepEqual([h.step_seconds, h.last_bucket_seconds], [2, 1]);
  assert.deepEqual(h.columns.map(c => c.values[0]), [0, -30, 2, 1]);
  assert.deepEqual(h.columns.map(c => c.counts[0]), [2, 2, 2, 2]);
  assert.equal(h.columns[0].values.length, 151);
  assert.deepEqual(h.columns[0].values.slice(-2), [null, 23]);
  assert.deepEqual(h.columns[0].counts.slice(-2), [0, 1]);
  db.close();
  assert.deepEqual(read(), h);
  const next = writer(dir, 1, first + 86401);
  assert.equal(read().columns[0].counts[0], 1);
  next.expire(first + 86701);
  next.close();
  assert.equal(read().state, 'no_samples');
});

test('one second samples, peaks, missing intervals, invalid flags, ambiguous and replaced sources', () => {
  const rows = [], states = [];
  let time = 5100;
  const buffer = observations({ add: (at, row) => rows.push({ at, ...row }) }, state => states.push(state), () => time);
  const send = (gforce, vertical_speed, flags = {}) => buffer.receive(self, { source: msfs,
    data: { aircraft: { ...pilot.aircraft, gforce, vertical_speed }, simulation: { paused: false, slew: false, ...flags } } });
  buffer.load(sources);
  buffer.receive(traffic, { source: msfs, data: pilot });
  buffer.receive(self, { source: batc, data: pilot });
  buffer.flush();
  assert.equal(rows.length, 0);
  send(2, -400);
  time += 200;
  send(0, 70);
  time += 200;
  send(1, 0);
  time = 6000;
  buffer.tick();
  time = 8000;
  buffer.tick();
  assert.equal(states.at(-1), 'waiting');
  const [x] = rows;
  assert.deepEqual([x.at, x.received_seconds, x.valid, x.load_g, x.load_max_g, x.load_min_g,
    x.vertical_fpm, x.vertical_min_fpm, x.vertical_max_fpm], [5, 5.5, 1, 1, 2, 0, 0, -400, 70]);
  assert.doesNotMatch(JSON.stringify(x), /omit-me|SIM-1|callsign|simulator|TEST/);
  for (const flags of [{ paused: true }, { slew: true }, { paused: undefined }, { slew: 0 }]) {
    time += 1000;
    send(2, -100);
    send(1, 0, flags);
    buffer.flush();
    assert.equal(rows.at(-1).valid, 0);
    assert.equal(rows.at(-1).load_max_g, undefined);
    assert.equal(rows.at(-1).gs_kt, undefined);
  }
  const other = source('msfs-2020', [self]);
  buffer.receive('sources.added', { source: other });
  send(5, 5);
  buffer.receive('sources.removed', { source: other });
  buffer.receive('sources.added', { source: { ...sources[0], enabled: false } });
  send(6, 6);
  buffer.receive('sources.added', { source: sources[0] });
  time += 1000;
  send(1, 1);
  buffer.flush();
  assert.equal(rows.length, 6);
  assert.equal(rows.at(-1).load_max_g, 1);
});
