import { isIP } from 'node:net';
import { homedir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { readFileSync, writeFileSync, renameSync } from 'node:fs';
import WebSocket from 'ws';

export function directory() {
  if (process.platform !== 'win32') return join(homedir(), '.simlink-mcp');
  const base = process.env.LOCALAPPDATA;
  if (!base || !isAbsolute(base)) throw Error('Missing local profile');
  return join(base, 'Simlink MCP');
}

export function settings(dir) {
  let data;
  try { data = JSON.parse(readFileSync(join(dir, 'settings.json'), 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') throw e;
    return { host: 'localhost', port: '5917', days: 30, enabled: false, initial: true };
  }
  if (typeof data.enabled !== 'boolean' || !Number.isInteger(data.days) || data.days < 1 || data.days > 3650) {
    throw Error('Invalid settings');
  }
  endpoint(data);
  return { host: data.host, port: data.port, days: data.days, enabled: data.enabled };
}

export function save(dir, name, value) {
  const file = join(dir, name);
  writeFileSync(file + '.tmp', JSON.stringify(value), { mode: 0o600 });
  renameSync(file + '.tmp', file);
}

export function endpoint({ host, port }) {
  const family = isIP(host);
  if (typeof host !== 'string' || (host !== 'localhost' && (!family || host.includes('%'))) ||
      typeof port !== 'string' || !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw Error('Invalid endpoint');
  return 'ws://' + (family === 6 ? '[' + host + ']' : host) +
    ':' + port + '/socket.io/?EIO=4&transport=websocket';
}

export function connect(address) {
  return new WebSocket(address, {
    agent: false, followRedirects: false, handshakeTimeout: 2000,
    perMessageDeflate: false, maxPayload: 2 ** 21
  });
}
