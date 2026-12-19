# dsh-mcp-extras — DSH MCP prompt 模板 + 资源订阅 MVP

> **发布状态（2026-12-18，包版本 0.1.1）**：GitHub https://github.com/PerryLink/dsh-mcp-extras 已发布；**0.1.1 由 2026-12-18-rc4 发布流程首发到 npm**（https://www.npmjs.com/package/dsh-mcp-extras）。首版采用 token bootstrap（有效 `NPM_TOKEN`），后续版本走 OIDC Trusted Publishing（需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-mcp-extras, workflow=release.yml, environment 空, permission=publish）。2026-12-19 发布前 registry 查询为 404。


> **状态（2026-12-18）**：本地 MVP 完成，版本 **0.1.1**（DSH `0.3.0-rc.4` 兼容/验证轮）；0.1.1 由 2026-12-18-rc4 发布流程推送 main/tag 并首发到 npm（本开发子代理不 push/tag/publish）；未修改 `/home/yy/deepseek-harness` 或真实 `~/.dsh`。  
> **定位**：DSH **外部插件**（bundle）+ 独立 MCP 客户端，补 DSH 0.3.0-rc.3 / 0.3.0-rc.4 明确不支持的 **MCP prompt templates** 与 **resource subscriptions**。**不是 DSH 官方支持**，DSH 文档与源码未改动。
> **实测**：DSH `0.3.0-rc.4`（`dsh-v0.3.0-rc.4`）真实 ToolRuntime 挂载通过；stdio + Streamable HTTP 本地 mock 均通过；`npm test` **28/28 通过**。
>
> 最近一次核验：DeepSeek Harness `dsh-v0.3.0-rc.4`（2026-12-18）。

---

## 0. 核实结论（先核后做，不重复建设）

### 0.1 DSH 0.3.0-rc.3 / 0.3.0-rc.4 自身

- `docs/subsystems/mcp.md` §Limits（第 105 行）原文：

  > MCP prompt templates, human-input elicitation, task-based execution, and resource subscriptions are unsupported.

- `packages/mcp/mcp-client/README.md` §Known Limitations 与 `packages/mcp/mcp-resources/README.md` 也分别写明 prompts / resource subscriptions unsupported。
- 源码复核（`packages/mcp`）：
  - `mcp-client` 只把 MCP `tools` 桥接到 `ctx.tools`，并在 `server-context.ts` 中为 `resources/list`、`resources/templates/list`、`resources/read` 注册 provider；没有 `prompts/*`、`resources/subscribe` 路径。
  - `mcp-resources` 的 `McpResourceRequest` 只有 `resources/list | resources/templates/list | resources/read` 三种。
  - client **不发布共享 `ctx.mcp` 服务**（`mcp.md` 第 43 行）；`ctx.mcpManager.list()` 只返回 `name / configured / status / authorization`，**不暴露** command/url/headers 等 transport 配置。
-  - 结论：**在不改 DSH checkout 的前提下，外部插件无法复用内置 MCP 连接或读取其 server 配置**；只能独立连接、独立声明 server，并明确说明「不共享内置 MCP」。
- **2026-12-18 复核（rc.4）**：rc.4 checkout 的 `docs/subsystems/mcp.md:105` 仍写明 prompt templates / elicitation / task-based execution / resource subscriptions unsupported；`packages/mcp/mcp-client/package.json` 的 `@modelcontextprotocol/client` 仍为 `2.2.0`；`packages/mcp` 源码结构未变。

### 0.2 市场核查（2026-12-15）

- **`dsh-mcp-pro`**（`maxisoft-git/dsh-mcp-pro`）：GitHub **0★ / 0 fork**；创建 2026-11-28；**未上 npm**（`registry.npmjs.org/dsh-mcp-pro` = HTTP 404）。其 README 明确写着 *"it does not expose MCP prompts, MCP Apps, resource subscriptions or an OAuth flow"*；它覆盖的是 search-first 工具、server skills、tasks、elicitation，与本项目目标不重叠。
- **npm 检索**（`dsh mcp` / `dsh mcp prompts` / `dsh mcp resource subscription` / `deepseek harness mcp` 等）未发现任何包覆盖 DSH 的 prompts + resource subscriptions。相关包 `dsh-mcp-registry`、`dsh-mcp-panel`、`@hyzyn/dsh-mcp`、`dsh-plugin-mcp-session-meta` 等均偏向配置/治理/工具面板/元数据；官方 `@deepseek-ai/dsh-mcp-resources` 只有 discovery/read。
- 结论：**未发现已有完整实现 → 不需要停止重复建设**；本 MVP 聚焦 prompts + subscriptions。完整核实记录与 URL 见 [`evidence/market-verification-2026-12-15.md`](evidence/market-verification-2026-12-15.md)。

