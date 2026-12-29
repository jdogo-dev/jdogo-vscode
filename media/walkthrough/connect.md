## Connectors

Monitoring servers answer with large JSON: series, log lines, spans. Behind the JDogo proxy in adaptive mode, a list of
rows reaches the agent as a short handle it queries exactly; other large results arrive as compact JDogo.

| Connector | What runs | Sign-in |
|---|---|---|
| Datadog | Datadog's remote MCP server, through `mcp-remote` | browser, or a Personal/Service Access Token |
| Grafana | `uvx mcp-grafana` (also Loki, Prometheus data sources) | service account token |
| Prometheus | community server in Docker | none |
| Sentry | Sentry's remote MCP server, through `mcp-remote` | browser, or an auth token |
| Any other | your command | your server's |

Tokens are kept in VS Code secret storage and passed as environment variables; they are never written to settings.
JDogo is not affiliated with Datadog, Grafana Labs, Sentry or the Prometheus project.
