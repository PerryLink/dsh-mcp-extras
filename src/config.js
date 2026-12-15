/**
 * Configuration validation for dsh-mcp-extras.
 *
 * The plugin config schema is intentionally small and validated by hand so the
 * package has no dependency on DSH's Schemastery schema library. Invalid
 * configuration throws {@link McpExtrasConfigError} during plugin activation,
 * which DSH reports as a failed plugin row instead of a silently idle plugin.
 */

import { McpExtrasConfigError } from './errors.js'
import { validateHttpUrl } from './http.js'

/** Defaults for top-level plugin options. */
export const CONFIG_DEFAULTS = Object.freeze({
  connectTimeoutMs: 15_000,
  requestTimeoutMs: 30_000,
  closeTimeoutMs: 5_000,
  maxResultChars: 30_000,
  maxSubscriptions: 16,
  maxListPages: 16,
  maxResponseBytes: 8 * 1024 * 1024,
  allowInsecureHttp: false,
  promptSection: true,
})

/** DSH mcp-client server naming pattern, reused here for operator familiarity. */
export const SERVER_NAME_PATTERN = /^[A-Za-z0-9_-]{1,32}$/

const TOP_LEVEL_KEYS = new Set(['servers', ...Object.keys(CONFIG_DEFAULTS)])
const HEADER_NAME_PATTERN = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/
const ENV_NAME_PATTERN = /^[^=\0]+$/

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function fail(message) {
  throw new McpExtrasConfigError(`mcp-extras config: ${message}`)
}

function positiveNumber(value, field, { integer = false, max = 600_000 } = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0 || value > max) {
    fail(`${field} must be a positive finite number no greater than ${max}${integer ? ' (integer)' : ''}`)
  }
  if (integer && !Number.isInteger(value)) fail(`${field} must be an integer`)
  return value
}

function boolean(value, field) {
  if (typeof value !== 'boolean') fail(`${field} must be true or false`)
  return value
}

function resolveTopLevel(raw) {
  if (raw === undefined || raw === null) raw = {}
  if (!isPlainObject(raw)) fail('plugin config must be an object')
  for (const key of Object.keys(raw)) {
    if (!TOP_LEVEL_KEYS.has(key)) {
      fail(`unknown option "${key}" (supported: ${[...TOP_LEVEL_KEYS].sort().join(', ')})`)
    }
  }
  const config = {
    servers: new Map(),
    connectTimeoutMs: positiveNumber(raw.connectTimeoutMs ?? CONFIG_DEFAULTS.connectTimeoutMs, 'connectTimeoutMs'),
    requestTimeoutMs: positiveNumber(raw.requestTimeoutMs ?? CONFIG_DEFAULTS.requestTimeoutMs, 'requestTimeoutMs'),
    closeTimeoutMs: positiveNumber(raw.closeTimeoutMs ?? CONFIG_DEFAULTS.closeTimeoutMs, 'closeTimeoutMs'),
    maxResultChars: positiveNumber(raw.maxResultChars ?? CONFIG_DEFAULTS.maxResultChars, 'maxResultChars', {
      integer: true,
      max: 1_000_000,
    }),
    maxSubscriptions: positiveNumber(raw.maxSubscriptions ?? CONFIG_DEFAULTS.maxSubscriptions, 'maxSubscriptions', {
      integer: true,
      max: 256,
    }),
    maxListPages: positiveNumber(raw.maxListPages ?? CONFIG_DEFAULTS.maxListPages, 'maxListPages', {
      integer: true,
      max: 64,
    }),
    maxResponseBytes: positiveNumber(raw.maxResponseBytes ?? CONFIG_DEFAULTS.maxResponseBytes, 'maxResponseBytes', {
      integer: true,
      max: 64 * 1024 * 1024,
    }),
    allowInsecureHttp: boolean(raw.allowInsecureHttp ?? CONFIG_DEFAULTS.allowInsecureHttp, 'allowInsecureHttp'),
    promptSection: boolean(raw.promptSection ?? CONFIG_DEFAULTS.promptSection, 'promptSection'),
  }
  return config
}

function resolveEnv(raw, path) {
  if (raw === undefined) return {}
  if (!isPlainObject(raw)) fail(`${path} must be an object of string values`)
  const env = {}
  for (const [key, value] of Object.entries(raw)) {
    if (typeof key !== 'string' || key === '' || !ENV_NAME_PATTERN.test(key)) {
      fail(`${path} has an invalid environment variable name`)
    }
    if (typeof value !== 'string') fail(`${path}.${key} must be a string`)
    if (value.includes('\0')) fail(`${path}.${key} must not contain NUL bytes`)
    env[key] = value
  }
  return env
}

