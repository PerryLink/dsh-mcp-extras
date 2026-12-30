/**
 * One independent MCP connection per configured server.
 *
 * The connection is lazy: it starts on the first operation that needs it and
 * stays alive so resource subscriptions can receive server notifications.
 * It uses the official `@modelcontextprotocol/client` SDK in its default
 * (2025-era `initialize`) mode, so `resources/subscribe` and unsolicited
 * `notifications/resources/updated` work against classic MCP servers.
 */

import { Client, StreamableHTTPClientTransport } from '@modelcontextprotocol/client'
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio'
import { McpExtrasError, describeError } from './errors.js'
import { buildChildEnv } from './env.js'
import { createGuardedFetch } from './http.js'

export const CLIENT_INFO = Object.freeze({ name: 'dsh-mcp-extras', version: '0.1.1' })

/** Maximum bytes of child stderr forwarded to debug logs; the rest is drained. */
const MAX_STDERR_FORWARD = 2048

function withTimeout(promise, timeoutMs, label) {
  let timer
  const timeout = new Promise(resolve => {
    timer = setTimeout(() => resolve({ timedOut: true, label }), timeoutMs)
  })
  return Promise.race([
    Promise.resolve(promise).then(value => ({ timedOut: false, value }), error => ({ timedOut: false, error })),
    timeout,
  ]).finally(() => clearTimeout(timer))
}

function drainStderr(stream, logger, serverName) {
  if (stream === null || stream === undefined || typeof stream.on !== 'function') return
  stream.on('error', () => {})
  let forwarded = 0
  stream.on('data', (chunk) => {
    if (forwarded >= MAX_STDERR_FORWARD) return
    const text = typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8')
    const part = text.slice(0, MAX_STDERR_FORWARD - forwarded)
    forwarded += part.length
    try {
      logger?.debug?.(`mcp-extras server "${serverName}" stderr: ${part.trimEnd()}`)
    } catch {
      // Diagnostics must never take the connection down.
    }
  })
  if (typeof stream.resume === 'function') stream.resume()
}

/**
 * Create the official SDK transport for one resolved server config.
 * @param {object} server resolved server config
 * @param {object} config resolved global config
 * @returns {import('@modelcontextprotocol/client').Transport}
 */
export function createTransport(server, config) {
  if (server.transport === 'stdio') {
    return new StdioClientTransport({
      command: server.command,
      args: server.args,
      env: buildChildEnv(server.env),
      ...(server.cwd === undefined ? {} : { cwd: server.cwd }),
      stderr: 'pipe',
    })
  }
  return new StreamableHTTPClientTransport(server.url, {
    requestInit: { headers: server.headers },
    fetch: createGuardedFetch({
      serverName: server.name,
      allowInsecure: server.allowInsecure,
      maxResponseBytes: config.maxResponseBytes,
    }),
  })
}

export class ServerConnection {
  /**
   * @param {object} server resolved server config
   * @param {object} config resolved global config
   * @param {{
   *   logger: { debug?: Function, info?: Function, warn?: Function, error?: Function },
   *   redact: (text: string) => string,
   *   onResourceUpdated: (uri: string) => void,
   *   onClosed: () => void,
   * }} options
   */
  constructor(server, config, options) {
    this.server = server
    this.config = config
    this.logger = options.logger
    this.redact = options.redact
    this.callbacks = {
      onResourceUpdated: options.onResourceUpdated,
      onClosed: options.onClosed,
    }
    this.state = 'idle'
    this.client = undefined
    this.transport = undefined
    this.connectPromise = undefined
    this.capabilities = undefined
    this.serverInfo = undefined
    this.instructions = undefined
    this.negotiatedProtocolVersion = undefined
    this.connectedAt = undefined
    this.lastError = undefined
    this.disposed = false
    this.suppressClose = false
    this.lifetime = new AbortController()
  }

  get name() {
    return this.server.name
  }

  get transportLabel() {
    return this.server.transport
  }

  /** Whether the last successful handshake advertised each capability. */
  capabilitySummary() {
    if (this.state !== 'connected' || this.capabilities === undefined) {
      return { prompts: null, resources: null, subscribe: null }
    }
    return {
      prompts: Boolean(this.capabilities.prompts),
      resources: Boolean(this.capabilities.resources),
      subscribe: this.capabilities.resources?.subscribe === true,
    }
  }

  supportsPrompts() {
    return this.state === 'connected' && Boolean(this.capabilities?.prompts)
  }

  supportsResources() {
    return this.state === 'connected' && Boolean(this.capabilities?.resources)
  }

  supportsResourceSubscribe() {
    return this.state === 'connected' && this.capabilities?.resources?.subscribe === true
  }

