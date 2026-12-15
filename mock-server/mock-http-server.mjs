#!/usr/bin/env node
/**
 * Local mock MCP server (Streamable HTTP) for dsh-mcp-extras tests and demos.
 *
 * Stateless Streamable HTTP endpoint at POST/GET /mcp:
 *   - POST carries JSON-RPC requests and notifications; requests get a JSON
 *     response, notifications get HTTP 202.
 *   - GET opens an SSE stream; the server pushes
 *     `notifications/resources/updated` frames there when the state file's
 *     `revision` changes for a subscribed URI.
 *   - GET /redirect answers 302 so the plugin's redirect guard can be tested.
 *
 * Environment / CLI knobs are the same as the stdio mock server, plus
 * `--port` / MOCK_PORT (default ephemeral) and `--host` / MOCK_HOST.
 */

import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'

import { createMockCore } from './mock-core.mjs'

const MAX_BODY_BYTES = 4 * 1024 * 1024

function logStderr(line) {
  try {
    process.stderr.write(`[mock-mcp-http] ${line}\n`)
  } catch {
    // stderr closed
  }
}

function readJsonl(path) {
  if (path === '' || !existsSync(path)) return []
  return readFileSync(path, 'utf8').split('\n').filter(line => line.trim() !== '').map((line) => {
    try {
      return JSON.parse(line)
    } catch {
      return { type: 'unparsable', line }
    }
  })
}

