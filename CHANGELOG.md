# Changelog

## Unreleased

- Sentry connector with a token: send it as `Sentry-Bearer`, as Sentry's remote MCP server expects (`Bearer` is kept for its OAuth sign-in).

## 0.1.0 (2026-12-31)

- Data Lens over each workspace folder, offered to Copilot agent mode.
- Connectors: Datadog, Grafana, Prometheus, Sentry and any MCP server, behind the JDogo proxy.
- Wrap and unwrap the servers in .vscode/mcp.json.
- JSON to JDogo and back, with token counts in the status bar.
- Syntax highlighting for .jdogo files.
