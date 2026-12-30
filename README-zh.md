# dsh-mcp-extras

[![DSH plugin](https://img.shields.io/badge/dsh--plugin-✅-green)](https://github.com/topics/dsh-plugin)

[English](README-en.md) | 简体中文

**面向 DeepSeek Harness 的独立 MCP 扩展客户端插件——通过 stdio 与 Streamable HTTP 补齐 MCP Prompt 模板与资源订阅实时刷新能力。**

<!-- automd:compat -->
DSH `>=0.4.0-rc.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · Apache-2.0 · `@modelcontextprotocol/client@2.2.0`
<!-- /automd:compat -->

<!-- automd:npm-downloads -->
> npm 累计下载量：**769**（2026-12-19 至 2026-12-21，[官方 API 核验](https://api.npmjs.org/downloads/point/2026-12-19:2026-12-21/dsh-mcp-extras)；npm 官方口径，含 CI/镜像/爬虫）
<!-- /automd:npm-downloads -->

## 简介

`dsh-mcp-extras` 是面向 DeepSeek Harness（DSH）0.3.x 的外部插件，用于补足 DSH 内置 MCP 客户端明确不支持的 **MCP prompt templates**（`prompts/list`、`prompts/get`）与 **resource subscriptions**（`resources/subscribe`、`notifications/resources/updated` 缓存刷新、`resources/unsubscribe`）。

由于 DSH 内置 MCP 管理器不对外暴露共享连接或传输配置，本插件基于官方 SDK `@modelcontextprotocol/client@2.2.0` 为配置文件中显式声明的 server 建立惰性、持久的独立连接，并在配置了至少一个 server 时注册 7 个元工具。自 `0.2.0` 起新增共享 `ctx.mcpManager` OAuth 与 `${credential:REF}` 鉴权桥接（`src/shared-auth.js`），可复用宿主托管凭据而无需重复填写明文密钥。

## 快速上手

在 DeepSeek Harness Profile 中安装插件：

```bash
dsh plugin --profile <profile> add dsh-mcp-extras
```

在 Profile 的 `cordis.patch.yml` 中按 `id: mcp-extras` 声明至少一个 MCP server（完整配置示例见 [docs/configuration.md](docs/configuration.md)）：

```yaml
- id: mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

当 `servers` 为空对象 `{}` 时，插件保持空闲状态，不注册任何工具也不追加系统提示词。

**首跑对话示例（配置 server 后）**：*「用 `mcp_prompt_list` 列出 `local` 服务上可用的 MCP Prompt 模板，或用 `mcp_resource_subscribe` 订阅指定资源 URI。」*

## 核心能力

- **MCP Prompt 模板检索与渲染**：通过 `mcp_prompt_list` 自动聚合分页列出模板，通过 `mcp_prompt_get` 代入参数获取消息文本（二进制内容仅输出描述，不内联 base64）。
- **资源订阅与推送刷新**：`mcp_resource_subscribe` 建立订阅并写入初始快照；收到 `notifications/resources/updated` 时强制刷新缓存并合并重叠通知；`mcp_resource_unsubscribe` 冻结最后快照为 retired。
- **双模式资源读取（`live` / `cache`）**：`mcp_resource_read` 支持实时拉取（`live`）或读取订阅维护的本地快照（`cache`）。
- **双传输与惰性持久连接**：同时支持 `stdio` 子进程与 `streamable-http`，在首次工具调用时按需建连并保持至插件卸载。
- **严格配置校验与快速失败**：未知字段、非法 Header、URL 内嵌凭据及未显式允许的非回环明文 HTTP 均在激活时以 `McpExtrasConfigError` 拒绝。

## 工作原理

1. **按需注册**：当 `config.servers` 非空时向 `ctx.tools` 注册 7 个工具，并默认在系统提示词注入 `## MCP extras servers` 段（顺序 `3100`）。
2. **惰性建连与能力核验**：首次调用某 server 时协商 MCP 协议（`2025-11-25`）并校验 `prompts`、`resources`、`resources.subscribe` 能力声明。
3. **推送驱动刷新与断连标记**：收到更新通知后绕过 SDK 缓存强制重读；若连接意外断开，活跃订阅自动标记 `stale` 并移入 retired，待下次调用时重建连接。

## 命令、工具与界面

插件向代理注册 7 个工具（无独立 Web 面板或斜杠命令）：

| 工具名 | 关键参数 | 用途说明 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 列出已配置 server、连接状态、能力与订阅计数（不触发连接） |
| `mcp_prompt_list` | `server?`, `cursor?` | 列出 MCP prompt 模板（默认自动聚合分页） |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 按名称拉取并代入参数渲染 prompt 模板 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | 列出资源或 URI 模板（`kind: "templates"`） |
| `mcp_resource_read` | `server?`, `uri`, `source?` | 读取资源（默认 `live`，或用 `cache` 读取订阅快照） |
| `mcp_resource_subscribe` | `server?`, `uri` | 订阅资源并建立初始缓存快照 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 取消订阅并将最后快照冻结为 retired |

完整参数与限制说明见 [docs/configuration.md](docs/configuration.md)。

## 配置

所有全局预算与 server 传输配置均写在 `cordis.patch.yml` 的 `id: mcp-extras` 下（覆盖该行时会替换整个 `config` 对象）。完整字段表与示例见 [docs/configuration.md](docs/configuration.md)：

- `servers`（`{}`）：按 server 名映射的 `stdio` 或 `streamable-http` 配置。
- 超时与预算：`connectTimeoutMs`（`15000`）、`requestTimeoutMs`（`30000`）、`closeTimeoutMs`（`5000`）、`maxResultChars`（`30000`）、`maxSubscriptions`（`16`）、`maxListPages`（`16`）、`maxResponseBytes`（`8388608`）。
- 安全与提示词：`allowInsecureHttp`（`false`）、`promptSection`（`true`）。

## 安全边界、权限与已知限制

- **独立连接不共享内置 MCP**：不复用 DSH 内置 MCP 连接、OAuth 与 `${credential:REF}` 模板；同一 server 在两处同时配置会建立第二条连接。
- **stdio 子进程无沙箱**：子进程以当前系统用户权限运行；启动前会清洗匹配 `/KEY|PASSWORD|SECRET|TOKEN/i` 与 `DSH_` 前缀的父环境变量，再合并显式 `env`。
- **HTTP 安全守卫**：默认仅允许 `https://` 与 loopback `http://`，拒绝 URL 内嵌凭据与 3xx 重定向，并限制响应体大小。
- **实测边界**：`npm test` 28/28 通过（覆盖单元测试、stdio mock、Streamable HTTP mock 与真实 DSH `0.4.0-rc.1` `ToolRuntime`）；尚未覆盖第三方生产 MCP server 矩阵、Web GUI 实装与 `list_changed` 通知。

## 兼容性

- **DeepSeek Harness**：`>=0.4.0-rc.1 <0.5.0-0`
- **Node.js**：`>=24.9.0 <25 || >=26.13.1`
- **运行时依赖**：`@modelcontextprotocol/client@2.2.0`

## 扩展与进阶

- **通过 Loader 注入密钥**：避免在 `cordis.patch.yml` 中写明文令牌，改用 `!!js process.env.MY_TOKEN`；诊断输出会对长度 `>= 4` 的配置密钥自动脱敏。
- **按代理裁剪工具权限**：可通过 DSH 的 `tools.restrict()` 限制仅特定代理可调用 `mcp_prompt_*` 或 `mcp_resource_*`。

## FAQ

**本插件会替代 DSH 内置的 MCP 客户端吗？**
不会。常规 MCP 工具调用与资源读取仍建议使用 DSH 内置客户端，仅在需要 Prompt 模板或资源订阅刷新时在本插件单独配置对应 server。

**连接意外断开后，已订阅的资源快照会丢失吗？**
不会。活跃订阅会被标记为 `stale` 并转入 retired，仍可通过 `mcp_resource_read` 传 `source: "cache"` 查看最后一次快照；下一次工具调用会自动重建连接。

**安装完插件后为什么看不到任何新增工具？**
默认 `servers` 为空对象 `{}`，插件处于空闲态；在 `cordis.patch.yml` 配置至少一个 server 并重载后才会注册 7 个工具。

## 生态与互操作

`dsh-mcp-extras` 属于 PerryLink DeepSeek Harness 插件家族，可与 `dsh-mcp-panel` 及 DSH 内置 MCP 能力配合使用。完整的 PerryLink 插件目录见 [docs/family.md](docs/family.md)。

## 开发与许可证

```bash
npm install
npm test
npm run demo
```

本项目基于 [Apache-2.0](LICENSE) 许可证开源。

<!-- automd:footer -->
