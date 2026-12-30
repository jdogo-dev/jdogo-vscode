import { test } from 'node:test';
import assert from 'node:assert/strict';
import { datadogUrl, lensSpec, proxyPackage, serverSpec, shellLine, uniqueName, upstream } from '../../src/connectors';

test('Datadog URL per site, with toolsets', () => {
  assert.equal(datadogUrl('US1', ''), 'https://mcp.datadoghq.com/v1/mcp');
  assert.equal(datadogUrl('eu1', 'core,apm'), 'https://mcp.datadoghq.eu/v1/mcp?toolsets=core,apm');
  assert.equal(datadogUrl('UK1', undefined), 'https://mcp.uk1.datadoghq.com/v1/mcp');
  assert.throws(() => datadogUrl('US1-FED', ''), /Unknown Datadog site/);
  assert.throws(() => datadogUrl('US1', 'apm&x=1'), /toolset/);
});

test('Datadog in the browser: proxy, then mcp-remote, no header', () => {
  const s = serverSpec({ kind: 'datadog', name: 'Datadog', site: 'US5', toolsets: 'core' }, '4');
  assert.equal(s.command, 'npx');
  assert.deepEqual(s.args, ['-y', '@jdogo/mcp-proxy@4', '--adaptive', '--', 'npx', '-y', 'mcp-remote@0.20', 'https://mcp.us5.datadoghq.com/v1/mcp?toolsets=core']);
  assert.deepEqual(s.env, {});
});

test('Datadog with a token: header from the environment, never in the arguments', () => {
  const s = serverSpec({ kind: 'datadog', name: 'DD', site: 'US1', auth: 'token' }, '4.5.0', 'secret-token-123');
  assert.ok(!s.args.join(' ').includes('secret-token-123'));
  assert.deepEqual(s.args.slice(-4), ['https://mcp.datadoghq.com/v1/mcp', '--header', 'Authorization:${JDOGO_REMOTE_AUTH}', '--no-oauth']);
  assert.equal(s.env.JDOGO_REMOTE_AUTH, 'Bearer secret-token-123');
  assert.ok(!shellLine(s).includes('secret-token-123'));
});

test('Sentry with a token: Sentry-Bearer header, never in the arguments', () => {
  const s = serverSpec({ kind: 'sentry', name: 'S', auth: 'token' }, '4', 'sntryu_abc');
  assert.ok(!s.args.join(' ').includes('sntryu_abc'));
  assert.deepEqual(s.args.slice(-4), ['https://mcp.sentry.dev/mcp', '--header', 'Authorization:${JDOGO_REMOTE_AUTH}', '--no-oauth']);
  assert.equal(s.env.JDOGO_REMOTE_AUTH, 'Sentry-Bearer sntryu_abc');
});

test('Grafana, Prometheus, Sentry and custom', () => {
  const g = serverSpec({ kind: 'grafana', name: 'G', url: 'http://localhost:3000/' }, '4', 'glsa_x');
  assert.deepEqual(g.args.slice(-2), ['uvx', 'mcp-grafana']);
  assert.equal(g.env.GRAFANA_URL, 'http://localhost:3000');
  assert.equal(g.env.GRAFANA_SERVICE_ACCOUNT_TOKEN, 'glsa_x');
  const p = upstream({ kind: 'prometheus', name: 'P', url: 'http://prom:9090' });
  assert.equal(p.command, 'docker');
  assert.equal(p.env.PROMETHEUS_URL, 'http://prom:9090');
  assert.throws(() => upstream({ kind: 'prometheus', name: 'P', url: 'ftp://x' }), /http/);
  assert.deepEqual(upstream({ kind: 'sentry', name: 'S' }).args, ['-y', 'mcp-remote@0.20', 'https://mcp.sentry.dev/mcp']);
  const c = serverSpec({ kind: 'custom', name: 'pg', command: 'npx', args: ['-y', 'server-postgres', 'postgres://db'], adaptive: false }, '4');
  assert.deepEqual(c.args, ['-y', '@jdogo/mcp-proxy@4', '--', 'npx', '-y', 'server-postgres', 'postgres://db']);
  assert.throws(() => serverSpec({ kind: 'custom', name: 'x' }, '4'), /command/);
});

test('lens, versions, names', () => {
  assert.deepEqual(lensSpec('app', '/w/app', undefined).args, ['-y', '@jdogo/mcp-proxy@4', 'lens', '--root', '/w/app']);
  assert.equal(proxyPackage('latest'), '@jdogo/mcp-proxy@latest');
  assert.throws(() => proxyPackage('4; rm -rf /'), /version/);
  assert.equal(uniqueName('Datadog', ['Datadog', 'Datadog 2']), 'Datadog 3');
  assert.equal(shellLine(serverSpec({ kind: 'grafana', name: 'G', url: 'http://h:3000' }, '4')), "GRAFANA_URL=http://h:3000 npx -y @jdogo/mcp-proxy@4 --adaptive -- uvx mcp-grafana");
});
