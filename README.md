# dsh-mcp-extras

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

English | [简体中文](README-zh.md)

**Independent MCP client plugin for DeepSeek Harness — adds MCP prompt templates and live resource subscriptions with cached refresh over stdio and Streamable HTTP.**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` (`0.4.1-alpha.1` PTC default mode compatible) · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · `@modelcontextprotocol/client@2.2.0`
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**769**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-mcp-extras)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->


### Try This First

> List available MCP prompt templates on server `local` with `mcp_prompt_list`, or subscribe to a resource URI with `mcp_resource_subscribe`.

## Overview

`dsh-mcp-extras` is an external DeepSeek Harness (DSH) bundle that brings MCP prompt templates (`prompts/list`, `prompts/get`) and resource subscriptions (`resources/subscribe`, `notifications/resources/updated` cache refresh, `resources/unsubscribe`) to DSH 0.4.x — capabilities that DSH's built-in MCP client intentionally leaves unsupported.

Because DSH's built-in MCP manager does not publish a shared client service or transport config, `dsh-mcp-extras` opens its own lazy, persistent `@modelcontextprotocol/client@2.2.0` connections for servers explicitly declared in its plugin config, registering seven meta-tools when at least one server is configured. Since `0.2.0`, it also provides a shared `ctx.mcpManager` OAuth and `${credential:REF}` authentication bridge (`src/shared-auth.js`) to reuse host-managed tokens without duplicating plaintext secrets.

## Quick Start

Install the plugin into your DSH profile:

```bash
dsh plugin --profile <profile> add dsh-mcp-extras
```

Declare one or more MCP servers under `id: mcp-extras` in your profile's `cordis.patch.yml` (full schema in [docs/configuration.md](docs/configuration.md)):

```yaml
- id: mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

When `servers` is empty (`{}`), the plugin remains idle and registers zero tools or prompt sections.

**First-run chat prompt (after configuring a server):** *"List available MCP prompt templates on server `local` with `mcp_prompt_list`, or subscribe to a resource URI with `mcp_resource_subscribe`."*

## Core Capabilities

- **MCP prompt templates**: Lists paginated prompt templates (`mcp_prompt_list`) and renders prompt messages with arguments (`mcp_prompt_get`, describing binary blobs without inlining base64).
- **Live resource subscriptions**: Subscribes to server resources (`mcp_resource_subscribe`), captures an initial snapshot, refreshes the cache on `notifications/resources/updated` with overlapping-notification coalescing, and freezes retired snapshots on `mcp_resource_unsubscribe`.
- **Dual read modes (`live` vs `cache`)**: `mcp_resource_read` supports fresh `live` fetches as well as fast `cache` reads of active or retired subscription snapshots.
- **Lazy persistent connections & stdio/HTTP transports**: Connects on first tool call and supports both `stdio` subprocesses and `streamable-http` endpoints.
- **Strict config validation & fail-fast errors**: Rejects unknown fields, malformed headers, credentials embedded in URLs, and non-loopback plaintext HTTP unless `allowInsecureHttp: true` is explicitly set.

## How It Works

1. **Idle or Active Registration**: If `config.servers` is non-empty, the plugin registers seven tools into `ctx.tools` and an optional `## MCP extras servers` system-prompt section (order `3100`).
2. **Lazy Connection & Capability Check**: The first call targeting a server negotiates MCP (`initialize`, legacy `2025-11-25`) and validates server capabilities (`prompts`, `resources`, `resources.subscribe`) before sending requests.
3. **Notification-Driven Cache Refresh**: Active subscriptions listen for `notifications/resources/updated`, re-read via `cacheMode: 'refresh'`, coalesce overlapping notifications, and mark subscriptions `stale` if the connection drops unexpectedly.

## Commands, Tools & UI

`dsh-mcp-extras` registers seven agent-callable tools (no standalone Web UI or slash commands):

