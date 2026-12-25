import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import { directory, settings, save, connect, endpoint } from './config.js';
import { shortcut } from './startup.js';
import { writer } from './history.js';
import { collect } from './collect.js';

const script = fileURLToPath(new URL('./recorder.js', import.meta.url));
const usage = 'simlink-recorder setup [--disable | --enable] [--host HOST] [--port PORT] [--days 1..3650] | status | disable | uninstall | run';
const sessionFile = 'session.sqlite';

// Separate from flight data: the OS releases this SQLite lock even after a crash.
// Never infer ownership from a PID or signal another process.
function lock(dir, name, timeout = 0) {
  const db = new DatabaseSync(join(dir, name));
  try {
    db.exec('PRAGMA busy_timeout=' + timeout + '; BEGIN EXCLUSIVE');
    return db;
  } catch (e) {
    db.close();
    if (e.errcode !== 5) throw e;
  }
}

export function status(dir) {
  const file = join(dir, sessionFile);
  if (!existsSync(file)) return 'stopped';
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    db.exec('PRAGMA schema_version');
    const last = join(dir, 'status.json');
    return existsSync(last) && JSON.parse(readFileSync(last, 'utf8')) === 'storage-error' ? 'storage-error' : 'stopped';
  } catch (e) {
    if (e.errcode !== 5) throw e;
    const last = join(dir, 'status.json');
    return existsSync(last) ? JSON.parse(readFileSync(last, 'utf8')) : 'starting';
  } finally {
    db.close();
  }
}

async function run(dir) {
  if (!settings(dir).enabled) return;
  const lease = lock(dir, sessionFile);
  if (!lease) return;
  const stop = new AbortController();
  const abort = () => stop.abort();
  let store, timer, state, failed = false;
  function report(next) {
    if (next === state || failed) return;
    state = next;
    console.log(next);
    save(dir, 'status.json', next);
  }
  function failure() {
    if (failed) return;
    try { report('storage-error'); } catch { /* The profile itself may be unavailable. */ }
    failed = true;
    abort();
  }
  try {
    const config = settings(dir);
    if (!config.enabled) return;
    const address = endpoint(config);
    process.once('SIGINT', abort);
    process.once('SIGTERM', abort);
    store = writer(dir, config.days);
    timer = setInterval(() => {
      try { if (!settings(dir).enabled) abort(); }
      catch { failure(); }
    }, 250);
    // Errors inside WebSocket callbacks and timers must reach the recorder, not be
    // misclassified as a transient network failure.
    const guarded = fn => (...args) => {
      try { fn(...args); } catch { failure(); }
    };
    await collect(() => connect(address), { add: guarded(store.add), expire: guarded(store.expire) },
      stop.signal, guarded(report));
  } catch { failure(); }
  finally {
    clearInterval(timer);
    process.off('SIGINT', abort);
    process.off('SIGTERM', abort);
    try { store?.close(); } finally { lease.close(); }
  }
  if (failed) throw Error('storage-error');
}

async function launch(dir) {
  const child = spawn(process.execPath, [script, 'run'], { detached: true, windowsHide: true, stdio: 'ignore' });
  let failed = false;
  child.once('error', () => { failed = true; });
  child.unref();
  for (let n = 0; n < 100 && !failed; n++) {
    await wait(50);
    const state = status(dir);
    if (['waiting', 'recording', 'reconnecting'].includes(state)) return;
    if (child.exitCode !== null) break;
  }
  throw Error('Recorder did not start');
}

function describe(dir, config) {
  console.log(`Simlink ${config.host}:${config.port} | ${join(dir, 'history.sqlite')} | ${config.days} days
Automatic recording: ${config.enabled ? 'on' : 'off'} | Stop: simlink-recorder disable (foreground: Ctrl+C)`);
}

export async function control(args, { dir = directory(), startup = process.platform === 'win32' ? shortcut : null } = {}) {
  const [command, ...rest] = args;
  if (!command || command === '--help') {
    console.log(usage);
    console.log('First setup enables immediate recording and Windows login startup. Use setup --disable for live only.');
    describe(dir, settings(dir));
    return;
  }
  if (!['setup', 'disable', 'uninstall', 'status', 'run'].includes(command) ||
      (command !== 'setup' && rest.length)) throw Error(usage);
  if (command === 'status' || command === 'run') {
    describe(dir, settings(dir));
    if (command === 'status') console.log(status(dir));
    else await run(dir);
    return;
  }
  const string = { type: 'string' }, flag = { type: 'boolean' };
  const { values } = parseArgs({ args: rest, options: { host: string, port: string, days: string, enable: flag, disable: flag } });
  if (values.enable && values.disable) throw Error(usage);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const setup = lock(dir, 'setup.sqlite');
  if (!setup) throw Error('Setup already running');
  try {
    let previous;
    try { previous = settings(dir); }
    catch (e) {
      // A damaged preference file must not prevent stopping or unregistering.
      if (command === 'setup') throw e;
      previous = { host: 'localhost', port: '5917', days: 30, enabled: false };
    }
    const config = {
      host: values.host ?? previous.host, port: values.port ?? previous.port,
      days: values.days === undefined ? previous.days : Number(values.days),
      enabled: command === 'setup' && !values.disable && Boolean(values.enable || previous.initial || previous.enabled)
    };
    endpoint(config);
    if (!Number.isInteger(config.days) || config.days < 1 || config.days > 3650) throw Error(usage);
    describe(dir, config);
    // Stop the previous version cooperatively before changing its endpoint or updating the link.
    save(dir, 'settings.json', { ...previous, enabled: false });
    const idle = lock(dir, sessionFile, 6000);
    if (!idle) throw Error('Stop timed out');
    try { save(dir, 'status.json', 'stopped'); } finally { idle.close(); }
    try {
      startup?.(config.enabled, script);
      save(dir, 'settings.json', config);
      if (config.enabled) await launch(dir);
    } catch (e) {
      save(dir, 'settings.json', { ...previous, enabled: false });
      if (config.enabled) startup?.(false, script);
      throw e;
    }
    console.log(config.enabled ? 'Recorder started' : 'Stopped. History retained.');
  } finally {
    setup.close();
  }
}
