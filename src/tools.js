/**
 * Model-facing tools registered by dsh-mcp-extras.
 *
 * Definitions use the plain DSH `ToolDefinition` shape (name, description, raw
 * JSON Schema `parameters`, canonical `output`, `execute`) without importing
 * DSH internals, so the package works as an out-of-tree bundle and the same
 * definitions can be executed by a minimal test harness or the real DSH tool
 * runtime.
 */

import { McpExtrasError } from './errors.js'
import {
  boundRenderer,
  renderPromptGet,
  renderPromptList,
  renderResourceList,
  renderResourceRead,
  renderServers,
  renderSubscribe,
  renderUnsubscribe,
} from './render.js'

const SERVER_PARAM = {
  type: 'string',
  description: 'Configured mcp-extras MCP server name (from mcp_extras_servers). Optional when exactly one server is configured.',
}

const URI_PARAM = {
  type: 'string',
  description: 'MCP resource URI, for example a URI from mcp_resource_list or one expanded from a resource template.',
}

function invalid(toolName, message) {
  return new McpExtrasError(`${toolName}: ${message}`, 'MCP_EXTRAS_INVALID_ARGS')
}

function asArgs(toolName, args) {
  if (args === null || typeof args !== 'object' || Array.isArray(args)) {
    throw invalid(toolName, 'arguments must be an object')
  }
  return args
}

function optionalServer(toolName, args) {
  if (args.server === undefined || args.server === null || args.server === '') return undefined
  if (typeof args.server !== 'string') throw invalid(toolName, '"server" must be a string when present')
  if (args.server.length > 128) throw invalid(toolName, '"server" is too long')
  return args.server
}

function requiredNonEmpty(toolName, args, key, { maxLength = 4096 } = {}) {
  const value = args[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw invalid(toolName, `"${key}" is required and must be a non-empty string`)
  }
  if (value.length > maxLength) throw invalid(toolName, `"${key}" must be at most ${maxLength} characters`)
  return value
}

function optionalCursor(toolName, args) {
  if (args.cursor === undefined || args.cursor === null || args.cursor === '') return undefined
  if (typeof args.cursor !== 'string') throw invalid(toolName, '"cursor" must be a string when present')
  if (args.cursor.length > 2048) throw invalid(toolName, '"cursor" is too long')
  return args.cursor
}

function promptArguments(toolName, args) {
  if (args.arguments === undefined || args.arguments === null) return undefined
  if (typeof args.arguments !== 'object' || Array.isArray(args.arguments)) {
    throw invalid(toolName, '"arguments" must be an object mapping prompt argument names to string values')
  }
  const result = {}
  for (const [key, value] of Object.entries(args.arguments)) {
    if (typeof value !== 'string') {
      throw invalid(toolName, `"arguments.${key}" must be a string (MCP prompt arguments are strings)`)
    }
    result[key] = value
  }
  return result
}

function requireSignal(exec) {
  return exec?.signal
}

/**
 * Build the seven model-facing tool definitions for one hub.
 * @param {import('./hub.js').McpExtrasHub} hub
 * @param {object} config resolved global config
 * @returns {object[]} DSH-ready tool definitions
 */
