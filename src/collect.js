import { setTimeout as wait } from 'node:timers/promises';
import { channel } from './channel.js';
import { record, instruments } from './fields.js';
import { metrics } from './selection.js';

const topic = 'telemetry.ownship';
const msfs = new Set(['msfs-2020', 'msfs-2024']);

function sample(data, ms) {
  const state = { received_seconds: ms / 1000, connected: 1, source_count: 1, valid: 0 };
  for (const flag of ['paused', 'slew']) {
    if (typeof data?.simulation?.[flag] === 'boolean') state[flag] = Number(data.simulation[flag]);
  }
  // Slew also covers replay. Unknown flags must not turn into a normal flight.
  if (state.paused !== 0 || state.slew !== 0 || !record(data?.aircraft)) return state;
  const values = Object.assign({}, ...['position', 'speed', 'attitude'].map(k => instruments(k, data)));
  if (Math.abs(values.latitude_deg) > 90 || Math.abs(values.longitude_deg) > 180) return state;
  for (const key of metrics) {
    if (Number.isFinite(values[key])) {
      state[key] = values[key];
      state.valid = 1;
    }
  }
  return state;
}

// One buffer per connection. Group samples by local receipt second, independent
// of simulator time, and accept data only from a single eligible MSFS source.
export function observations(store, report, clock = Date.now) {
  const active = new Set(),
    changed = new Set();
  let ready = false,
    at,
    row;
  const pending = [];
  function flush() {
    if (row) store.add(at, row);
    row = undefined;
  }
  function tick() {
    const now = clock();
    if (row && at !== Math.floor(now / 1000)) flush();
    if (ready && !row && now >= (at + 2) * 1000) report('waiting');
  }
  function accept(next) {
    const t = Math.floor(next.received_seconds);
    if (at !== t) flush();
    at = t;
    // Keep the last event, plus short peaks from the same uninterrupted valid interval.
    if (next.valid) {
      for (const [key, unit] of [
        ['load', 'g'],
        ['vertical', 'fpm'],
      ]) {
        const value = next[key + '_' + unit];
        for (const op of ['min', 'max']) {
          const name = key + '_' + op + '_' + unit;
          const prev = row?.[name];
          next[name] = value === undefined ? prev : Math[op](prev ?? value, value);
        }
      }
    }
    row = next;
    report(next.valid ? 'recording' : 'waiting');
  }
  function update(source, added) {
    if (!msfs.has(source?.id)) return;
    const events = source.capabilities?.events;
    if (
      added &&
      (source.enabled === undefined || source.enabled === true) &&
      (source.disabled === undefined || source.disabled === false) &&
      Array.isArray(events) &&
      events.includes(topic)
    ) {
      active.add(source.id);
    } else active.delete(source.id);
  }
  function load(list) {
    if (
      !Array.isArray(list) ||
      list.length > 32 ||
      list.some(s => typeof s?.id !== 'string') ||
      new Set(list.map(s => s.id)).size !== list.length
    )
      throw Error('Bad source list');
    // Source events can overtake the initial list. Do not undo newer changes.
    for (const source of list) if (!changed.has(source.id)) update(source, true);
    ready = true;
    for (const { id, next } of pending) {
      if (active.size === 1 && active.has(id)) accept(next);
    }
    pending.length = 0;
  }
  function receive(name, payload) {
    if (name === 'sources.added' || name === 'sources.removed') {
      if (typeof payload?.source?.id !== 'string') throw Error('Bad source');
      if (!msfs.has(payload.source.id)) return;
      changed.add(payload.source.id);
      pending.length = 0;
      // Don't combine peaks across a source replacement in the same second.
      tick();
      row = undefined;
      update(payload.source, name === 'sources.added');
      report('waiting');
      return;
    }
    const id = payload?.source;
    if (name !== topic || !msfs.has(id)) return;
    if (!ready) {
      // Only projected values may wait for the initial source list, never raw frames.
      if (pending.length >= 64) pending.shift();
      pending.push({ id, next: sample(payload.data, clock()) });
    } else if (active.size === 1 && active.has(id)) accept(sample(payload.data, clock()));
  }
  return { receive, load, tick, flush };
}

async function session(open, buffer, signal) {
  const end = Promise.withResolvers();
  const link = channel(
    open(),
    (name, value) => {
      if (name === 'end') end.resolve();
      else buffer.receive(name, value);
    },
    signal,
    { command: 3000, idle: 65000 }
  );
  try {
    if ((await link.ready) !== 'ok') return;
    const list = await link.request('sources.list');
    if (link.ended || list.state !== 'ok') return;
    buffer.load(list.value);
    await end.promise;
  } finally {
    link.close();
  }
}

export async function collect(open, store, signal, report, retry = 5000) {
  let nextExpiry = Date.now() + 3600000;
  let buffer;
  const clock = setInterval(() => {
    buffer?.tick();
    if (Date.now() >= nextExpiry) {
      store.expire(Math.floor(Date.now() / 1000));
      nextExpiry = Date.now() + 3600000;
    }
  }, 250);
  try {
    while (!signal.aborted) {
      report('waiting');
      buffer = observations(store, report);
      try {
        await session(open, buffer, signal);
      } catch {
        /* Invalid listings and connection failures start a fresh session. */
      }
      buffer.flush();
      buffer = undefined;
      if (signal.aborted) break;
      report('reconnecting');
      await wait(retry, null, { signal }).catch(() => {});
    }
  } finally {
    clearInterval(clock);
  }
}
