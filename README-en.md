<div align="center">

# dsh-mcp-extras

**Independent MCP client plugin for DeepSeek Harness: adds MCP prompt templates and notification-driven resource subscriptions with cached refresh over `stdio` and `streamable-http`.**

[简体中文](README.md) | **English** | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Market Details](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (Cordis row ID `perrylink-mcp-extras`) opens independent lazy persistent `@modelcontextprotocol/client@2.2.0` connections to bring `prompts/list`, `prompts/get`, `resources/subscribe`, and `notifications/resources/updated` cache refresh to DeepSeek Harness. When `servers` is empty (`{}`), the plugin stays idle and registers zero tools.

## Quick Start

1. Install into your DSH workspace:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Declare at least one MCP server under `perrylink-mcp-extras` in your profile's `cordis.patch.yml` (full schema in [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Try this first prompt:

> List available MCP prompt templates on server `local` with `mcp_prompt_list`, or subscribe to a resource URI with `mcp_resource_subscribe`.

## Core Capabilities

- **MCP prompt templates**: Paginated template listing (`mcp_prompt_list`) and argument rendering (`mcp_prompt_get`, summarizing binary blobs without inlining base64).
- **Live resource subscriptions & coalesced refresh**: `mcp_resource_subscribe` captures an initial snapshot, refreshes on `notifications/resources/updated` with overlapping-notification coalescing, and freezes retired snapshots on `mcp_resource_unsubscribe`.
- **Dual read modes (`live` / `cache`)**: `mcp_resource_read` supports fresh `live` fetches and fast `cache` reads of active or retired snapshots.
- **Lazy connections & strict config validation**: Connects on first call across `stdio` and `streamable-http`, rejecting unknown fields, URL-embedded credentials, and non-loopback plaintext HTTP unless `allowInsecureHttp: true` is set.

## Commands, Tools & UI

Registers 7 agent-callable tools when `config.servers` is non-empty (no standalone Web UI or slash commands):

| Tool | Key Parameters | Purpose |
| --- | --- | --- |
| `mcp_extras_servers` | — | List configured servers, connection status, capabilities, and subscription counts |
| `mcp_prompt_list` | `server?`, `cursor?` | List MCP prompt templates |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Fetch and render a named prompt template with arguments |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | List resources or URI templates (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Read a resource (`live` default, or `cache` for subscription snapshots) |
| `mcp_resource_subscribe` | `server?`, `uri` | Subscribe to a resource and populate its initial cached snapshot |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Unsubscribe and freeze the last snapshot as retired |

## Configuration

All global budgets and server transports are configured under `perrylink-mcp-extras` in `cordis.patch.yml` (see [docs/configuration.md](docs/configuration.md)):

| Key | Default | Description |
| --- | --- | --- |
| `servers` | `{}` | Named MCP server map (`stdio` or `streamable-http`) |
| `connectTimeoutMs` | `15000` | Timeout in milliseconds for establishing an MCP connection |
| `requestTimeoutMs` | `30000` | Timeout in milliseconds for a single MCP request |
| `closeTimeoutMs` | `5000` | Timeout in milliseconds when closing a connection |
| `maxResultChars` | `30000` | Maximum character budget for tool return payloads |
| `maxSubscriptions` | `16` | Maximum number of concurrent active resource subscriptions |
| `maxListPages` | `16` | Maximum number of pages fetched during auto-pagination |
| `maxResponseBytes` | `8388608` | Maximum HTTP response size in bytes (8 MiB) |
| `allowInsecureHttp` | `false` | Permit non-loopback plaintext HTTP endpoints when explicitly enabled |
| `promptSection` | `true` | Inject the `## MCP extras servers` system-prompt section |

## Security Boundaries & Compatibility

- **Independent connections & env scrubbing**: Does not share DSH's built-in MCP connections. `stdio` subprocesses run with OS user permissions and scrub parent env vars matching `/KEY|PASSWORD|SECRET|TOKEN/i` or `DSH_` before merging explicit `env`.
- **HTTP guards & disconnect semantics**: Permits HTTPS and loopback HTTP by default, rejects URL-embedded credentials and 3xx redirects, and marks active subscriptions `stale` without auto-reconnect on unexpected disconnects.
- **Compatibility**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` (compatible with `0.4.1-alpha.1` PTC default mode), Node.js `^24.22.3 || >=26.13.1`, runtime dependency `@modelcontextprotocol/client@2.2.0` (see [docs/family.md](docs/family.md)).

## Development & License

```bash
pnpm install
pnpm run check
```

Licensed under [Apache-2.0](LICENSE). See [docs/MARKET-en.md](docs/MARKET-en.md) and [docs/MARKET-zh.md](docs/MARKET-zh.md) for market details.