---

## 1. 能力范围

一个 DSH Host 插件（bundle）+ 独立 MCP 客户端（官方 SDK `@modelcontextprotocol/client@2.2.0`，与 DSH 0.3.0-rc.3 / 0.3.0-rc.4 使用的版本一致），注册 **7 个工具**：

| 工具 | 作用 | 关键参数 | 依赖 server capability |
|---|---|---|---|
| `mcp_extras_servers` | 列出本插件配置的 server、连接状态、能力、订阅计数；**不触发连接** | — | — |
| `mcp_prompt_list` | 列出 MCP prompt 模板（默认自动聚合分页；传 `cursor` 则只取该页） | `server?`, `cursor?` | `prompts` |
| `mcp_prompt_get` | 按名称取 prompt 并代入参数，返回消息文本（二进制内容只描述、不内联） | `server?`, `name`, `arguments?` | `prompts` |
| `mcp_resource_list` | 列出资源或 URI 模板（默认自动聚合分页；`kind: templates` 列模板） | `server?`, `kind?`, `cursor?` | `resources` |
| `mcp_resource_read` | 读资源。`source: live`（默认）发一次新鲜 `resources/read`；`source: cache` 读订阅维护的快照 | `server?`, `uri`, `source?` | `resources` |
| `mcp_resource_subscribe` | 订阅资源：`resources/subscribe` → 初始读入缓存；收到 `notifications/resources/updated` 后自动重读并更新缓存 | `server?`, `uri` | `resources.subscribe` |
| `mcp_resource_unsubscribe` | 取消订阅：发 `resources/unsubscribe` → 冻结最后快照为 retired；停止刷新 | `server?`, `uri` | `resources.subscribe` |

> `mcp_resource_list` 与 `mcp_extras_servers` 是在任务给定 5 个工具之上的**等价补充**：因为本插件是独立连接，既拿不到内置 `list_mcp_resources` 的结果，也没有内置资源服务的 server-name prompt；模型需要能发现 server 名与资源 URI，订阅/读取才有可用入口。`server` 参数在只配置 1 个 server 时可省略；配置多个时必填。

### 订阅与刷新语义

- 连接是**惰性、持久**的：首个需要它的工具调用建立连接，并保持到插件卸载，以便接收推送通知。
- `mcp_resource_subscribe`：
  1. 校验 `resources.subscribe` capability（未声明则**不发网络请求**，直接报清晰错误）；
  2. 调 `resources/subscribe`；
  3. 立即 `resources/read`（SDK `cacheMode: 'refresh'`）作为初始快照，`updateCount = 0`；初始读失败会尝试回滚订阅并报错；
  4. 重复订阅同一 `(server, uri)` 幂等（返回 `alreadySubscribed: true`，不再发 subscribe）。
- 收到 `notifications/resources/updated`：
  - 只处理当前 active 订阅；记录 `lastNotificationAt`；
  - 触发一次强制刷新读（`cacheMode: 'refresh'`，绕过 SDK 缓存），成功后更新快照并 `updateCount++`；
  - 重叠通知合并：刷新进行中再来的通知只置 `pendingRefresh`，完成后至多再补读一次；
  - 刷新失败不丢旧快照，记 `failedRefreshes` / `lastRefreshError` 并告警日志。
- `mcp_resource_unsubscribe`：
  - 发 `resources/unsubscribe`；成功后将订阅移入 retired，`updateCount` 冻结；
  - 取消后服务器再发来的通知不匹配 active 订阅，被忽略；不再触发读；
  - retired 快照仍可用 `mcp_resource_read source: "cache"` 查看（`subscribed: false`）；重复 unsubscribe 返回 `alreadyUnsubscribed: true`。
