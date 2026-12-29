## Wrap the servers you already have

**JDogo: Put the proxy in front of the servers in .vscode/mcp.json** changes each local server from

```json
"github": { "command": "docker", "args": ["run", "-i", "--rm", "ghcr.io/github/github-mcp-server"] }
```

to

```json
"github": { "command": "npx", "args": ["-y", "@jdogo/mcp-proxy@4", "--adaptive", "--", "docker", "run", "-i", "--rm", "ghcr.io/github/github-mcp-server"] }
```

Comments and formatting in the file are kept. **JDogo: Remove the proxy** restores every server exactly.
The proxy only rewrites a result when the JDogo text decodes back to the same data and is smaller.
