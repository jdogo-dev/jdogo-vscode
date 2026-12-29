import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'jsonc-parser';
import { list, unwrap, wrap } from '../../src/mcpjson';

const FILE = `{
  // my servers
  "servers": {
    "github": { "type": "stdio", "command": "docker", "args": ["run", "-i", "--rm", "ghcr.io/github/github-mcp-server"] },
    "files": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-filesystem", "."] },
    "remote": { "type": "http", "url": "https://example.com/mcp" },
    "lens": { "command": "npx", "args": ["-y", "@jdogo/mcp-proxy", "lens", "--root", "."] },
  },
}`;

test('wrap keeps comments, skips remote and already-wrapped servers', () => {
  const r = wrap(FILE, '@jdogo/mcp-proxy@4');
  assert.deepEqual(r.changed, ['github', 'files']);
  assert.deepEqual(r.skipped.map((s) => s.name), ['remote', 'lens']);
  assert.ok(r.text.includes('// my servers'));
  const d = parse(r.text) as any;
  assert.deepEqual(d.servers.github.args, ['-y', '@jdogo/mcp-proxy@4', '--adaptive', '--', 'docker', 'run', '-i', '--rm', 'ghcr.io/github/github-mcp-server']);
  assert.equal(d.servers.github.command, 'npx');
  assert.deepEqual(list(r.text).filter((s) => s.wrapped).map((s) => s.name), ['github', 'files', 'lens']);
});

test('unwrap restores each server exactly, leaves lens alone', () => {
  const w = wrap(FILE, '@jdogo/mcp-proxy@4').text;
  const u = unwrap(w);
  assert.deepEqual(u.changed, ['github', 'files']);
  assert.deepEqual(u.skipped.map((s) => s.name), ['lens']);
  assert.deepEqual(parse(u.text), parse(FILE));
  assert.equal(wrap(w, '@jdogo/mcp-proxy@4').changed.length, 0);
});

test('only the picked servers, empty and broken files', () => {
  assert.deepEqual(wrap(FILE, '@jdogo/mcp-proxy@4', true, ['files']).changed, ['files']);
  assert.deepEqual(wrap('', '@jdogo/mcp-proxy@4').changed, []);
  assert.throws(() => wrap('{ "servers": [', 'x'), /not valid JSON/);
  assert.throws(() => wrap('{ "servers": [] }', 'x'), /must be an object/);
});
