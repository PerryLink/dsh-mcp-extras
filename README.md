<div align="center">

# dsh-mcp-extras

**面向 DeepSeek Harness 的独立 MCP 客户端扩展插件：通过 `stdio` 与 `streamable-http` 提供 MCP 提示词模板与通知驱动的资源订阅缓存刷新。**

**简体中文** | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [市场详情](docs/MARKET-zh.md)

</div>

`dsh-mcp-extras`（Cordis 行 ID `perrylink-mcp-extras`）通过独立的 `@modelcontextprotocol/client@2.2.0` 懒加载持久连接，为 DSH 补充内置 MCP 客户端未覆盖的 `prompts/list`、`prompts/get`、`resources/subscribe` 与 `notifications/resources/updated` 缓存刷新能力；未配置 `servers` 时保持静默零注册。

## 快速上手

1. 在 DSH 工作区安装插件：

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. 在 profile 的 `cordis.patch.yml` 中配置至少一个 MCP 服务器（完整 schema 见 [docs/configuration.md](docs/configuration.md)）：

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. 装完并配置后第一句试试：

> 用 `mcp_prompt_list` 列出服务器 `local` 可用的 MCP 提示词模板，或用 `mcp_resource_subscribe` 订阅一个资源 URI。

## 核心能力

- **MCP 提示词模板**：分页列出模板（`mcp_prompt_list`）并带参渲染消息（`mcp_prompt_get`，二进制内容仅描述摘要不内联 base64）。
- **实时资源订阅与缓存合并**：`mcp_resource_subscribe` 建立初始快照，收到 `notifications/resources/updated` 时合并重叠通知并刷新缓存，`mcp_resource_unsubscribe` 冻结已退役快照。
- **双模式读取（`live` / `cache`）**：`mcp_resource_read` 支持实时拉取或快速读取活跃/已退役订阅缓存快照。
- **懒加载连接与严格配置校验**：首次调用时建连，支持 `stdio` 与 `streamable-http`，拒绝未知字段、URL 内嵌凭据与非回环明文 HTTP（除非显式开启 `allowInsecureHttp: true`）。

## 命令、工具与界面

`config.servers` 非空时注册 7 个工具，无独立 Web UI 或斜杠命令：

| 工具名 | 关键参数 | 用途 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 列出已配置服务器、连接状态、能力与订阅计数（不建连） |
| `mcp_prompt_list` | `server?`, `cursor?` | 列出 MCP 提示词模板 |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 拉取并渲染指定提示词模板 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | 列出资源或 URI 模板（`kind: "templates"`） |
| `mcp_resource_read` | `server?`, `uri`, `source?` | 读取资源（默认 `live`，或读取订阅快照 `cache`） |
| `mcp_resource_subscribe` | `server?`, `uri` | 订阅资源并初始化缓存快照 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 取消订阅并将末次快照冻结为已退役 |

## 配置

所有全局预算与传输项在 `cordis.patch.yml` 的 `perrylink-mcp-extras` 节点下配置（详见 [docs/configuration.md](docs/configuration.md)）：

| 键 | 默认值 | 说明 |
| --- | --- | --- |
| `servers` | `{}` | 命名 MCP 服务器映射表（`stdio` 或 `streamable-http`） |
| `connectTimeoutMs` | `15000` | 建立 MCP 连接的超时时间（毫秒） |
| `requestTimeoutMs` | `30000` | 单次 MCP 请求超时时间（毫秒） |
| `closeTimeoutMs` | `5000` | 关闭连接超时时间（毫秒） |
| `maxResultChars` | `30000` | 工具返回文本的最大字符数预算 |
| `maxSubscriptions` | `16` | 并发活跃资源订阅上限 |
| `maxListPages` | `16` | 自动分页拉取的最大页数 |
| `maxResponseBytes` | `8388608` | 单次 HTTP 响应体最大字节数（8 MiB） |
| `allowInsecureHttp` | `false` | 是否允许非回环地址的明文 HTTP 端点 |
| `promptSection` | `true` | 是否向系统提示注入 `## MCP extras servers` 说明块 |

## 安全边界与兼容性

- **独立连接与环境清洗**：不共享 DSH 内置 MCP 连接；`stdio` 子进程以当前系统用户权限运行，默认清洗含 `KEY/PASSWORD/SECRET/TOKEN` 或 `DSH_` 前缀的父环境变量后再合并显式 `env`。
- **HTTP 防护与断连语义**：默认仅允许 HTTPS 与回环 HTTP，拒绝 URL 内嵌凭据与 3xx 重定向；连接意外断开时将订阅标为 `stale` 且不自动重连。
- **兼容版本**：DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`（已适配 `0.4.1-alpha.1` PTC 默认模式）；Node.js `^24.22.3 || >=26.13.1`；运行时依赖 `@modelcontextprotocol/client@2.2.0`（插件家族见 [docs/family.md](docs/family.md)）。

## 开发与许可证

```bash
pnpm install
pnpm run check
```

基于 [Apache-2.0](LICENSE) 许可证发布。市场详情见 [docs/MARKET-zh.md](docs/MARKET-zh.md) 与 [docs/MARKET-en.md](docs/MARKET-en.md)。
