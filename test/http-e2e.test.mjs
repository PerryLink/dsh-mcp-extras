import { test } from 'node:test'
import assert from 'node:assert/strict'

import { startMockHttpServer } from '../mock-server/mock-http-server.mjs'
import { createMockFixture, registerCleanup, resultText, sleep, waitFor } from './helpers/common.mjs'
import { mountFakePlugin } from './helpers/fake-ctx.mjs'

function parseJsonText(value) {
  return JSON.parse(value.contents[0].text)
}

test('Streamable HTTP transport: prompts, resources, SSE subscriptions, unsubscribe, redirect guard', async (t) => {
  const fixture = await createMockFixture(t, { state: { revision: 1, message: 'http-rev-1' } })
  const httpMock = await startMockHttpServer({
    stateFile: fixture.stateFile,
    eventLog: fixture.eventLog,
    traceFile: fixture.traceFile,
  })
  registerCleanup(t, () => httpMock.stop())

  const plugin = mountFakePlugin({
    servers: {
      remote: { transport: 'streamable-http', url: httpMock.url },
      redir: { transport: 'streamable-http', url: httpMock.redirectUrl },
    },
  })
  registerCleanup(t, () => plugin.dispose())

  const before = await plugin.callTool('mcp_extras_servers')
  const remoteBefore = before.value.servers.find(server => server.name === 'remote')
  assert.equal(remoteBefore.transport, 'streamable-http')
  assert.equal(remoteBefore.state, 'idle')

  const promptList = await plugin.callTool('mcp_prompt_list', { server: 'remote' })
  assert.equal(promptList.isError, false)
  assert.deepEqual(promptList.value.prompts.map(prompt => prompt.name), ['code_review', 'deploy_checklist', 'env_report'])
  assert.match(resultText(promptList), /MCP prompts from server "remote" \(3\)/)

  const promptGet = await plugin.callTool('mcp_prompt_get', {
    server: 'remote',
    name: 'code_review',
    arguments: { code: 'x = 1', language: 'python' },
  })
  assert.equal(promptGet.isError, false)
  assert.equal(promptGet.value.messages[0].content.text, 'Please review this python code:\n\nx = 1')

  const resources = await plugin.callTool('mcp_resource_list', { server: 'remote' })
  assert.equal(resources.isError, false)
  assert.equal(resources.value.items.length, 3)

  const configRead = await plugin.callTool('mcp_resource_read', { server: 'remote', uri: 'mock://config' })
  assert.equal(configRead.isError, false)
  assert.deepEqual(parseJsonText(configRead.value).features, ['prompts', 'resources', 'subscribe'])

  const subscribed = await plugin.callTool('mcp_resource_subscribe', { server: 'remote', uri: 'mock://status' })
  assert.equal(subscribed.isError, false)
  assert.equal(parseJsonText(subscribed.value).revision, 1)

  // The SDK transport opens the GET SSE stream after notifications/initialized.
  await waitFor(() => httpMock.sseCount() > 0, { label: 'HTTP mock SSE stream open' })

  await fixture.writeState({ revision: 2, message: 'http-rev-2' })
  const refreshed = await waitFor(async () => {
    const result = await plugin.callTool('mcp_resource_read', { server: 'remote', uri: 'mock://status', source: 'cache' })
    if (result.isError || result.value.updateCount < 1) return undefined
    return result.value
  }, { label: 'HTTP notification-driven cache refresh' })
  assert.equal(parseJsonText(refreshed).revision, 2)
  assert.equal(parseJsonText(refreshed).message, 'http-rev-2')
  assert.equal(refreshed.subscription.subscribed, true)

  const servers = await plugin.callTool('mcp_extras_servers')
  const remote = servers.value.servers.find(server => server.name === 'remote')
  assert.equal(remote.state, 'connected')
  assert.deepEqual(remote.capabilities, { prompts: true, resources: true, subscribe: true })
  assert.equal(remote.subscriptions.active, 1)

  // Unsubscribe over HTTP stops further notification-driven refreshes.
  const unsubscribed = await plugin.callTool('mcp_resource_unsubscribe', { server: 'remote', uri: 'mock://status' })
  assert.equal(unsubscribed.isError, false)
  assert.equal(unsubscribed.value.updateCount, 1)

  await fixture.writeState({ revision: 3, message: 'http-rev-3' })
  await waitFor(async () => {
    const events = await fixture.events()
    return events.find(event => event.type === 'state-change' && event.revision === 3)
  }, { label: 'HTTP mock state change to revision 3' })
  await sleep(300)
  const frozen = await plugin.callTool('mcp_resource_read', { server: 'remote', uri: 'mock://status', source: 'cache' })
  assert.equal(frozen.isError, false)
  assert.equal(frozen.value.updateCount, 1)
  assert.equal(frozen.value.subscription.subscribed, false)
  assert.equal(parseJsonText(frozen.value).revision, 2)

  // A 3xx response is refused by the guarded fetch, so configured headers
  // cannot be replayed to a redirect target.
  const redirect = await plugin.callTool('mcp_prompt_list', { server: 'redir' })
  assert.equal(redirect.isError, true)
  assert.match(resultText(redirect), /redirect/i)
  assert.match(resultText(redirect), /refused|302/)
  assert.ok(resultText(redirect).length < 2500)

  const events = await fixture.events()
  assert.equal(events.filter(event => event.type === 'initialize').length, 1)
  assert.deepEqual(events.filter(event => event.type === 'notify').map(event => event.revision), [2])
  assert.equal(events.filter(event => event.type === 'subscribe').length, 1)
  assert.equal(events.filter(event => event.type === 'unsubscribe').length, 1)

  await plugin.dispose()
  await httpMock.stop()
  const shutdown = await waitFor(async () => {
    const current = await fixture.events()
    return current.find(event => event.type === 'shutdown')
  }, { label: 'HTTP mock shutdown' })
  assert.equal(shutdown.reason, 'stopped')
})