- 连接意外断开：该 server 的 active 订阅标为 `stale` 并移入 retired，**不自动重连/重订阅**；下一次工具调用会重新建立连接。`mcp_extras_servers` 与 `source: "cache"` 可看到 `stale: true` / `subscribed: false`。
- 限制：active 订阅数上限 `maxSubscriptions`（默认 16）；文本总量 `maxResultChars`（默认 30,000）；列表自动聚合页数 `maxListPages`（默认 16）；HTTP 响应体上限 `maxResponseBytes`（默认 8 MiB）；请求/连接/关闭超时见下表。

### 配置项（全局默认值）

| 字段 | 默认 | 说明 |
|---|---|---|
| `servers` | `{}` | 按 server 名索引；为空时插件空闲：**不注册任何工具、不加系统提示文本** |
| `connectTimeoutMs` | `15000` | 单次连接协商预算（含 spawn/HTTP 连接） |
| `requestTimeoutMs` | `30000` | 单次 MCP 请求超时 |
| `closeTimeoutMs` | `5000` | 关闭连接/子进程等待预算 |
| `maxResultChars` | `30000` | 模型可见文本预算（prompt/资源/渲染截断） |
| `maxSubscriptions` | `16` | 同时 active 的订阅上限 |
| `maxListPages` | `16` | SDK 列表自动聚合页数上限 |
| `maxResponseBytes` | `8388608` | HTTP 响应体上限（Content-Length 与流式计数） |
| `allowInsecureHttp` | `false` | 是否允许非 loopback 的明文 `http://`（不推荐） |
| `promptSection` | `true` | 是否在系统提示注册 `MCP extras servers` 段（DSH `MCP_SERVERS` 顺序 3100）；未配置 server 时不注册 |

server 配置（名字须匹配 `[A-Za-z0-9_-]{1,32}`）：

- `transport: stdio`：`command`（必填）、`args[]`、`env{}`、`cwd`；未知字段拒绝。
- `transport: streamable-http`：`url`（必填）、`headers{}`、可选 `allowInsecureHttp`（覆盖全局）；未知字段拒绝。

未知全局/服务器字段、非法 header 名/值（CR/LF/NUL）、URL 内嵌凭据、非 loopback 明文 HTTP 未显式开启等，都会在插件激活时以 `McpExtrasConfigError` 拒绝（不是静默忽略）。

---

## 2. 与 DSH 内置 MCP 的差异（重要限制）

| 维度 | DSH 内置 `@deepseek-ai/dsh-mcp-client` + `dsh-mcp-resources` | 本插件 `dsh-mcp-extras` |
|---|---|---|
| 连接归属 | DSH 管理的每 server 连接；`ctx.mcpResources` 共享资源工具 | 插件自建独立连接，**不共享** DSH 连接/配置 |
| server 配置来源 | `dsh-mcp-manager`/`cordis.yml`/Settings | 本插件 `config.servers`（在 profile patch/插件行里配置） |
| 同一 server 配两处 | 内置连接 1 条 | 会多出**第二条**连接/子进程/HTTP 会话；不共享状态 |
| 工具形态 | 服务器工具 `mcp__<server>__<tool>` + `list_mcp_resources` / `list_mcp_resource_templates` / `read_mcp_resource` + `load_tools` | 仅 7 个元工具；**不注册** server 的工具；不发布 server instructions |
| MCP prompts | unsupported | `mcp_prompt_list` / `mcp_prompt_get`（**模型工具调用**） |
| Resource subscriptions | unsupported | `resources/subscribe` + `notifications/resources/updated` 驱动缓存刷新；取消/retired/stale |
| Prompt 的用户选择/UI | 无（官方 Dev Note 也说需要单独的用户选择与调用机制） | **无 UI/slash 选择器**；由模型主动调用工具取模板 |
| 协议 | SDK 协商现代 2026-07-28 或 legacy | 显式 **legacy（2025 年代）`initialize`**；测试实际协商 `2025-11-25`；现代 `subscriptions/listen` 未实现 |
| 认证 | OAuth + `${credential:REF}` 模板展开/轮换 | **无 OAuth、无凭据模板**；仅显式 env/headers |
| 重连 | 自动重连、重置/重同步工具 | 不自动重连；下次调用重连；断开后订阅 stale，需重新 subscribe |
| 作用域 | 按 Agent scope 注册/选择资源 provider | 插件装载处全局注册工具；不按 Agent scope 选 server（可用 DSH `tools.restrict()` 按工具名限制） |
| 权限/审批 | 走 DSH 工具执行管线与策略 | 同样走 `ctx.tools` 管线（工具定义普通注册），但无内置 MCP 专属策略细节 |
| 资源读取 | 任意 URI 传给配置的 server；二进制保留程序值、文本给模型描述 | 同样任意 URI；二进制只描述（不保留 base64），文本按 `maxResultChars` 截断 |
| 资源列表分页 | 每次调用可传 cursor；SDK 自动聚合 | 同 SDK 行为；默认自动聚合，显式 cursor 取单页 |
| 任务/elicitation | unsupported | **仍不支持**（不在本 MVP 范围） |
| `listChanged` 工具/资源列表刷新 | 工具列表通知会刷新；资源列表按需重查 | 仅处理 `resources/updated`；`resources/list_changed`、`prompts/list_changed` 未处理 |

