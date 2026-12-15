# 市场与上游空白核实（2026-12-15，Asia/Shanghai）

> 目的：确认 DSH 0.3.0-rc.2 的 MCP prompt templates / resource subscriptions 是否仍是空白，以及是否已有完整实现值得直接记录而停止重复建设。
> 方法：读 DSH 0.3.0-rc.2 文档与源码 + GitHub API/raw + npm registry/search + 网络检索。
> 局限：npm search 与 GitHub 搜索不是穷举；GitHub 代码搜索 API 在本次未认证调用中触发限流；除 `dsh-mcp-pro` 与几个高相关包外，没有逐个下载并审计全部 DSH MCP 插件的源码。结论是「截至该时间点未发现完整实现」，不是「不存在」。

## 1. DSH 0.3.0-rc.2 自身：明确 unsupported

- `docs/subsystems/mcp.md` §Limits（第 105 行）：

  > MCP prompt templates, human-input elicitation, task-based execution, and resource subscriptions are unsupported. Resource tools require a caller-visible configured server; binary resources remain programmatic data with text descriptions for the model. Servers without a tools capability connect with an empty tool set. Connection and discovery timeouts follow the SDK; the client has no separate settings for them.

- `packages/mcp/mcp-client/README.md` §Known Limitations（第 272 行）：resource subscriptions and MCP prompt templates are unsupported；`mcp-resources/README.md` 第 122 行同样写明 resource subscriptions and update notifications unsupported。
- 源码复核：
  - `packages/mcp/mcp-client/src/connection.ts`：只桥接 tools；`src/server-context.ts` 只注册 resources/list、templates/list、read 的 provider；没有 prompts 或 resources/subscribe 路径。
  - `packages/mcp/mcp-resources/src/index.ts`：`McpResourceRequest` 仅 `resources/list | resources/templates/list | resources/read`。
  - `packages/mcp/mcp-manager/src/types.ts`：`McpManagedServerView` 只含 `name / configured / status / authorization`，不暴露 transport 配置；`docs/subsystems/mcp.md` 第 43 行说明 client 不发布共享 `ctx.mcp` 服务。
  - 因此外部插件在不改 DSH checkout 的前提下，**不能**借用内置 MCP 连接，也**不能**从 manager 读出现有 server 的 command/url/headers 配置；需要独立连接并单独声明 server 配置。本 MVP 即按此实现。

## 2. `dsh-mcp-pro`（GitHub `maxisoft-git/dsh-mcp-pro`）

- GitHub API（2026-12-15 抓取，`https://api.github.com/repos/maxisoft-git/dsh-mcp-pro`）：
  - `stargazers_count`: **0**；`forks_count`: 0；`created_at`: 2026-11-28T17:22:15Z；`pushed_at`: 2026-12-11T08:18:02Z；默认分支 `main`。
  - 描述：*MCP client for DeepSeek Harness: search-first tool schemas, server skills in the skill catalog, task handles as background jobs, elicitation through the question card.*
- npm：`https://registry.npmjs.org/dsh-mcp-pro` 返回 **HTTP 404**（未上 npm；`package.json` 中 `version` 0.1.0、`private` 未设置、带 `publishConfig`，但 registry 查无此包）。
- README（`https://raw.githubusercontent.com/maxisoft-git/dsh-mcp-pro/main/README.md`）第 7 行原文：

  > It adds one plugin row, `mcp-pro`; the five meta tools (`mcp_search`, `mcp_load`, `mcp_tools`, `mcp_task`, `mcp_read`) appear in the tool list of every session that mounts the row ... and it does not expose MCP prompts, MCP Apps, resource subscriptions or an OAuth flow.

- 覆盖面：search-first 工具发现、server skills、tasks、elicitation；**明确不做** prompts / resource subscriptions / OAuth。与本项目目标（prompts + resource subscriptions）不重叠；任务/elicitation 仍是 DSH 空白，但不在本 MVP 范围。