| Tool | Key Parameters | Purpose |
| --- | --- | --- |
| `mcp_extras_servers` | — | List configured servers, connection status, capabilities, and subscription counts without connecting |
| `mcp_prompt_list` | `server?`, `cursor?` | List MCP prompt templates (auto-paginated unless `cursor` is specified) |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Fetch and render a named prompt template with arguments |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | List resources or URI templates (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Read a resource (`source: "live"` default, or `"cache"` for subscription snapshots) |
| `mcp_resource_subscribe` | `server?`, `uri` | Subscribe to a resource and populate its initial cached snapshot |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Unsubscribe and freeze the last snapshot as retired |

See [docs/configuration.md](docs/configuration.md) for complete schemas and limits.

## Configuration

All global budgets and server transports are configured under `id: mcp-extras` in `cordis.patch.yml` (note that Cordis patch overrides replace the entire `config` object). Full defaults and examples are in [docs/configuration.md](docs/configuration.md):

- `servers` (`{}`): Named server map (`stdio` or `streamable-http`).
- Timeouts & budgets: `connectTimeoutMs` (`15000`), `requestTimeoutMs` (`30000`), `closeTimeoutMs` (`5000`), `maxResultChars` (`30000`), `maxSubscriptions` (`16`), `maxListPages` (`16`), `maxResponseBytes` (`8388608`).
- Security & prompt: `allowInsecureHttp` (`false`), `promptSection` (`true`).

## Security Boundaries, Permissions & Known Limitations

- **Independent connections**: Does not share DSH's built-in MCP connections, OAuth flows, or `${credential:REF}` templates; declaring the same server in both places opens a second connection.
- **Unsandboxed stdio subprocesses**: `stdio` commands run with the current OS user's permissions. Parent environment variables matching `/KEY|PASSWORD|SECRET|TOKEN/i` or starting with `DSH_` are scrubbed before merging explicit `env`.
- **HTTP transport guards**: Permits `https://` and loopback `http://` by default, rejects URL-embedded credentials and 3xx redirects, and enforces `maxResponseBytes`.
- **Verification boundary**: 28/28 tests pass across unit, stdio mock, Streamable HTTP mock, and real DSH `0.4.0-rc.1` `ToolRuntime` integration; third-party production MCP servers, live Web GUI installation, OAuth, and `list_changed` notifications are outside the verified scope.

## Compatibility

- **DeepSeek Harness**: `>=0.4.0-rc.1 <0.5.0-0` (compatible with `0.4.1-alpha.1` PTC default mode)
- **Node.js**: `^24.22.3 || >=26.13.1`
- **Runtime dependency**: `@modelcontextprotocol/client@2.2.0`

## Extensions & Advanced Usage

- **Secret injection via Cordis Loader**: Avoid plaintext tokens in `cordis.patch.yml` by using `!!js process.env.MY_TOKEN` in `env` or `headers`; diagnostic messages automatically redact configured secrets (length `>= 4`).
- **Scoping tools per agent**: Use DSH's `tools.restrict()` if you only want specific agents to access `mcp_prompt_*` or `mcp_resource_*` tools.

## FAQ

**Does `dsh-mcp-extras` replace DSH's built-in MCP client?**
No. Continue using DSH's built-in MCP client for server tools and standard resource reads; add a server to `dsh-mcp-extras` only when you need MCP prompt templates or resource subscriptions.

**What happens if a server disconnects while a resource is subscribed?**
Active subscriptions for that server are marked `stale` and moved to retired without automatic reconnect. The next tool call reconnects, and you can inspect the last cached snapshot via `source: "cache"`.

**Why are no tools registered right after installing the plugin?**
By default `servers` is `{}` so the plugin stays idle until you declare at least one server in `cordis.patch.yml`.

## Ecosystem & Interoperability

`dsh-mcp-extras` is part of the PerryLink DeepSeek Harness plugin family and complements `dsh-mcp-panel` and DSH's built-in MCP services. See [docs/family.md](docs/family.md) for the complete PerryLink plugin catalog.

## Development & License

```bash
npm install
npm test
npm run demo
```

Licensed under the [Apache-2.0](LICENSE) License.

<!-- automd:footer -->

### 从 DSH Desktop 市场安装

所有 PerryLink 插件均可在 DSH Desktop 内置市场中浏览：**市场 → 来源 → 添加来源 → 粘贴** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **→ 选中**。安装仍需通过市场的 npm 身份校验与你的确认。
<!-- /automd:footer -->