**一句话**：如果只需要 DSH 内置的 MCP 工具/资源读取，继续用内置 client；需要 MCP prompts 模板或资源订阅刷新时，在**本插件**里单独配置同一 server（接受第二条连接与上述限制）。本插件不修改、也不替代官方 MCP manager。

---

## 3. 安装与集成（DSH 外部插件，不改 checkout）

> 本节按 DSH 0.3.0-rc.3 / 0.3.0-rc.4 的插件/bundle 文档编写；为遵守约束，**未在真实 `~/.dsh`/Web profile 上执行安装**。真实运行验证是通过只读加载 DSH checkout 的 ToolRuntime 在进程内挂载插件完成的（见 §4）。如安装到真实 profile，请在可丢弃 profile 上先验证。

### 3.1 前置

- DSH `>=0.3.0-rc.3 <0.4.0`（`package.json` 的 `engines.dsh`；2026-12-18 在 `0.3.0-rc.4` 实测；strict 与 `includePrerelease: true` 均接受 `0.3.0-rc.4` / `0.3.0-rc.3`）。
- Node.js `>=22.19.0`（DSH 0.3.0-rc.3 / rc.4 本身跑在 Node 24.22.3；测试环境 Node v24.22.3）。
- 首次使用前在包目录安装依赖：`npm install`（运行时只依赖 `@modelcontextprotocol/client@2.2.0`；`package-lock.json` 已提供）。本目录当前已装好 `node_modules` 以便直接跑测试；`node_modules/` 已 gitignore。
- 包为 `private: false`；**0.1.1 由 2026-12-18-rc4 发布流程首发到 npm**（首版采用 token bootstrap（有效 `NPM_TOKEN`）；后续版本走 OIDC Trusted Publishing：需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-mcp-extras, workflow=release.yml, environment 空, permission=publish）。本地目录安装仍可用；发布通道与 bootstrap 前置见 `PUBLISHING.md`。

### 3.2 安装方式

方式 A（推荐，本地 bundle 目录）：

```sh
dsh plugin --profile <profile> add /abs/path/to/mcp-extras
```

或在 Web GUI：**Plugins → Add plugin** 选择本目录（本地 link 安装）。bundle manifest 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，会插入一行 `id: mcp-extras`、`name: dsh-mcp-extras`，默认 `servers: {}`（空闲、无工具、无提示文本）。

方式 B（已安装后覆盖配置）：在 profile 的 `cordis.patch.yml` 里按 `id: mcp-extras` 覆盖该行；**patch 会替换整行 config**，所以请给出完整 `servers` 映射。安装/修改后按 DSH 的加载机制重载插件或重启 profile。

### 3.3 配置示例

stdio + HTTP 混合示例（profile `cordis.patch.yml`）：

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
    maxListPages: 16
    maxResponseBytes: 8388608
    allowInsecureHttp: false
```

- **本仓库 mock server 演示配置**（与 `scripts/demo.mjs` 等价；mock 是测试夹具，不是生产 MCP server）：

```yaml
- id: mcp-extras
  config:
    servers:
      mock:
        transport: stdio
        command: node
        args: ['/abs/path/to/mcp-extras/mock-server/mock-mcp-server.mjs']
        env:
          MOCK_STATE_FILE: /tmp/mock-state.json
          MOCK_EVENT_LOG: /tmp/mock-events.jsonl
