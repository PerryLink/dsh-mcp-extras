/**
 * Load the installed DSH 0.3.0-rc.3/rc.4 tool runtime from a read-only source
 * checkout and mount dsh-mcp-extras as a real Cordis plugin.
 *
 * Nothing is written into the checkout: the runtime modules are imported by
 * absolute path from `DSH_CHECKOUT` (default /home/yy/deepseek-harness).
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

import { DSH_CHECKOUT, PACKAGE_ROOT, registerCleanup } from './common.mjs'

function checkoutFile(...parts) {
  return join(DSH_CHECKOUT, ...parts)
}

/** Whether the checkout has the built runtime libraries this test needs. */
export function dshRuntimeAvailable() {
  return existsSync(checkoutFile('vendor', 'cordis', 'lib', 'index.js'))
    && existsSync(checkoutFile('packages', 'core', 'tools', 'lib', 'index.js'))
    && existsSync(checkoutFile('packages', 'core', 'system-prompt', 'lib', 'index.js'))
    && existsSync(checkoutFile('packages', 'core', 'tool-registry-native', 'lib', 'index.js'))
}

/** Version of the DSH checkout used for the integration test. */
export function dshCheckoutVersion() {
  try {
    return JSON.parse(readFileSync(checkoutFile('package.json'), 'utf8')).version
  } catch {
    return 'unknown'
  }
}

async function importFile(relativeParts) {
  return import(pathToFileURL(checkoutFile(...relativeParts)).href)
}

/**
 * Mount the real DSH tool runtime and dsh-mcp-extras; callers own fixture
 * cleanup and must call `dispose()` or rely on `t.after`.
 * @param {import('node:test').TestContext} t
 * @param {unknown} config plugin config
 */
export async function mountDshRuntime(t, config) {
  const [{ Context }, { default: PersistedSessionDataService }, { default: SessionProjectionRegistry },
    { default: SystemPrompt }, { default: ToolRuntime }, NativeToolRegistry] = await Promise.all([
    importFile(['vendor', 'cordis', 'lib', 'index.js']),
    importFile(['packages', 'session', 'session-data-persisted', 'lib', 'index.js']),
    importFile(['packages', 'session', 'session-projection', 'lib', 'index.js']),
    importFile(['packages', 'core', 'system-prompt', 'lib', 'index.js']),
    importFile(['packages', 'core', 'tools', 'lib', 'index.js']),
    importFile(['packages', 'core', 'tool-registry-native', 'lib', 'index.js']),
  ])
  const plugin = await import(pathToFileURL(join(PACKAGE_ROOT, 'index.js')).href)

  const ctx = new Context()
  await ctx.plugin(PersistedSessionDataService)
  await ctx.plugin(SessionProjectionRegistry)
  await ctx.plugin(SystemPrompt)
  await ctx.plugin(ToolRuntime)
  await ctx.plugin(NativeToolRegistry)
  await ctx.plugin(plugin, config)

  const signal = new AbortController().signal
  let sequence = 0
  let disposed = false

  async function callTool(name, args = {}) {
    const batch = await ctx.tools.execute({
      calls: [{ type: 'tool-call', id: `call-${++sequence}`, name, arguments: JSON.stringify(args) }],
      signal,
    })
    const entry = batch.results[0]
    if (entry === undefined) throw new Error(`DSH tool runtime returned no result for ${name}`)
    return entry.result
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    await ctx.fiber.dispose()
  }

  registerCleanup(t, dispose)

  return {
    ctx,
    callTool,
    dispose,
    version: dshCheckoutVersion(),
    toolNames: () => ctx.tools.getAll().map(definition => definition.name),
  }
}
