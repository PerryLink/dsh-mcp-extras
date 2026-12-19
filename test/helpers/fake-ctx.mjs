/**
 * Minimal fake DSH/Cordis context for fast tests that exercise the plugin's
 * tool definitions and hub against the real mock MCP server. The real DSH
 * 0.3.0-rc.3/rc.4 runtime integration lives in test/dsh-runtime.test.mjs.
 */

import { apply } from '../../index.js'

function isGenerator(value) {
  return value !== null && typeof value === 'object' && typeof value.next === 'function' && typeof value[Symbol.iterator] === 'function'
}

/**
 * Mount the plugin with a fake `ctx` exposing the subset of Cordis used by
 * dsh-mcp-extras: effect scopes, tool registration, optional service lookup,
 * inject(), and a recording logger.
 * @param {unknown} config plugin config
 * @param {{ services?: Record<string, unknown> }} [options]
 */
export function mountFakePlugin(config, options = {}) {
  const logs = []
  const tools = new Map()
  const disposers = []
  const services = { ...(options.services ?? {}) }
  let disposed = false

  const record = level => (...args) => {
    logs.push({ level, text: args.map(arg => typeof arg === 'string' ? arg : JSON.stringify(arg)).join(' ') })
  }
  const logger = { debug: record('debug'), info: record('info'), warn: record('warn'), error: record('error') }

  const ctx = {
    logger,
    tools: {
      register(definition) {
        if (tools.has(definition.name)) throw new Error(`tool already registered: ${definition.name}`)
        tools.set(definition.name, definition)
        return () => {
          if (tools.get(definition.name) === definition) tools.delete(definition.name)
        }
      },
      get(name) {
        return tools.get(name)
      },
      getAll() {
        return [...tools.values()]
      },
    },
    get(name) {
      return services[name]
    },
    effect(execute, _label) {
      const result = execute()
      if (isGenerator(result)) {
        const yielded = []
        for (const item of result) {
          if (typeof item === 'function') {
            yielded.push(item)
            disposers.push(item)
          }
        }
        return async () => {
          for (const dispose of yielded.reverse()) await dispose()
        }
      }
      if (typeof result === 'function') {
        disposers.push(result)
        return result
      }
      return () => {}
    },
    inject(deps, callback) {
      if (deps.every(dep => services[dep] !== undefined)) callback(ctx)
    },
  }

  apply(ctx, config)

  async function callTool(name, args = {}, { signal } = {}) {
    const definition = tools.get(name)
    if (definition === undefined) throw new Error(`unknown tool: ${name}`)
    const exec = { signal: signal ?? new AbortController().signal }
    try {
      const value = await definition.execute(args, exec)
      const content = definition.output.render(args, value)
      return { isError: false, value, content }
    } catch (error) {
      return {
        isError: true,
        error,
        content: [{ type: 'text', text: `Error: ${String(error?.message ?? error)}` }],
      }
    }
  }

  async function dispose() {
    if (disposed) return
    disposed = true
    for (const disposeFn of [...disposers].reverse()) {
      try {
        await disposeFn()
      } catch (error) {
        logs.push({ level: 'error', text: `dispose failed: ${String(error?.message ?? error)}` })
      }
    }
  }

  return {
    ctx,
    logs,
    tools,
    callTool,
    dispose,
    toolNames: () => [...tools.keys()],
  }
}