function resolveHeaders(raw, path) {
  if (raw === undefined) return {}
  if (!isPlainObject(raw)) fail(`${path} must be an object of string values`)
  const headers = {}
  for (const [key, value] of Object.entries(raw)) {
    if (!HEADER_NAME_PATTERN.test(key)) fail(`${path} has an invalid HTTP header name`)
    if (typeof value !== 'string') fail(`${path}.${key} must be a string`)
    if (/[\r\n\0]/.test(value)) fail(`${path}.${key} must not contain CR, LF, or NUL characters`)
    headers[key] = value
  }
  return headers
}

function resolveArgs(raw, path) {
  if (raw === undefined) return []
  if (!Array.isArray(raw)) fail(`${path} must be an array of strings`)
  return raw.map((value, index) => {
    if (typeof value !== 'string') fail(`${path}[${index}] must be a string`)
    return value
  })
}

function resolveServer(name, raw, globalConfig) {
  const path = `servers.${name}`
  if (!SERVER_NAME_PATTERN.test(name)) {
    fail(`server name "${name}" must match ${String(SERVER_NAME_PATTERN)}`)
  }
  if (!isPlainObject(raw)) fail(`${path} must be an object`)
  const transport = raw.transport
  if (transport !== 'stdio' && transport !== 'streamable-http') {
    fail(`${path}.transport must be "stdio" or "streamable-http"`)
  }

  if (transport === 'stdio') {
    const allowed = new Set(['transport', 'command', 'args', 'env', 'cwd'])
    for (const key of Object.keys(raw)) {
      if (!allowed.has(key)) fail(`${path}.${key} is not supported for stdio servers`)
    }
    if (typeof raw.command !== 'string' || raw.command.trim() === '') {
      fail(`${path}.command must be a non-empty string`)
    }
    if (raw.cwd !== undefined && (typeof raw.cwd !== 'string' || raw.cwd === '')) {
      fail(`${path}.cwd must be a non-empty string when present`)
    }
    return {
      name,
      transport: 'stdio',
      command: raw.command,
      args: resolveArgs(raw.args, `${path}.args`),
      env: resolveEnv(raw.env, `${path}.env`),
      ...(raw.cwd === undefined ? {} : { cwd: raw.cwd }),
    }
  }

  const allowed = new Set(['transport', 'url', 'headers', 'allowInsecureHttp'])
  for (const key of Object.keys(raw)) {
    if (!allowed.has(key)) fail(`${path}.${key} is not supported for streamable-http servers`)
  }
  const allowInsecure = raw.allowInsecureHttp === undefined
    ? globalConfig.allowInsecureHttp
    : boolean(raw.allowInsecureHttp, `${path}.allowInsecureHttp`)
  const { url, allowInsecure: resolvedAllowInsecure } = validateHttpUrl(raw.url, {
    allowInsecureHttp: allowInsecure,
    path: `${path}.url`,
  })
  return {
    name,
    transport: 'streamable-http',
    url,
    headers: resolveHeaders(raw.headers, `${path}.headers`),
    allowInsecure: resolvedAllowInsecure,
  }
}

/**
 * Resolve and validate raw plugin config.
 * @param {unknown} raw raw config passed by DSH Loader (may be undefined)
 * @returns {{
 *   servers: Map<string, object>,
 *   connectTimeoutMs: number,
 *   requestTimeoutMs: number,
 *   closeTimeoutMs: number,
 *   maxResultChars: number,
 *   maxSubscriptions: number,
 *   maxListPages: number,
 *   maxResponseBytes: number,
 *   allowInsecureHttp: boolean,
 *   promptSection: boolean,
 * }}
 */
export function resolveConfig(raw) {
  const config = resolveTopLevel(raw)
  const rawServers = isPlainObject(raw) ? raw.servers : undefined
  if (rawServers !== undefined && !isPlainObject(rawServers)) {
    fail('servers must be an object keyed by server name')
  }
  for (const [name, serverRaw] of Object.entries(rawServers ?? {})) {
    config.servers.set(name, resolveServer(name, serverRaw, config))
  }
  return config
}

/**
 * Human-readable server names for a config; sorted for stable prompt text.
 * @param {ReturnType<typeof resolveConfig>} config
 * @returns {string[]}
 */
export function serverNames(config) {
  return [...config.servers.keys()].sort()
}
