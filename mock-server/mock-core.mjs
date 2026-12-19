/**
 * Shared mock MCP protocol logic used by both the stdio and Streamable HTTP
 * mock servers. It implements the 2025-era handshake, prompts, resources,
 * resource subscriptions, and state-file-driven resource update notifications.
 */

import { appendFileSync, readFileSync } from 'node:fs'

export const SERVER_INFO = Object.freeze({ name: 'dsh-mcp-extras-mock', version: '0.1.1' })
export const STATUS_URI = 'mock://status'
export const CONFIG_URI = 'mock://config'
export const BINARY_URI = 'mock://binary'
export const ITEM_PREFIX = 'mock://items/'

/**
 * @param {{
 *   stateFile?: string,
 *   eventLog?: string,
 *   traceFile?: string,
 *   noSubscribe?: boolean,
 *   noPrompts?: boolean,
 *   statusPollMs?: number,
 *   logStderr?: (line: string) => void,
 * }} [options]
 */
export function createMockCore(options = {}) {
  const {
    stateFile = '',
    eventLog = '',
    traceFile = '',
    noSubscribe = false,
    noPrompts = false,
    statusPollMs = 20,
    logStderr = () => {},
  } = options

  const subscriptions = new Set()
  let lastRevision
  let readCounter = 0
  let watchTimer

  function record(event) {
    if (eventLog === '') return
    try {
      appendFileSync(eventLog, `${JSON.stringify({ ts: new Date().toISOString(), pid: process.pid, ...event })}\n`)
    } catch (error) {
      logStderr(`event-log write failed: ${String(error?.message ?? error)}`)
    }
  }

  function trace(direction, message) {
    if (traceFile === '') return
    try {
      appendFileSync(traceFile, `${JSON.stringify({ ts: new Date().toISOString(), dir: direction, message })}\n`)
    } catch {
      // trace failures must never break the protocol
    }
  }

  function readState() {
    if (stateFile === '') return { revision: 0, message: 'initial', updatedAt: new Date(0).toISOString() }
    try {
      const parsed = JSON.parse(readFileSync(stateFile, 'utf8'))
      return {
        revision: Number.isFinite(parsed.revision) ? parsed.revision : 0,
        message: typeof parsed.message === 'string' ? parsed.message : '',
        updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date(0).toISOString(),
        notifyUris: Array.isArray(parsed.notifyUris) ? parsed.notifyUris.filter(uri => typeof uri === 'string') : undefined,
      }
    } catch (error) {
      logStderr(`state file unreadable: ${String(error?.message ?? error)}`)
      return { revision: 0, message: 'initial', updatedAt: new Date(0).toISOString() }
    }
  }

  function isKnownResourceUri(uri) {
    if (typeof uri !== 'string' || uri === '') return false
    return uri === CONFIG_URI || uri === STATUS_URI || uri === BINARY_URI || /^mock:\/\/items\/[A-Za-z0-9_-]+$/.test(uri)
  }

  function promptCatalog() {
    return [
      {
        name: 'code_review',
        title: 'Code review',
        description: 'Ask the model to review a code snippet.',
        arguments: [
          { name: 'code', description: 'Source code to review.', required: true },
          { name: 'language', description: 'Language label; defaults to text.', required: false },
        ],
      },
      {
        name: 'deploy_checklist',
        title: 'Deploy checklist',
        description: 'Return a short user/assistant deployment checklist for a service.',
        arguments: [{ name: 'service', description: 'Service name to deploy.', required: true }],
      },
      {
        name: 'env_report',
        title: 'Environment report',
        description: 'Report whether ambient secrets and DSH variables reached the child process.',
        arguments: [],
      },
    ]
  }

  function envReportText() {
    const keys = Object.keys(process.env)
    const sensitive = keys.filter(key => /KEY|PASSWORD|SECRET|TOKEN/i.test(key)).sort()
    const dsh = keys.filter(key => key.startsWith('DSH_')).sort()
    return JSON.stringify({
      visible: process.env.MOCK_VISIBLE === 'ok',
      explicit: process.env.MOCK_EXPLICIT === '1',
      parentVisible: process.env.MCPX_PARENT_VISIBLE === 'ok',
      sensitiveKeys: sensitive,
      dshKeys: dsh,
    }, null, 2)
  }

  function renderPrompt(name, args) {
    if (name === 'code_review') {
      if (typeof args?.code !== 'string' || args.code === '') {
        return { error: { code: -32602, message: 'Missing required argument: code' } }
      }
      const language = typeof args.language === 'string' && args.language !== '' ? args.language : 'text'
      return {
        result: {
          description: 'Code review prompt',
          messages: [{
            role: 'user',
            content: { type: 'text', text: `Please review this ${language} code:\n\n${args.code}` },
          }],
        },
      }
    }
    if (name === 'deploy_checklist') {
      if (typeof args?.service !== 'string' || args.service === '') {
        return { error: { code: -32602, message: 'Missing required argument: service' } }
      }
      return {
        result: {
          description: 'Deployment checklist prompt',
          messages: [
            { role: 'user', content: { type: 'text', text: `Prepare a deployment checklist for ${args.service}.` } },
            {
              role: 'assistant',
              content: {
                type: 'text',
                text: `Checklist for ${args.service}:\n1. Run tests\n2. Tag release\n3. Deploy`,
              },
            },
          ],
        },
      }
    }
    if (name === 'env_report') {
      return {
        result: {
          description: 'Child process environment report',
          messages: [{ role: 'user', content: { type: 'text', text: envReportText() } }],
        },
      }
    }
    return { error: { code: -32602, message: `Prompt not found: ${name}` } }
  }

  function renderResourceContents(uri) {
    if (uri === CONFIG_URI) {
      return {
        contents: [{
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({
            service: 'dsh-mcp-extras-mock',
            features: ['prompts', 'resources', 'subscribe'],
            subscriptionsEnabled: !noSubscribe,
            promptsEnabled: !noPrompts,
          }),
        }],
      }
    }
    if (uri === STATUS_URI) {
      readCounter += 1
      const state = readState()
      return {
        contents: [{
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({
            revision: state.revision,
            message: state.message,
            updatedAt: state.updatedAt,
            readCount: readCounter,
          }),
        }],
      }
    }
    if (uri === BINARY_URI) {
      return {
        contents: [{
          uri,
          mimeType: 'application/octet-stream',
          blob: Buffer.from('mock-binary-payload', 'utf8').toString('base64'),
        }],
      }
    }
    if (uri.startsWith(ITEM_PREFIX)) {
      const id = uri.slice(ITEM_PREFIX.length)
      const state = readState()
      return {
        contents: [{
          uri,
          mimeType: 'application/json',
          text: JSON.stringify({ id, revision: state.revision, message: state.message }),
        }],
      }
    }
    return undefined
  }

  /**
   * Handle one JSON-RPC request; returns `{ result }` or `{ error }`.
   * @param {any} message
   */
  function handleRequest(message) {
    const { method, params } = message
    record({ type: 'request', method, ...(method === 'resources/read' ? { uri: params?.uri } : {}) })

    switch (method) {
      case 'initialize': {
        const requested = typeof params?.protocolVersion === 'string' ? params.protocolVersion : '2025-06-18'
        const capabilities = {
          ...(noPrompts ? {} : { prompts: { listChanged: true } }),
          resources: { subscribe: !noSubscribe, listChanged: true },
        }
        record({ type: 'initialize', protocolVersion: requested, capabilities })
        return {
          result: {
            protocolVersion: requested,
            capabilities,
            serverInfo: SERVER_INFO,
            instructions: 'Mock MCP server for dsh-mcp-extras. Prompts and resources are local test fixtures.',
          },
        }
      }
      case 'ping':
        return { result: {} }
      case 'prompts/list': {
        if (noPrompts) return { error: { code: -32601, message: 'Method not found: prompts/list' } }
        const cursor = params?.cursor
        const catalog = promptCatalog()
        if (cursor === undefined) return { result: { prompts: catalog.slice(0, 1), nextCursor: 'prompts-page-2' } }
        if (cursor === 'prompts-page-2') return { result: { prompts: catalog.slice(1) } }
        return { error: { code: -32602, message: `Invalid cursor: ${String(cursor)}` } }
      }
      case 'prompts/get': {
        if (noPrompts) return { error: { code: -32601, message: 'Method not found: prompts/get' } }
        const name = params?.name
        if (typeof name !== 'string' || name === '') {
          return { error: { code: -32602, message: 'Missing required parameter: name' } }
        }
        const outcome = renderPrompt(name, params?.arguments)
        if (outcome.error === undefined) record({ type: 'prompt-get', name, arguments: params?.arguments ?? {} })
        return outcome
      }
      case 'resources/list':
        return {
          result: {
            resources: [
              {
                uri: CONFIG_URI,
                name: 'config',
                title: 'Mock configuration',
                description: 'Static mock configuration document.',
                mimeType: 'application/json',
              },
              {
                uri: STATUS_URI,
                name: 'status',
                title: 'Mock live status',
                description: 'Changes when the mock state file revision changes; supports subscriptions.',
                mimeType: 'application/json',
              },
              {
                uri: BINARY_URI,
                name: 'binary',
                title: 'Binary payload',
                description: 'A small binary blob exposed as base64 in resources/read.',
                mimeType: 'application/octet-stream',
              },
            ],
          },
        }
      case 'resources/templates/list':
        return {
          result: {
            resourceTemplates: [{
              uriTemplate: 'mock://items/{id}',
              name: 'item',
              title: 'Mock item',
              description: 'Parameterized mock item resource.',
              mimeType: 'application/json',
            }],
          },
        }
      case 'resources/read': {
        const uri = params?.uri
        if (typeof uri !== 'string' || uri === '') {
          return { error: { code: -32602, message: 'Missing required parameter: uri' } }
        }
        const result = renderResourceContents(uri)
        if (result === undefined) return { error: { code: -32002, message: `Resource not found: ${uri}` } }
        record({ type: 'resource-read', uri })
        return { result }
      }
      case 'resources/subscribe': {
        if (noSubscribe) return { error: { code: -32601, message: 'Method not found: resources/subscribe' } }
        const uri = params?.uri
        if (typeof uri !== 'string' || !isKnownResourceUri(uri)) {
          return { error: { code: -32602, message: `Resource not found: ${String(uri)}` } }
        }
        subscriptions.add(uri)
        record({ type: 'subscribe', uri, active: [...subscriptions].sort() })
        return { result: {} }
      }
      case 'resources/unsubscribe': {
        if (noSubscribe) return { error: { code: -32601, message: 'Method not found: resources/unsubscribe' } }
        const uri = params?.uri
        if (typeof uri !== 'string' || uri === '') {
          return { error: { code: -32602, message: 'Missing required parameter: uri' } }
        }
        subscriptions.delete(uri)
        record({ type: 'unsubscribe', uri, active: [...subscriptions].sort() })
        return { result: {} }
      }
      default:
        return { error: { code: -32601, message: `Method not found: ${String(method)}` } }
    }
  }

  /** Handle a client notification (no response is sent). */
  function handleNotification(message) {
    if (message?.method === 'notifications/initialized') record({ type: 'initialized' })
  }

  /**
   * Watch the state file; invoke `onUpdates(uris, state)` for subscribed URIs
   * whose resource should be reported as updated. Returns a stop function.
   * @param {(uris: string[], state: object) => void} [onUpdates]
   */
  function startStateWatcher(onUpdates) {
    if (stateFile === '') return () => {}
    lastRevision = readState().revision
    record({ type: 'state-watch', revision: lastRevision })
    watchTimer = setInterval(() => {
      const state = readState()
      if (state.revision === lastRevision) return
      lastRevision = state.revision
      record({ type: 'state-change', revision: state.revision, message: state.message })
      const targets = state.notifyUris ?? [STATUS_URI]
      const updates = []
      for (const uri of targets) {
        if (!subscriptions.has(uri)) continue
        updates.push(uri)
        record({ type: 'notify', uri, revision: state.revision })
      }
      if (updates.length > 0) onUpdates?.(updates, state)
    }, statusPollMs)
    watchTimer.unref?.()
    return () => {
      clearInterval(watchTimer)
      watchTimer = undefined
    }
  }

  return {
    subscriptions,
    record,
    trace,
    readState,
    isKnownResourceUri,
    promptCatalog,
    envReportText,
    renderPrompt,
    renderResourceContents,
    handleRequest,
    handleNotification,
    startStateWatcher,
  }
}