```

- 秘密：不要明文写进 patch；用 Loader 的 `!!js process.env.X`（或环境注入）在加载时解析。本插件**不**处理 `${credential:...}` 模板；`env`/`headers` 的值会进入运行时连接（显式值原样传递），诊断文本中会对其（长度 ≥4）做 `[redacted]` 替换，但**不会**轮换/持久化/加密。
- 连接是惰性的：配置后首次工具调用才连接；server 暂时不可用不会阻止插件加载（工具调用时报干净错误，下次调用重试）。
- 验证：新会话里 `mcp_extras_servers` 应列出配置的 server；配置了 server 时系统提示会出现 `## MCP extras servers` 段（`promptSection: false` 可关闭）；`mcp_prompt_list` / `mcp_resource_list` 可发现内容。修改配置后需按 DSH 方式重载插件配置（本 MVP 不提供热更新/设置页）。

---

## 4. 测试与证据

### 4.1 运行

```sh
cd /mnt/d/Projects/dsh/plugins/dsh-mcp-extras
npm install        # 仅首次；本目录当前已安装
npm test           # 28 个测试（预计 ~2-4s）
npm run demo       # 可复跑演示；输出打印到 stdout，并写 evidence/ 的 trace/events
```

脚本：`test:unit`、`test:e2e`（fake ctx + 真 mock stdio）、`test:http`（Streamable HTTP + SSE）、`test:dsh`（真实 DSH ToolRuntime；若 checkout 不存在则 skip，可用 `DSH_CHECKOUT=/path/to/deepseek-harness` 指定）。

### 4.2 结果（2026-12-15 本机实测；2026-12-17 复核 DSH 0.3.0-rc.3；2026-12-18 复核 DSH 0.3.0-rc.4）

-- **`npm test`：28/28 通过**（`node --test test/*.test.mjs`；Node v24.22.3；2026-12-18 在 DSH checkout `0.3.0-rc.4`（`9e7a095561`）上复跑）。
  - `test/unit.test.mjs`：16 项 — 配置校验/默认值/拒绝路径、环境 scrub、秘密 redactor、错误截断、投影/渲染、HTTP URL/redirect/响应体守卫。
  - `test/e2e.test.mjs`：10 项 — stdio mock 全链路：prompts/list/get、分页、缺失 prompt 错误、resources list/templates/read（含二进制省略）、subscribe → notification 驱动刷新 → unsubscribe 冻结、capability 缺失报错、env scrub、订阅上限、参数校验、连接失败、空配置、销毁关闭子进程、连接断开后订阅 stale/下次调用重连/重订阅清 retired、stderr 噪声排空。
  - `test/http-e2e.test.mjs`：1 项 — Streamable HTTP mock 全链路：prompts、resources、SSE `resources/updated` 通知驱动刷新、unsubscribe 后不再刷新、3xx redirect 拒绝。
  - `test/dsh-runtime.test.mjs`：1 项 — 真实 DSH **0.3.0-rc.4** ToolRuntime（只读加载 `/home/yy/deepseek-harness` 的已构建库）：7 个工具注册进 `ctx.tools`、原生 root 的 `systemPrompt.assemble({})` 声明全部工具并含 `mcp-extras-servers` 段（order 3100）、prompts / resources / 订阅刷新 / 取消 / 销毁关闭 mock 子进程全部通过。
- 证据文件：
  - [`evidence/test-run-2026-12-15.txt`](evidence/test-run-2026-12-15.txt) — 完整测试输出（含 DSH 版本诊断）
  - [`evidence/demo-2026-12-15.txt`](evidence/demo-2026-12-15.txt) — demo 输出（12 步全部 OK）
  - [`evidence/mock-protocol-trace-2026-12-15.jsonl`](evidence/mock-protocol-trace-2026-12-15.jsonl) — 逐帧 JSON-RPC trace（initialize 2025-11-25、prompts/list ×2、prompts/get、resources/list、templates、read、subscribe、notify、unsubscribe…）
  - [`evidence/mock-events-2026-12-15.jsonl`](evidence/mock-events-2026-12-15.jsonl) — mock server 事件日志（subscribe/state-change/notify/unsubscribe）
  - [`evidence/market-verification-2026-12-15.md`](evidence/market-verification-2026-12-15.md) — 市场/上游核实
