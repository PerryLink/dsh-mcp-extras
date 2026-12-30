/**
 * Shared OAuth / Bearer credential and server-discovery bridge between `dsh-mcp-extras`
 * and DSH's official `ctx.mcpManager` / `ctx.credentials` services.
 *
 * Never logs or returns raw secret values inside diagnostic summaries.
 */

function resolveService(ctx, key) {
  if (!ctx) return undefined
  if (typeof ctx.get === 'function') {
    const svc = ctx.get(key)
    if (svc !== undefined) return svc
  }
  return ctx[key]
}

/**
 * Discovers MCP server definitions managed by DSH's official `ctx.mcpManager`,
 * allowing `dsh-mcp-extras` to piggyback on official server config without duplication.
 * @param {any} ctx
 * @returns {Array<{ name: string, transport: string, url?: string, hasOAuth: boolean }>}
 */
export function discoverSharedManagerServers(ctx) {
  const manager = resolveService(ctx, 'mcpManager')
  if (!manager) return []

  let rawList = []
  if (typeof manager.listServers === 'function') {
    rawList = manager.listServers() || []
  } else if (typeof manager.getServers === 'function') {
    rawList = manager.getServers() || []
  } else if (manager.servers && typeof manager.servers === 'object') {
    rawList = Object.entries(manager.servers).map(([name, cfg]) => ({ name, ...(cfg || {}) }))
  }

  return (Array.isArray(rawList) ? rawList : [])
    .filter((item) => item && typeof item.name === 'string')
    .map((item) => ({
      name: item.name,
      transport: item.transport || (item.url ? 'streamable-http' : 'stdio'),
      ...(item.url ? { url: String(item.url) } : {}),
      hasOAuth: Boolean(item.oauth || item.auth?.type === 'oauth' || item.authorizationState === 'authorized'),
    }))
}

/**
 * Resolves shared Authorization headers for a named MCP server by querying DSH's official
 * `ctx.mcpManager` (OAuth access token) or `ctx.credentials` (`${credential:REF}`) first,
 * falling back cleanly to standalone `fallbackHeaders` when absent.
 *
 * @param {any} ctx
 * @param {string} serverName
 * @param {Record<string, string>} [fallbackHeaders]
 * @returns {Promise<{
 *   headers: Record<string, string>,
 *   source: 'mcpManager-oauth' | 'credentials-ref' | 'standalone-headers' | 'none',
 *   redactedSummary: string,
 * }>}
 */
export async function resolveSharedManagerAuth(ctx, serverName, fallbackHeaders = {}) {
  const baseHeaders = { ...(fallbackHeaders || {}) }
  const manager = resolveService(ctx, 'mcpManager')

  if (manager) {
    let token = null
    if (typeof manager.getAccessToken === 'function') {
      token = await manager.getAccessToken(serverName)
    } else if (typeof manager.getAuthHeaders === 'function') {
      const sharedHeaders = await manager.getAuthHeaders(serverName)
      if (sharedHeaders && typeof sharedHeaders === 'object' && Object.keys(sharedHeaders).length > 0) {
        return {
          headers: { ...baseHeaders, ...sharedHeaders },
          source: 'mcpManager-oauth',
          redactedSummary: `shared-oauth(${serverName}:redacted)`,
        }
      }
    }
    if (typeof token === 'string' && token.trim().length > 0) {
      return {
        headers: { ...baseHeaders, Authorization: `Bearer ${token.trim()}` },
        source: 'mcpManager-oauth',
        redactedSummary: `shared-oauth(${serverName}:Bearer [REDACTED])`,
      }
    }
  }

  // Optional `${credential:REF}` hydration via ctx.credentials or ctx.keyseam
  const rawAuth = baseHeaders.Authorization || baseHeaders.authorization || ''
  const refMatch = String(rawAuth).match(/\$\{credential:[A-Za-z0-9._:/-]+\}/)
  if (refMatch) {
    const creds = resolveService(ctx, 'credentials') || resolveService(ctx, 'keyseam')
    let resolvedSecret = null
    if (typeof creds?.resolve === 'function') {
      resolvedSecret = await creds.resolve(refMatch[0])
    } else if (typeof creds?.hydrateRef === 'function') {
      const res = await creds.hydrateRef({ ref: refMatch[0], confirmed: true })
      resolvedSecret = res?.value
    }
    if (typeof resolvedSecret === 'string' && resolvedSecret.length > 0) {
      const replaced = String(rawAuth).replace(refMatch[0], resolvedSecret)
      return {
        headers: { ...baseHeaders, Authorization: replaced },
        source: 'credentials-ref',
        redactedSummary: `credentials-ref(${refMatch[0]}:[REDACTED])`,
      }
    }
  }

  if (Object.keys(baseHeaders).length > 0) {
    return {
      headers: baseHeaders,
      source: 'standalone-headers',
      redactedSummary: `standalone-headers(${Object.keys(baseHeaders).length} header(s))`,
    }
  }

  return {
    headers: {},
    source: 'none',
    redactedSummary: 'no-auth',
  }
}
