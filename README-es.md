<div align="center">

# dsh-mcp-extras

**Complemento de cliente MCP independiente para DeepSeek Harness: añade plantillas de prompts MCP y suscripciones de recursos con actualización en caché sobre `stdio` y `streamable-http`.**

[简体中文](README.md) | [English](README-en.md) | [繁體中文](README-zh-TW.md) | [日本語](README-ja.md) | [한국어](README-ko.md) | [हिन्दी](README-hi.md) | **Español** | [Português](README-pt.md) | [Français](README-fr.md) | [Deutsch](README-de.md) | [Русский](README-ru.md)

`v0.2.1` · DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0` · Node `^24.22.3 || >=26.13.1` · [Apache-2.0](LICENSE) · [Detalles del mercado](docs/MARKET-en.md)

</div>

`dsh-mcp-extras` (ID de fila Cordis `perrylink-mcp-extras`) abre conexiones persistentes independientes de `@modelcontextprotocol/client@2.2.0` para incorporar `prompts/list`, `prompts/get`, `resources/subscribe` y actualización en caché tras `notifications/resources/updated`. Con `servers` vacío no registra herramientas.

## Inicio rápido

1. Instala el complemento en tu espacio de trabajo DSH:

```bash
dsh plugin --profile <name> add dsh-mcp-extras
```

2. Declara al menos un servidor MCP bajo `perrylink-mcp-extras` en `cordis.patch.yml` (ver [docs/configuration.md](docs/configuration.md)):

```yaml
- id: perrylink-mcp-extras
  config:
    servers:
      local:
        transport: stdio
        command: node
        args: ['/abs/path/to/your-mcp-server.mjs']
```

3. Prueba esta primera instrucción:

> Lista las plantillas de prompts MCP en el servidor `local` con `mcp_prompt_list`, o suscríbete a un URI de recurso con `mcp_resource_subscribe`.

## Capacidades principales

- **Plantillas de prompts MCP**: Listado paginado (`mcp_prompt_list`) y renderizado con argumentos (`mcp_prompt_get`).
- **Suscripciones en vivo**: `mcp_resource_subscribe` crea la instantánea inicial, `notifications/resources/updated` fusiona actualizaciones y `mcp_resource_unsubscribe` congela la última instantánea.
- **Modos de lectura (`live` / `cache`)**: `mcp_resource_read` soporta lectura directa o desde caché de suscripción.
- **Conexiones diferidas y validación estricta**: Soporta `stdio` y `streamable-http`, rechaza campos desconocidos y credenciales incrustadas en URL.

## Comandos, herramientas e interfaz

Registra 7 herramientas cuando `config.servers` no está vacío (sin interfaz web independiente):

| Herramienta | Parámetros clave | Propósito |
| --- | --- | --- |
| `mcp_extras_servers` | — | Lista servidores configurados, estado, capacidades y suscripciones |
| `mcp_prompt_list` | `server?`, `cursor?` | Lista plantillas de prompts MCP |
| `mcp_prompt_get` | `server?`, `name`, `arguments?` | Obtiene y renderiza una plantilla con argumentos |
| `mcp_resource_list` | `server?`, `kind?`, `cursor?` | Lista recursos o plantillas URI (`kind: "templates"`) |
| `mcp_resource_read` | `server?`, `uri`, `source?` | Lee un recurso (`live` por defecto o `cache`) |
| `mcp_resource_subscribe` | `server?`, `uri` | Suscribe un recurso y guarda la instantánea inicial |
| `mcp_resource_unsubscribe` | `server?`, `uri` | Cancela suscripción y congela la última instantánea |

## Configuración

Los límites globales y transportes se configuran bajo `perrylink-mcp-extras` en `cordis.patch.yml` ([docs/configuration.md](docs/configuration.md)):

| Clave | Predeterminado | Descripción |
| --- | --- | --- |
| `servers` | `{}` | Mapa de servidores MCP nombrados (`stdio` o `streamable-http`) |
| `connectTimeoutMs` | `15000` | Tiempo límite de conexión MCP (ms) |
| `requestTimeoutMs` | `30000` | Tiempo límite por solicitud MCP (ms) |
| `closeTimeoutMs` | `5000` | Tiempo límite al cerrar la conexión (ms) |
| `maxResultChars` | `30000` | Límite máximo de caracteres devueltos por herramienta |
| `maxSubscriptions` | `16` | Máximo de suscripciones activas simultáneas |
| `maxListPages` | `16` | Máximo de páginas en paginación automática |
| `maxResponseBytes` | `8388608` | Tamaño máximo de respuesta HTTP en bytes (8 MiB) |
| `allowInsecureHttp` | `false` | Permitir endpoints HTTP sin cifrar fuera de loopback |
| `promptSection` | `true` | Inyectar la sección `## MCP extras servers` en el prompt |

## Límites de seguridad y compatibilidad

- **Conexiones independientes y limpieza de entorno**: No comparte conexiones MCP integradas de DSH; los subprocesos `stdio` depuran variables sensibles del entorno padre antes de fusionar `env`.
- **Protección HTTP y desconexiones**: Solo HTTPS y HTTP loopback por defecto; ante desconexiones inesperadas las suscripciones pasan a `stale` sin reconexión automática.
- **Compatibilidad**: DeepSeek Harness `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1`, dependencia `@modelcontextprotocol/client@2.2.0` ([docs/family.md](docs/family.md)).

## Desarrollo y licencia

```bash
pnpm install
pnpm run check
```

Publicado bajo la licencia [Apache-2.0](LICENSE). Consulta [docs/MARKET-en.md](docs/MARKET-en.md) y [docs/MARKET-zh.md](docs/MARKET-zh.md).
