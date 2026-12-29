import * as vscode from 'vscode';
import {
  type Connector, type ConnectorKind, type ServerSpec, DATADOG_SITES, DATADOG_TOOLSETS,
  lensSpec, needsSecret, proxyPackage, serverSpec, shellLine, uniqueName,
} from './connectors';
import { measure, pct, toJDogo, toJson } from './convert';
import { list as listMcp, unwrap, wrap } from './mcpjson';

const cfg = () => vscode.workspace.getConfiguration('jdogo');
const connectors = (): Connector[] => (cfg().get<Connector[]>('connectors') || []).filter((c) => c && c.kind && c.name);
const secretKey = (name: string) => `jdogo.connector.${name}`;
const n = (v: number) => v.toLocaleString('en-US');

export interface JDogoApi {
  /** The servers the extension offers to VS Code right now (used by the tests and by "copy command"). */
  servers(): Promise<{ spec: ServerSpec; connector?: Connector; missingSecret: boolean }[]>;
}

export function activate(ctx: vscode.ExtensionContext): JDogoApi {
  const changed = new vscode.EventEmitter<void>();
  ctx.subscriptions.push(changed);

  async function servers() {
    const version = cfg().get<string>('proxyVersion');
    const out: { spec: ServerSpec; connector?: Connector; missingSecret: boolean }[] = [];
    if (cfg().get<boolean>('lens.enabled', true)) {
      for (const f of vscode.workspace.workspaceFolders || []) {
        if (f.uri.scheme === 'file') out.push({ spec: lensSpec(f.name, f.uri.fsPath, version), missingSecret: false });
      }
    }
    for (const c of connectors()) {
      try {
        const secret = needsSecret(c) ? await ctx.secrets.get(secretKey(c.name)) : undefined;
        out.push({ spec: serverSpec(c, version, secret), connector: c, missingSecret: needsSecret(c) && !secret });
      } catch (e) {
        void vscode.window.showWarningMessage(`JDogo connector "${c.name}" is not set up right: ${(e as Error).message}`);
      }
    }
    return out;
  }

  // ---------- MCP servers for Copilot agent mode ----------
  if (vscode.lm && typeof vscode.lm.registerMcpServerDefinitionProvider === 'function') {
    ctx.subscriptions.push(vscode.lm.registerMcpServerDefinitionProvider('jdogo', {
      onDidChangeMcpServerDefinitions: changed.event,
      provideMcpServerDefinitions: async () => (await servers()).map(({ spec }) => {
        return new vscode.McpStdioServerDefinition(spec.label, spec.command, spec.args, spec.env);
      }),
      resolveMcpServerDefinition: async (def) => {
        // A connector that needs a token and has none asks for it once, when the agent first starts it
        const c = connectors().find((x) => x.name === def.label);
        if (!c || !needsSecret(c) || (await ctx.secrets.get(secretKey(c.name)))) return def;
        const ok = await askSecret(c);
        if (!ok) return undefined;
        const s = serverSpec(c, cfg().get<string>('proxyVersion'), await ctx.secrets.get(secretKey(c.name)));
        return new vscode.McpStdioServerDefinition(s.label, s.command, s.args, s.env);
      },
    }));
  } else {
    void vscode.window.showWarningMessage('JDogo needs VS Code 1.101 or later to offer MCP servers to the agent. Conversion and token counts still work.');
  }
  ctx.subscriptions.push(vscode.workspace.onDidChangeConfiguration((e) => { if (e.affectsConfiguration('jdogo')) changed.fire(); }));
  ctx.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(() => changed.fire()));
  ctx.subscriptions.push(ctx.secrets.onDidChange(() => changed.fire()));

  // ---------- connectors ----------
  async function askSecret(c: Connector): Promise<boolean> {
    const what = c.kind === 'grafana' ? 'Grafana service account token (Viewer is enough to read)'
      : c.kind === 'datadog' ? 'Datadog Personal Access Token or Service Access Token' : 'Sentry access token';
    const v = await vscode.window.showInputBox({
      title: `${c.name}: ${what}`, password: true, ignoreFocusOut: true,
      prompt: 'Kept in VS Code secret storage and passed to the server as an environment variable, never written to settings.',
      validateInput: (x) => (x.trim().length < 8 ? 'That looks too short for a token.' : /\s/.test(x.trim()) ? 'A token has no spaces.' : undefined),
    });
    if (!v) return false;
    await ctx.secrets.store(secretKey(c.name), v.trim());
    return true;
  }

  async function saveConnectors(list: Connector[]) {
    await cfg().update('connectors', list, vscode.ConfigurationTarget.Global);
  }

  type KindItem = vscode.QuickPickItem & { connector: ConnectorKind };
  async function addConnector(preset?: ConnectorKind) {
    const kinds: KindItem[] = [
      { connector: 'datadog', label: '$(pulse) Datadog', description: 'remote server: metrics, logs, traces, monitors', detail: 'Sign in in the browser, or use an access token.' },
      { connector: 'grafana', label: '$(graph) Grafana', description: 'mcp-grafana, also Loki and Prometheus data sources', detail: 'Needs uv (uvx) and a service account token.' },
      { connector: 'prometheus', label: '$(flame) Prometheus', description: 'community server in Docker', detail: 'Needs Docker and your Prometheus address.' },
      { connector: 'sentry', label: '$(bug) Sentry', description: 'remote server: issues, events, releases', detail: 'Sign in in the browser, or use an access token.' },
      { connector: 'custom', label: '$(plug) Any other MCP server', description: 'a command that starts a stdio MCP server', detail: 'For example: npx -y @modelcontextprotocol/server-postgres postgres://…' },
    ];
    const kind = preset ?? (await vscode.window.showQuickPick(kinds, { title: 'JDogo: Add a connector', placeHolder: 'What should the agent connect to? It runs behind the JDogo proxy.' }))?.connector;
    if (!kind) return;
    const taken = connectors().map((c) => c.name);
    const base = { datadog: 'Datadog', grafana: 'Grafana', prometheus: 'Prometheus', sentry: 'Sentry', custom: 'MCP server' }[kind];
    const c: Connector = { kind, name: uniqueName(`${base} (JDogo)`, taken), adaptive: true };

    if (kind === 'datadog') {
      const site = await vscode.window.showQuickPick(Object.entries(DATADOG_SITES).map(([k, v]) => ({ label: k, description: v.label })),
        { title: 'Datadog site', placeHolder: 'Which site is your Datadog account on? It is in the address you log in at.' });
      if (!site) return;
      c.site = site.label;
      const ts = await vscode.window.showQuickPick(DATADOG_TOOLSETS.map((t) => ({ label: t, picked: t === 'core' })),
        { title: 'Datadog toolsets', placeHolder: 'Which tools may the agent use? core is Datadog’s default.', canPickMany: true });
      if (!ts) return;
      c.toolsets = ts.map((t) => t.label).join(',');
    }
    if (kind === 'datadog' || kind === 'sentry') {
      const a = await vscode.window.showQuickPick([
        { label: 'Sign in in the browser', description: 'recommended', id: 'browser' as const, detail: 'mcp-remote opens a browser the first time and keeps the sign-in.' },
        { label: 'Use an access token', id: 'token' as const, detail: kind === 'datadog' ? 'A Personal or Service Access Token, sent as a bearer header. No browser.' : 'A Sentry user auth token, sent as a bearer header.' },
      ], { title: `${base}: how to sign in` });
      if (!a) return;
      c.auth = a.id;
    }
    if (kind === 'grafana' || kind === 'prometheus') {
      const url = await vscode.window.showInputBox({
        title: `${base} address`, value: kind === 'grafana' ? 'http://localhost:3000' : 'http://localhost:9090', ignoreFocusOut: true,
        validateInput: (x) => { try { const u = new URL(x); return u.protocol.startsWith('http') ? undefined : 'Use http:// or https://'; } catch { return 'Not an address'; } },
      });
      if (!url) return;
      c.url = url.trim();
    }
    if (kind === 'custom') {
      const line = await vscode.window.showInputBox({ title: 'Command that starts the MCP server', placeHolder: 'npx -y @modelcontextprotocol/server-postgres postgres://localhost/db', ignoreFocusOut: true,
        validateInput: (x) => (splitCommand(x).length ? undefined : 'Enter a command') });
      if (!line) return;
      const [command, ...args] = splitCommand(line);
      c.command = command; c.args = args;
    }
    const name = await vscode.window.showInputBox({ title: 'Name in the MCP server list', value: c.name, ignoreFocusOut: true,
      validateInput: (x) => (!x.trim() ? 'Enter a name' : taken.includes(x.trim()) ? 'A connector has this name already' : undefined) });
    if (!name) return;
    c.name = name.trim();
    if (needsSecret(c) && !(await askSecret(c))) return;
    await saveConnectors([...connectors(), c]);
    changed.fire();
    const pick = await vscode.window.showInformationMessage(
      `${c.name} is ready. In Copilot Chat (Agent mode) open the tools list and turn it on; it starts the first time the agent uses it.`,
      'Open Chat', 'Copy command for other clients');
    if (pick === 'Open Chat') void vscode.commands.executeCommand('workbench.action.chat.open');
    if (pick === 'Copy command for other clients') await copyCommand(c);
  }

  async function copyCommand(c: Connector) {
    const s = serverSpec(c, cfg().get<string>('proxyVersion'));
    await vscode.env.clipboard.writeText(shellLine(s));
    void vscode.window.showInformationMessage('Copied. Use it with `claude mcp add <name> -- <command>` or in any MCP client config. Set the token in the environment yourself; it is not in the copied text.');
  }

  async function pickConnector(title: string): Promise<Connector | undefined> {
    const list = connectors();
    if (!list.length) { void vscode.window.showInformationMessage('No connectors yet.', 'Add a connector').then((x) => x && addConnector()); return; }
    return (await vscode.window.showQuickPick(list.map((c) => ({ label: c.name, description: c.kind, c })), { title }))?.c;
  }

  // ---------- status bar: tokens of the open JSON file ----------
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 90);
  bar.command = 'jdogo.compare';
  ctx.subscriptions.push(bar);
  let timer: NodeJS.Timeout | undefined;
  const isJson = (d?: vscode.TextDocument) => !!d && (d.languageId === 'json' || d.languageId === 'jsonl');
  function updateBar() {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const d = vscode.window.activeTextEditor?.document;
      if (!cfg().get<boolean>('statusBar.enabled', true) || !isJson(d) || d!.getText().length > 5_000_000) { bar.hide(); return; }
      try {
        const m = measure(d!.getText(), cfg().get<'readable' | 'compact'>('convert.mode', 'readable'));
        if (m.jsonTokens < 20) { bar.hide(); return; }
        bar.text = `$(zap) JDogo ${pct(m.saving)}`;
        bar.tooltip = new vscode.MarkdownString(`**${n(m.jdogoTokens)}** tokens as JDogo, **${n(m.jsonTokens)}** as minified JSON (o200k).\n\nSelect to compare and convert.`);
        bar.show();
      } catch { bar.hide(); }
    }, 500);
  }
  ctx.subscriptions.push(vscode.window.onDidChangeActiveTextEditor(updateBar), vscode.workspace.onDidChangeTextDocument((e) => {
    if (e.document === vscode.window.activeTextEditor?.document) updateBar();
  }));
  updateBar();

  // ---------- conversion ----------
  async function sourceText(uri?: vscode.Uri): Promise<string | undefined> {
    if (uri instanceof vscode.Uri) return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
    const e = vscode.window.activeTextEditor;
    if (!e) { void vscode.window.showWarningMessage('Open a JSON file first.'); return; }
    return e.selection.isEmpty ? e.document.getText() : e.document.getText(e.selection);
  }

  async function convertToJDogo(uri?: vscode.Uri) {
    const text = await sourceText(uri);
    if (text === undefined) return;
    try {
      const r = toJDogo(text, cfg().get<'readable' | 'compact'>('convert.mode', 'readable'));
      const doc = await vscode.workspace.openTextDocument({ language: 'jdogo', content: r.text });
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
      void vscode.window.showInformationMessage(`JDogo: ${n(r.jdogoTokens)} tokens, JSON: ${n(r.jsonTokens)} (${pct(r.saving)}). ${r.exact ? 'Decodes back exactly.' : 'Warning: does not decode back exactly.'}`);
    } catch (e) { void vscode.window.showErrorMessage((e as Error).message); }
  }

  async function convertToJson(uri?: vscode.Uri) {
    const text = await sourceText(uri);
    if (text === undefined) return;
    try {
      const doc = await vscode.workspace.openTextDocument({ language: 'json', content: toJson(text) });
      await vscode.window.showTextDocument(doc, { viewColumn: vscode.ViewColumn.Beside, preview: false });
    } catch (e) { void vscode.window.showErrorMessage(`Not JDogo text: ${(e as Error).message}`); }
  }

  async function compare() {
    const text = await sourceText();
    if (text === undefined) return;
    try {
      const r = measure(text, 'readable'), c = measure(text, 'compact');
      const pick = await vscode.window.showInformationMessage(
        `Minified JSON ${n(r.jsonTokens)} tokens · JDogo readable ${n(r.jdogoTokens)} (${pct(r.saving)}) · JDogo compact ${n(c.jdogoTokens)} (${pct(c.saving)}). o200k tokenizer.`,
        'Convert to JDogo', 'Explore more data');
      if (pick === 'Convert to JDogo') await convertToJDogo();
      if (pick === 'Explore more data') void vscode.env.openExternal(vscode.Uri.parse('https://jdogo.dev/playground'));
    } catch (e) { void vscode.window.showErrorMessage((e as Error).message); }
  }

  // ---------- .vscode/mcp.json ----------
  async function mcpFile(): Promise<vscode.Uri | undefined> {
    const fs = vscode.workspace.workspaceFolders || [];
    if (!fs.length) { void vscode.window.showWarningMessage('Open a folder first.'); return; }
    const f = fs.length === 1 ? fs[0] : await vscode.window.showWorkspaceFolderPick({ placeHolder: 'Which folder’s .vscode/mcp.json?' });
    return f && vscode.Uri.joinPath(f.uri, '.vscode', 'mcp.json');
  }
  async function readText(u: vscode.Uri) {
    try { return new TextDecoder().decode(await vscode.workspace.fs.readFile(u)); } catch { return undefined; }
  }
  async function editMcp(doWrap: boolean) {
    const u = await mcpFile();
    if (!u) return;
    const text = await readText(u);
    if (text === undefined) { void vscode.window.showInformationMessage('This folder has no .vscode/mcp.json. Add servers with JDogo: Add a connector instead.', 'Add a connector').then((x) => x && addConnector()); return; }
    try {
      const all = listMcp(text).filter((s) => (doWrap ? !s.wrapped && s.stdio : s.wrapped));
      if (!all.length) { void vscode.window.showInformationMessage(doWrap ? 'Every local server in .vscode/mcp.json is already behind the proxy (remote servers are added as connectors).' : 'No server in .vscode/mcp.json runs behind the proxy.'); return; }
      const pick = await vscode.window.showQuickPick(all.map((s) => ({ label: s.name, picked: true })), { canPickMany: true, title: doWrap ? 'Put the proxy in front of' : 'Remove the proxy from' });
      if (!pick?.length) return;
      const only = pick.map((p) => p.label);
      const r = doWrap ? wrap(text, proxyPackage(cfg().get<string>('proxyVersion')), true, only) : unwrap(text, only);
      await vscode.workspace.fs.writeFile(u, new TextEncoder().encode(r.text));
      const skipped = r.skipped.length ? ` Skipped: ${r.skipped.map((s) => `${s.name} (${s.why})`).join('; ')}.` : '';
      void vscode.window.showInformationMessage(`${doWrap ? 'Wrapped' : 'Unwrapped'}: ${r.changed.join(', ') || 'nothing'}.${skipped} Restart those servers from the MCP list to apply.`);
    } catch (e) { void vscode.window.showErrorMessage((e as Error).message); }
  }

  // ---------- proxy CLI in a terminal ----------
  function runProxy(sub: string) {
    const t = vscode.window.createTerminal({ name: `JDogo ${sub}` });
    t.show();
    t.sendText(`npx -y ${proxyPackage(cfg().get<string>('proxyVersion'))} ${sub}`);
  }

  ctx.subscriptions.push(
    vscode.commands.registerCommand('jdogo.addConnector', (kind?: ConnectorKind) => addConnector(typeof kind === 'string' ? kind : undefined)),
    vscode.commands.registerCommand('jdogo.removeConnector', async () => {
      const c = await pickConnector('Remove a connector');
      if (!c) return;
      await saveConnectors(connectors().filter((x) => x.name !== c.name));
      await ctx.secrets.delete(secretKey(c.name));
      changed.fire();
      void vscode.window.showInformationMessage(`Removed ${c.name} and its stored token.`);
    }),
    vscode.commands.registerCommand('jdogo.signIn', async () => {
      const c = await pickConnector('Set or change a token');
      if (!c) return;
      if (!needsSecret(c)) { void vscode.window.showInformationMessage(`${c.name} signs in ${c.auth === 'browser' ? 'in the browser the first time it starts' : 'without a token'}.`); return; }
      if (await askSecret(c)) changed.fire();
    }),
    vscode.commands.registerCommand('jdogo.toggleLens', async () => {
      const on = !cfg().get<boolean>('lens.enabled', true);
      await cfg().update('lens.enabled', on, vscode.workspace.workspaceFolders ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global);
      void vscode.window.showInformationMessage(`Data Lens is ${on ? 'on' : 'off'} for this workspace.`);
    }),
    vscode.commands.registerCommand('jdogo.wrapMcpJson', () => editMcp(true)),
    vscode.commands.registerCommand('jdogo.unwrapMcpJson', () => editMcp(false)),
    vscode.commands.registerCommand('jdogo.convertToJDogo', (u?: vscode.Uri) => convertToJDogo(u)),
    vscode.commands.registerCommand('jdogo.convertToJson', (u?: vscode.Uri) => convertToJson(u)),
    vscode.commands.registerCommand('jdogo.compare', () => compare()),
    vscode.commands.registerCommand('jdogo.report', () => runProxy('report')),
    vscode.commands.registerCommand('jdogo.doctor', () => runProxy('doctor')),
  );

  // First run: open the walkthrough once
  if (!ctx.globalState.get('jdogo.welcomed')) {
    void ctx.globalState.update('jdogo.welcomed', true);
    if (vscode.env.uiKind === vscode.UIKind.Desktop && !process.env.JDOGO_TEST) {
      void vscode.commands.executeCommand('workbench.action.openWalkthrough', 'jdogo-dev.jdogo#jdogo.start', false);
    }
  }

  return { servers };
}

/** Split a command line on spaces, keeping quoted parts together. */
export function splitCommand(line: string): string[] {
  const out: string[] = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(line))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

export function deactivate() {}
