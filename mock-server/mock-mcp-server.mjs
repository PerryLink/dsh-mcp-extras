#!/usr/bin/env node
/**
 * Local mock MCP server (stdio) for dsh-mcp-extras tests and demos.
 *
 * It speaks newline-delimited JSON-RPC 2.0 over stdio using the 2025-era MCP
 * handshake (`initialize`, then `notifications/initialized`). It advertises
 * prompts and resources, and supports resource subscriptions plus the
 * `notifications/resources/updated` push notification.
 *
 * All diagnostics go to stderr; stdout carries protocol frames only.
 *
 * Environment / CLI knobs:
 *   MOCK_STATE_FILE / --state-file       JSON file {revision, message, updatedAt?, notifyUris?}.
 *                                        The server polls it and emits resources/updated when
 *                                        `revision` changes.
 *   MOCK_EVENT_LOG / --event-log         JSONL file recording protocol events for assertions.
 *   MOCK_TRACE_FILE / --trace-file       JSONL file recording every inbound/outbound frame.
 *   MOCK_NO_SUBSCRIBE / --no-subscribe   Do not advertise resources.subscribe; reject subscribe.
 *   MOCK_NO_PROMPTS / --no-prompts       Do not advertise prompts; reject prompts/*.
 *   MOCK_STDERR_NOISE / --stderr-noise   Write a burst of stderr output (drains must not deadlock).
 */

import { existsSync } from 'node:fs'
import { createInterface } from 'node:readline'

import { createMockCore } from './mock-core.mjs'

function parseCliArgs(argv) {
  const out = {}
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--no-subscribe') out.noSubscribe = true
    else if (arg === '--no-prompts') out.noPrompts = true
    else if (arg === '--stderr-noise') out.stderrNoise = true
    else if (arg === '--state-file') out.stateFile = argv[++i]
    else if (arg === '--event-log') out.eventLog = argv[++i]
    else if (arg === '--trace-file') out.traceFile = argv[++i]
  }
  return out
}

const cli = parseCliArgs(process.argv.slice(2))
const stateFile = cli.stateFile ?? process.env.MOCK_STATE_FILE ?? ''
const eventLog = cli.eventLog ?? process.env.MOCK_EVENT_LOG ?? ''
const traceFile = cli.traceFile ?? process.env.MOCK_TRACE_FILE ?? ''
const noSubscribe = cli.noSubscribe === true || process.env.MOCK_NO_SUBSCRIBE === '1'
const noPrompts = cli.noPrompts === true || process.env.MOCK_NO_PROMPTS === '1'
const stderrNoise = cli.stderrNoise === true || process.env.MOCK_STDERR_NOISE === '1'

function logStderr(line) {
  try {
    process.stderr.write(`[mock-mcp-server] ${line}\n`)
  } catch {
    // stderr closed: nothing useful to do
  }
}

const core = createMockCore({ stateFile, eventLog, traceFile, noSubscribe, noPrompts, logStderr })

let shuttingDown = false
let stopWatcher = () => {}

function send(message) {
  core.trace('out', message)
  try {
    process.stdout.write(`${JSON.stringify(message)}\n`)
  } catch (error) {
    logStderr(`stdout write failed: ${String(error?.message ?? error)}`)
  }
}

function sendNotification(uri) {
  send({ jsonrpc: '2.0', method: 'notifications/resources/updated', params: { uri } })
}

function handleMessage(rawLine) {
  let message
  try {
    message = JSON.parse(rawLine)
  } catch (error) {
    logStderr(`invalid JSON frame: ${String(error?.message ?? error)}`)
    return
  }
  if (message === null || typeof message !== 'object' || Array.isArray(message)) return
  core.trace('in', message)
  if (typeof message.method !== 'string') return
  if (message.id === undefined || message.id === null) {
    core.handleNotification(message)
    return
  }
  try {
    const outcome = core.handleRequest(message)
    if (outcome.error !== undefined) send({ jsonrpc: '2.0', id: message.id, error: outcome.error })
    else send({ jsonrpc: '2.0', id: message.id, result: outcome.result })
  } catch (error) {
    logStderr(`handler error for ${message.method}: ${String(error?.stack ?? error)}`)
    send({ jsonrpc: '2.0', id: message.id, error: { code: -32603, message: `Internal error: ${String(error?.message ?? error)}` } })
  }
}

function shutdown(reason) {
  if (shuttingDown) return
  shuttingDown = true
  stopWatcher()
  core.record({ type: 'shutdown', reason })
  try {
    process.stdin.pause()
  } catch {
    // ignore
  }
  setImmediate(() => process.exit(0))
}

process.on('SIGTERM', () => shutdown('SIGTERM'))
process.on('SIGINT', () => shutdown('SIGINT'))
process.on('uncaughtException', (error) => {
  logStderr(`uncaught exception: ${String(error?.stack ?? error)}`)
  process.exit(1)
})

if (stderrNoise) {
  for (let i = 0; i < 64; i += 1) logStderr(`noise line ${i}: ${'x'.repeat(200)}`)
}

core.record({ type: 'startup', argv: process.argv.slice(2), noPrompts, noSubscribe })
stopWatcher = core.startStateWatcher(updates => updates.forEach(sendNotification))

if (process.stdin.isTTY) {
  logStderr('stdin is a TTY; this server expects newline-delimited JSON-RPC over stdin')
}

const rl = createInterface({ input: process.stdin, crlfDelay: Infinity })
rl.on('line', (line) => {
  const trimmed = line.trim()
  if (trimmed !== '') handleMessage(trimmed)
})
rl.on('close', () => shutdown('stdin-closed'))

if (stateFile !== '' && existsSync(stateFile) === false) {
  logStderr(`state file does not exist yet: ${stateFile}`)
}
