/**
 * Integration test against the real DSH 0.3.0-rc.3/rc.4 tool runtime loaded
 * read-only from the local source checkout (DSH_CHECKOUT, default
 * /home/yy/deepseek-harness). Nothing in the checkout is modified.
 */

import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createMockFixture, DSH_CHECKOUT, resultText, sleep, waitFor } from './helpers/common.mjs'
import { dshCheckoutVersion, dshRuntimeAvailable, mountDshRuntime } from './helpers/dsh-runtime.mjs'

const available = dshRuntimeAvailable()

function parseJsonText(value) {
  return JSON.parse(value.contents[0].text)
}

test('mounts in the real DSH tool runtime: tools, prompt section, prompts, subscriptions', {
  skip: available ? false : `DSH checkout runtime not found at ${DSH_CHECKOUT}`,
}, async (t) => {
  const version = dshCheckoutVersion()
  t.diagnostic(`DSH checkout under test: ${DSH_CHECKOUT} (version ${version})`)

  const fixture = await createMockFixture(t)
  const runtime = await mountDshRuntime(t, { servers: { mock: fixture.serverConfig } })

  // Tool definitions register through the real ToolRuntime.
  assert.deepEqual(runtime.toolNames().sort(), [
    'mcp_extras_servers',
    'mcp_prompt_get',
    'mcp_prompt_list',
    'mcp_resource_list',
    'mcp_resource_read',
    'mcp_resource_subscribe',
    'mcp_resource_unsubscribe',
  ])

  // The optional system-prompt section is live at DSH's MCP_SERVERS order and
  // the native root declares all seven tools to the model.
  const assembly = await waitFor(async () => {
    const result = await runtime.ctx.systemPrompt.assemble({})
    const section = result.sections.find(entry => entry.name === 'mcp-extras-servers')
    return section === undefined ? undefined : { result, section }
  }, { label: 'mcp-extras-servers system prompt section' })
  assert.match(assembly.section.text, /## MCP extras servers/)
  assert.match(assembly.section.text, /Use mcp_prompt_list, mcp_prompt_get, mcp_resource_list, mcp_resource_read, mcp_resource_subscribe, or mcp_resource_unsubscribe with one of these names as the server argument: \["mock"\]\./)
  const declared = assembly.result.tools.map(tool => tool.name)
  for (const name of runtime.toolNames()) assert.ok(declared.includes(name), `assembly should declare ${name}`)

  // Prompt operations through ctx.tools.execute().
  const promptList = await runtime.callTool('mcp_prompt_list')
  assert.equal(promptList.isError, false)
  assert.equal(promptList.value.prompts.length, 3)
  assert.match(resultText(promptList), /MCP prompts from server "mock" \(3\)/)

  const promptGet = await runtime.callTool('mcp_prompt_get', {
    name: 'code_review',
    arguments: { code: 'let x = 1', language: 'typescript' },
  })
  assert.equal(promptGet.isError, false)
  assert.match(resultText(promptGet), /--- user ---\nPlease review this typescript code:\n\nlet x = 1/)
  assert.equal(promptGet.value.messages[0].content.text, 'Please review this typescript code:\n\nlet x = 1')

  const promptError = await runtime.callTool('mcp_prompt_get', { name: 'missing_prompt' })
  assert.equal(promptError.isError, true)
  assert.match(resultText(promptError), /Prompt not found: missing_prompt/)

  // Resource read + subscription flow through the real ToolRuntime.
  const resources = await runtime.callTool('mcp_resource_list')
  assert.equal(resources.isError, false)
  assert.equal(resources.value.items.length, 3)

  const configRead = await runtime.callTool('mcp_resource_read', { uri: 'mock://config' })
  assert.equal(configRead.isError, false)
  assert.match(resultText(configRead), /MCP resource mock:\/\/config from server "mock" \(source: live\)/)

  const subscribed = await runtime.callTool('mcp_resource_subscribe', { uri: 'mock://status' })
  assert.equal(subscribed.isError, false)
  assert.equal(parseJsonText(subscribed.value).revision, 1)
  assert.equal(subscribed.value.updateCount, 0)

  await fixture.writeState({ revision: 2, message: 'runtime-rev-2' })
  const refreshed = await waitFor(async () => {
    const result = await runtime.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
    if (result.isError || result.value.updateCount < 1) return undefined
    return result.value
  }, { label: 'runtime cache refresh after notification' })
  assert.equal(parseJsonText(refreshed).revision, 2)
  assert.equal(parseJsonText(refreshed).message, 'runtime-rev-2')
  assert.equal(refreshed.subscription.subscribed, true)
  assert.match(resultText(await runtime.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })), /Subscription: subscribed=true, updates=1/)

  const unsubscribed = await runtime.callTool('mcp_resource_unsubscribe', { uri: 'mock://status' })
  assert.equal(unsubscribed.isError, false)
  assert.equal(unsubscribed.value.updateCount, 1)
  await fixture.writeState({ revision: 3, message: 'runtime-rev-3' })
  await waitFor(async () => {
    const events = await fixture.events()
    return events.find(event => event.type === 'state-change' && event.revision === 3)
  }, { label: 'mock state change to revision 3' })
  await sleep(300)
  const frozen = await runtime.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
  assert.equal(frozen.value.updateCount, 1)
  assert.equal(frozen.value.subscription.subscribed, false)
  assert.equal(parseJsonText(frozen.value).revision, 2)

  const events = await fixture.events()
  assert.equal(events.filter(event => event.type === 'initialize').length, 1)
  assert.deepEqual(events.filter(event => event.type === 'notify').map(event => event.revision), [2])

  // Disposal tears down the plugin and closes the mock stdio child.
  await runtime.dispose()
  const shutdown = await waitFor(async () => {
    const current = await fixture.events()
    return current.find(event => event.type === 'shutdown')
  }, { label: 'mock server shutdown after DSH runtime disposal' })
  assert.equal(shutdown.reason, 'stdin-closed')
})
