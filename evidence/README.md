# evidence — dsh-mcp-extras（2026-12-15）

本目录保存可复跑的测试/演示/市场核实证据。所有时间戳来自 2026-12-15 本机实测（Asia/Shanghai）。

> **复核说明（2026-12-17）**：以下文件是在 DSH `0.3.0-rc.2` 上采集的历史快照；当前代码已在 DSH `0.3.0-rc.3` 上复跑 `npm test` 28/28 通过，本目录未重新生成。

| 文件 | 内容 | 生成/复跑方式 |
|---|---|---|
| `test-run-2026-12-15.txt` | 完整测试输出：28/28 通过；含 DSH checkout 版本诊断（0.3.0-rc.2）与四组测试 | `npm test > evidence/test-run-...txt 2>&1`（在 `mcp-extras/` 下） |
| `demo-2026-12-15.txt` | 12 步演示：servers → prompts list/get → resources list/read（含二进制省略）→ subscribe → 通知驱动刷新 → unsubscribe 冻结 → 错误路径 → mock 事件摘要 | `npm run demo > evidence/demo-...txt 2>&1` |
| `mock-protocol-trace-2026-12-15.jsonl` | stdio mock 的逐帧 JSON-RPC 收发 trace（initialize 2025-11-25、prompts/list ×2、prompts/get、resources/list、templates/list、read、subscribe、notify、unsubscribe 等） | `npm run demo` 写入 |
| `mock-events-2026-12-15.jsonl` | stdio mock 事件日志（startup/initialize/subscribe/state-change/notify/unsubscribe/resource-read…），用于断言服务器侧确实收到订阅/取消、取消后无 notify | `npm run demo` 复制 |
| `market-verification-2026-12-15.md` | 上游 DSH 0.3.0-rc.2 空白核实 + `dsh-mcp-pro`/npm 市场核查方法与 URL | 手工核实记录 |

## 关键事实（摘要）

- `npm test`：**28 tests / 28 pass / 0 fail / 0 skipped**（约 2–3 秒；Node v24.22.3；DSH 0.3.0-rc.2）。
- 真实 DSH 运行时集成：`test/dsh-runtime.test.mjs` 只读加载 `/home/yy/deepseek-harness` 已构建库，挂载 `PersistedSessionDataService` + `SessionProjectionRegistry` + `SystemPrompt` + `ToolRuntime` + `NativeToolRegistry` + 本插件；验证 7 个工具进入 `ctx.tools`、`systemPrompt.assemble({})` 声明工具并包含 `mcp-extras-servers` 段、prompts/resources/订阅刷新/取消/销毁关闭子进程。
- 通知驱动刷新与取消：mock 事件日志显示 `subscribe` → `state-change revision 2` → `notify revision 2` → `resources/read`（刷新）→ `unsubscribe`（`active: []`）→ `state-change revision 3` 无 `notify`；缓存 `updateCount` 冻结在 1，内容停在 revision 2。
- 未修改 `/home/yy/deepseek-harness` 或真实 `~/.dsh`；未发布 npm、未 push。
