# dsh-mcp-extras

[![npm version](https://img.shields.io/npm/v/dsh-mcp-extras?style=flat-square&labelColor=2B3245&color=CB3837)](https://www.npmjs.com/package/dsh-mcp-extras)
[![License: Apache-2.0](https://img.shields.io/badge/license-Apache--2.0-3366CC?style=flat-square&labelColor=2B3245)](LICENSE)
[![dshfind downloads](https://dshfind.com/api/badge/PerryLink/dsh-mcp-extras?metric=downloads)](https://dshfind.com/plugins/PerryLink/dsh-mcp-extras?ref=badge)

[简体中文](README.md) · [English](README-en.md)

**DSH plugin: MCP prompt templates, live resource subscriptions, and shared `ctx.mcpManager` OAuth / `${credential:REF}` auth bridging over an independent MCP client connection.**

<!-- automd:compat -->
> Compatibility: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · License `Apache-2.0`
<!-- /automd:compat -->

> Community plugin maintained by PerryLink (not affiliated with DeepSeek).

## Quick Start

1. Install in your DSH profile:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Verify the plugin is mounted:

```bash
# macOS / Linux
dsh --profile <name> --dump-config | grep -A4 'perrylink-mcp-extras'
# Windows PowerShell
dsh --profile <name> --dump-config | Select-String 'perrylink-mcp-extras' -Context 0,4
```

3. Uninstall anytime:

```bash
dsh plugin --profile <name> remove dsh-mcp-extras
```

### Try this first after install

> Use dsh-mcp-extras to run a quick dry-run check on my current workspace and summarize the results.

### Install from DSH Desktop Marketplace

Browse all PerryLink plugins inside DSH Desktop: **Marketplace -> Sources -> Add Source -> paste** `https://perrylink-dsh-catalog.perrylink.workers.dev/catalog-source.json` **-> Select**. Installation still goes through npm identity verification and your confirmation.

## Tools & Capabilities

| Tool | Permission / Risk | Purpose |
| --- | --- | --- |
| `mcp_extras_servers` | — | List configured servers, connection status, capabilities, and subscription counts without connecting |
| `mcp_prompt_list` | `server?`, `cursor?` | List MCP prompt templates (auto-paginated unless `cursor` is specified) |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Fetch and render a named prompt template with arguments |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | List resources or URI templates (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Read a resource (`source: "live"` default, or `"cache"` for subscription snapshots) |
| `mcp_resource_subscribe` | `server?`, `uri` | Subscribe to a resource and populate its initial cached snapshot |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Unsubscribe and freeze the last snapshot as retired |

## Permissions & Security Boundary

- **Declared Capabilities**: `tools:register`
- **Local-First Execution**: Runs inside your local DeepSeek Harness runtime with zero telemetry sent to PerryLink.
- **Compatibility**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `>=24.9.0 <25 || >=26.13.1`.

## Development & License

```bash
pnpm install
pnpm test
```

Released under the Apache-2.0 License.

## DSH Compatibility

- Verified compatible with **DeepSeek Harness `0.4.0-rc.1`** (Cordis 4.x lifecycle & plugin contract, `engines.dsh`: `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`).