function writeJsonAtomic(path, value) {
  const tmp = `${path}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(value))
  // renameSync is imported lazily so the helper stays usable in-process.
  return import('node:fs').then(({ renameSync }) => renameSync(tmp, path))
}

/**
 * Start the Streamable HTTP mock server in this process.
 * @param {{
 *   stateFile?: string,
 *   eventLog?: string,
 *   traceFile?: string,
 *   noSubscribe?: boolean,
 *   noPrompts?: boolean,
 *   host?: string,
 *   port?: number,
 *   logStderr?: (line: string) => void,
 * }} [options]
 */
export async function startMockHttpServer(options = {}) {
  const {
    stateFile = '',
    eventLog = '',
    traceFile = '',
    noSubscribe = false,
    noPrompts = false,
    host = '127.0.0.1',
    port = 0,
    logStderr: log = logStderr,
  } = options

  const core = createMockCore({ stateFile, eventLog, traceFile, noSubscribe, noPrompts, logStderr: log })
  const sseClients = new Set()
  let stopWatcher = () => {}

  core.record({ type: 'startup', transport: 'streamable-http', noPrompts, noSubscribe })

  function attachSse(req, res) {
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.flushHeaders()
    sseClients.add(res)
    core.record({ type: 'sse-open', clients: sseClients.size })
    const remove = () => {
      if (sseClients.delete(res)) core.record({ type: 'sse-close', clients: sseClients.size })
    }
    req.on('close', remove)
    res.on('close', remove)
    res.on('error', remove)
  }

  function broadcastUpdate(uri) {
    const notification = { jsonrpc: '2.0', method: 'notifications/resources/updated', params: { uri } }
    core.trace('out', notification)
    const frame = `event: message\ndata: ${JSON.stringify(notification)}\n\n`
    for (const client of sseClients) {
      try {
        client.write(frame)
      } catch (error) {
        log(`SSE write failed: ${String(error?.message ?? error)}`)
        sseClients.delete(client)
      }
    }
  }

  function readBody(req) {
    return new Promise((resolve, reject) => {
      const chunks = []
      let size = 0
      req.on('data', (chunk) => {
        size += chunk.length
        if (size > MAX_BODY_BYTES) {
          reject(new Error('request body too large'))
          req.destroy()
          return
        }
        chunks.push(chunk)
      })
      req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
      req.on('error', reject)
    })
  }

  async function handleRequest(req, res) {
    const url = new URL(req.url ?? '/', `http://${host}`)
    if (url.pathname === '/redirect') {
      res.writeHead(302, { location: '/mcp' })
      res.end()
      return
    }
    if (url.pathname !== '/mcp') {
      res.writeHead(404, { 'content-type': 'text/plain' })
      res.end('not found')
      return
    }

    if (req.method === 'GET') {
      const accept = req.headers.accept ?? ''
      if (accept.includes('text/event-stream')) {
        attachSse(req, res)
        return
      }
      res.writeHead(406, { 'content-type': 'text/plain' })
      res.end('expected Accept: text/event-stream')
      return
    }

    if (req.method === 'DELETE') {
      res.writeHead(405, { 'content-type': 'text/plain' })
      res.end('stateless mock does not support session termination')
      return
    }

    if (req.method !== 'POST') {
      res.writeHead(405, { 'content-type': 'text/plain' })
      res.end('method not allowed')
      return
    }

    let raw
    try {
      raw = await readBody(req)
    } catch (error) {
      res.writeHead(413, { 'content-type': 'text/plain' })
      res.end(String(error?.message ?? error))
      return
    }
    let message
    try {
      message = JSON.parse(raw)
    } catch {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }))
      return
    }
    core.trace('in', message)

    if (message === null || typeof message !== 'object' || Array.isArray(message) || typeof message.method !== 'string') {
      res.writeHead(400, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Invalid Request' } }))
      return
    }

    if (message.id === undefined || message.id === null) {
      core.handleNotification(message)
      res.writeHead(202)
      res.end()
      return
    }

    let outcome
    try {
      outcome = core.handleRequest(message)
    } catch (error) {
      log(`handler error for ${message.method}: ${String(error?.stack ?? error)}`)
      outcome = { error: { code: -32603, message: `Internal error: ${String(error?.message ?? error)}` } }
    }
    const response = outcome.error !== undefined
      ? { jsonrpc: '2.0', id: message.id, error: outcome.error }
      : { jsonrpc: '2.0', id: message.id, result: outcome.result }
    core.trace('out', response)
    res.writeHead(200, { 'content-type': 'application/json' })
    res.end(JSON.stringify(response))
  }

  const server = createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      log(`request handling failed: ${String(error?.stack ?? error)}`)
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain' })
      res.end(String(error?.message ?? error))
    })
  })

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(port, host, () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('mock HTTP server has no TCP address')
  const baseUrl = `http://${host}:${address.port}`

  stopWatcher = core.startStateWatcher((uris) => {
    for (const uri of uris) broadcastUpdate(uri)
  })

  let stopped = false
  async function stop() {
    if (stopped) return
    stopped = true
    stopWatcher()
    for (const client of sseClients) {
      try {
        client.end()
      } catch {
        // ignore
      }
    }
    sseClients.clear()
    core.record({ type: 'shutdown', reason: 'stopped' })
    await new Promise((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
  }

  return {
    url: `${baseUrl}/mcp`,
    redirectUrl: `${baseUrl}/redirect`,
    baseUrl,
    stateFile,
    eventLog,
    traceFile,
    writeState: state => writeJsonAtomic(stateFile, { updatedAt: new Date().toISOString(), ...state }),
    events: async () => readJsonl(eventLog),
    sseCount: () => sseClients.size,
    stop,
  }
}

function parseCliArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--no-subscribe') out.noSubscribe = true
    else if (arg === '--no-prompts') out.noPrompts = true
    else if (arg === '--state-file') out.stateFile = argv[++i]
    else if (arg === '--event-log') out.eventLog = argv[++i]
    else if (arg === '--trace-file') out.traceFile = argv[++i]
    else if (arg === '--port') out.port = Number(argv[++i])
    else if (arg === '--host') out.host = argv[++i]
  }
  return out
}

const invokedAsCli = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href
if (invokedAsCli) {
  const cli = parseCliArgs(process.argv.slice(2))
  const instance = await startMockHttpServer({
    stateFile: cli.stateFile ?? process.env.MOCK_STATE_FILE ?? '',
    eventLog: cli.eventLog ?? process.env.MOCK_EVENT_LOG ?? '',
    traceFile: cli.traceFile ?? process.env.MOCK_TRACE_FILE ?? '',
    noSubscribe: cli.noSubscribe === true || process.env.MOCK_NO_SUBSCRIBE === '1',
    noPrompts: cli.noPrompts === true || process.env.MOCK_NO_PROMPTS === '1',
    host: cli.host ?? process.env.MOCK_HOST ?? '127.0.0.1',
    port: Number.isFinite(cli.port) ? cli.port : Number(process.env.MOCK_PORT ?? 0),
  })
  logStderr(`listening on ${instance.url} (redirect fixture: ${instance.redirectUrl})`)
  const shutdown = () => {
    void instance.stop().then(() => process.exit(0))
  }
  process.on('SIGTERM', shutdown)
  process.on('SIGINT', shutdown)
}
