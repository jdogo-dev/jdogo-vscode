// Connectors: monitoring and other MCP servers that run behind the JDogo proxy. Pure functions, no vscode import,
// so the commands they produce are unit tested exactly as VS Code will run them.

export type ConnectorKind = 'datadog' | 'grafana' | 'prometheus' | 'sentry' | 'custom';

export interface Connector {
  kind: ConnectorKind;
  name: string;
  site?: string;
  toolsets?: string;
  auth?: 'browser' | 'token';
  url?: string;
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  adaptive?: boolean;
}

export interface ServerSpec {
  label: string;
  command: string;
  args: string[];
  env: Record<string, string>;
}

/** Datadog's remote MCP endpoints by site (docs.datadoghq.com/bits_ai/mcp_server/setup). Government sites are not supported. */
export const DATADOG_SITES: Record<string, { host: string; label: string }> = {
  US1: { host: 'mcp.datadoghq.com', label: 'US1 (app.datadoghq.com)' },
  US3: { host: 'mcp.us3.datadoghq.com', label: 'US3 (us3.datadoghq.com)' },
  US5: { host: 'mcp.us5.datadoghq.com', label: 'US5 (us5.datadoghq.com)' },
  EU1: { host: 'mcp.datadoghq.eu', label: 'EU1 (app.datadoghq.eu)' },
  AP1: { host: 'mcp.ap1.datadoghq.com', label: 'AP1 (ap1.datadoghq.com)' },
  AP2: { host: 'mcp.ap2.datadoghq.com', label: 'AP2 (ap2.datadoghq.com)' },
  UK1: { host: 'mcp.uk1.datadoghq.com', label: 'UK1 (uk1.datadoghq.com)' },
};

/** Datadog toolsets offered in the picker; core is what Datadog enables when none is named. */
export const DATADOG_TOOLSETS = ['core', 'apm', 'logs', 'metrics', 'dbm', 'incidents', 'synthetics', 'security', 'cases', 'llmobs'];

export const SENTRY_URL = 'https://mcp.sentry.dev/mcp';
export const MCP_REMOTE = 'mcp-remote@0.20';
export const PROMETHEUS_IMAGE = 'ghcr.io/pab1it0/prometheus-mcp-server';

/** Name of the environment variable that carries a connector's secret to its server. */
export function secretEnv(c: Connector): string | undefined {
  if (c.kind === 'grafana') return 'GRAFANA_SERVICE_ACCOUNT_TOKEN';
  if ((c.kind === 'datadog' || c.kind === 'sentry') && c.auth === 'token') return 'JDOGO_REMOTE_AUTH';
  return undefined;
}

export function needsSecret(c: Connector): boolean {
  return secretEnv(c) !== undefined;
}

export function datadogUrl(site: string | undefined, toolsets: string | undefined): string {
  const s = DATADOG_SITES[(site || 'US1').toUpperCase()];
  if (!s) throw new Error(`Unknown Datadog site "${site}". Use one of ${Object.keys(DATADOG_SITES).join(', ')}.`);
  const t = (toolsets || '').split(',').map((x) => x.trim()).filter(Boolean);
  for (const x of t) if (!/^[a-z][a-z0-9_-]*$/.test(x)) throw new Error(`Not a Datadog toolset name: "${x}"`);
  return `https://${s.host}/v1/mcp` + (t.length ? `?toolsets=${t.join(',')}` : '');
}

function httpUrl(u: string | undefined, what: string): string {
  let p: URL;
  try { p = new URL(u || ''); } catch { throw new Error(`${what} needs an address such as http://localhost:3000`); }
  if (p.protocol !== 'http:' && p.protocol !== 'https:') throw new Error(`${what} address must start with http:// or https://`);
  return p.toString().replace(/\/$/, '');
}

