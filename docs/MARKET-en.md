# dsh-mcp-extras — MCP Prompts & Resource Subscriptions

`dsh-mcp-extras` (Cordis row ID `perrylink-mcp-extras`) opens independent lazy persistent `@modelcontextprotocol/client@2.2.0` connections to bring MCP prompt templates (`prompts/list`, `prompts/get`) and notification-driven resource subscriptions (`resources/subscribe`, `notifications/resources/updated` cache refresh, `resources/unsubscribe`) to DeepSeek Harness over `stdio` and `streamable-http`.

## Core Tools

Registers 7 tools when `config.servers` is non-empty (stays idle with zero registrations when `servers` is `{}`):

| Tool | Key Parameters | Purpose |
| --- | --- | --- |
| `mcp_extras_servers` | — | List configured servers, connection status, capabilities, and subscription counts |
| `mcp_prompt_list` | `server?`, `cursor?` | List paginated MCP prompt templates |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Fetch and render a named prompt template with arguments |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | List resources or URI templates (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Read a resource (`live` default, or `cache` for subscription snapshots) |
| `mcp_resource_subscribe` | `server?`, `uri` | Subscribe to a resource and populate its initial cached snapshot |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Unsubscribe and freeze the last snapshot as retired |

## Security Boundaries & Limitations

- **Independent connections & env scrubbing**: Does not share DSH's built-in MCP connections. `stdio` subprocesses run with OS user permissions and scrub parent env vars matching `/KEY|PASSWORD/SECRET|TOKEN/i` or `DSH_` before merging explicit `env`.
- **HTTP transport guards**: Permits HTTPS and loopback HTTP by default, rejects URL-embedded credentials and 3xx redirects, and enforces `maxResponseBytes` unless `allowInsecureHttp: true` is explicitly set.
- **No silent auto-reconnect**: Unexpected disconnects mark active subscriptions `stale` and retire their snapshots until the next tool call reconnects.
