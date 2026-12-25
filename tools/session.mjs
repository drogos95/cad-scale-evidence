// SPDX-License-Identifier: Apache-2.0
// Serial requests keep this small stdio demo independent of SDK client versions.
import { spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

export async function session(config, env, visit) {
  const server = fileURLToPath(new URL('../node_modules/@knolo/mcp/bin/knolo-mcp.mjs', import.meta.url));
  const child = spawn(process.execPath, [server, '--config', config], {
    env, stdio: ['pipe', 'pipe', 'inherit'], timeout: 60000,
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  const stream = lines[Symbol.asyncIterator]();
  let seq = 0;
  const send = msg => child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  async function request(method, params) {
    const id = ++seq;
    send({ id, method, params });
    for (;;) {
      const line = await stream.next();
      assert(!line.done, 'MCP server stopped before replying');
      const msg = JSON.parse(line.value);
      if (msg.id === undefined) continue;
      assert.equal(msg.id, id);
      if (msg.error) throw new Error(msg.error.message);
      return msg.result;
    }
  }
  try {
    await request('initialize', {
      protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'cad-scale-review', version: '1.0.0' },
    });
    send({ method: 'notifications/initialized' });
    await visit(async (name, args = {}) => {
      const res = await request('tools/call', { name, arguments: args });
      if (res.isError) throw new Error(res.content[0].text);
      return res.structuredContent;
    });
  } finally {
    child.stdin.end();
    lines.close();
    child.kill();
  }
}
