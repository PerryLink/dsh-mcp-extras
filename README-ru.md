<div align="center">

# dsh-mcp-extras

**Независимый MCP-клиент для DeepSeek Harness: добавляет шаблоны промптов MCP и подписки на ресурсы с обновлением кэша по уведомлениям через `stdio` и `streamable-http`.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | **Русский**

`v0.2.2` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Описание маркета](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (ID строки Cordis `perrylink-mcp-extras`) открывает независимые ленивые соединения `@modelcontextprotocol/client@2.2.0` для поддержки `prompts/list`, `prompts/get`, `resources/subscribe` и обновления кэша по `notifications/resources/updated`. При пустом `servers` плагин остаётся неактивным.

## Быстрый старт

1. Установите плагин в рабочую область DSH:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Объявите минимум один MCP-сервер в `perrylink-mcp-extras` внутри `cordis.patch.yml` (см. [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Первый запрос для проверки:

> Покажи шаблоны промптов MCP на сервере `local` через `mcp_prompt_list` или подпишись на URI ресурса через `mcp_resource_subscribe`.

## Основные возможности

- **Шаблоны промптов MCP**: Постраничный список (`mcp_prompt_list`) и рендеринг с аргументами (`mcp_prompt_get`).
- **Живые подписки на ресурсы**: `mcp_resource_subscribe` сохраняет начальный снимок, `notifications/resources/updated` объединяет обновления кэша, а `mcp_resource_unsubscribe` замораживает последний снимок.
- **Два режима чтения (`live` / `cache`)**: `mcp_resource_read` поддерживает прямое чтение и чтение из кэша подписки.
- **Ленивые подключения и строгая валидация**: Поддержка `stdio` и `streamable-http`, отклонение неизвестных полей и учётных данных в URL.

## Команды, инструменты и интерфейс

Регистрирует 7 инструментов при непустом `config.servers` (без отдельного Web UI):

| Инструмент | Ключевые параметры | Назначение |
| --- | --- | --- |
| `mcp_extras_servers` | — | Список настроенных серверов, статус, возможности и число подписок |
| `mcp_prompt_list` | `server?`, `cursor?` | Список шаблонов промптов MCP |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Получение и рендеринг шаблона с аргументами |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | Список ресурсов или шаблонов URI (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Чтение ресурса (`live` по умолчанию или `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | Подписка на ресурс и заполнение начального кэша |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Отписка и заморозка последнего снимка |

## Конфигурация

Глобальные лимиты и транспорты настраиваются под `perrylink-mcp-extras` в `cordis.patch.yml` ([docs/configuration.md](docs/configuration.md)):

| Ключ | По умолчанию | Описание |
| --- | --- | --- |
| `servers` | `{}` | Словарь именованных MCP-серверов (`stdio` или `streamable-http`) |
| `connectTimeoutMs` | `15000` | Таймаут установки соединения MCP (мс) |
| `requestTimeoutMs` | `30000` | Таймаут одиночного запроса MCP (мс) |
| `closeTimeoutMs` | `5000` | Таймаут закрытия соединения (мс) |
| `maxResultChars` | `30000` | Максимальный объём текста ответа инструмента (символов) |
| `maxSubscriptions` | `16` | Максимум одновременных активных подписок |
| `maxListPages` | `16` | Максимум страниц при авто-пагинации |
| `maxResponseBytes` | `8388608` | Максимальный размер HTTP-ответа в байтах (8 MiB) |
| `allowInsecureHttp` | `false` | Разрешить незашифрованный HTTP вне loopback |
| `promptSection` | `true` | Добавлять секцию `## MCP extras servers` в системный промпт |

## Границы безопасности и совместимость

- **Независимые подключения и очистка среды**: Не разделяет встроенные MCP-подключения DSH; дочерние процессы `stdio` очищают чувствительные переменные среды перед слиянием `env`.
- **Защита HTTP и обрыв связи**: По умолчанию разрешены только HTTPS и loopback HTTP; при обрыве подписки помечаются `stale` без авто-переподключения.
- **Совместимость**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, зависимость `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md)).

## Разработка и лицензия

```bash
pnpm install
pnpm run check
```

Распространяется по лицензии [Apache-2.0](LICENSE). Подробности см. в [docs/MARKET-en.md](docs/MARKET-en.md) и [docs/MARKET-zh.md](docs/MARKET-zh.md).
