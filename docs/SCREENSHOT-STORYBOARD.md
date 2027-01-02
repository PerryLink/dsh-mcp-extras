# dsh-mcp-extras 实拍分镜与采集计划（待本机实拍）

本文件用于规划 DSH Desktop 市场展示所需的 3 张 `1440×900` 实拍图（均使用本地 mock MCP server，严禁暴露真实密钥或私有端点）。**在真实 PNG 落盘前，11 语 README 严禁嵌入占位 `<img>` 块。**

## 采集目标目录

- 本机暂存目录：`C:\dshcap\dsh-mcp-extras\`
- 仓库落盘目录：`docs/assets/`

## 3 图分镜规划

| 序号 | 文件名建议 | 画面内容 | 脱敏与验收要点 |
| :---: | :--- | :--- | :--- |
| 1 | `01-plugin-installed.png` | DSH Desktop 插件列表页中已启用的 `dsh-mcp-extras`（`perrylink-mcp-extras`）卡片与 7 个工具清单 | 确认版本号 `0.2.1`、Apache-2.0 清晰可见，隐藏本机用户名 |
| 2 | `02-prompt-templates.png` | 调用 `mcp_extras_servers`、`mcp_prompt_list` 与 `mcp_prompt_get` 渲染本地 mock server 提示词模板 | 确认无明文 Token，清晰展示模板参数渲染结果 |
| 3 | `03-resource-subscribe.png` | 调用 `mcp_resource_subscribe` 与 `mcp_resource_read`（`source: "cache"`）展示通知刷新后的缓存快照 | 清晰呈现 `notifications/resources/updated` 刷新前后对比与取消订阅冻结状态 |