export function createToolDefinitions(hub, config) {
  const renderWithLimit = renderer => boundRenderer(renderer, config.maxResultChars)
  const output = renderer => ({ schema: { type: 'object' }, render: renderWithLimit(renderer) })

  return [
    {
      name: 'mcp_extras_servers',
      description:
        'List MCP servers configured for the mcp-extras plugin with connection state, advertised capabilities '
        + '(prompts, resources, resource subscriptions), and subscription counts. Use the returned names as the '
        + '"server" argument for the other mcp_* tools.',
      parameters: {
        type: 'object',
        properties: {},
        additionalProperties: false,
      },
      output: output(renderServers),
      isConcurrencySafe: () => true,
      async execute(args) {
        asArgs('mcp_extras_servers', args)
        return { servers: hub.serverViews() }
      },
    },
    {
      name: 'mcp_prompt_list',
      description:
        'List MCP prompt templates exposed by a configured mcp-extras MCP server. '
        + 'Uses mcp-extras\'s independent MCP connection, not DSH\'s built-in MCP client.',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          cursor: {
            type: 'string',
            description: 'Opaque continuation cursor returned by a previous call. Omit to collect all pages.',
          },
        },
        additionalProperties: false,
      },
      output: output(renderPromptList),
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const raw = asArgs('mcp_prompt_list', args)
        return hub.listPrompts(optionalServer('mcp_prompt_list', raw), {
          cursor: optionalCursor('mcp_prompt_list', raw),
          signal: requireSignal(exec),
        })
      },
    },
    {
      name: 'mcp_prompt_get',
      description:
        'Fetch one MCP prompt template by name, substituting its arguments, and return the prompt messages as text. '
        + 'Binary prompt content is described rather than inlined.',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          name: {
            type: 'string',
            description: 'Prompt name from mcp_prompt_list.',
          },
          arguments: {
            type: 'object',
            additionalProperties: true,
            description: 'Prompt argument values as a JSON object; every property value must be a string.',
          },
        },
        required: ['name'],
        additionalProperties: false,
      },
      output: output(renderPromptGet),
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const raw = asArgs('mcp_prompt_get', args)
        return hub.getPrompt(optionalServer('mcp_prompt_get', raw), {
          name: requiredNonEmpty('mcp_prompt_get', raw, 'name', { maxLength: 512 }),
          arguments: promptArguments('mcp_prompt_get', raw),
          signal: requireSignal(exec),
        })
      },
    },
    {
      name: 'mcp_resource_list',
      description:
        'List MCP resources or resource URI templates from a configured mcp-extras MCP server. '
        + 'Use the returned URIs (or an expanded template) with mcp_resource_read or mcp_resource_subscribe.',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          kind: {
            type: 'string',
            enum: ['resources', 'templates'],
            description: 'What to list: concrete resources (default) or URI templates.',
          },
          cursor: {
            type: 'string',
            description: 'Opaque continuation cursor returned by a previous call. Omit to collect all pages.',
          },
        },
        additionalProperties: false,
      },
      output: output(renderResourceList),
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const raw = asArgs('mcp_resource_list', args)
        const kind = raw.kind === undefined || raw.kind === null ? 'resources' : raw.kind
        if (kind !== 'resources' && kind !== 'templates') {
          throw invalid('mcp_resource_list', '"kind" must be "resources" or "templates"')
        }
        return hub.listResources(optionalServer('mcp_resource_list', raw), {
          kind,
          cursor: optionalCursor('mcp_resource_list', raw),
          signal: requireSignal(exec),
        })
      },
    },
    {
      name: 'mcp_resource_read',
      description:
        'Read an MCP resource by URI from a configured mcp-extras server. source "live" (default) performs a fresh '
        + 'resources/read; source "cache" returns the latest snapshot kept by an active or retired resource '
        + 'subscription (subscribe first with mcp_resource_subscribe). Binary content is described, not inlined.',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          uri: {
            type: 'string',
            description: 'Resource URI to read.',
          },
          source: {
            type: 'string',
            enum: ['live', 'cache'],
            description: 'Where to read from: "live" (default) asks the server; "cache" returns the subscription snapshot.',
          },
        },
        required: ['uri'],
        additionalProperties: false,
      },
      output: output(renderResourceRead),
      isConcurrencySafe: () => true,
      async execute(args, exec) {
        const raw = asArgs('mcp_resource_read', args)
        const source = raw.source === undefined || raw.source === null ? 'live' : raw.source
        if (source !== 'live' && source !== 'cache') {
          throw invalid('mcp_resource_read', '"source" must be "live" or "cache"')
        }
        return hub.readResource(optionalServer('mcp_resource_read', raw), {
          uri: requiredNonEmpty('mcp_resource_read', raw, 'uri'),
          source,
          signal: requireSignal(exec),
        })
      },
    },
    {
      name: 'mcp_resource_subscribe',
      description:
        'Subscribe to MCP resource updates on a configured mcp-extras server. The plugin keeps the connection open, '
        + 're-reads the resource whenever the server sends notifications/resources/updated, and caches the latest '
        + 'content for mcp_resource_read with source "cache". The server must advertise resources.subscribe. '
        + 'The initial content is read and returned immediately.',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          uri: {
            type: 'string',
            description: 'Concrete resource URI to subscribe to.',
          },
        },
        required: ['uri'],
        additionalProperties: false,
      },
      output: output(renderSubscribe),
      async execute(args, exec) {
        const raw = asArgs('mcp_resource_subscribe', args)
        return hub.subscribe(optionalServer('mcp_resource_subscribe', raw), {
          uri: requiredNonEmpty('mcp_resource_subscribe', raw, 'uri'),
          signal: requireSignal(exec),
        })
      },
    },
    {
      name: 'mcp_resource_unsubscribe',
      description:
        'Cancel an active MCP resource subscription on a configured mcp-extras server. Sends resources/unsubscribe '
        + 'to the server and stops notification-driven cache refreshes; the last snapshot remains readable with '
        + 'mcp_resource_read source "cache".',
      parameters: {
        type: 'object',
        properties: {
          server: SERVER_PARAM,
          uri: {
            type: 'string',
            description: 'Resource URI whose subscription should be cancelled.',
          },
        },
        required: ['uri'],
        additionalProperties: false,
      },
      output: output(renderUnsubscribe),
      async execute(args, exec) {
        const raw = asArgs('mcp_resource_unsubscribe', args)
        return hub.unsubscribe(optionalServer('mcp_resource_unsubscribe', raw), {
          uri: requiredNonEmpty('mcp_resource_unsubscribe', raw, 'uri'),
          signal: requireSignal(exec),
        })
      },
    },
  ]
}