- 上述证据文件是 2026-12-15 在 DSH 0.3.0-rc.2 上采集的历史快照；2026-12-17 在 DSH 0.3.0-rc.3、2026-12-18 在 DSH 0.3.0-rc.4 上复跑 `npm test` 均 28/28 通过，未重新生成这些文件。
- Mock server：`mock-server/mock-mcp-server.mjs`（stdio，newline-delimited JSON-RPC 2.0）与 `mock-server/mock-http-server.mjs`（Streamable HTTP：POST JSON-RPC、GET SSE 推送、`/redirect` 302 夹具），共享 `mock-core.mjs`。它们是**本地测试夹具**，不是真实 MCP server；支持 `--no-prompts` / `--no-subscribe` 用于 capability 缺失测试，`MOCK_STATE_FILE` revision 变更触发 `notifications/resources/updated`。`MOCK_STDERR_NOISE=1` 用于 stderr 排空路径；`MOCK_EVENT_LOG` / `MOCK_TRACE_FILE` 写证据。

### 4.3 覆盖边界（未测/未包含）

- 未对任何**真实第三方 MCP server** 做兼容性矩阵（仅官方 SDK 客户端 + 自写 mock；以及 DSH checkout 内置 server-everything 等未接入本测试）。
- 未验证 DSH Web GUI 插件页/详情页渲染、安装到真实 `~/.dsh`、`dsh plugin add` 实际执行；bundle manifest/locale/icon 按文档准备但**安装与页面呈现未验证**。
- 未跑真实 LLM turn（工具由 fake harness / DSH `ctx.tools.execute` 直接调用）；未验证模型实际调用工具的提示词效果。
- 未测试：OAuth、`${credential:REF}`、现代 2026-07-28 握手与 `subscriptions/listen`、`resources/list_changed` / `prompts/list_changed`、自动重连/重订阅、连接断开后自动恢复、资源大列表/大二进制性能、Windows/PowerShell 特有路径、PTC root 下的 SDK 类型生成/程序调用（真实 DSH 测试用 Native root；参数/输出 schema 已按 DSH enforced JSON-Schema 子集书写）。
- HTTP mock 是**无状态**的：不覆盖 `Mcp-Session-Id`、会话过期、DELETE 终止、服务端主动重连等。真实 Streamable HTTP 服务端行为可能不同。
- **未安装到真实 profile**：包名 `dsh-mcp-extras`、`private: false`；**0.1.1 由 2026-12-18-rc4 发布流程首发到 npm**（首版 token bootstrap；后续 OIDC Trusted Publishing，需配置 trusted publisher: repo=PerryLink/dsh-mcp-extras, workflow=release.yml, environment 空, permission=publish）；2026-12-19 发布前 npm registry 查询为 404；发布由主代理流程执行，本开发子代理不 push/tag/publish。

---

## 5. 安全边界

本插件把第三方 MCP server 的内容带进模型上下文，并把模型请求转给第三方进程/服务；请只配置信任的 server。

1. **stdio 子进程不沙箱**：`command`/`args` 以当前用户权限直接执行（与 DSH 内置 MCP client 相同）；能做什么取决于该进程与你的操作系统权限。本插件不提供容器/沙箱。
2. **子进程环境清洗**（对齐 DSH `scrubbedParentEnv()` 的规则，见 `packages/subprocess/subprocess/src/index.ts`）：
   - 丢弃名字匹配 `/KEY|PASSWORD|SECRET|TOKEN/i` 的环境变量；
   - 丢弃名字（大写后）以 `DSH_` 开头的环境变量；
   - `PATH`、`HOME`、locale、proxy 等一般变量保留；
   - 配置里的 `env` 在清洗后**合并覆盖**（显式转发的凭据是用户选择，会原样传给子进程）。
   - 未复刻 DSH 的 proxy 规范化 overlay；不保证子进程的代理行为与 DSH 完全一致。
