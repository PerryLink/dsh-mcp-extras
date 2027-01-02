<div align="center">

# dsh-mcp-extras

**面向 DeepSeek Harness 的獨立 MCP 用戶端擴充外掛：透過 `stdio` 與 `streamable-http` 提供 MCP 提示詞範本與通知驅動資源訂閱快取刷新。**

[简体中文](README.md) | [English](README-en.md) | **繁體中文** | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.2` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [市場詳情](docs/MARKET-zh.md)

</div>

`dsh-mcp-extras`（Cordis 行 ID `perrylink-mcp-extras`）透過獨立的 `@modelcontextprotocol/client@2.2.0` 懶載入持久連線，補齊 DSH 內建 MCP 用戶端未覆蓋的 `prompts/list`、`prompts/get`、`resources/subscribe` 與 `notifications/resources/updated` 快取刷新；`servers` 為空時保持靜默零註冊。

## 快速上手

1. 在 DSH 工作區安裝外掛：

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. 於 profile 的 `cordis.patch.yml` 宣告至少一個 MCP 伺服器（詳見 [docs/configuration.md](docs/configuration.md)）：

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. 安裝並設定後第一句試試：

> 使用 `mcp_prompt_list` 列出伺服器 `local` 的 MCP 提示詞範本，或使用 `mcp_resource_subscribe` 訂閱資源 URI。

## 核心能力

- **MCP 提示詞範本**：分頁列出範本（`mcp_prompt_list`）並帶參渲染訊息（`mcp_prompt_get`）。
- **即時資源訂閱與快取合併**：`mcp_resource_subscribe` 建立初始快照，收到 `notifications/resources/updated` 時合併重疊通知並刷新快取，`mcp_resource_unsubscribe` 凍結已退役快照。
- **雙模式讀取（`live` / `cache`）**：`mcp_resource_read` 支援即時拉取或讀取訂閱快取快照。
- **懶載入連線與嚴格校驗**：支援 `stdio` 與 `streamable-http`，拒絕未知欄位、URL 內嵌憑證與非回環明文 HTTP（除非啟用 `allowInsecureHttp: true`）。

## 命令、工具與介面

`config.servers` 非空時註冊 7 個工具，無獨立 Web UI：

| 工具名 | 關鍵參數 | 用途 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 列出已設定伺服器、連線狀態、能力與訂閱數 |
| `mcp_prompt_list` | `server?`, `cursor?` | 列出 MCP 提示詞範本 |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 拉取並渲染指定提示詞範本 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | 列出資源或 URI 範本（`kind: "templates"`） |
| `mcp_resource_read` | `server?`, `uri`, `source?` | 讀取資源（預設 `live` 或 `cache` 快照） |
| `mcp_resource_subscribe` | `server?`, `uri` | 訂閱資源並初始化快取快照 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 取消訂閱並凍結末次快照 |

## 配置

所有全域預算與傳輸設定於 `cordis.patch.yml` 的 `perrylink-mcp-extras` 下配置（見 [docs/configuration.md](docs/configuration.md)）：

| 鍵 | 預設值 | 說明 |
| --- | --- | --- |
| `servers` | `{}` | 命名 MCP 伺服器對照表（`stdio` 或 `streamable-http`） |
| `connectTimeoutMs` | `15000` | 建立 MCP 連線逾時時間（毫秒） |
| `requestTimeoutMs` | `30000` | 單次 MCP 請求逾時時間（毫秒） |
| `closeTimeoutMs` | `5000` | 關閉連線逾時時間（毫秒） |
| `maxResultChars` | `30000` | 工具回傳文字最大字元預算 |
| `maxSubscriptions` | `16` | 並發活躍資源訂閱上限 |
| `maxListPages` | `16` | 自動分頁拉取最大頁數 |
| `maxResponseBytes` | `8388608` | 單次 HTTP 回應最大位元組數（8 MiB） |
| `allowInsecureHttp` | `false` | 是否允許非回環明文 HTTP 端點 |
| `promptSection` | `true` | 是否注入 `## MCP extras servers` 系統提示區塊 |

## 安全邊界與相容性

- **獨立連線與環境清洗**：不共享 DSH 內建 MCP 連線；`stdio` 子程序預設清洗敏感父環境變數後再合併顯式 `env`。
- **HTTP 防護與斷線語義**：預設僅允許 HTTPS 與回環 HTTP，拒絕 URL 憑證與 3xx 重導向；意外斷線時標記訂閱為 `stale` 且不自動重連。
- **相容版本**：DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`、Node.js `^24.22.3 || >=26.13.1`、執行期依賴 `@modelcontextprotocol/client@2.2.0`（見 [docs/family.md](docs/family.md)）。

## 開發與授權條款

```bash
pnpm install
pnpm run check
```

依 [Apache-2.0](LICENSE) 授權條款發布。市場詳情見 [docs/MARKET-zh.md](docs/MARKET-zh.md) 與 [docs/MARKET-en.md](docs/MARKET-en.md)。
