<div align="center">

# dsh-mcp-extras

**Plugin de cliente MCP independente para DeepSeek Harness: adiciona modelos de prompt MCP e assinaturas de recursos com atualização em cache via `stdio` e `streamable-http`.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | [Español](README-es.md) | **Português** | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.2` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Detalhes de mercado](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (ID de linha Cordis `perrylink-mcp-extras`) abre conexões persistentes independentes via `@modelcontextprotocol/client@2.2.0` para oferecer `prompts/list`, `prompts/get`, `resources/subscribe` e atualização em cache em `notifications/resources/updated`. Com `servers` vazio permanece inativo.

## Início rápido

1. Instale no seu workspace DSH:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Declare ao menos um servidor MCP em `perrylink-mcp-extras` no `cordis.patch.yml` (veja [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Experimente este primeiro comando:

> Liste os modelos de prompt MCP no servidor `local` com `mcp_prompt_list`, ou assine um URI de recurso com `mcp_resource_subscribe`.

## Recursos principais

- **Modelos de prompt MCP**: Listagem paginada (`mcp_prompt_list`) e renderização com argumentos (`mcp_prompt_get`).
- **Assinaturas de recursos ao vivo**: `mcp_resource_subscribe` gera o snapshot inicial, `notifications/resources/updated` coalescem atualizações e `mcp_resource_unsubscribe` congela o último snapshot.
- **Modos de leitura (`live` / `cache`)**: `mcp_resource_read` permite leitura direta ou leitura rápida do cache de assinatura.
- **Conexões sob demanda e validação estrita**: Suporta `stdio` e `streamable-http`, rejeitando campos desconhecidos e credenciais embutidas em URLs.

## Comandos, ferramentas e interface

Registra 7 ferramentas quando `config.servers` não está vazio (sem interface Web independente):

| Ferramenta | Parâmetros-chave | Finalidade |
| --- | --- | --- |
| `mcp_extras_servers` | — | Lista servidores configurados, status, capacidades e assinaturas |
| `mcp_prompt_list` | `server?`, `cursor?` | Lista modelos de prompt MCP |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Obtém e renderiza um modelo de prompt com argumentos |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | Lista recursos ou modelos URI (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Lê um recurso (`live` padrão ou `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | Assina um recurso e preenche o snapshot inicial |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Cancela assinatura e congela o último snapshot |

## Configuração

Os limites globais e transportes são definidos em `perrylink-mcp-extras` no `cordis.patch.yml` ([docs/configuration.md](docs/configuration.md)):

| Chave | Padrão | Descrição |
| --- | --- | --- |
| `servers` | `{}` | Mapa de servidores MCP nomeados (`stdio` ou `streamable-http`) |
| `connectTimeoutMs` | `15000` | Tempo limite de conexão MCP (ms) |
| `requestTimeoutMs` | `30000` | Tempo limite por requisição MCP (ms) |
| `closeTimeoutMs` | `5000` | Tempo limite para encerrar conexão (ms) |
| `maxResultChars` | `30000` | Limite máximo de caracteres no retorno das ferramentas |
| `maxSubscriptions` | `16` | Máximo de assinaturas ativas simultâneas |
| `maxListPages` | `16` | Máximo de páginas na paginação automática |
| `maxResponseBytes` | `8388608` | Tamanho máximo de resposta HTTP em bytes (8 MiB) |
| `allowInsecureHttp` | `false` | Permitir HTTP em texto claro fora de loopback |
| `promptSection` | `true` | Injetar a seção `## MCP extras servers` no prompt do sistema |

## Limites de segurança e compatibilidade

- **Conexões independentes e limpeza de ambiente**: Não compartilha conexões MCP integradas do DSH; subprocessos `stdio` removem variáveis sensíveis antes de mesclar `env`.
- **Proteção HTTP e desconexões**: Permite apenas HTTPS e HTTP loopback por padrão; quedas inesperadas marcam assinaturas como `stale` sem reconexão automática.
- **Compatibilidade**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, dependência `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md)).

## Desenvolvimento e licença

```bash
pnpm install
pnpm run check
```

Licenciado sob [Apache-2.0](LICENSE). Veja [docs/MARKET-en.md](docs/MARKET-en.md) e [docs/MARKET-zh.md](docs/MARKET-zh.md).
