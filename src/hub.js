/**
 * Runtime hub: owns independent MCP connections, prompt/resource operations,
 * resource subscriptions, the notification-driven subscription cache, and the
 * plugin lifetime.
 *
 * Key semantics:
 *   - Connections are lazy and survive across tool calls so subscriptions can
 *     receive `notifications/resources/updated`.
 *   - Subscribing seeds a cache with one initial read. Each matching update
 *     notification triggers a fresh `resources/read` (cacheMode: 'refresh');
 *     overlapping notifications coalesce into at most one follow-up read.
 *   - Unsubscribing acknowledges with the server, freezes the last snapshot as
 *     a retired record, and stops cache updates. `mcp_resource_read` with
 *     source "cache" can inspect retired snapshots.
 *   - An unexpected connection close retires that server's active
 *     subscriptions as stale. This MVP does not reconnect automatically.
 */

import { ServerConnection } from './connection.js'
import { collectSecrets, createRedactor } from './env.js'
import { McpExtrasError, describeError } from './errors.js'
import {
  projectPrompt,
  projectPromptResult,
  projectResource,
  projectResourceContents,
  projectResourceTemplate,
} from './render.js'

function iso(ms) {
  return new Date(ms).toISOString()
}

function subscriptionKey(serverName, uri) {
  return `${serverName}\u0000${uri}`
}

export class McpExtrasHub {
  /**
   * @param {object} _ctx Cordis context (kept for logger/diagnostics ownership)
   * @param {ReturnType<import('./config.js').resolveConfig>} config
   * @param {{ logger?: object }} [options]
   */
  constructor(_ctx, config, options = {}) {
    this.ctx = _ctx
    this.config = config
    this.logger = options.logger ?? {}
    this.redact = createRedactor(collectSecrets(config.servers.values()))
    /** @type {Map<string, ServerConnection>} */
    this.connections = new Map()
    /** @type {Map<string, object>} active subscriptions keyed by (server, uri) */
    this.activeSubscriptions = new Map()
    /** @type {Map<string, object>} unsubscribed or stale snapshots keyed by (server, uri) */
    this.retiredSubscriptions = new Map()
    this.subscriptionSequence = 0
    this.disposed = false
    this.lifetime = new AbortController()
    const fiberSignal = _ctx?.fiber?.signal
    if (fiberSignal) {
      if (fiberSignal.aborted) {
        this.lifetime.abort(fiberSignal.reason)
      } else {
        fiberSignal.addEventListener('abort', () => this.lifetime.abort(fiberSignal.reason), { once: true })
      }
    }
  }