3. **HTTP**：
   - 默认只允许 `https://`；`http://` 仅允许 loopback（`localhost` / `127.0.0.1` / `[::1]`），其他明文必须显式 `allowInsecureHttp: true`（**强烈不建议**，会明文传输 headers/内容）；
   - 拒绝 URL 内嵌 `user:pass@`（凭据应放 headers）；
   - 拒绝 header 名非法或值含 CR/LF/NUL；
   - 每次请求强制 `redirect: 'manual'`，**任何 3xx 直接拒绝**（防止配置的 headers 被重放到别的 host）；测试覆盖；
   - 响应体按 `content-length` 与流式字节计数限制在 `maxResponseBytes`（默认 8 MiB），超限中止；
   - TLS 校验沿用 Node 全局 `fetch`（不关闭校验）；不实现自定义 CA 配置。
4. **内容进入模型上下文**：prompt 文本、资源文本、错误文本都是第三方文本，等同不可信输入；可能包含 prompt injection/指令；插件不会自动执行它们，只按工具内容返回（模型可能被诱导调用其它工具，这是通用 agent 风险）。返回值均受 `maxResultChars` 截断；二进制（资源 blob、image/audio、嵌入二进制资源）**不进入**模型文本或缓存（只给大小/MIME 描述）；资源链接仅保留 URI/名称/描述文本。
5. **诊断与秘密**：连接/请求错误消息截断到 2000 字符；配置中 `env`/`headers` 的值（长度 ≥4）在错误文本中被替换为 `[redacted]`（最长优先）。**不保证**第三方 server 返回的错误正文、URL、命令行参数或配置路径本身不含敏感信息；不要把秘密放 URL query 或 `args` 里。本插件不写文件、无遥测、不持久化任何凭据或资源内容（订阅缓存仅在内存，插件卸载即失）。
6. **订阅与刷新**：通知只对已显式配置的 server 且已 active 订阅的 URI 触发重读；active 订阅数受 `maxSubscriptions` 限制；并发通知合并；每次读受 `requestTimeoutMs` 限制；恶意 server 可高频推送（每次最多合并成一次重读 + 后续一次）或返回大响应（受 `maxResponseBytes` 与 `maxResultChars` 限制）；HTTP 的 SSE 长连接累计字节也计入 `maxResponseBytes`，长时间大量通知可能触发上限并使连接关闭、订阅 stale；JSON 解析/CPU 仍可能被大响应消耗，超限后会中止流。未对通知频率做速率限制。
7. **访问范围**：模型只能访问**本插件配置**的 server（不是 DSH 全局所有 server）；`mcp_resource_read` 对 URI **不做 allowlist**（与 DSH 内置 `read_mcp_resource` 类似）：模型可让已配置 server 读任意 URI/模板展开值；若需要 allowlist 应在 server 端或后续加策略。所有 `mcp_*` 工具在插件装载范围全局可见（非按 Agent 选 server）；DSH 的 `tools.restrict()` 可按工具名限制（例如隐藏 `mcp_prompt_get`），但本插件内部不做 per-agent 权限选择。
8. **缓存内容边界**：缓存仅存规范化文本/元数据（无 base64），单条文本预算 `maxResultChars`；retired 快照保留至插件卸载；`maxSubscriptions` 不限制 retired 数量；对同一 `(server, uri)` 重新订阅成功时会清除旧 retired 记录，但长期对**不同 URI** 反复订阅/取消仍可能累积 retired 对象（MVP 限制，见 §6）。
9. **无 OAuth / 凭据服务集成**：不读取 DSH 凭据库、不提供 OAuth 登录/刷新/登出；凭据由你通过 env/headers 显式提供，生命周期与安全由你负责。

---

## 6. 未解决项 / 后续方向

