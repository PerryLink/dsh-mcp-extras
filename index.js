/**
 * dsh-mcp-extras — DSH Host plugin adding MCP prompt templates and MCP
 * resource subscriptions over an independent MCP client connection.
 *
 * It does not modify DSH's built-in MCP client/manager and does not share
 * their connections or configuration. It validates its own `servers` config,
 * connects through the official `@modelcontextprotocol/client` SDK, and
 * registers seven model-facing tools on `ctx.tools`:
 *
 *   mcp_extras_servers, mcp_prompt_list, mcp_prompt_get,
 *   mcp_resource_list, mcp_resource_read,
 *   mcp_resource_subscribe, mcp_resource_unsubscribe
 *
 * With no configured servers the plugin stays idle, registers no tools, and
 * adds no prompt text.
 */

import { resolveConfig, serverNames } from './src/config.js'
import { McpExtrasHub } from './src/hub.js'
import { createToolDefinitions } from './src/tools.js'
import { discoverSharedManagerServers, resolveSharedManagerAuth } from './src/shared-auth.js'
import { isFiberLive } from '@perrylink/dsh-core/runtime/lifecycle'

export const name = 'mcp-extras'
export { discoverSharedManagerServers, resolveSharedManagerAuth }

/** The tool registry is the only required service. */
export const inject = ['tools']

function createLogger(ctx) {
  const raw = ctx?.logger
  const call = (level) => (...args) => {
    try {
      const fn = raw?.[level]
      if (typeof fn === 'function') fn.call(raw, ...args)
    } catch {
      // A failing logger must never break plugin activation or a tool call.
    }
  }
  return { debug: call('debug'), info: call('info'), warn: call('warn'), error: call('error') }
}

function registerPromptSection(ctx, config, logger) {
  if (!config.promptSection || config.servers.size === 0) return
  const names = serverNames(config)
  const text = [
    '## MCP extras servers',
    '',
    'Use mcp_prompt_list, mcp_prompt_get, mcp_resource_list, mcp_resource_read, '
    + `mcp_resource_subscribe, or mcp_resource_unsubscribe with one of these names as the server argument: ${JSON.stringify(names)}.`,
    'mcp-extras connects to these servers independently of DSH\'s built-in MCP client; '
    + 'mcp_extras_servers reports live connection state and advertised capabilities.',
  ].join('\n')

  const attach = (scopeCtx) => {
    try {
      const sp = typeof scopeCtx.get === 'function' ? scopeCtx.get('systemPrompt') : scopeCtx.systemPrompt
      if (sp === undefined || sp === null || typeof sp.section !== 'function') return
      const order = typeof sp.getSectionOrder === 'function' ? sp.getSectionOrder('MCP_SERVERS') : 3100
      scopeCtx.effect(() => sp.section({
        name: 'mcp-extras-servers',
        order,
        interpolate: false,
        text,
      }), 'mcp-extras: prompt section')
    } catch (error) {
      logger.warn(`mcp-extras: could not register system prompt section: ${String(error?.message ?? error)}`)
    }
  }

  if (typeof ctx.inject === 'function') {
    try {
      ctx.inject(['systemPrompt'], (inner) => {
        if (!isFiberLive(ctx) || !isFiberLive(inner)) return
        attach(inner)
      })
    } catch (error) {
      logger.warn(`mcp-extras: systemPrompt injection failed: ${String(error?.message ?? error)}`)
    }
  } else {
    attach(ctx)
  }
}

/**
 * Mount the plugin.
 * @param {import('@deepseek-ai/cordis').Context} ctx
 * @param {unknown} rawConfig
 */
export function apply(ctx, rawConfig) {
  if (!isFiberLive(ctx)) return
  const config = resolveConfig(rawConfig)
  const logger = createLogger(ctx)

  if (config.servers.size === 0) {
    logger.warn('mcp-extras: no MCP servers configured; no tools were registered. Add entries under `config.servers` and reload the plugin.')
    return
  }

  const hub = new McpExtrasHub(ctx, config, { logger })

  ctx.effect(() => () => hub.dispose(), 'mcp-extras: connections')

  ctx.effect(function* () {
    for (const definition of createToolDefinitions(hub, config)) {
      yield ctx.tools.register(definition)
    }
  }, 'mcp-extras: tools')

  registerPromptSection(ctx, config, logger)
  logger.info(`mcp-extras: ${config.servers.size} MCP server(s) configured (${serverNames(config).join(', ')})`)
}
