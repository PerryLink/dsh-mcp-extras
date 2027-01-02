<div align="center">

# dsh-mcp-extras

**Eigenständiges MCP-Client-Plugin für DeepSeek Harness: ergänzt MCP-Prompt-Vorlagen und benachrichtigungsgesteuerte Ressourcen-Abonnements mit Cache-Aktualisierung über `stdio` und `streamable-http`.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | [Português](README-pt.md) | [Français](README-fr.md) | **Deutsch** | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Marktdetails](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (Cordis-Zeilen-ID `perrylink-mcp-extras`) öffnet eigene persistente `@modelcontextprotocol/client@2.2.0`-Verbindungen für `prompts/list`, `prompts/get`, `resources/subscribe` und Cache-Updates über `notifications/resources/updated`. Bei leerem `servers` bleibt das Plugin inaktiv.

## Schnellstart

1. Plugin im DSH-Arbeitsbereich installieren:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Mindestens einen MCP-Server unter `perrylink-mcp-extras` in `cordis.patch.yml` deklarieren (siehe [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Erster Beispiel-Prompt:

> Liste mit `mcp_prompt_list` die MCP-Prompt-Vorlagen auf Server `local` auf oder abonniere eine Ressourcen-URI mit `mcp_resource_subscribe`.

## Kernfunktionen

- **MCP-Prompt-Vorlagen**: Paginiertes Auflisten (`mcp_prompt_list`) und Rendern mit Argumenten (`mcp_prompt_get`).
- **Live-Ressourcen-Abonnements**: `mcp_resource_subscribe` speichert den Start-Snapshot, `notifications/resources/updated` bündelt Aktualisierungen und `mcp_resource_unsubscribe` friert den letzten Snapshot ein.
- **Zwei Lesemodi (`live` / `cache`)**: `mcp_resource_read` unterstützt direkte Abrufe oder schnelles Lesen aus dem Abo-Cache.
- **Lazy Connections & strikte Prüfung**: Unterstützt `stdio` und `streamable-http`, lehnt unbekannte Felder und URL-eingebettete Zugangsdaten ab.

## Befehle, Tools & Oberfläche

Registriert 7 Tools sobald `config.servers` nicht leer ist (keine eigene Web-Oberfläche):

| Tool | Hauptparameter | Zweck |
| --- | --- | --- |
| `mcp_extras_servers` | — | Listet konfigurierte Server, Status, Fähigkeiten und Abos |
| `mcp_prompt_list` | `server?`, `cursor?` | Listet MCP-Prompt-Vorlagen auf |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Lädt und rendert eine benannte Prompt-Vorlage |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | Listet Ressourcen oder URI-Vorlagen (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Liest eine Ressource (`live` Standard oder `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | Abonniert eine Ressource und füllt den Start-Cache |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Beendet das Abo und friert den letzten Snapshot ein |

## Konfiguration

Globale Budgets und Transporte werden unter `perrylink-mcp-extras` in `cordis.patch.yml` gesetzt ([docs/configuration.md](docs/configuration.md)):

| Schlüssel | Standard | Beschreibung |
| --- | --- | --- |
| `servers` | `{}` | Benannte MCP-Server-Zuordnung (`stdio` oder `streamable-http`) |
| `connectTimeoutMs` | `15000` | Verbindungs-Timeout (ms) |
| `requestTimeoutMs` | `30000` | Timeout pro MCP-Anfrage (ms) |
| `closeTimeoutMs` | `5000` | Timeout beim Schließen einer Verbindung (ms) |
| `maxResultChars` | `30000` | Maximale Zeichenanzahl für Tool-Ausgaben |
| `maxSubscriptions` | `16` | Maximale gleichzeitige aktive Abonnements |
| `maxListPages` | `16` | Maximale Seitenanzahl bei automatischer Paginierung |
| `maxResponseBytes` | `8388608` | Maximale HTTP-Antwortgröße in Bytes (8 MiB) |
| `allowInsecureHttp` | `false` | Unverschlüsseltes Nicht-Loopback-HTTP explizit erlauben |
| `promptSection` | `true` | System-Prompt-Abschnitt `## MCP extras servers` einfügen |

## Sicherheitsgrenzen & Kompatibilität

- **Unabhängige Verbindungen & Env-Bereinigung**: Teilt keine eingebauten DSH-MCP-Verbindungen; `stdio`-Prozesse entfernen sensible Eltern-Variablen vor dem Zusammenführen von `env`.
- **HTTP-Schutz & Verbindungsabbruch**: Standardmäßig nur HTTPS und Loopback-HTTP; unerwartete Trennungen markieren Abos als `stale` ohne automatischen Reconnect.
- **Kompatibilität**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, Abhängigkeit `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md)).

## Entwicklung & Lizenz

```bash
pnpm install
pnpm run check
```

Veröffentlicht unter [Apache-2.0](LICENSE). Marktdetails siehe [docs/MARKET-en.md](docs/MARKET-en.md) und [docs/MARKET-zh.md](docs/MARKET-zh.md).
