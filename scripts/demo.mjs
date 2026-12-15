#!/usr/bin/env node
/**
 * Reproducible demo of dsh-mcp-extras against the local mock stdio MCP server.
 *
 * It prints the model-facing tool results for prompts, resources, a
 * notification-driven subscription refresh, and unsubscription, and copies the
 * mock server's protocol trace and event log into evidence/.
 *
 * Run: npm run demo
 */

import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { MOCK_SERVER, PACKAGE_ROOT, sleep, waitFor } from '../test/helpers/common.mjs'
import { mountFakePlugin } from '../test/helpers/fake-ctx.mjs'

const evidenceDir = join(PACKAGE_ROOT, 'evidence')
const traceFile = join(evidenceDir, 'mock-protocol-trace-2026-12-15.jsonl')
const eventsEvidence = join(evidenceDir, 'mock-events-2026-12-15.jsonl')

async function writeJsonAtomic(path, value) {
  const tmp = `${path}.tmp`
  await writeFile(tmp, JSON.stringify(value))
  const { rename } = await import('node:fs/promises')
  await rename(tmp, path)
}

async function readJsonl(path) {
  const raw = await readFile(path, 'utf8')
  return raw.split('\n').filter(line => line.trim() !== '').map(line => JSON.parse(line))
}

async function main() {
  await mkdir(evidenceDir, { recursive: true })
  const workDir = await mkdtemp(join(tmpdir(), 'dsh-mcp-extras-demo-'))
  const stateFile = join(workDir, 'state.json')
  const eventLog = join(workDir, 'events.jsonl')
  await writeJsonAtomic(stateFile, { revision: 1, message: 'rev-1', updatedAt: new Date().toISOString() })

  const plugin = mountFakePlugin({
    servers: {
      mock: {
        transport: 'stdio',
        command: process.execPath,
        args: [MOCK_SERVER],
        env: {
          MOCK_STATE_FILE: stateFile,
          MOCK_EVENT_LOG: eventLog,
          MOCK_TRACE_FILE: traceFile,
        },
      },
    },
  })

  let failed = false
  const show = async (label, name, args, { expectError = false } = {}) => {
    const result = await plugin.callTool(name, args)
    const text = result.content.filter(block => block.type === 'text').map(block => block.text).join('\n')
    const flag = result.isError ? 'ERROR' : 'OK'
    console.log(`\n### ${label} — ${name} ${JSON.stringify(args)} [${flag}]`)
    console.log(text)
    if (result.isError !== expectError) {
      failed = true
      console.error(`unexpected ${flag} for ${name}`)
    }
    return result
  }

  try {
    console.log('dsh-mcp-extras demo against mock-server/mock-mcp-server.mjs')
    console.log(`package: ${PACKAGE_ROOT}`)
    console.log(`state file: ${stateFile}`)

    await show('1. configured servers', 'mcp_extras_servers', {})
    await show('2. prompt list (auto-paginated)', 'mcp_prompt_list', {})
    await show('3. prompt get with arguments', 'mcp_prompt_get', {
      name: 'deploy_checklist',
      arguments: { service: 'billing' },
    })
    await show('4. resource list', 'mcp_resource_list', {})
    await show('5. resource list templates', 'mcp_resource_list', { kind: 'templates' })
    await show('6. live resource read', 'mcp_resource_read', { uri: 'mock://config' })
    await show('7. binary resource read (payload omitted)', 'mcp_resource_read', { uri: 'mock://binary' })
    await show('8. subscribe to status resource', 'mcp_resource_subscribe', { uri: 'mock://status' })

    await writeJsonAtomic(stateFile, { revision: 2, message: 'rev-2', updatedAt: new Date().toISOString() })
    const refreshed = await waitFor(async () => {
      const result = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
      return !result.isError && result.value.updateCount >= 1 ? result : undefined
    }, { label: 'notification-driven refresh' })
    console.log('\n### 9. mock state changed to revision 2; cache refreshed by notification [OK]')
    console.log(refreshed.content.filter(block => block.type === 'text').map(block => block.text).join('\n'))

    await show('10. unsubscribe from status resource', 'mcp_resource_unsubscribe', { uri: 'mock://status' })

    await writeJsonAtomic(stateFile, { revision: 3, message: 'rev-3', updatedAt: new Date().toISOString() })
    await waitFor(async () => {
      const events = await readJsonl(eventLog)
      return events.find(event => event.type === 'state-change' && event.revision === 3)
    }, { label: 'state change to revision 3' })
    await sleep(300)
    const frozen = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
    console.log('\n### 11. after unsubscribe + revision 3; cache stays frozen at revision 2 [OK]')
    console.log(frozen.content.filter(block => block.type === 'text').map(block => block.text).join('\n'))
    if (frozen.value.updateCount !== 1 || frozen.value.subscription.subscribed !== false) {
      failed = true
      console.error('cache was not frozen after unsubscribe')
    }

    await show('12. upstream error path (missing prompt)', 'mcp_prompt_get', { name: 'missing_prompt' }, { expectError: true })

    const events = await readJsonl(eventLog)
    console.log('\n### Mock server protocol events (summary)')
    for (const event of events) {
      if (['initialize', 'state-change', 'subscribe', 'notify', 'unsubscribe', 'shutdown'].includes(event.type)) {
        console.log(`- ${event.ts} ${event.type} ${JSON.stringify({ ...event, ts: undefined, pid: undefined })}`)
      }
    }
    const notifies = events.filter(event => event.type === 'notify').map(event => event.revision)
    console.log(`\nnotifications delivered: ${JSON.stringify(notifies)} (expected [2]; revision 3 must not notify after unsubscribe)`)
    if (JSON.stringify(notifies) !== '[2]') failed = true

    await copyFile(eventLog, eventsEvidence)
    console.log(`\nprotocol trace: ${traceFile}`)
    console.log(`event log copy: ${eventsEvidence}`)
  } finally {
    await plugin.dispose()
    await rm(workDir, { recursive: true, force: true })
  }

  if (failed) {
    console.error('\nDEMO FAILED: see errors above')
    process.exitCode = 1
  } else {
    console.log('\nDEMO PASSED')
  }
}

await main()
