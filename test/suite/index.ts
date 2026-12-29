// Runs inside a real VS Code (test/run-vscode.ts). No test framework: each check throws on failure.
import * as assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as vscode from 'vscode';

type Api = { servers(): Promise<{ spec: { label: string; command: string; args: string[]; env: Record<string, string> }; missingSecret: boolean }[]> };

const results: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try { await fn(); results.push(`ok   ${name}`); } catch (e) { results.push(`FAIL ${name}: ${(e as Error).stack}`); }
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Start an MCP stdio server and send initialize + tools/list; resolves with the tool names. */
function mcpTools(command: string, args: string[], env: Record<string, string>, cwd: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const p = spawn(command, args, { cwd, env: { ...process.env, ...env }, stdio: ['pipe', 'pipe', 'pipe'] });
    let buf = '', err = '';
    const t = setTimeout(() => { p.kill(); reject(new Error(`timeout; stderr: ${err.slice(-500)}`)); }, 120_000);
    p.stderr.on('data', (d) => (err += d));
    p.stdout.on('data', (d) => {
      buf += d;
      for (const line of buf.split('\n').slice(0, -1)) {
        const m = JSON.parse(line);
        if (m.id === 1) p.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n' + JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list' }) + '\n');
        if (m.id === 2) { clearTimeout(t); p.kill(); resolve(m.result.tools.map((x: { name: string }) => x.name)); }
      }
      buf = buf.slice(buf.lastIndexOf('\n') + 1);
    });
    p.on('error', reject);
    p.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'jdogo-vscode-test', version: '0' } } }) + '\n');
  });
}

export async function run(): Promise<void> {
  const ext = vscode.extensions.getExtension('jdogo-dev.jdogo');
  assert.ok(ext, 'extension found');
  const api = (await ext.activate()) as Api;
  const folder = vscode.workspace.workspaceFolders![0].uri;

  await check('VS Code has the MCP provider API', async () => {
    assert.equal(typeof vscode.lm.registerMcpServerDefinitionProvider, 'function');
    results.push(`     VS Code ${vscode.version}`);
  });

  await check('commands are registered', async () => {
    const all = await vscode.commands.getCommands(true);
    for (const c of ['jdogo.addConnector', 'jdogo.removeConnector', 'jdogo.convertToJDogo', 'jdogo.convertToJson', 'jdogo.wrapMcpJson', 'jdogo.unwrapMcpJson', 'jdogo.compare', 'jdogo.report']) assert.ok(all.includes(c), c);
  });

  await check('Data Lens is offered for the folder', async () => {
    const s = await api.servers();
    const lens = s.find((x) => x.spec.label.startsWith('JDogo Data Lens'));
    assert.ok(lens, JSON.stringify(s));
    assert.deepEqual(lens!.spec.args.slice(-3), ['lens', '--root', folder.fsPath]);
  });

  await check('connectors from settings become servers; secrets stay out of args', async () => {
    const cfg = vscode.workspace.getConfiguration('jdogo');
    await cfg.update('connectors', [
      { kind: 'datadog', name: 'Datadog test', site: 'EU1', toolsets: 'core,logs', auth: 'browser' },
      { kind: 'grafana', name: 'Grafana test', url: 'http://localhost:3000' },
    ], vscode.ConfigurationTarget.Global);
    await sleep(300);
    const s = await api.servers();
    const dd = s.find((x) => x.spec.label === 'Datadog test')!;
    assert.ok(dd.spec.args.includes('https://mcp.datadoghq.eu/v1/mcp?toolsets=core,logs'));
    const g = s.find((x) => x.spec.label === 'Grafana test')!;
    assert.equal(g.missingSecret, true);
    await cfg.update('connectors', undefined, vscode.ConfigurationTarget.Global);
  });

  await check('the Data Lens server really starts and lists its tools (npx, real package)', async () => {
    const lens = (await api.servers()).find((x) => x.spec.label.startsWith('JDogo Data Lens'))!;
    const tools = await mcpTools(lens.spec.command, lens.spec.args, lens.spec.env, folder.fsPath);
    assert.ok(tools.includes('lens_open'), tools.join(','));
    results.push(`     lens tools: ${tools.join(', ')}`);
  });

  await check('convert a JSON file to JDogo and back', async () => {
    const doc = await vscode.workspace.openTextDocument(vscode.Uri.joinPath(folder, 'data', 'people.json'));
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('jdogo.convertToJDogo');
    await sleep(500);
    const out = vscode.window.activeTextEditor!.document;
    assert.equal(out.languageId, 'jdogo');
    assert.ok(out.getText().length < doc.getText().length, out.getText());
    await vscode.commands.executeCommand('jdogo.convertToJson');
    await sleep(500);
    assert.deepEqual(JSON.parse(vscode.window.activeTextEditor!.document.getText()), JSON.parse(doc.getText()));
  });

  results.push('');
  const failed = results.filter((r) => r.startsWith('FAIL'));
  console.log('\n' + results.join('\n'));
  if (failed.length) throw new Error(`${failed.length} check(s) failed`);
}
