#!/usr/bin/env node
import { isIP } from 'node:net';
import { parseArgs } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import WebSocket from 'ws';
import pkg from '../package.json' with { type: 'json' };
import { tool, readState, validInput } from './core.js';

function endpoint() {
  const { values: { host, port } } = parseArgs({ options: {
    host: { type: 'string', default: 'localhost' },
    port: { type: 'string', default: '5917' }
  } });
  const family = isIP(host);
  if ((host !== 'localhost' && (!family || host.includes('%'))) ||
      !/^[1-9]\d{0,4}$/.test(port) || Number(port) > 65535) throw new Error();
  return 'ws://' + (family === 6 ? '[' + host + ']' : host) +
    ':' + port + '/socket.io/?EIO=4&transport=websocket';
}

async function start() {
  const address = endpoint();
  const open = () => new WebSocket(address, {
    agent: false, followRedirects: false, handshakeTimeout: 2000,
    perMessageDeflate: false, maxPayload: 2 ** 21
  });
  const server = new Server({ name: pkg.name, version: pkg.version }, { capabilities: { tools: {} } });
  const shutdown = new AbortController();
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [tool] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const input = params.arguments ?? {};
    if (params.name !== tool.name || !validInput(input)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid tool or arguments');
    }
    const result = await readState(input, open, AbortSignal.any([signal, shutdown.signal]));
    return {
      isError: !['ok', 'partial', 'no_sources'].includes(result.state),
      structuredContent: result, content: [{ type: 'text', text: JSON.stringify(result) }]
    };
  });

  // EOF can arrive while a snapshot is still waiting for its first event.
  const stop = () => {
    shutdown.abort();
    void server.close();
  };
  process.stdin.once('end', stop);
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await server.connect(new StdioServerTransport(process.stdin, process.stdout, { maxBufferSize: 1024 * 1024 }));
}

start().catch(() => {
  console.error('Cannot start simlink-mcp. Check --host and --port.');
  process.exitCode = 1;
});
