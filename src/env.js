/**
 * Environment and secret helpers for dsh-mcp-extras.
 *
 * The ambient stdio environment scrub mirrors DSH's `scrubbedParentEnv()`
 * policy (packages/subprocess/subprocess/src/index.ts):
 *   - names matching /KEY|PASSWORD|SECRET|TOKEN/i are dropped;
 *   - names whose uppercase form starts with `DSH_` are dropped.
 *
 * Explicit `env` entries from plugin configuration are merged after the scrub,
 * so a deliberately forwarded credential is the user's choice.
 */

/** Matches DSH's sensitive ambient environment name filter. */
export const SENSITIVE_ENV_PATTERN = /KEY|PASSWORD|SECRET|TOKEN/i

/** DSH's environment variable prefix. */
export const DSH_ENV_PREFIX = 'DSH_'

/**
 * Copy the parent environment minus credential-shaped and DSH-owned names.
 * Mirrors DSH's scrubbedParentEnv() shape (the plugin does not reproduce DSH's
 * proxy-normalization overlay, which is owned by the harness subprocess seam).
 * @param {NodeJS.ProcessEnv} [env] environment to scrub; defaults to process.env
 * @returns {Record<string, string>} fresh environment object
 */
export function scrubParentEnv(env = process.env) {
  const clean = {}
  for (const [key, value] of Object.entries(env)) {
    if (typeof value !== 'string') continue
    if (SENSITIVE_ENV_PATTERN.test(key)) continue
    if (key.toUpperCase().startsWith(DSH_ENV_PREFIX)) continue
    clean[key] = value
  }
  return clean
}

/**
 * Child environment for a stdio MCP server: scrubbed parent env plus explicit
 * configured overrides.
 * @param {Record<string, string>} explicit explicit env from server config
 * @param {NodeJS.ProcessEnv} [parentEnv] parent environment, usually process.env
 * @returns {Record<string, string>}
 */
export function buildChildEnv(explicit, parentEnv = process.env) {
  return { ...scrubParentEnv(parentEnv), ...explicit }
}

/**
 * Build a redactor that replaces configured secret-ish values (env values and
 * HTTP header values) in diagnostic text. Values shorter than 4 characters
 * are ignored so ordinary words are not mangled.
 * @param {Iterable<string>} secrets candidate secret values
 * @returns {(text: string) => string}
 */
export function createRedactor(secrets) {
  const values = [...new Set(
    [...secrets]
      .filter(value => typeof value === 'string' && value.length >= 4)
      .sort((a, b) => b.length - a.length),
  )]
  return (text) => {
    let output = String(text ?? '')
    for (const value of values) {
      if (output.includes(value)) output = output.split(value).join('[redacted]')
    }
    return output
  }
}

/**
 * Collect candidate secret values from resolved server configurations.
 * @param {Iterable<object>} servers resolved server configurations
 * @returns {string[]}
 */
export function collectSecrets(servers) {
  const values = []
  for (const server of servers) {
    if (server.transport === 'stdio') {
      for (const value of Object.values(server.env ?? {})) values.push(value)
    } else {
      for (const value of Object.values(server.headers ?? {})) values.push(value)
    }
  }
  return values
}
