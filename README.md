# JDogo for VS Code

Give Copilot's agent mode your data files, Datadog, Grafana, Prometheus and Sentry, for fewer tokens. Every server runs
behind the [JDogo MCP proxy](https://jdogo.dev/docs/mcp): a large list of rows reaches the agent as a short handle it
queries exactly, and other large JSON arrives as compact JDogo that decodes back to the same data.

## What you get

| | |
|---|---|
| **Data Lens** | Offered for every workspace folder. The agent asks exact questions of CSV, TSV, JSON and JSONL files (counts, sums, group-by, filters) instead of reading them whole. Runs on your machine. |
| **Connectors** | **JDogo: Add a connector** asks two or three questions and adds Datadog, Grafana, Prometheus, Sentry or any MCP server, behind the proxy. Tokens go to VS Code secret storage. |
| **Wrap what you have** | **JDogo: Put the proxy in front of the servers in .vscode/mcp.json** keeps your comments and can be undone exactly. |
| **Token counts** | Open a JSON file: the status bar shows its saving as JDogo (o200k tokenizer). Convert JSON ↔ JDogo from the editor title, the context menu or the Explorer. |
| **.jdogo files** | Syntax highlighting. |

Needs VS Code 1.101 or later and Node.js 18 or later (for `npx`). Grafana needs [uv](https://docs.astral.sh/uv/);
Prometheus needs Docker.

## Connect in a minute

1. Run **JDogo: Add a connector** from the Command Palette.
2. Pick the service and answer its questions:

| Connector | What runs | You provide |
|---|---|---|
| Datadog | Datadog's remote MCP server, through `mcp-remote` | your site (US1, US3, US5, EU1, AP1, AP2, UK1), toolsets, and a browser sign-in or a Personal/Service Access Token |
| Grafana | `uvx mcp-grafana` (also Loki and Prometheus data sources) | Grafana address and a service account token (Viewer reads) |
| Prometheus | community `prometheus-mcp-server` in Docker | Prometheus address |
| Sentry | Sentry's remote MCP server, through `mcp-remote` | a browser sign-in or an auth token |
| Any other | your command | the command line |

3. In Copilot Chat, switch to **Agent**, open the tools list and turn the server on. It starts the first time the
   agent uses it.

To use the same connector in Claude Code, Cursor or Codex, choose **Copy command for other clients** after adding it.

## Settings

| Setting | Default | |
|---|---|---|
| `jdogo.lens.enabled` | `true` | Offer Data Lens for each workspace folder |
| `jdogo.connectors` | `[]` | The connectors (no secrets here) |
| `jdogo.proxyVersion` | `4` | Version of `@jdogo/mcp-proxy` that npx runs |
| `jdogo.convert.mode` | `readable` | `readable` keeps every value in full; `compact` is smallest |
| `jdogo.statusBar.enabled` | `true` | Token saving in the status bar |

## Privacy

The extension sends nothing anywhere. Data Lens reads files on your machine. Connectors talk to the service you
configure, with the credentials you give them. Tokens are kept in VS Code secret storage and passed to the server as
environment variables, never as command-line arguments.

## Known limits

- With a wrong Datadog or Sentry token, `mcp-remote` stops with a 401 error but stays running, so VS Code may show the
  server as starting. Fix the token with **JDogo: Set or change a connector's token** and restart the server.
- Datadog's server already sends compact tables and caps each reply, so the proxy passes its results through
  unchanged; ask Datadog's own `analyze_datadog_logs` for counts. Tested on a Datadog account (EU1) on 31 December 2026.
  Sentry returns JSON, which the proxy shortens (Sentry tested with browser and token sign-in the same day).

JDogo is not affiliated with Datadog, Grafana Labs, Sentry or the Prometheus project.

## Develop

```sh
npm install
npm test               # typecheck + unit tests
npm run test:vscode    # runs the extension inside a downloaded VS Code
npm run package        # builds jdogo-<version>.vsix
```

Apache-2.0
