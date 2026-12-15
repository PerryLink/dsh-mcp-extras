/** Error types and bounded diagnostics for dsh-mcp-extras. */

/** Maximum characters kept from an upstream error message. */
export const MAX_ERROR_CHARS = 2000

/** Invalid plugin configuration; thrown while the plugin activates. */
export class McpExtrasConfigError extends Error {
  /**
   * @param {string} message
   */
  constructor(message) {
    super(message)
    this.name = 'McpExtrasConfigError'
    this.code = 'MCP_EXTRAS_CONFIG_INVALID'
  }
}

/** A tool-level failure with a stable code for diagnostics. */
export class McpExtrasError extends Error {
  /**
   * @param {string} message
   * @param {string} [code]
   * @param {{ cause?: unknown }} [options]
   */
  constructor(message, code = 'MCP_EXTRAS_ERROR', options = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause })
    this.name = 'McpExtrasError'
    this.code = code
  }
}

/**
 * Turn an unknown thrown value into a bounded, secret-redacted message.
 * @param {unknown} error
 * @param {(text: string) => string} [redact]
 * @param {number} [maxChars]
 * @returns {string}
 */
export function describeError(error, redact = text => text, maxChars = MAX_ERROR_CHARS) {
  let raw
  if (error instanceof Error) {
    raw = error.message
  } else if (typeof error === 'string') {
    raw = error
  } else {
    try {
      raw = JSON.stringify(error)
    } catch {
      raw = String(error)
    }
  }
  let text = redact(String(raw ?? 'unknown error')).replace(/\s+/g, ' ').trim()
  if (text === '') text = 'unknown error'
  if (text.length > maxChars) text = `${text.slice(0, maxChars)}… [error truncated]`
  return text
}