/** The server a connector runs, without the proxy in front. */
export function upstream(c: Connector): { command: string; args: string[]; env: Record<string, string> } {
  const env: Record<string, string> = { ...(c.env || {}) };
  switch (c.kind) {
    case 'datadog': {
      // mcp-remote bridges Datadog's remote server to stdio; with a token it sends the Authorization header
      // and never opens a browser. The header value comes from the environment so it never appears in arguments.
      const args = ['-y', MCP_REMOTE, datadogUrl(c.site, c.toolsets)];
      if (c.auth === 'token') args.push('--header', 'Authorization:${JDOGO_REMOTE_AUTH}', '--no-oauth');
      return { command: 'npx', args, env };
    }
    case 'sentry': {
      const args = ['-y', MCP_REMOTE, SENTRY_URL];
      if (c.auth === 'token') args.push('--header', 'Authorization:${JDOGO_REMOTE_AUTH}', '--no-oauth');
      return { command: 'npx', args, env };
    }
    case 'grafana':
      env.GRAFANA_URL = httpUrl(c.url, 'Grafana');
      return { command: 'uvx', args: ['mcp-grafana'], env };
    case 'prometheus':
      env.PROMETHEUS_URL = httpUrl(c.url, 'Prometheus');
      return { command: 'docker', args: ['run', '-i', '--rm', '-e', 'PROMETHEUS_URL', '--network', 'host', PROMETHEUS_IMAGE], env };
    case 'custom':
      if (!c.command || !c.command.trim()) throw new Error('A custom connector needs a command.');
      return { command: c.command.trim(), args: [...(c.args || [])], env };
    default:
      throw new Error(`Unknown connector kind: ${(c as Connector).kind}`);
  }
}

/** The proxy package spec npx runs, from the jdogo.proxyVersion setting. */
export function proxyPackage(version: string | undefined): string {
  const v = (version || '4').trim();
  if (!/^(latest|\d+(\.\d+){0,2})$/.test(v)) throw new Error(`jdogo.proxyVersion must be a version such as 4 or 4.5.0, not "${v}"`);
  return `@jdogo/mcp-proxy@${v}`;
}

/** The full command VS Code runs: the proxy, then the connector's server after "--". */
export function serverSpec(c: Connector, proxyVersion: string | undefined, secret?: string): ServerSpec {
  if (!c.name || !c.name.trim()) throw new Error('A connector needs a name.');
  const up = upstream(c);
  const env = { ...up.env };
  const se = secretEnv(c);
  // Sentry's remote server takes user auth tokens as "Sentry-Bearer"; it keeps "Bearer" for its own OAuth tokens.
  const scheme = c.kind === 'sentry' ? 'Sentry-Bearer' : 'Bearer';
  if (se && secret) env[se] = se === 'JDOGO_REMOTE_AUTH' ? `${scheme} ${secret}` : secret;
  const args = ['-y', proxyPackage(proxyVersion)];
  if (c.adaptive !== false) args.push('--adaptive');
  args.push('--', up.command, ...up.args);
  return { label: c.name.trim(), command: 'npx', args, env };
}

/** Data Lens over one folder. */
export function lensSpec(folderName: string, folderPath: string, proxyVersion: string | undefined): ServerSpec {
  return { label: `JDogo Data Lens: ${folderName}`, command: 'npx', args: ['-y', proxyPackage(proxyVersion), 'lens', '--root', folderPath], env: {} };
}

/** The same server as a shell command line, for the "copy for another client" action and for docs. */
export function shellLine(s: ServerSpec): string {
  const q = (a: string) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, `'\\''`)}'`);
  const env = Object.entries(s.env).filter(([k]) => k !== 'JDOGO_REMOTE_AUTH' && k !== 'GRAFANA_SERVICE_ACCOUNT_TOKEN').map(([k, v]) => `${k}=${q(v)} `).join('');
  return env + [s.command, ...s.args].map(q).join(' ');
}

/** A short name for a new connector that is not already taken. */
export function uniqueName(base: string, taken: string[]): string {
  if (!taken.includes(base)) return base;
  for (let i = 2; ; i++) if (!taken.includes(`${base} ${i}`)) return `${base} ${i}`;
}
