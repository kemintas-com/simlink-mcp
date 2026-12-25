#!/usr/bin/env node
import { directory, settings, endpoint, connect } from './config.js';
import { parseArgs } from 'node:util';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { CallToolRequestSchema, ListToolsRequestSchema, McpError, ErrorCode } from '@modelcontextprotocol/sdk/types.js';
import pkg from '../package.json' with { type: 'json' };
import { tool, readState, validInput } from './core.js';

async function start() {
  const { values } = parseArgs({ options: { host: { type: 'string' }, port: { type: 'string' } } });
  const dir = directory();
  const address = endpoint({ ...settings(dir), ...values });
  const open = () => connect(address);
  const history = async input => (await import('./history.js')).history(dir, input);
  const server = new Server({ name: pkg.name, version: pkg.version }, { capabilities: { tools: {} } });
  const shutdown = new AbortController();
  server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: [tool] }));
  server.setRequestHandler(CallToolRequestSchema, async ({ params }, { signal }) => {
    const input = params.arguments ?? {};
    if (params.name !== tool.name || !validInput(input)) {
      throw new McpError(ErrorCode.InvalidParams, 'Invalid tool or arguments');
    }
    const result = await readState(input, open, AbortSignal.any([signal, shutdown.signal]), { history });
    return {
      isError: !['ok', 'partial', 'no_sources', 'observed', 'no_samples'].includes(result.state),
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