- **协议**：仅 2025 年代 legacy 握手；未实现 2026-07-28 现代握手与 `subscriptions/listen`（现代 server 上 `resources/subscribe` 可能不可用）。
- **与内置 MCP 统一**：无法复用内置连接/配置；同一 server 需配置两份；理想方案需要 DSH 上游提供共享连接/配置抽象或原生支持（本 MVP 不修改 DSH）。
- **Prompt 用户体验**：没有用户选择 prompt 模板的 UI/slash 命令/插入机制；当前是模型主动调用工具获取模板（官方 Dev Note 指出的独立选择机制仍未做）。
- **认证**：无 OAuth、无 `${credential:REF}` 展开/轮换、无 per-server 凭据服务；仅 env/headers。
- **重连**：无自动重连/重订阅；连接断后订阅 stale；需调用方重新 `mcp_resource_subscribe`；`closeTimeoutMs` 仅用于关闭等待，不包含重试策略。
- **订阅能力**：未处理 `resources/list_changed` / `prompts/list_changed`；未实现通知速率限制；retired 缓存无上限；未实现缓存 TTL/持久化；未实现 `complete`/prompt 补全。
- **作用域与策略**：工具全局注册，未按 Agent scope 选 server/资源；未集成 DSH 的 per-agent 资源可见性、审批/权限策略；`tools.restrict()` 可按名隐藏工具但无 server 级粒度。
- **协议现代特性**：elicitation、tasks、MCP Apps 仍未支持（不在本 MVP 范围；`dsh-mcp-pro` 覆盖了其中 tasks/elicitation）。
- **验证缺口**：未在真实 profile/Web GUI 安装验证，未对真实第三方 MCP server 做兼容性测试，未用真实 LLM 运行；HTTP mock 无状态，未覆盖 session 生命周期。
- **发布**：**0.1.1 由 2026-12-18-rc4 发布流程首发到 npm**（首版 token bootstrap；后续版本走 OIDC Trusted Publishing：需在 npm 包设置配置 trusted publisher: repo=PerryLink/dsh-mcp-extras, workflow=release.yml, environment 空, permission=publish）；GitHub 仓库 `PerryLink/dsh-mcp-extras` 已存在；发布由主代理流程推送 main/tag，本开发子代理不 push/tag/publish；`private: false`；发布通道为 tag 触发的 `release.yml`（带包存在性 bootstrap guard，见 `PUBLISHING.md`）。

---

## 7. 文件结构

```text
mcp-extras/
├── package.json                 # bundle manifest（dsh.bundle.patch + engines.dsh + 依赖）
├── package-lock.json
├── CHANGELOG.md
├── cordis.patch.yml             # bundle 层：插入 mcp-extras 行（默认 servers: {}）
├── index.js                     # DSH 插件入口：apply / inject=['tools'] / 工具注册 / 可选 prompt section / 清理
├── src/
│   ├── config.js                # 手写配置校验与默认值
│   ├── env.js                   # DSH 同规则环境清洗、秘密 redactor
│   ├── errors.js                # 错误类型与有界诊断
│   ├── http.js                  # URL/loopback/redirect/响应体守卫
│   ├── connection.js            # 官方 SDK 连接、能力检查、请求封装、通知/关闭处理
│   ├── hub.js                   # 连接/订阅/缓存/通知驱动刷新/retired/stale 生命周期
│   ├── render.js                # 资源/prompt 投影（二进制省略）与模型可见渲染
│   └── tools.js                 # 7 个工具定义（raw JSON Schema + render）
├── mock-server/
│   ├── mock-core.mjs            # 共享 mock 协议逻辑（prompts/resources/subscriptions/state watch）
│   ├── mock-mcp-server.mjs      # stdio mock（newline JSON-RPC）
│   └── mock-http-server.mjs     # Streamable HTTP mock（POST + SSE + /redirect）
├── test/
│   ├── unit.test.mjs
│   ├── e2e.test.mjs
│   ├── http-e2e.test.mjs
│   ├── dsh-runtime.test.mjs     # 真实 DSH 0.3.0-rc.3/rc.4 ToolRuntime 挂载
│   └── helpers/                 # common / fake-ctx / dsh-runtime
├── scripts/demo.mjs             # 可复跑演示 + evidence 采集
├── locale/en.json, locale/zh.json
├── icon.svg
├── evidence/                    # 测试输出、demo、mock trace/events、市场核实
└── README.md
```

---

## 8. 声明

- 本插件是**外部社区方案**，不代表 DSH 官方；DSH 0.3.0-rc.3 / 0.3.0-rc.4 文档仍将 MCP prompts 与 resource subscriptions 列为 unsupported。
- 本目录未修改 `/home/yy/deepseek-harness`、未写入真实 `~/.dsh`；0.1.1 由 2026-12-18-rc4 发布流程首发到 npm（发布由主代理流程执行，本开发子代理不 push/tag/publish）；所有测试临时文件位于 `mktemp` 目录并在测试结束时清理。
- 市场核实基于 2026-12-15 的公开信息快照，存在检索不完备性；详见 `evidence/market-verification-2026-12-15.md`。
