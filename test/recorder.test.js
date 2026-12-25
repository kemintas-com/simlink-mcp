import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { shortcut } from '../src/startup.js';
import { status } from '../src/control.js';
import { simulator, scenario, self, msfs, pilot } from './simulator.js';

const bin = fileURLToPath(new URL('../src/recorder.js', import.meta.url));
const server = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
const controlURL = new URL('../src/control.js', import.meta.url).href;
const name = 'simlink_get_flight_state';
const windows = process.platform === 'win32';

async function eventually(check) {
  for (let n = 0; n < 200; n++) {
    if (await check()) return;
    await wait(50);
  }
  assert.fail('Timed out: ' + check);
}

function harness(t) {
  const home = mkdtempSync(join(tmpdir(), 'simlink profile-'));
  const env = { HOME: home, USERPROFILE: home, LOCALAPPDATA: home };
  if (windows) env.SystemRoot = process.env.SystemRoot;
  const dir = join(home, windows ? 'Simlink MCP' : '.simlink-mcp');
  const link = join(home, 'startup.json');
  // Stub only the shell adapter. Setup still launches the installed recorder
  // as a detached Node process with an isolated user profile.
  const driver = [
    'import { control } from ' + JSON.stringify(controlURL),
    'import { writeFileSync, rmSync } from "node:fs"',
    'const file = ' + JSON.stringify(link),
    'await control(process.argv.slice(1), { startup: (on, script) => on ? writeFileSync(file, JSON.stringify([script,"run"])) : rmSync(file,{force:true}) })'
  ].join('\n');
  function manage(...args) {
    const child = spawnSync(process.execPath, ['--input-type=module', '-e', driver, '--', ...args],
      { env, timeout: 20000, encoding: 'utf8' });
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  }
  function login() {
    const args = JSON.parse(readFileSync(link, 'utf8'));
    assert.deepEqual(args, [bin, 'run']);
    return spawn(process.execPath, args, { env, stdio: 'ignore' });
  }
  async function client() {
    const sdk = new Client({ name: 'synthetic', version: '1' });
    const transport = new StdioClientTransport({ command: process.execPath, args: [server], env, stderr: 'pipe' });
    await sdk.connect(transport);
    t.after(() => sdk.close());
    return sdk;
  }
  t.after(() => {
    if (existsSync(dir)) manage('disable');
    rmSync(home, { recursive: true, force: true });
  });
  return { dir, link, manage, login, client, env };
}

test('Windows Startup adapter targets the user, quotes paths and protects other shortcuts', () => {
  const calls = [];
  for (const enabled of [true, false]) {
    shortcut(enabled, "C:\\Sim Pilot's\\日本語\\recorder.js", (...args) => calls.push(args), 'C:\\Windows');
  }
  const [exe, args, options] = calls[0];
  assert.ok(exe.endsWith('\\powershell.exe'));
  assert.equal(options.shell, undefined);
  assert.deepEqual(args.slice(0, 3), ['-NoProfile', '-NonInteractive', '-Command']);
  assert.match(args[3], /GetFolderPath\('Startup'\)/);
  assert.doesNotMatch(args[3], /Pilot/);
  assert.equal(JSON.parse(options.input)[1], "C:\\Sim Pilot's\\日本語\\recorder.js");
  assert.match(args[3], /' run'/);
  assert.doesNotMatch(args[3], /Remove-Item/);
  assert.match(calls[1][1][3], /Remove-Item -LiteralPath/);
  for (const [, a] of calls) assert.match(a[3], /Description -ne \$marker/);
});

test('first setup live-only, update, MCP without recording, no history DB or connections', async t => {
  const sim = await simulator(t);
  const h = harness(t);
  const sdk = await h.client();
  const history = { start: '2000-01-01T00:00:00Z' };
  for (const args of [{ history, sections: ['status'] }, { history: { ...history, path: 'other' } },
    { history, enabled: true }, { history: { ...history, seconds: 86401 } }]) {
    await assert.rejects(sdk.callTool({ name, arguments: args }));
  }
  const response = await sdk.callTool({ name, arguments: { history } });
  assert.equal(response.structuredContent.state, 'no_samples');
  assert.equal(response.isError, false);
  assert.equal(existsSync(h.dir), false);
  assert.match(h.manage('setup', '--disable', '--port', sim.port, '--days', '7'), /off/);
  assert.match(h.manage('setup'), /7 days/);
  assert.equal(existsSync(h.link), false);
  assert.equal(existsSync(join(h.dir, 'history.sqlite')), false);
  assert.equal(sim.connections, 0);
  const live = await h.client();
  assert.equal((await live.callTool({ name })).structuredContent.state, 'ok');
  assert.equal(sim.connections, 1);
  assert.equal(existsSync(join(h.dir, 'history.sqlite')), false);
});

