<div align="center">

# dsh-mcp-extras

**DeepSeek Harness 向けの独立 MCP クライアント拡張プラグイン：`stdio` および `streamable-http` 上で MCP プロンプトテンプレートと通知駆動リソース購読キャッシュ更新を提供します。**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | **日本語** | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [マーケット詳細](docs/MARKET-en.md)

</div>

`dsh-mcp-extras`（Cordis 行 ID `perrylink-mcp-extras`）は独立した `@modelcontextprotocol/client@2.2.0` 遅延持続接続で `prompts/list`・`prompts/get`・`resources/subscribe`・`notifications/resources/updated` キャッシュ更新を DSH に追加します。`servers` が空の場合はツールを登録しません。

## クイックスタート

1. DSH ワークスペースにインストールします：

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. プロファイルの `cordis.patch.yml` に MCP サーバーを宣言します（詳細は [docs/configuration.md](docs/configuration.md)）：

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. 最初のプロンプト例：

> `mcp_prompt_list` でサーバー `local` の MCP プロンプトテンプレートを一覧表示するか、`mcp_resource_subscribe` でリソース URI を購読してください。

## 主な機能

- **MCP プロンプトテンプレート**：ページング一覧（`mcp_prompt_list`）と引数レンダリング（`mcp_prompt_get`）。
- **リソース購読とキャッシュ更新**：`mcp_resource_subscribe` で初期スナップショットを取得し、`notifications/resources/updated` で重複通知を統合更新、`mcp_resource_unsubscribe` で最終スナップショットを凍結。
- **二重読取モード（`live` / `cache`）**：`mcp_resource_read` はリアルタイム取得とキャッシュ参照の両方に対応。
- **遅延接続と厳格検証**：`stdio` / `streamable-http` 対応、未知フィールド・URL 埋め込み認証情報・非ループバック平文 HTTP を拒否。

## コマンド・ツール・UI

`config.servers` が非空の場合に 7 ツールを登録します（独立 Web UI なし）：

| ツール名 | 主な引数 | 用途 |
| --- | --- | --- |
| `mcp_extras_servers` | — | 設定済みサーバー・接続状態・機能・購読数を一覧表示 |
| `mcp_prompt_list` | `server?`, `cursor?` | MCP プロンプトテンプレートを一覧取得 |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | 指定プロンプトテンプレートを引数付きで取得・展開 |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | リソースまたは URI テンプレートを一覧取得 |
| `mcp_resource_read` | `server?`, `uri`, `source?` | リソースを読み取り（既定 `live`、または `cache`） |
| `mcp_resource_subscribe` | `server?`, `uri` | リソースを購読し初期キャッシュを生成 |
| `mcp_resource_unsubscribe` | `server?`, `uri` | 購読解除し最終スナップショットを凍結 |

## 設定

グローバル予算とトランスポート設定は `cordis.patch.yml` の `perrylink-mcp-extras` 配下で指定します（[docs/configuration.md](docs/configuration.md)）：

| キー | 既定値 | 説明 |
| --- | --- | --- |
| `servers` | `{}` | 名前付き MCP サーバーマップ（`stdio` または `streamable-http`） |
| `connectTimeoutMs` | `15000` | MCP 接続確立タイムアウト（ミリ秒） |
| `requestTimeoutMs` | `30000` | 単一 MCP リクエストタイムアウト（ミリ秒） |
| `closeTimeoutMs` | `5000` | 接続クローズタイムアウト（ミリ秒） |
| `maxResultChars` | `30000` | ツール返却テキストの最大文字数上限 |
| `maxSubscriptions` | `16` | 同時アクティブ購読数の上限 |
| `maxListPages` | `16` | 自動ページネーションの最大ページ数 |
| `maxResponseBytes` | `8388608` | HTTP 応答の最大バイト数（8 MiB） |
| `allowInsecureHttp` | `false` | 非ループバック平文 HTTP を明示許可するか |
| `promptSection` | `true` | `## MCP extras servers` システムプロンプト節を注入するか |

## セキュリティ境界と互換性

- **独立接続と環境変数サニタイズ**：DSH 内蔵 MCP 接続を共有しません。`stdio` 子プロセスは機微な親環境変数を除去後に明示 `env` を結合します。
- **HTTP 防御と切断動作**：既定で HTTPS とループバック HTTP のみ許可し、URL 認証情報と 3xx リダイレクトを拒否。予期せぬ切断時は購読を `stale` 化し自動再接続しません。
- **互換性**：DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`、Node.js `^24.22.3 || >=26.13.1`、依存 `@modelcontextprotocol/client@2.2.0`（[docs/family.md](docs/family.md)）。

## 開発とライセンス

```bash
pnpm install
pnpm run check
```

[Apache-2.0](LICENSE) ライセンスで公開されています。詳細は [docs/MARKET-en.md](docs/MARKET-en.md) および [docs/MARKET-zh.md](docs/MARKET-zh.md) を参照してください。
