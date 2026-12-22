# Configuration & Reference (`dsh-mcp-extras`)

`dsh-mcp-extras` is configured in your DSH profile `cordis.patch.yml` under `id: mcp-extras`. Note that Cordis patch overrides replace the entire `config` object for the row, so include the full `servers` map when overriding.

## Global Config Options

| Key | Default | Description |
| --- | --- | --- |
| `servers` | `{}` | Map of server name (`[A-Za-z0-9_-]{1,32}`) to transport config. When empty, the plugin stays idle and registers zero tools or prompt sections. |
| `connectTimeoutMs` | `15000` | Per-connection handshake timeout (spawn or HTTP connect) |
| `requestTimeoutMs` | `30000` | Per-request MCP call timeout |
| `closeTimeoutMs` | `5000` | Timeout waiting for connection/subprocess shutdown |
| `maxResultChars` | `30000` | Character budget for model-visible prompt/resource text |
| `maxSubscriptions` | `16` | Maximum simultaneous active resource subscriptions |
| `maxListPages` | `16` | Maximum pages auto-aggregated by list calls |
| `maxResponseBytes` | `8388608` | HTTP response body limit (8 MiB, checked on `Content-Length` and stream) |
| `allowInsecureHttp` | `false` | Allow plaintext `http://` to non-loopback hosts (not recommended) |
| `promptSection` | `true` | Register `## MCP extras servers` system prompt section (order `3100`) when servers are configured |

## Server Transport Schemas

Unknown fields, malformed header names/values (CR/LF/NUL), credentials embedded in URLs, or non-loopback plaintext HTTP without `allowInsecureHttp: true` fail fast with `McpExtrasConfigError`.

- **`transport: stdio`**: `command` (required), `args[]`, `env{}`, `cwd`.
- **`transport: streamable-http`**: `url` (required), `headers{}`, optional `allowInsecureHttp` (overrides global).

## Example (`cordis.patch.yml`)

```yaml
- id: mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
        env:
          MY_TOKEN: !!js process.env.MY_TOKEN
      remote:
        transport: streamable-http
        url: https://mcp.example.com/mcp
        headers:
          Authorization: !!js '`Bearer ${process.env.MCP_TOKEN}`'
    promptSection: true
    connectTimeoutMs: 15000
    requestTimeoutMs: 30000
    maxResultChars: 30000
    maxSubscriptions: 16
```

## Registered Tools

| Tool | Key Parameters | Required Capability |
| --- | --- | --- |
| `mcp_extras_servers` | — | — (does not open connections) |
| `mcp_prompt_list` | `server?`, `cursor?` | `prompts` |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | `prompts` |
| `mcp_resource_list` | `server?`, `kind?` (`templates`), `cursor?` | `resources` |
| `mcp_resource_read` | `server?`, `uri`, `source?` (`live` \| `cache`) | `resources` |
| `mcp_resource_subscribe` | `server?`, `uri` | `resources.subscribe` |
| `mcp_resource_unsubscribe` | `server?`, `uri` | `resources.subscribe` |