test('automatic setup, reconnect, SDK exit, duplicate login, disable/update, crash recovery, uninstall', async t => {
  let socket;
  const sim = await simulator(t, client => {
    socket = client;
    scenario(client);
    const tick = setInterval(() => client.emit(self, { source: msfs,
      data: { ...pilot, simulation: { paused: false, slew: false } } }), 80);
    client.on('disconnect', () => clearInterval(tick));
  });
  const h = harness(t);
  const history = { start: new Date(Date.now() - 2000).toISOString().slice(0, 19) + 'Z', seconds: 90,
    fields: ['gs_kt', 'vertical_min_fpm', 'load_max_g', 'valid'] };
  assert.match(h.manage('setup', '--port', sim.port), /30 days/);
  await eventually(() => sim.active === 1 && status(h.dir) === 'recording');
  assert.deepEqual(sim.calls, [['sources.list']]);
  const duplicate = h.login();
  assert.equal((await once(duplicate, 'exit'))[0], 0);
  assert.equal(sim.connections, 1);
  const sdk = await h.client();
  const read = async client => (await client.callTool({ name, arguments: { history } })).structuredContent;
  await eventually(async () => (await read(sdk)).columns[0].values.includes(0));
  assert.equal(sim.connections, 1);
  assert.equal((await sdk.callTool({ name })).structuredContent.state, 'ok');
  await sdk.close();
  await eventually(() => sim.active === 1);
  assert.equal(sim.connections, 2);
  // The last connected socket belonged to the live call. Restart the worker
  // through an enabled update, then drop its Consumer connection.
  h.manage('setup');
  await eventually(() => sim.connections === 3 && sim.active === 1);
  socket.disconnect(true);
  await eventually(() => status(h.dir) === 'reconnecting');
  await eventually(() => sim.connections === 4 && status(h.dir) === 'recording');
  await wait(1200);
  h.manage('disable');
  await eventually(() => sim.active === 0);
  assert.equal(existsSync(h.link), false);
  assert.match(h.manage('setup'), /off/);
  assert.equal(sim.connections, 4);
  assert.equal(status(h.dir), 'stopped');
  const offline = await h.client();
  const data = await read(offline);
  assert.equal(data.state, 'observed');
  const values = data.columns[0].values;
  assert.ok(values.lastIndexOf(0) - values.indexOf(0) > 4);
  assert.ok(values.slice(values.indexOf(0), values.lastIndexOf(0)).includes(null));
  assert.equal(sim.connections, 4);
  h.manage('setup', '--enable');
  await eventually(() => sim.connections === 5);
  // Simulate logout by asking the current worker to exit while retaining
  // the login entry, then run the saved command in a new process.
  const prefs = join(h.dir, 'settings.json');
  const { save } = await import('../src/config.js');
  const config = JSON.parse(readFileSync(prefs, 'utf8'));
  save(h.dir, 'settings.json', { ...config, enabled: false });
  await eventually(() => status(h.dir) === 'stopped');
  save(h.dir, 'settings.json', config);
  const worker = h.login();
  await eventually(() => sim.connections === 6 && status(h.dir) === 'recording');
  worker.kill('SIGKILL');
  await once(worker, 'exit');
  assert.equal(status(h.dir), 'stopped');
  const again = h.login();
  const finished = once(again, 'exit');
  await eventually(() => sim.connections === 7 && status(h.dir) === 'recording');
  if (!windows) {
    again.kill('SIGINT');
    assert.equal((await finished)[0], 0);
    h.manage('setup');
    await eventually(() => sim.connections === 8);
  }
  h.manage('uninstall');
  if (windows) await finished;
  await eventually(() => sim.active === 0);
  assert.equal(existsSync(h.link), false);
  assert.ok((await read(offline)).columns[0].values.includes(0));
  const db = readFileSync(join(h.dir, 'history.sqlite'));
  assert.doesNotMatch(db.toString('latin1'), /omit-me|SIM-1|SYNTHETIC|obsolete|callsign/);
});

test('storage errors roll back startup and keep a disabled preference', async t => {
  const sim = await simulator(t);
  const h = harness(t);
  mkdirSync(join(h.dir, 'history.sqlite'), { recursive: true });
  assert.throws(() => h.manage('setup', '--port', sim.port));
  assert.equal(sim.connections, 0);
  assert.equal(status(h.dir), 'storage-error');
  assert.equal(existsSync(h.link), false);
  assert.match(h.manage('setup'), /off/);
});
