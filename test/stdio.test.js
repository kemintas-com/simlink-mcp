import test from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { simulator, plan, atis, batc } from './simulator.js';

const bin = fileURLToPath(new URL('../src/stdio.js', import.meta.url));
const name = 'simlink_get_flight_state';
const all = ['status', 'position', 'speed', 'attitude', 'traffic', 'flightplans', 'atis'];

async function launch(t, port) {
  const transport = new StdioClientTransport({
    command: process.execPath, args: [bin, '--host', 'localhost', '--port', port], stderr: 'pipe'
  });
  let diagnostics = '';
  transport.stderr.on('data', bytes => { diagnostics += bytes; });
  const client = new Client({ name: 'synthetic', version: '1' });
  t.after(async () => {
    await client.close();
    assert.equal(diagnostics, '');
  });
  await client.connect(transport);
  return client;
}

async function eventually(predicate) {
  for (let i = 0; i < 100 && !predicate(); i++) await delay(10);
  assert.ok(predicate());
}

test('SDK discovery, argument rejection, defaults, single sections and combined request', async t => {
  const sim = await simulator(t);
  const client = await launch(t, sim.port);
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name), [name]);
  assert.deepEqual(tools[0].annotations, { readOnlyHint: true, destructiveHint: false, openWorldHint: true });
  assert.equal(tools[0].inputSchema.additionalProperties, false);
  const call = args => client.callTool({ name, arguments: args });
  await assert.rejects(client.callTool({ name: 'other' }));
  for (const args of [{ host: 'localhost' }, { sections: [] }, { limit: 1 }, { sections: ['atis'] },
    { sections: ['traffic'], sourceId: batc }, { sections: ['status'], command: plan }]) {
    await assert.rejects(call(args));
  }
  assert.equal(sim.connections, 0);
  for (const sections of [undefined, ...all.map(section => [section]), all]) {
    const args = sections ? { sections } : {};
    if (sections?.includes('atis')) args.icao = 'zzzz';
    const result = await call(args);
    assert.equal(result.isError, false);
    const value = result.structuredContent;
    assert.deepEqual(JSON.parse(result.content[0].text), value);
    assert.doesNotMatch(result.content[0].text, /omit-me|key\d|obsolete|wrong-source|pilotName/);
    assert.deepEqual(Object.keys(value).sort(), ['retrieved_utc', 'state', ...sections ?? all.slice(0, 4)].sort());
    assert.equal(value.state, 'ok');
    if (value.status) assert.equal(value.status.connected, true);
    if (value.position) {
      assert.equal(value.position.true_ft, -3);
      assert.equal(value.position.latitude_deg, 0);
      assert.equal(Date.parse(value.position.simulator_utc), 0);
      assert.equal(value.position.agl_ft, null);
    }
    if (value.speed) assert.equal(value.speed.gs_kt, 0);
    if (value.attitude) assert.equal(value.attitude.bank_deg, -5);
    if (value.traffic) {
      assert.equal(value.traffic.total, 8);
      assert.equal(value.traffic.aircraft[0].distance_nm, 60.04);
    }
    if (value.flightplans) {
      assert.equal(value.flightplans.items.length, 5);
      assert.equal(value.flightplans.available, 4);
      assert.equal(value.flightplans.items[1].state, 'unavailable');
      assert.equal(value.flightplans.truncated, true);
    }
    if (value.atis) assert.deepEqual(value.atis.reports.map(r => r.type), ['ARR', 'DEP']);
    await eventually(() => sim.active === 0);
  }
  assert.equal(sim.connections, 9);
  assert.equal(sim.calls.length, 13);
  for (const [cmd, input] of sim.calls) {
    if (cmd === plan) assert.deepEqual(input, { sourceId: batc, keys: ['key1', 'key2', 'key3', 'key4', 'key5'] });
    else if (cmd === atis) assert.deepEqual(input, { sourceId: batc, icao: 'ZZZZ' });
    else assert.equal(cmd, 'sources.list');
  }
});

test('MCP cancellation and EOF close outstanding sockets', async t => {
  const sim = await simulator(t, () => {});
  const client = await launch(t, sim.port);
  const abort = new AbortController();
  const request = client.callTool({ name }, undefined, { signal: abort.signal });
  await eventually(() => sim.calls.length === 1);
  abort.abort();
  await assert.rejects(request);
  await eventually(() => !sim.active);
  const second = client.callTool({ name }).catch(() => {});
  await eventually(() => sim.calls.length === 2);
  await client.close();
  await second;
  await eventually(() => !sim.active);
  assert.equal(sim.connections, 2);
});

test('reject startup paths, URLs and malformed ports without echoing input', () => {
  for (const args of [['--host', 'ws://example.invalid'], ['--port', '65536'], ['--path', '/x']]) {
    const child = spawnSync(process.execPath, [bin, ...args], { encoding: 'utf8' });
    assert.equal(child.status, 1);
    assert.equal(child.stdout, '');
    assert.doesNotMatch(child.stderr, /example|65536|\/x/);
  }
});
