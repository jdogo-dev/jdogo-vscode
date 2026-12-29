// Wrap and unwrap the stdio servers of a VS Code .vscode/mcp.json with the JDogo proxy. Comments and formatting
// of the file are kept (jsonc-parser edits), and unwrap restores each server exactly as it was.
import { applyEdits, modify, parse, type ParseError } from 'jsonc-parser';

const PROXY = /^@jdogo\/mcp-proxy(@[\w.-]+)?$/;

export interface WrapResult { text: string; changed: string[]; skipped: { name: string; why: string }[] }

interface Server { type?: string; command?: string; args?: string[]; url?: string }

function servers(text: string): Record<string, Server> {
  const errors: ParseError[] = [];
  const doc = parse(text || '{}', errors, { allowTrailingComma: true, disallowComments: false });
  if (errors.length || doc === null || typeof doc !== 'object' || Array.isArray(doc)) throw new Error('.vscode/mcp.json is not valid JSON.');
  const s = (doc as { servers?: unknown }).servers;
  if (s === undefined) return {};
  if (s === null || typeof s !== 'object' || Array.isArray(s)) throw new Error('"servers" in .vscode/mcp.json must be an object.');
  return s as Record<string, Server>;
}

/** Index of the proxy package in args when this server already runs behind the proxy, else -1. */
export function proxyIndex(s: Server): number {
  if (s.command !== 'npx' || !Array.isArray(s.args)) return -1;
  return s.args.findIndex((a) => PROXY.test(a));
}

const FMT = { formattingOptions: { insertSpaces: true, tabSize: 2 } };

export function wrap(text: string, proxyPkg: string, adaptive = true, only?: string[]): WrapResult {
  const all = servers(text);
  let out = text && text.trim() ? text : '{\n  "servers": {}\n}\n';
  const changed: string[] = [], skipped: WrapResult['skipped'] = [];
  for (const [name, s] of Object.entries(all)) {
    if (only && !only.includes(name)) continue;
    if (s.type && s.type !== 'stdio') { skipped.push({ name, why: `a ${s.type} server: the proxy runs local (stdio) servers; use a connector for remote ones` }); continue; }
    if (!s.command) { skipped.push({ name, why: 'no command' }); continue; }
    if (proxyIndex(s) >= 0) { skipped.push({ name, why: 'already behind the proxy' }); continue; }
    const args = ['-y', proxyPkg, ...(adaptive ? ['--adaptive'] : []), '--', s.command, ...(s.args || [])];
    out = applyEdits(out, modify(out, ['servers', name, 'command'], 'npx', FMT));
    out = applyEdits(out, modify(out, ['servers', name, 'args'], args, FMT));
    changed.push(name);
  }
  return { text: out, changed, skipped };
}

export function unwrap(text: string, only?: string[]): WrapResult {
  const all = servers(text);
  let out = text;
  const changed: string[] = [], skipped: WrapResult['skipped'] = [];
  for (const [name, s] of Object.entries(all)) {
    if (only && !only.includes(name)) continue;
    const i = proxyIndex(s);
    if (i < 0) continue;
    const args = s.args as string[];
    const sep = args.indexOf('--', i);
    if (sep < 0 || sep === args.length - 1) { skipped.push({ name, why: 'runs the proxy itself (lens or report), not a wrapped server' }); continue; }
    const [command, ...rest] = args.slice(sep + 1);
    out = applyEdits(out, modify(out, ['servers', name, 'command'], command, FMT));
    out = applyEdits(out, modify(out, ['servers', name, 'args'], rest.length ? rest : undefined, FMT));
    changed.push(name);
  }
  return { text: out, changed, skipped };
}

/** Names of the servers in the file, with whether each is behind the proxy. */
export function list(text: string): { name: string; wrapped: boolean; stdio: boolean }[] {
  return Object.entries(servers(text)).map(([name, s]) => ({ name, wrapped: proxyIndex(s) >= 0, stdio: !s.type || s.type === 'stdio' }));
}
