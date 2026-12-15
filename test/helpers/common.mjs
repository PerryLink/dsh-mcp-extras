/** Shared test helpers: temp dirs, mock server fixtures, polling, result text. */

import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const PACKAGE_ROOT = fileURLToPath(new URL('../..', import.meta.url))
export const MOCK_SERVER = join(PACKAGE_ROOT, 'mock-server', 'mock-mcp-server.mjs')
export const DSH_CHECKOUT = process.env.DSH_CHECKOUT ?? '/home/yy/deepseek-harness'

export function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

/**
 * Register a cleanup action on the test. Cleanups registered through this
 * helper run in reverse registration order, so a plugin/HTTP server is
 * disposed before the temp directory it writes to is removed.
 * @param {import('node:test').TestContext} t
 * @param {() => unknown | Promise<unknown>} cleanup
 */
export function registerCleanup(t, cleanup) {
  const key = '__mcpxCleanups'
  if (t[key] === undefined) {
    t[key] = []
    t.after(async () => {
      const actions = t[key]
      t[key] = []
      for (const action of [...actions].reverse()) {
        try {
          await action()
        } catch {
          // Cleanup failures should not hide the test result.
        }
      }
    })
  }
  t[key].push(cleanup)
}

/**
 * Create a temp directory removed when the test finishes.
 * @param {import('node:test').TestContext} t
 * @param {string} [prefix]
 */
export async function makeTempDir(t, prefix = 'dsh-mcp-extras-') {
  const dir = await mkdtemp(join(tmpdir(), prefix))
  registerCleanup(t, async () => {
    await rm(dir, { recursive: true, force: true })
  })
  return dir
}

/**
 * Write JSON atomically so the mock server's poller never reads a half-written frame.
 * @param {string} path
 * @param {unknown} value
 */
export async function writeJsonAtomic(path, value) {
  const tmp = `${path}.${process.pid}.tmp`
  await writeFile(tmp, JSON.stringify(value))
  await rename(tmp, path)
}

/**
 * Parse a JSONL event/trace file, returning [] when it does not exist yet.
 * @param {string} path
 */
export async function readJsonl(path) {
  if (!existsSync(path)) return []
  const raw = await readFile(path, 'utf8')
  return raw.split('\n').filter(line => line.trim() !== '').map((line) => {
    try {
      return JSON.parse(line)
    } catch {
      return { type: 'unparsable', line }
    }
  })
}

/**
 * Create a mock MCP server fixture (state file, event log, trace file, config).
 * @param {import('node:test').TestContext} t
 * @param {{
 *   name?: string,
 *   state?: {revision: number, message: string, updatedAt?: string},
 *   args?: string[],
 *   extraEnv?: Record<string, string>,
 *   extraServerConfig?: object,
 * }} [options]
 */
export async function createMockFixture(t, options = {}) {
  const {
    state = { revision: 1, message: 'rev-1' },
    args = [],
    extraEnv = {},
    extraServerConfig = {},
  } = options
  const dir = await makeTempDir(t, 'dsh-mcp-extras-mock-')
  const stateFile = join(dir, 'state.json')
  const eventLog = join(dir, 'events.jsonl')
  const traceFile = join(dir, 'trace.jsonl')
  await writeJsonAtomic(stateFile, { updatedAt: new Date().toISOString(), ...state })
  const serverConfig = {
    transport: 'stdio',
    command: process.execPath,
    args: [MOCK_SERVER, ...args],
    env: {
      MOCK_STATE_FILE: stateFile,
      MOCK_EVENT_LOG: eventLog,
      MOCK_TRACE_FILE: traceFile,
      ...extraEnv,
    },
    ...extraServerConfig,
  }
  return {
    dir,
    stateFile,
    eventLog,
    traceFile,
    serverConfig,
    writeState: stateValue => writeJsonAtomic(stateFile, {
      updatedAt: new Date().toISOString(),
      ...stateValue,
    }),
    events: () => readJsonl(eventLog),
    trace: () => readJsonl(traceFile),
  }
}

/**
 * Poll an async or sync predicate until it returns a truthy value.
 * @template T
 * @param {() => T | Promise<T>} check
 * @param {{ timeout?: number, interval?: number, label?: string }} [options]
 * @returns {Promise<T>}
 */
export async function waitFor(check, { timeout = 5000, interval = 20, label = 'condition' } = {}) {
  const deadline = Date.now() + timeout
  let lastError
  while (Date.now() < deadline) {
    try {
      const value = await check()
      if (value) return value
    } catch (error) {
      lastError = error
    }
    await sleep(interval)
  }
  throw new Error(`Timed out waiting for ${label}${lastError === undefined ? '' : `: ${lastError?.message ?? lastError}`}`)
}

/** Join text content blocks from either fake-harness or DSH runtime results. */
export function resultText(result) {
  const blocks = Array.isArray(result?.content) ? result.content : []
  return blocks.filter(block => block?.type === 'text').map(block => block.text).join('\n')
}

export function exists(path) {
  return existsSync(path)
}
