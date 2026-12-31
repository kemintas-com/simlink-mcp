import { DatabaseSync } from 'node:sqlite';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fields, validHistory } from './selection.js';

const file = dir => join(dir, 'history.sqlite');
const second = () => Math.floor(Date.now() / 1000);

export function writer(dir, days, now = second()) {
  const db = new DatabaseSync(file(dir));
  try {
    // Short transactions with a rollback journal let readers open the file read-only, even after shutdown.
    db.exec('PRAGMA busy_timeout=2000; PRAGMA trusted_schema=OFF');
    db.exec(
      'CREATE TABLE IF NOT EXISTS samples (t INTEGER PRIMARY KEY, ' +
        fields.map(k => k + ' REAL').join(', ') +
        ') STRICT'
    );
    const insert = db.prepare(
      'INSERT INTO samples (t,' +
        fields.join(',') +
        ') VALUES (?,' +
        fields.map(() => '?').join(',') +
        ') ON CONFLICT(t) DO NOTHING'
    );
    const prune = db.prepare('DELETE FROM samples WHERE t < ?');
    function expire(at) {
      prune.run(at - days * 86400);
    }
    expire(now);
    return {
      expire,
      add(at, row) {
        insert.run(at, ...fields.map(k => (Number.isFinite(row[k]) ? row[k] : null)));
      },
      close() {
        db.close();
      },
    };
  } catch (e) {
    db.close();
    throw e;
  }
}

// A single paused or slew second marks the bucket. Preserve recorded peaks
// separately from the last observed instrument values.
function aggregation(name) {
  if (name.includes('_min_')) return 'min';
  if (name.includes('_max_') || name === 'paused' || name === 'slew') return 'max';
  return 'last';
}

export function history(dir, request, now = second()) {
  if (!validHistory(request)) return { state: 'invalid_input' };
  const {
    start,
    seconds = 86400,
    fields: names = ['agl_ft', 'gs_kt', 'vertical_fpm', 'vertical_min_fpm'],
  } = request;
  const first = Date.parse(start) / 1000;
  if (first > now) return { state: 'future_start' };
  // Round up to whole seconds so the response never exceeds 300 buckets.
  const step = Math.ceil(seconds / 300);
  const size = Math.ceil(seconds / step);
  const columns = names.map(field => ({
    field,
    aggregation: aggregation(field),
    values: Array(size).fill(null),
    counts: Array(size).fill(0),
  }));
  let db,
    observed = false;
  try {
    if (existsSync(file(dir))) {
      db = new DatabaseSync(file(dir), { readOnly: true });
      db.exec('PRAGMA query_only=ON; PRAGMA trusted_schema=OFF; PRAGMA busy_timeout=2000');
      // Identifiers come exclusively from the field allowlist. Disjoint half-open buckets
      // include the short final interval and never borrow a previous observation.
      const query = db.prepare(
        'SELECT t,' + names.join(',') + ' FROM samples WHERE t>=? AND t<? ORDER BY t'
      );
      for (const row of query.iterate(first, first + seconds)) {
        const index = Math.floor((row.t - first) / step);
        for (const col of columns) {
          const value = row[col.field];
          // Missing values leave the count unchanged. A measured zero still counts.
          if (!Number.isFinite(value)) continue;
          observed = true;
          const prev = col.values[index];
          col.values[index] =
            prev === null || col.aggregation === 'last' ? value : Math[col.aggregation](prev, value);
          col.counts[index]++;
        }
      }
    }
  } catch {
    return { state: 'history_unavailable' };
  } finally {
    db?.close();
  }
  return {
    state: observed ? 'observed' : 'no_samples',
    start_utc: new Date(first * 1000).toISOString(),
    seconds,
    step_seconds: step,
    last_bucket_seconds: seconds % step || step,
    columns,
    note: 'Receipt time. Counts are observed seconds per field. Null means missing. No exact touchdown flag.',
  };
}