  /**
   * Make sure the connection is established; concurrent callers share one attempt.
   * @param {AbortSignal} [signal] caller cancellation
   */
  async ensureConnected(signal) {
    if (this.disposed) {
      throw new McpExtrasError(`MCP server "${this.name}" connection is disposed`, 'MCP_EXTRAS_CLOSED')
    }
    if (this.state === 'connected' && this.client !== undefined) return
    if (this.connectPromise !== undefined) return this.connectPromise
    const attempt = this.#connect(signal)
    this.connectPromise = attempt
    try {
      await attempt
    } finally {
      if (this.connectPromise === attempt) this.connectPromise = undefined
    }
  }

  async #withCombinedSignal(signal, fn) {
    if (signal === undefined || signal === null) return await fn(this.lifetime.signal)
    const controller = new AbortController()
    const listeners = []
    for (const s of [this.lifetime.signal, signal]) {
      if (s.aborted) {
        controller.abort(s.reason)
        break
      }
      const onAbort = () => controller.abort(s.reason)
      s.addEventListener('abort', onAbort, { once: true })
      listeners.push([s, onAbort])
    }
    try {
      return await fn(controller.signal)
    } finally {
      for (const [s, onAbort] of listeners) s.removeEventListener('abort', onAbort)
    }
  }

  #connectError(operation, error) {
    return new McpExtrasError(
      `MCP server "${this.name}" ${operation} failed: ${describeError(error, this.redact)}`,
      'MCP_EXTRAS_REQUEST_FAILED',
      { cause: error },
    )
  }

  async #connect(signal) {
    if (this.disposed) throw new McpExtrasError(`MCP server "${this.name}" connection is disposed`, 'MCP_EXTRAS_CLOSED')
    this.state = 'connecting'
    this.lastError = undefined
    this.suppressClose = false
    const client = new Client(CLIENT_INFO, {
      capabilities: {},
      // The default is legacy; set it explicitly so the supported protocol
      // surface (2025-era initialize + resources/subscribe) is documented in code.
      versionNegotiation: { mode: 'legacy' },
      listMaxPages: this.config.maxListPages,
      defaultCacheTtlMs: 0,
    })
    client.setNotificationHandler('notifications/resources/updated', (notification) => {
      try {
        const uri = notification?.params?.uri
        if (typeof uri === 'string' && uri !== '') this.callbacks.onResourceUpdated(uri)
      } catch (error) {
        this.logger?.warn?.(`mcp-extras server "${this.name}": notification handler failed: ${describeError(error, this.redact)}`)
      }
    })
    client.onclose = () => this.#handleClosed()
    client.onerror = (error) => {
      try {
        this.logger?.debug?.(`mcp-extras server "${this.name}" client error: ${describeError(error, this.redact)}`)
      } catch {
        // logging must not break the protocol
      }
    }

    let transport
    try {
      transport = createTransport(this.server, this.config)
    } catch (error) {
      this.state = 'failed'
      this.lastError = describeError(error, this.redact)
      throw new McpExtrasError(`MCP server "${this.name}" connection failed: ${this.lastError}`, 'MCP_EXTRAS_CONNECT_FAILED', { cause: error })
    }
    if (transport.stderr !== undefined && transport.stderr !== null) {
      drainStderr(transport.stderr, this.logger, this.name)
    }
    this.client = client
    this.transport = transport

    try {
      await this.#withCombinedSignal(signal, (combined) => client.connect(transport, { timeout: this.config.connectTimeoutMs, signal: combined }))
      if (this.disposed) throw new Error('plugin disposed while connecting')
      this.capabilities = client.getServerCapabilities() ?? {}
      this.serverInfo = client.getServerVersion()
      this.instructions = client.getInstructions()
      this.negotiatedProtocolVersion = client.getNegotiatedProtocolVersion()
      this.connectedAt = Date.now()
      this.state = 'connected'
      this.lastError = undefined
      this.logger?.info?.(
        `mcp-extras: connected to MCP server "${this.name}" over ${this.server.transport}`
        + ` (protocol ${this.negotiatedProtocolVersion ?? 'unknown'})`,
      )
    } catch (error) {
      this.state = 'failed'
      this.lastError = describeError(error, this.redact)
      this.logger?.warn?.(`mcp-extras: connection to MCP server "${this.name}" failed: ${this.lastError}`)
      await this.#closeQuietly()
      throw new McpExtrasError(`MCP server "${this.name}" connection failed: ${this.lastError}`, 'MCP_EXTRAS_CONNECT_FAILED', { cause: error })
    }
  }

  async #closeQuietly() {
    this.suppressClose = true
    const client = this.client
    const transport = this.transport
    this.client = undefined
    this.transport = undefined
    try {
      if (client !== undefined) {
        const outcome = await withTimeout(client.close(), this.config.closeTimeoutMs, 'close')
        if (outcome.timedOut) {
          this.logger?.warn?.(`mcp-extras: closing MCP server "${this.name}" timed out after ${this.config.closeTimeoutMs} ms`)
        }
      } else if (transport !== undefined) {
        await withTimeout(transport.close(), this.config.closeTimeoutMs, 'close')
      }
    } catch (error) {
      this.logger?.debug?.(`mcp-extras: closing MCP server "${this.name}" reported: ${describeError(error, this.redact)}`)
    }
  }

  #handleClosed() {
    if (this.suppressClose || this.disposed) return
    if (this.state !== 'connected') return
    this.state = 'closed'
    this.lastError = 'connection closed unexpectedly'
    this.client = undefined
    this.transport = undefined
    this.logger?.warn?.(`mcp-extras: connection to MCP server "${this.name}" closed; active subscriptions are now stale`)
    try {
      this.callbacks.onClosed()
    } catch (error) {
      this.logger?.warn?.(`mcp-extras server "${this.name}": close callback failed: ${describeError(error, this.redact)}`)
    }
  }

  /**
   * Close the connection and stop all in-flight work.
   * @returns {Promise<void>}
   */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    this.lifetime.abort(new Error('mcp-extras plugin disposed'))
    const previousState = this.state
    this.state = 'closed'
    this.suppressClose = true
    await this.#closeQuietly()
    if (previousState === 'connected') {
      this.logger?.info?.(`mcp-extras: closed MCP server "${this.name}"`)
    }
  }

  async #call(operation, signal, fn) {
    await this.ensureConnected(signal)
    try {
      return await this.#withCombinedSignal(signal, (combined) => fn(this.client, { timeout: this.config.requestTimeoutMs, signal: combined }))
    } catch (error) {
      throw this.#connectError(operation, error)
    }
  }

  async listPrompts(cursor, signal) {
    await this.ensureConnected(signal)
    if (!this.supportsPrompts()) return { supported: false, prompts: [] }
    const params = cursor === undefined ? undefined : { cursor }
    const result = await this.#call('prompts/list', signal, (client, options) => client.listPrompts(params, options))
    return { supported: true, prompts: result.prompts ?? [], ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }) }
  }

  async getPrompt({ name, arguments: promptArguments }, signal) {
    await this.ensureConnected(signal)
    if (!this.supportsPrompts()) {
      throw new McpExtrasError(`MCP server "${this.name}" does not advertise prompts`, 'MCP_EXTRAS_UNSUPPORTED')
    }
    return this.#call('prompts/get', signal, (client, options) => client.getPrompt({
      name,
      ...(promptArguments === undefined ? {} : { arguments: promptArguments }),
    }, options))
  }

  async listResources(kind, cursor, signal) {
    await this.ensureConnected(signal)
    if (!this.supportsResources()) return { supported: false, items: [] }
    const params = cursor === undefined ? undefined : { cursor }
    if (kind === 'templates') {
      const result = await this.#call('resources/templates/list', signal, (client, options) => client.listResourceTemplates(params, options))
      return {
        supported: true,
        items: result.resourceTemplates ?? [],
        ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
      }
    }
    const result = await this.#call('resources/list', signal, (client, options) => client.listResources(params, options))
    return {
      supported: true,
      items: result.resources ?? [],
      ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
    }
  }

  async readResource(uri, signal, cacheMode = 'refresh') {
    await this.ensureConnected(signal)
    if (!this.supportsResources()) {
      throw new McpExtrasError(`MCP server "${this.name}" does not advertise resources`, 'MCP_EXTRAS_UNSUPPORTED')
    }
    return this.#call('resources/read', signal, (client, options) => client.readResource(
      { uri },
      { ...options, cacheMode },
    ))
  }

  async subscribeResource(uri, signal) {
    await this.ensureConnected(signal)
    if (!this.supportsResources()) {
      throw new McpExtrasError(`MCP server "${this.name}" does not advertise resources`, 'MCP_EXTRAS_UNSUPPORTED')
    }
    if (!this.supportsResourceSubscribe()) {
      throw new McpExtrasError(
        `MCP server "${this.name}" does not advertise resource subscriptions (resources.subscribe); `
        + 'mcp_resource_subscribe is unavailable for this server',
        'MCP_EXTRAS_UNSUPPORTED',
      )
    }
    return this.#call('resources/subscribe', signal, (client, options) => client.subscribeResource({ uri }, options))
  }

  async unsubscribeResource(uri, signal) {
    await this.ensureConnected(signal)
    if (!this.supportsResources() || !this.supportsResourceSubscribe()) {
      throw new McpExtrasError(
        `MCP server "${this.name}" does not advertise resource subscriptions (resources.subscribe)`,
        'MCP_EXTRAS_UNSUPPORTED',
      )
    }
    return this.#call('resources/unsubscribe', signal, (client, options) => client.unsubscribeResource({ uri }, options))
  }
}