  #assertLive() {
    if (this.disposed || this.ctx?.fiber?.signal?.aborted) throw new McpExtrasError('mcp-extras plugin is disposed', 'MCP_EXTRAS_CLOSED')
  }

  /**
   * Resolve the `server` tool argument: an explicit configured name, or the
   * only configured server when the argument is omitted.
   * @param {unknown} serverArg
   */
  resolveServer(serverArg) {
    const names = [...this.config.servers.keys()].sort()
    if (serverArg !== undefined && serverArg !== null && typeof serverArg !== 'string') {
      throw new McpExtrasError('The "server" argument must be a string when present.', 'MCP_EXTRAS_INVALID_ARGS')
    }
    if (typeof serverArg === 'string' && serverArg !== '') {
      const server = this.config.servers.get(serverArg)
      if (server === undefined) {
        throw new McpExtrasError(
          `Unknown MCP server "${serverArg}". Configured servers: ${names.length === 0 ? '(none)' : names.join(', ')}.`,
          'MCP_EXTRAS_INVALID_ARGS',
        )
      }
      return server
    }
    if (names.length === 0) {
      throw new McpExtrasError('No MCP servers are configured for mcp-extras.', 'MCP_EXTRAS_INVALID_ARGS')
    }
    if (names.length === 1) return this.config.servers.get(names[0])
    throw new McpExtrasError(
      `The "server" argument is required when multiple MCP servers are configured. Choose one of: ${names.join(', ')}.`,
      'MCP_EXTRAS_INVALID_ARGS',
    )
  }

  #connectionFor(server) {
    let connection = this.connections.get(server.name)
    if (connection === undefined) {
      connection = new ServerConnection(server, this.config, {
        logger: this.logger,
        redact: this.redact,
        onResourceUpdated: (uri) => this.#handleResourceUpdated(server.name, uri),
        onClosed: () => this.#handleConnectionClosed(server.name),
      })
      this.connections.set(server.name, connection)
    }
    return connection
  }

  /**
   * Summary of configured servers for `mcp_extras_servers`; read-only, never connects.
   */
  serverViews() {
    return [...this.config.servers.keys()].map((name) => {
      const server = this.config.servers.get(name)
      const connection = this.connections.get(name)
      let active = 0
      let retired = 0
      for (const sub of this.activeSubscriptions.values()) if (sub.server === name) active += 1
      for (const sub of this.retiredSubscriptions.values()) if (sub.server === name) retired += 1
      return {
        name,
        transport: server.transport,
        state: connection?.state ?? 'idle',
        capabilities: connection?.capabilitySummary() ?? { prompts: null, resources: null, subscribe: null },
        subscriptions: { active, retired },
        ...(connection?.lastError === undefined ? {} : { lastError: connection.lastError }),
      }
    })
  }

  async listPrompts(serverArg, { cursor, signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const result = await this.#connectionFor(server).listPrompts(cursor, signal)
    return {
      server: server.name,
      supported: result.supported,
      prompts: result.prompts.map(projectPrompt),
      ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
    }
  }

  async getPrompt(serverArg, { name, arguments: promptArguments, signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const result = await this.#connectionFor(server).getPrompt({ name, arguments: promptArguments }, signal)
    const projected = projectPromptResult(result, this.config.maxResultChars)
    return {
      server: server.name,
      name,
      ...projected,
    }
  }

  async listResources(serverArg, { kind = 'resources', cursor, signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const result = await this.#connectionFor(server).listResources(kind, cursor, signal)
    const projector = kind === 'templates' ? projectResourceTemplate : projectResource
    return {
      server: server.name,
      kind,
      supported: result.supported,
      items: result.items.map(projector),
      ...(result.nextCursor === undefined ? {} : { nextCursor: result.nextCursor }),
    }
  }

  #subscriptionSummary(sub) {
    return {
      subscriptionId: sub.id,
      subscribed: sub.state === 'subscribed',
      updateCount: sub.updateCount,
      subscribedAt: iso(sub.subscribedAt),
      ...(sub.lastNotificationAt === undefined ? {} : { lastNotificationAt: iso(sub.lastNotificationAt) }),
      ...(sub.lastUpdatedAt === undefined ? {} : { lastUpdatedAt: iso(sub.lastUpdatedAt) }),
      ...(sub.lastReadAt === undefined ? {} : { lastReadAt: iso(sub.lastReadAt) }),
      ...(sub.stale === true ? { stale: true, staleReason: sub.staleReason } : {}),
      ...(sub.lastRefreshError === undefined ? {} : { lastRefreshError: sub.lastRefreshError }),
    }
  }

  #snapshotFields(sub) {
    return {
      updateCount: sub.updateCount,
      ...(sub.lastNotificationAt === undefined ? {} : { lastNotificationAt: iso(sub.lastNotificationAt) }),
      ...(sub.lastUpdatedAt === undefined ? {} : { lastUpdatedAt: iso(sub.lastUpdatedAt) }),
      ...(sub.lastReadAt === undefined ? {} : { lastReadAt: iso(sub.lastReadAt) }),
      subscription: this.#subscriptionSummary(sub),
      contents: sub.snapshot?.contents ?? [],
      truncated: sub.snapshot?.truncated ?? false,
    }
  }

  async readResource(serverArg, { uri, source = 'live', signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const key = subscriptionKey(server.name, uri)
    const active = this.activeSubscriptions.get(key)
    const retired = this.retiredSubscriptions.get(key)
    const known = active ?? retired

    if (source === 'cache') {
      if (known === undefined) {
        throw new McpExtrasError(
          `No cached content for MCP resource "${uri}" on server "${server.name}". `
          + 'Subscribe with mcp_resource_subscribe first, or read with source "live".',
          'MCP_EXTRAS_NOT_SUBSCRIBED',
        )
      }
      if (known.snapshot === undefined) {
        throw new McpExtrasError(
          `The subscription for MCP resource "${uri}" on server "${server.name}" has not finished its initial read yet; retry shortly or use source "live".`,
          'MCP_EXTRAS_CACHE_UNAVAILABLE',
        )
      }
      return {
        server: server.name,
        uri,
        source: 'cache',
        ...this.#snapshotFields(known),
      }
    }

    const connection = this.#connectionFor(server)
    const result = await connection.readResource(uri, signal, 'refresh')
    const projected = projectResourceContents(result.contents, this.config.maxResultChars)
    return {
      server: server.name,
      uri,
      source: 'live',
      ...projected,
      ...(known === undefined ? {} : { subscription: this.#subscriptionSummary(known) }),
    }
  }

  async subscribe(serverArg, { uri, signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const key = subscriptionKey(server.name, uri)
    const existing = this.activeSubscriptions.get(key)
    if (existing !== undefined) {
      return {
        server: server.name,
        uri,
        subscribed: true,
        alreadySubscribed: true,
        subscriptionId: existing.id,
        subscribedAt: iso(existing.subscribedAt),
        ...this.#snapshotFields(existing),
      }
    }
    if (this.activeSubscriptions.size >= this.config.maxSubscriptions) {
      throw new McpExtrasError(
        `Active MCP resource subscriptions reached maxSubscriptions (${this.config.maxSubscriptions}); `
        + 'call mcp_resource_unsubscribe on an unused resource first.',
        'MCP_EXTRAS_SUBSCRIPTION_LIMIT',
      )
    }

    const connection = this.#connectionFor(server)
    await connection.subscribeResource(uri, signal)
    const previousRetired = this.retiredSubscriptions.get(key)

    const now = Date.now()
    const sub = {
      id: `sub-${++this.subscriptionSequence}`,
      server: server.name,
      uri,
      state: 'subscribed',
      initializing: true,
      pendingNotification: false,
      pendingRefresh: false,
      refreshing: false,
      cancelRequested: false,
      updateCount: 0,
      notificationCount: 0,
      failedRefreshes: 0,
      subscribedAt: now,
      lastNotificationAt: undefined,
      lastUpdatedAt: undefined,
      lastReadAt: undefined,
      lastRefreshError: undefined,
      snapshot: undefined,
      refreshPromise: undefined,
    }
    this.activeSubscriptions.set(key, sub)

    try {
      const result = await connection.readResource(uri, signal, 'refresh')
      sub.snapshot = projectResourceContents(result.contents, this.config.maxResultChars)
      sub.lastReadAt = Date.now()
      sub.lastUpdatedAt = sub.lastReadAt
      sub.initializing = false
      if (sub.pendingNotification) {
        sub.pendingNotification = false
        this.#scheduleRefresh(sub)
      }
      // A fresh active subscription supersedes any older retired snapshot for
      // the same (server, uri); its cache and counters start from zero.
      if (this.retiredSubscriptions.get(key) === previousRetired) this.retiredSubscriptions.delete(key)
      return {
        server: server.name,
        uri,
        subscribed: true,
        alreadySubscribed: false,
        subscriptionId: sub.id,
        subscribedAt: iso(sub.subscribedAt),
        ...this.#snapshotFields(sub),
      }
    } catch (error) {
      sub.cancelRequested = true
      sub.initializing = false
      const wasRetired = this.retiredSubscriptions.get(key) === sub
      if (wasRetired) this.retiredSubscriptions.delete(key)
      this.activeSubscriptions.delete(key)
      if (previousRetired !== undefined) this.retiredSubscriptions.set(key, previousRetired)
      if (!wasRetired) {
        try {
          await connection.unsubscribeResource(uri, undefined)
        } catch (rollbackError) {
          this.logger?.warn?.(
            `mcp-extras server "${server.name}": rollback unsubscribe for "${uri}" failed: ${describeError(rollbackError, this.redact)}`,
          )
        }
      }
      throw new McpExtrasError(
        `MCP server "${server.name}" accepted the subscription for resource "${uri}" but the initial read failed: ${describeError(error, this.redact)}`,
        'MCP_EXTRAS_SUBSCRIBE_FAILED',
        { cause: error },
      )
    }
  }

  async unsubscribe(serverArg, { uri, signal } = {}) {
    this.#assertLive()
    const server = this.resolveServer(serverArg)
    const key = subscriptionKey(server.name, uri)
    const active = this.activeSubscriptions.get(key)
    if (active === undefined) {
      const retired = this.retiredSubscriptions.get(key)
      return {
        server: server.name,
        uri,
        subscribed: false,
        alreadyUnsubscribed: true,
        updateCount: retired?.updateCount ?? 0,
        ...(retired === undefined ? {} : { subscription: this.#subscriptionSummary(retired) }),
      }
    }

    active.cancelRequested = true
    const connection = this.#connectionFor(server)
    try {
      await connection.unsubscribeResource(uri, signal)
    } catch (error) {
      if (this.activeSubscriptions.get(key) === active) active.cancelRequested = false
      throw error
    }

    this.activeSubscriptions.delete(key)
    active.state = 'unsubscribed'
    active.cancelRequested = true
    active.retiredAt = Date.now()
    this.retiredSubscriptions.set(key, active)
    return {
      server: server.name,
      uri,
      subscribed: false,
      alreadyUnsubscribed: false,
      subscriptionId: active.id,
      updateCount: active.updateCount,
      subscribedAt: iso(active.subscribedAt),
      ...(active.lastNotificationAt === undefined ? {} : { lastNotificationAt: iso(active.lastNotificationAt) }),
      ...(active.lastUpdatedAt === undefined ? {} : { lastUpdatedAt: iso(active.lastUpdatedAt) }),
      subscription: this.#subscriptionSummary(active),
    }
  }

  #handleResourceUpdated(serverName, uri) {
    const key = subscriptionKey(serverName, uri)
    const sub = this.activeSubscriptions.get(key)
    if (sub === undefined || this.disposed) return
    sub.lastNotificationAt = Date.now()
    sub.notificationCount += 1
    if (sub.cancelRequested) return
    if (sub.initializing) {
      sub.pendingNotification = true
      return
    }
    this.#scheduleRefresh(sub)
  }

  #scheduleRefresh(sub) {
    if (sub.cancelRequested || this.disposed) return
    sub.pendingRefresh = true
    if (sub.refreshing) return
    sub.refreshing = true
    const key = subscriptionKey(sub.server, sub.uri)
    const work = (async () => {
      while (!this.disposed && !sub.cancelRequested && sub.pendingRefresh && this.activeSubscriptions.get(key) === sub) {
        sub.pendingRefresh = false
        try {
          const connection = this.connections.get(sub.server)
          if (connection === undefined) break
          const result = await connection.readResource(sub.uri, undefined, 'refresh')
          if (sub.cancelRequested || this.disposed || this.activeSubscriptions.get(key) !== sub) break
          sub.snapshot = projectResourceContents(result.contents, this.config.maxResultChars)
          sub.updateCount += 1
          sub.lastUpdatedAt = Date.now()
          sub.lastReadAt = sub.lastUpdatedAt
          sub.lastRefreshError = undefined
        } catch (error) {
          if (sub.cancelRequested || this.disposed) break
          sub.failedRefreshes += 1
          sub.lastRefreshError = describeError(error, this.redact)
          this.logger?.warn?.(
            `mcp-extras server "${sub.server}": notification-driven refresh of "${sub.uri}" failed: ${sub.lastRefreshError}`,
          )
        }
      }
    })().finally(() => {
      sub.refreshing = false
      sub.refreshPromise = undefined
    })
    sub.refreshPromise = work
  }

  #handleConnectionClosed(serverName) {
    for (const [key, sub] of [...this.activeSubscriptions.entries()]) {
      if (sub.server !== serverName) continue
      this.activeSubscriptions.delete(key)
      sub.state = 'stale'
      sub.stale = true
      sub.staleReason = 'connection closed'
      sub.cancelRequested = true
      sub.initializing = false
      sub.retiredAt = Date.now()
      this.retiredSubscriptions.set(key, sub)
    }
  }

  /**
   * Close all connections and wait for owned async work. Active subscriptions
   * end with the connections; no further refresh is attempted.
   */
  async dispose() {
    if (this.disposed) return
    this.disposed = true
    this.lifetime.abort(new Error('mcp-extras plugin disposed'))
    const refreshes = []
    for (const sub of [...this.activeSubscriptions.values(), ...this.retiredSubscriptions.values()]) {
      sub.cancelRequested = true
      if (sub.refreshPromise !== undefined) refreshes.push(sub.refreshPromise)
    }
    const connections = [...this.connections.values()]
    await Promise.allSettled([...connections.map(connection => connection.dispose()), ...refreshes])
    this.activeSubscriptions.clear()
    this.retiredSubscriptions.clear()
  }
}
