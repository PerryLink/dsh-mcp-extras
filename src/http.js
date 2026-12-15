/**
 * HTTP safety helpers for the Streamable HTTP transport.
 *
 * Defaults are deliberately conservative:
 *   - https URLs are allowed; cleartext http is allowed only for loopback
 *     hosts (127.0.0.1, localhost, ::1) unless `allowInsecureHttp` is true;
 *   - credentials embedded in the URL are refused (headers are the only place
 *     configured secrets belong);
 *   - every request uses `redirect: 'manual'` and a 3xx response is refused so
 *     configured headers are never replayed to another origin;
 *   - response bodies larger than `maxResponseBytes` are aborted.
 */

import { McpExtrasConfigError } from './errors.js'

/** Hostnames treated as loopback for cleartext HTTP. */
const LOOPBACK_HOSTNAMES = new Set(['localhost', '127.0.0.1', '[::1]', '::1'])

/**
 * @param {string} hostname URL hostname as returned by WHATWG URL
 * @returns {boolean}
 */
export function isLoopbackHostname(hostname) {
  return LOOPBACK_HOSTNAMES.has(hostname.toLowerCase())
}

/**
 * Validate and normalize an HTTP MCP endpoint URL.
 * @param {string} rawUrl
 * @param {{ allowInsecureHttp?: boolean, path: string }} options
 * @returns {{ url: URL, allowInsecure: boolean }}
 * @throws {McpExtrasConfigError}
 */
export function validateHttpUrl(rawUrl, { allowInsecureHttp = false, path }) {
  if (typeof rawUrl !== 'string' || rawUrl.trim() === '') {
    throw new McpExtrasConfigError(`mcp-extras config: ${path} must be a non-empty URL string`)
  }
  let url
  try {
    url = new URL(rawUrl)
  } catch {
    throw new McpExtrasConfigError(`mcp-extras config: ${path} is not a valid URL`)
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new McpExtrasConfigError(`mcp-extras config: ${path} must use https:// or http:// (got ${url.protocol})`)
  }
  if (url.username !== '' || url.password !== '') {
    throw new McpExtrasConfigError(`mcp-extras config: ${path} must not contain embedded credentials; use headers instead`)
  }
  const loopback = isLoopbackHostname(url.hostname)
  if (url.protocol === 'http:' && !loopback && allowInsecureHttp !== true) {
    throw new McpExtrasConfigError(
      `mcp-extras config: ${path} uses cleartext http for non-loopback host "${url.hostname}"; `
      + 'use https:// or explicitly set allowInsecureHttp: true',
    )
  }
  return { url, allowInsecure: allowInsecureHttp === true }
}

/**
 * Re-check a request URL against the server's transport policy.
 * @param {URL} url
 * @param {{ serverName: string, allowInsecure: boolean }} policy
 */
export function assertRequestUrlAllowed(url, policy) {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new Error(`MCP server "${policy.serverName}": refused non-HTTP URL scheme ${url.protocol}`)
  }
  if (url.username !== '' || url.password !== '') {
    throw new Error(`MCP server "${policy.serverName}": refused URL with embedded credentials`)
  }
  if (url.protocol === 'http:' && !isLoopbackHostname(url.hostname) && !policy.allowInsecure) {
    throw new Error(
      `MCP server "${policy.serverName}": refused cleartext http request to non-loopback host "${url.hostname}"`,
    )
  }
}

/**
 * Create a guarded fetch for one HTTP MCP server.
 * @param {{
 *   serverName: string,
 *   allowInsecure: boolean,
 *   maxResponseBytes: number,
 *   fetchImpl?: typeof fetch,
 * }} options
 * @returns {typeof fetch}
 */
export function createGuardedFetch({ serverName, allowInsecure, maxResponseBytes, fetchImpl = globalThis.fetch }) {
  if (typeof fetchImpl !== 'function') {
    throw new McpExtrasConfigError('mcp-extras config: this runtime does not provide fetch(); Streamable HTTP cannot be used')
  }
  return async function guardedFetch(input, init) {
    const requestUrl = input instanceof URL
      ? new URL(input.href)
      : new URL(typeof input === 'string' ? input : input.url)
    assertRequestUrlAllowed(requestUrl, { serverName, allowInsecure })

    const response = await fetchImpl(input, { ...init, redirect: 'manual' })
    if (response.status >= 300 && response.status < 400) {
      try {
        await response.body?.cancel()
      } catch {
        // cancellation is best effort
      }
      throw new Error(
        `MCP server "${serverName}" responded with HTTP ${response.status} redirect; redirects are refused to protect configured headers`,
      )
    }

    const declaredLength = Number(response.headers.get('content-length'))
    if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
      try {
        await response.body?.cancel()
      } catch {
        // cancellation is best effort
      }
      throw new Error(
        `MCP server "${serverName}" response declares ${declaredLength} bytes, above maxResponseBytes (${maxResponseBytes})`,
      )
    }

    if (response.body === null || response.status === 204 || response.status === 205 || response.status === 304) {
      return response
    }

    let seen = 0
    const counter = new TransformStream({
      transform(chunk, controller) {
        seen += chunk?.byteLength ?? 0
        if (seen > maxResponseBytes) {
          controller.error(new Error(
            `MCP server "${serverName}" response body exceeded maxResponseBytes (${maxResponseBytes})`,
          ))
          return
        }
        controller.enqueue(chunk)
      },
    })
    const body = response.body.pipeThrough(counter)
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    })
  }
}