## 3. npm 检索（2026-12-15）

查询词（npm registry search API，`https://registry.npmjs.org/-/v1/search?text=...`）：

- `dsh mcp`
- `dsh mcp prompt`
- `deepseek harness mcp`
- `dsh mcp resource subscription`
- `dsh mcp prompts`
- `deepseek harness mcp prompts resources`
- `dsh plugin prompts mcp server`

命中的 DSH / MCP 相关包（按描述与命名初筛）：

| 包 | 版本（抓取时） | 描述摘要 | 是否覆盖 prompts + subscriptions |
|---|---|---|---|
| `@deepseek-ai/dsh-mcp-resources` | 0.1.6-alpha.1 | 官方：scoped MCP resource discovery and reading through shared model tools | 否；只有 discovery/read |
| `dsh-mcp-registry` | 0.3.50 | governed registry for MCP connectors；多级授权/权限 | 否；配置与治理 |
| `dsh-mcp-panel` | 0.6.46 | MCP management console for the official DSH MCP client；`/mcp` 命令、诊断、trial calls | 否；管理面板 |
| `@hyzyn/dsh-mcp`（`@hyzyn/dsh-plugin-kit`） | 0.1.48 | MCP 服务器配置卡片，保存后热加载 | 否；配置卡片 |
| `dsh-plugin-mcp-session-meta` | 0.1.0 | 在 tools/call params._meta 携带 session id | 否；元数据桥接 |
| `dsh-mcp-connector` | 0.2.129 | 企业/金融/法律等数据市场连接器 | 否；连接器与授权 |
| `dsh-windows-mcp` / `dsh-windows-parallel-mcp` | 0.2.23 / 0.34.0 | Windows 桌面自动化 MCP 桥接 | 否；工具桥接 |
| `dsh-plugin-mcp-switch` | 1.0.0 | 按会话开关 MCP server | 否；开关 |
| `dsh-cursor-mcp` | 1.0.0 | 从 `~/.cursor/mcp.json` 生成 mcp-client 行 | 否；配置转换 |
| `dsh-mcp-pro` | 未上 npm | 见上节 | 否；明确不做 prompts/subscriptions |

未发现任何包的描述/README 明确提供 DSH 的 **MCP prompt templates** 或 **resource subscriptions**。因此没有「已有完整实现 → 记录并停止重复建设」的触发条件；本目录继续做 MVP。

## 4. 相关 URL

- DSH MCP 子系统文档（本地 checkout `0.3.0-rc.2`）：`/home/yy/deepseek-harness/docs/subsystems/mcp.md`；GitHub 对应仓库 `https://github.com/deepseek-ai/deepseek-harness`
- `dsh-mcp-pro`：https://github.com/maxisoft-git/dsh-mcp-pro
- 插件商店页（检索结果）：https://www.dshplugin.store/plugin/maxisoft-git/dsh-mcp-pro
- npm registry：https://registry.npmjs.org/dsh-mcp-pro（404）
- npm 搜索：https://www.npmjs.com/search?q=dsh%20mcp
- `@hyzyn/dsh-plugin-kit`：https://www.npmjs.com/package/@hyzyn/dsh-plugin-kit
- `dsh-mcp-panel`：https://www.npmjs.com/package/dsh-mcp-panel
- `dsh-mcp-registry`：https://www.npmjs.com/package/dsh-mcp-registry

## 5. 结论

1. DSH 0.3.0-rc.2 官方仍不支持 MCP prompt templates 与 resource subscriptions（文档与源码一致）。
2. 截至 2026-12-15，未发现已发布的 DSH 插件完整覆盖这两个空白；最接近的 `dsh-mcp-pro` 明确排除它们，且未上 npm。
3. 本 MVP 定位为「外部插件 + 独立 MCP 客户端」的补位方案，不修改 DSH checkout，不声称官方支持。
