# dsh-mcp-extras — MCP 提示模板与资源订阅

`dsh-mcp-extras`（Cordis 行 ID `perrylink-mcp-extras`）通过独立的 `@modelcontextprotocol/client@2.2.0` 懒加载持久连接，为 DeepSeek Harness 补充内置 MCP 客户端未覆盖的 **MCP 提示词模板**（`prompts/list`、`prompts/get`）与 **通知驱动资源订阅**（`resources/subscribe`、`notifications/resources/updated` 缓存刷新、`resources/unsubscribe`），支持 `stdio` 与 `streamable-http` 两种传输。

## 核心工具

当 `config.servers` 非空时注册 7 个工具（`servers` 为空时保持静默零注册）：

| 工具名 | 关键参数 | 用途 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 列出已配置服务器、连接状态、能力与订阅计数（不触发连接） |
| `mcp_prompt_list` | `server?`, `cursor?` | 分页列出 MCP 提示词模板 |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 拉取并渲染指定提示词模板 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | 列出资源或 URI 模板（`kind: "templates"`） |
| `mcp_resource_read` | `server?`, `uri`, `source?` | 读取资源（默认 `live`，或读取订阅缓存快照 `cache`） |
| `mcp_resource_subscribe` | `server?`, `uri` | 订阅资源并建立初始缓存快照 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 取消订阅并冻结最后快照 |

## 安全边界与已知限制

- **独立连接与凭据隔离**：不共享 DSH 内置 MCP 连接；`stdio` 子进程以当前系统用户权限运行，默认清洗含 `KEY/PASSWORD/SECRET/TOKEN` 或 `DSH_` 前缀的父环境变量后再合并显式 `env`。
- **HTTP 传输防护**：默认仅允许 HTTPS 与回环地址 HTTP，拒绝 URL 内嵌凭据与 3xx 重定向，并执行 `maxResponseBytes` 上限；确需非回环明文 HTTP 时须显式开启 `allowInsecureHttp: true`。
- **断连不自动重连**：订阅期间连接意外断开会将订阅标为 `stale` 并转入已退役快照，下次工具调用时再按需重连。
