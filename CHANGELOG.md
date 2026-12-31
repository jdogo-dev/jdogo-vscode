# Changelog

## 0.1.1 (2026-12-31)

- Sentry connector with a token: send it as `Sentry-Bearer`, as Sentry's remote MCP server expects (`Bearer` is kept for its OAuth sign-in). In 0.1.0 token sign-in to Sentry failed.
- Tested on real accounts: Sentry (browser and token sign-in) and Datadog (EU1, browser sign-in).

## 0.1.0 (2026-12-31)

- Data Lens over each workspace folder, offered to Copilot agent mode.
- Connectors: Datadog, Grafana, Prometheus, Sentry and any MCP server, behind the JDogo proxy.
- Wrap and unwrap the servers in .vscode/mcp.json.
- JSON to JDogo and back, with token counts in the status bar.
- Syntax highlighting for .jdogo files.
