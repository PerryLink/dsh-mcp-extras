import { test } from 'node:test'
import assert from 'node:assert/strict'

import { createMockFixture, makeTempDir, registerCleanup, resultText, sleep, waitFor } from './helpers/common.mjs'
import { mountFakePlugin } from './helpers/fake-ctx.mjs'

function mount(t, config) {
  const plugin = mountFakePlugin(config)
  registerCleanup(t, () => plugin.dispose())
  return plugin
}

function parseJsonText(value) {
  const text = value?.contents?.[0]?.text
  assert.equal(typeof text, 'string', `expected cached content text, got ${JSON.stringify(value)}`)
  return JSON.parse(text)
}

function statusEvents(events) {
  return events.filter(event => event.type === 'subscribe' || event.type === 'unsubscribe' || event.type === 'notify' || event.type === 'state-change')
}

test('prompts, resources, pagination, and error paths work end-to-end', async (t) => {
  const fixture = await createMockFixture(t)
  const plugin = mount(t, { servers: { mock: fixture.serverConfig } })

  // Before any call, no connection exists.
  let servers = await plugin.callTool('mcp_extras_servers')
  assert.equal(servers.isError, false)
  assert.equal(servers.value.servers[0].state, 'idle')
  assert.deepEqual(servers.value.servers[0].capabilities, { prompts: null, resources: null, subscribe: null })
  assert.match(resultText(servers), /capabilities=unknown \(not connected yet\)/)

  // Prompt list aggregates both pages when cursor is omitted.
  const promptList = await plugin.callTool('mcp_prompt_list')
  assert.equal(promptList.isError, false)
  assert.deepEqual(promptList.value.prompts.map(prompt => prompt.name), ['code_review', 'deploy_checklist', 'env_report'])
  assert.equal(promptList.value.supported, true)
  assert.match(resultText(promptList), /MCP prompts from server "mock" \(3\)/)
  assert.match(resultText(promptList), /code_review — Code review: Ask the model to review a code snippet\. Arguments: code\* \(Source code to review\.\), language \(Language label; defaults to text\.\)\./)

  // Explicit cursor returns only the second page.
  const page2 = await plugin.callTool('mcp_prompt_list', { cursor: 'prompts-page-2' })
  assert.equal(page2.isError, false)
  assert.deepEqual(page2.value.prompts.map(prompt => prompt.name), ['deploy_checklist', 'env_report'])
  assert.equal(page2.value.nextCursor, undefined)

  const promptGet = await plugin.callTool('mcp_prompt_get', {
    name: 'code_review',
    arguments: { code: 'const answer = 42', language: 'javascript' },
  })
  assert.equal(promptGet.isError, false)
  assert.equal(promptGet.value.name, 'code_review')
  assert.equal(promptGet.value.messages[0].role, 'user')
  assert.equal(promptGet.value.messages[0].content.text, 'Please review this javascript code:\n\nconst answer = 42')
  assert.match(resultText(promptGet), /MCP prompt "code_review" from server "mock"/)

  const checklist = await plugin.callTool('mcp_prompt_get', {
    name: 'deploy_checklist',
    arguments: { service: 'billing' },
  })
  assert.equal(checklist.isError, false)
  assert.deepEqual(checklist.value.messages.map(message => message.role), ['user', 'assistant'])
  assert.match(resultText(checklist), /--- assistant ---\nChecklist for billing:/)

  const missingPrompt = await plugin.callTool('mcp_prompt_get', { name: 'does_not_exist' })
  assert.equal(missingPrompt.isError, true)
  assert.match(resultText(missingPrompt), /Prompt not found: does_not_exist/)

  // Capabilities are visible once connected.
  servers = await plugin.callTool('mcp_extras_servers')
  assert.equal(servers.value.servers[0].state, 'connected')
  assert.deepEqual(servers.value.servers[0].capabilities, { prompts: true, resources: true, subscribe: true })
  assert.match(resultText(servers), /prompts=yes, resources=yes, subscribe=yes/)

  const resourceList = await plugin.callTool('mcp_resource_list')
  assert.equal(resourceList.isError, false)
  assert.deepEqual(resourceList.value.items.map(item => item.uri), ['mock://config', 'mock://status', 'mock://binary'])
  assert.match(resultText(resourceList), /MCP resources from server "mock" \(3\)/)

  const templates = await plugin.callTool('mcp_resource_list', { kind: 'templates' })
  assert.equal(templates.isError, false)
  assert.equal(templates.value.kind, 'templates')
  assert.equal(templates.value.items[0].uriTemplate, 'mock://items/{id}')
  assert.match(resultText(templates), /MCP resource templates from server "mock" \(1\)/)

  const configRead = await plugin.callTool('mcp_resource_read', { uri: 'mock://config' })
  assert.equal(configRead.isError, false)
  assert.equal(configRead.value.source, 'live')
  assert.match(resultText(configRead), /MCP resource mock:\/\/config from server "mock" \(source: live\)/)
  assert.deepEqual(parseJsonText(configRead.value).features, ['prompts', 'resources', 'subscribe'])

  const binaryRead = await plugin.callTool('mcp_resource_read', { uri: 'mock://binary' })
  assert.equal(binaryRead.isError, false)
  assert.equal(binaryRead.value.contents[0].kind, 'binary')
  assert.equal(binaryRead.value.contents[0].binary.base64Length, 28)
  assert.equal(binaryRead.value.contents[0].binary.approxBytes, 21)
  assert.match(resultText(binaryRead), /\[binary content omitted: 21 bytes, 28 base64 characters\]/)
  assert.equal(JSON.stringify(binaryRead.value).includes(Buffer.from('mock-binary-payload').toString('base64')), false)

  const itemRead = await plugin.callTool('mcp_resource_read', { uri: 'mock://items/abc_123' })
  assert.equal(itemRead.isError, false)
  assert.equal(parseJsonText(itemRead.value).id, 'abc_123')

  const missingResource = await plugin.callTool('mcp_resource_read', { uri: 'mock://missing' })
  assert.equal(missingResource.isError, true)
  assert.match(resultText(missingResource), /Resource not found: mock:\/\/missing/)

  const events = await fixture.events()
  assert.equal(events.filter(event => event.type === 'initialize').length, 1, 'one persistent connection should serve all calls')
  assert.ok(events.filter(event => event.type === 'request' && event.method === 'prompts/list').length >= 3)
  assert.ok(events.some(event => event.type === 'prompt-get' && event.name === 'code_review'))
  assert.ok(events.some(event => event.type === 'resource-read' && event.uri === 'mock://binary'))
})

test('resource subscriptions refresh on notifications and stop after unsubscribe', async (t) => {
  const fixture = await createMockFixture(t)
  const plugin = mount(t, { servers: { mock: fixture.serverConfig } })

  // Cache reads require a subscription first.
  const noCache = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
  assert.equal(noCache.isError, true)
  assert.match(resultText(noCache), /No cached content for MCP resource "mock:\/\/status"/)

  const liveBefore = await plugin.callTool('mcp_resource_read', { uri: 'mock://status' })
  assert.equal(liveBefore.isError, false)
  assert.equal(parseJsonText(liveBefore.value).revision, 1)

  const subscribed = await plugin.callTool('mcp_resource_subscribe', { uri: 'mock://status' })
  assert.equal(subscribed.isError, false)
  assert.equal(subscribed.value.subscribed, true)
  assert.equal(subscribed.value.alreadySubscribed, false)
  assert.equal(subscribed.value.updateCount, 0)
  assert.equal(parseJsonText(subscribed.value).revision, 1)
  assert.match(resultText(subscribed), /^Subscribed to MCP resource mock:\/\/status on server "mock" \(updates refreshed so far: 0\)/)

  // Idempotent re-subscribe: no second server subscribe.
  const again = await plugin.callTool('mcp_resource_subscribe', { uri: 'mock://status' })
  assert.equal(again.isError, false)
  assert.equal(again.value.alreadySubscribed, true)
  assert.equal((await fixture.events()).filter(event => event.type === 'subscribe').length, 1)

  // A server-side state change produces notifications/resources/updated; the
  // plugin re-reads the resource and updates the cache.
  await fixture.writeState({ revision: 2, message: 'rev-2' })
  const cacheAfter2 = await waitFor(async () => {
    const result = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
    if (result.isError || result.value.updateCount < 1) return undefined
    return result.value
  }, { label: 'cache updateCount >= 1' })
  assert.equal(cacheAfter2.subscription.subscribed, true)
  assert.equal(cacheAfter2.updateCount, 1)
  assert.equal(parseJsonText(cacheAfter2).revision, 2)
  assert.equal(parseJsonText(cacheAfter2).message, 'rev-2')
  assert.equal(typeof cacheAfter2.lastNotificationAt, 'string')
  assert.ok(!Number.isNaN(Date.parse(cacheAfter2.lastNotificationAt)))
  assert.match(resultText(await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })), /Subscription: subscribed=true, updates=1/)

  // A live read is fresh but does not change the notification-refresh counter.
  const live2 = await plugin.callTool('mcp_resource_read', { uri: 'mock://status' })
  assert.equal(parseJsonText(live2.value).revision, 2)
  assert.equal(live2.value.subscription.subscribed, true)
  assert.equal(live2.value.subscription.updateCount, 1)
  const cacheStill1 = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
  assert.equal(cacheStill1.value.updateCount, 1)

  // A second change increments the refresh counter again.
  await fixture.writeState({ revision: 3, message: 'rev-3' })
  const cacheAfter3 = await waitFor(async () => {
    const result = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
    if (result.isError || result.value.updateCount < 2) return undefined
    return result.value
  }, { label: 'cache updateCount >= 2' })
  assert.equal(parseJsonText(cacheAfter3).revision, 3)

  const serversBefore = await plugin.callTool('mcp_extras_servers')
  assert.equal(serversBefore.value.servers[0].subscriptions.active, 1)
  assert.equal(serversBefore.value.servers[0].subscriptions.retired, 0)

  // Unsubscribe acknowledges with the server and freezes the cache.
  const unsubscribed = await plugin.callTool('mcp_resource_unsubscribe', { uri: 'mock://status' })
  assert.equal(unsubscribed.isError, false)
  assert.equal(unsubscribed.value.subscribed, false)
  assert.equal(unsubscribed.value.alreadyUnsubscribed, false)
  assert.equal(unsubscribed.value.updateCount, 2)
  assert.match(resultText(unsubscribed), /^Unsubscribed from MCP resource mock:\/\/status on server "mock" \(server acknowledged; 2 update\(s\) were refreshed while subscribed\)\./)

  const readsBeforeRev4 = (await fixture.events()).filter(event => event.type === 'resource-read' && event.uri === 'mock://status').length

  await fixture.writeState({ revision: 4, message: 'rev-4' })
  await waitFor(async () => {
    const events = await fixture.events()
    return events.find(event => event.type === 'state-change' && event.revision === 4)
  }, { label: 'mock state change to revision 4' })
  await sleep(300)

  // No notification, no refresh read, and the retired snapshot is unchanged.
  const eventsAfter = await fixture.events()
  assert.equal(eventsAfter.filter(event => event.type === 'notify' && event.revision === 4).length, 0)
  const readsAfterRev4 = eventsAfter.filter(event => event.type === 'resource-read' && event.uri === 'mock://status').length
  assert.equal(readsAfterRev4, readsBeforeRev4, 'unsubscribed resource must not be re-read')
  const cacheFrozen = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
  assert.equal(cacheFrozen.isError, false)
  assert.equal(cacheFrozen.value.updateCount, 2)
  assert.equal(cacheFrozen.value.subscription.subscribed, false)
  assert.equal(cacheFrozen.value.subscription.stale, undefined)
  assert.equal(parseJsonText(cacheFrozen.value).revision, 3)

  // Retired snapshot remains visible in server status.
  const serversAfter = await plugin.callTool('mcp_extras_servers')
  assert.equal(serversAfter.value.servers[0].subscriptions.active, 0)
  assert.equal(serversAfter.value.servers[0].subscriptions.retired, 1)

  // Repeated unsubscribe is a clean no-op.
  const noop = await plugin.callTool('mcp_resource_unsubscribe', { uri: 'mock://status' })
  assert.equal(noop.isError, false)
  assert.equal(noop.value.alreadyUnsubscribed, true)
  assert.match(resultText(noop), /nothing to cancel/)

  const status = statusEvents(await fixture.events())
  const subscribes = status.filter(event => event.type === 'subscribe')
  const unsubscribes = status.filter(event => event.type === 'unsubscribe')
  const notifies = status.filter(event => event.type === 'notify')
  assert.equal(subscribes.length, 1)
  assert.equal(unsubscribes.length, 1)
  assert.deepEqual(unsubscribes[0].active, [])
  assert.deepEqual(notifies.map(event => event.revision), [2, 3])
})

test('servers without prompts or resource subscriptions report clean capability errors', async (t) => {
  const nosub = await createMockFixture(t, { args: ['--no-subscribe'] })
  const noprompts = await createMockFixture(t, { args: ['--no-prompts'] })
  const plugin = mount(t, {
    servers: { nosub: nosub.serverConfig, noprompts: noprompts.serverConfig },
  })

  // Multiple servers require an explicit server argument.
  const missingServer = await plugin.callTool('mcp_prompt_list')
  assert.equal(missingServer.isError, true)
  assert.match(resultText(missingServer), /The "server" argument is required when multiple MCP servers are configured\. Choose one of: noprompts, nosub\./)

  const unknownServer = await plugin.callTool('mcp_prompt_list', { server: 'ghost' })
  assert.equal(unknownServer.isError, true)
  assert.match(resultText(unknownServer), /Unknown MCP server "ghost"\. Configured servers: noprompts, nosub\./)

  // nosub still serves prompts; subscribing is rejected before any network call.
  const nosubPrompts = await plugin.callTool('mcp_prompt_list', { server: 'nosub' })
  assert.equal(nosubPrompts.isError, false)
  assert.equal(nosubPrompts.value.prompts.length, 3)
  const nosubSubscribe = await plugin.callTool('mcp_resource_subscribe', { server: 'nosub', uri: 'mock://status' })
  assert.equal(nosubSubscribe.isError, true)
  assert.match(resultText(nosubSubscribe), /does not advertise resource subscriptions \(resources\.subscribe\)/)
  const nosubEvents = await nosub.events()
  assert.equal(nosubEvents.filter(event => event.type === 'request' && event.method === 'resources/subscribe').length, 0)

  // noprompts hides prompts but keeps resources.
  const noPromptList = await plugin.callTool('mcp_prompt_list', { server: 'noprompts' })
  assert.equal(noPromptList.isError, false)
  assert.equal(noPromptList.value.supported, false)
  assert.deepEqual(noPromptList.value.prompts, [])
  assert.match(resultText(noPromptList), /MCP server "noprompts" does not advertise prompts\./)
  const noPromptGet = await plugin.callTool('mcp_prompt_get', { server: 'noprompts', name: 'code_review' })
  assert.equal(noPromptGet.isError, true)
  assert.match(resultText(noPromptGet), /does not advertise prompts/)
  assert.equal((await noprompts.events()).filter(event => event.type === 'request' && String(event.method).startsWith('prompts/')).length, 0)

  const noPromptResources = await plugin.callTool('mcp_resource_list', { server: 'noprompts' })
  assert.equal(noPromptResources.isError, false)
  assert.equal(noPromptResources.value.items.length, 3)

  const servers = await plugin.callTool('mcp_extras_servers')
  const views = Object.fromEntries(servers.value.servers.map(server => [server.name, server]))
  assert.deepEqual(views.nosub.capabilities, { prompts: true, resources: true, subscribe: false })
  assert.deepEqual(views.noprompts.capabilities, { prompts: false, resources: true, subscribe: true })
})

test('stdio child environment drops ambient secrets and DSH_* but keeps explicit overrides', async (t) => {
  const overrides = {
    MCPX_PARENT_SECRET: 'parent-secret-value',
    MCPX_PARENT_API_KEY: 'parent-api-key-value',
    DSH_MCPX_TEST: 'dsh-value',
    MCPX_PARENT_VISIBLE: 'ok',
  }
  const previous = {}
  for (const [key, value] of Object.entries(overrides)) {
    previous[key] = process.env[key]
    process.env[key] = value
  }
  t.after(() => {
    for (const [key, oldValue] of Object.entries(previous)) {
      if (oldValue === undefined) delete process.env[key]
      else process.env[key] = oldValue
    }
  })

  const fixture = await createMockFixture(t)
  const plugin = mount(t, {
    servers: {
      mock: {
        ...fixture.serverConfig,
        env: {
          ...fixture.serverConfig.env,
          MOCK_VISIBLE: 'ok',
          MOCK_EXPLICIT: '1',
          MCPX_EXPLICIT_TOKEN: 'explicit-token-value',
        },
      },
    },
  })

  const report = await plugin.callTool('mcp_prompt_get', { name: 'env_report' })
  assert.equal(report.isError, false)
  const env = JSON.parse(report.value.messages[0].content.text)
  assert.equal(env.visible, true)
  assert.equal(env.explicit, true)
  assert.equal(env.parentVisible, true, 'non-sensitive ambient variables should still reach the child')
  assert.ok(env.sensitiveKeys.includes('MCPX_EXPLICIT_TOKEN'), 'explicit env overrides pass through')
  assert.equal(env.sensitiveKeys.includes('MCPX_PARENT_SECRET'), false)
  assert.equal(env.sensitiveKeys.includes('MCPX_PARENT_API_KEY'), false)
  assert.equal(env.dshKeys.includes('DSH_MCPX_TEST'), false)
})

test('subscription limits, argument validation, and disposal are enforced', async (t) => {
  const fixtureA = await createMockFixture(t)
  const fixtureB = await createMockFixture(t)
  const plugin = mount(t, {
    servers: { a: fixtureA.serverConfig, b: fixtureB.serverConfig },
    maxSubscriptions: 1,
  })

  const subscribed = await plugin.callTool('mcp_resource_subscribe', { server: 'a', uri: 'mock://status' })
  assert.equal(subscribed.isError, false)
  const overLimit = await plugin.callTool('mcp_resource_subscribe', { server: 'a', uri: 'mock://config' })
  assert.equal(overLimit.isError, true)
  assert.match(resultText(overLimit), /maxSubscriptions \(1\)/)
  assert.equal((await fixtureA.events()).filter(event => event.type === 'subscribe').length, 1)

  const unsubscribed = await plugin.callTool('mcp_resource_unsubscribe', { server: 'a', uri: 'mock://status' })
  assert.equal(unsubscribed.isError, false)
  const subscribedAgain = await plugin.callTool('mcp_resource_subscribe', { server: 'a', uri: 'mock://config' })
  assert.equal(subscribedAgain.isError, false)

  const servers = await plugin.callTool('mcp_extras_servers')
  const viewA = servers.value.servers.find(server => server.name === 'a')
  const viewB = servers.value.servers.find(server => server.name === 'b')
  assert.equal(viewA.subscriptions.active, 1)
  assert.equal(viewA.subscriptions.retired, 1)
  assert.equal(viewB.state, 'idle')
  assert.equal(viewB.subscriptions.active, 0)

  // Direct argument validation, bypassing model schema checks.
  const invalidCalls = [
    ['mcp_prompt_get', { name: '' }, /"name" is required/],
    ['mcp_prompt_get', { name: 'code_review', arguments: { code: 42 } }, /arguments\.code" must be a string/],
    ['mcp_prompt_get', { name: 'code_review', arguments: ['bad'] }, /"arguments" must be an object/],
    ['mcp_resource_read', { uri: 'mock://config', source: 'bogus' }, /"source" must be "live" or "cache"/],
    ['mcp_resource_read', { uri: '' }, /"uri" is required/],
    ['mcp_resource_list', { kind: 'bogus' }, /"kind" must be "resources" or "templates"/],
    ['mcp_resource_subscribe', { server: 'a' }, /"uri" is required/],
    ['mcp_resource_unsubscribe', { server: 'a', uri: '' }, /"uri" is required/],
    ['mcp_prompt_list', { cursor: 5 }, /"cursor" must be a string/],
    ['mcp_prompt_list', { server: 5 }, /"server" must be a string/],
  ]
  for (const [name, args, pattern] of invalidCalls) {
    const result = await plugin.callTool(name, args)
    assert.equal(result.isError, true, `${name} ${JSON.stringify(args)} should fail`)
    assert.match(resultText(result), pattern)
  }

  // Disposal removes tools and closes the stdio child.
  await plugin.dispose()
  assert.deepEqual(plugin.toolNames(), [])
  const shutdown = await waitFor(async () => {
    const events = await fixtureA.events()
    return events.find(event => event.type === 'shutdown')
  }, { label: 'mock server shutdown after plugin disposal' })
  assert.equal(shutdown.reason, 'stdin-closed')
})

test('connection failures are reported cleanly and do not hang', async (t) => {
  const plugin = mount(t, {
    connectTimeoutMs: 3000,
    servers: {
      broken: {
        transport: 'stdio',
        command: process.execPath,
        args: ['-e', 'process.exit(7)'],
      },
    },
  })
  const started = Date.now()
  const result = await plugin.callTool('mcp_prompt_list')
  const elapsed = Date.now() - started
  assert.equal(result.isError, true)
  assert.match(resultText(result), /MCP server "broken" connection failed:/)
  assert.ok(elapsed < 5000, `connection failure took too long: ${elapsed}ms`)

  const servers = await plugin.callTool('mcp_extras_servers')
  assert.equal(servers.value.servers[0].state, 'failed')
  assert.match(servers.value.servers[0].lastError, /connection|closed|exit/i)
  assert.match(resultText(servers), /lastError=/)
})

test('empty server configuration registers no tools and logs a warning', async (t) => {
  const plugin = mount(t, { servers: {} })
  assert.deepEqual(plugin.toolNames(), [])
  assert.ok(plugin.logs.some(entry => entry.level === 'warn' && /no MCP servers configured/.test(entry.text)))
  await plugin.dispose()
})

test('unknown tool or disconnected operations surface bounded errors', async (t) => {
  const dir = await makeTempDir(t)
  const plugin = mount(t, {
    requestTimeoutMs: 500,
    servers: {
      missing: {
        transport: 'stdio',
        command: `${dir}/does-not-exist-mcp-server`,
      },
    },
  })
  const result = await plugin.callTool('mcp_prompt_list', { server: 'missing' })
  assert.equal(result.isError, true)
  assert.match(resultText(result), /MCP server "missing" connection failed:/)
  assert.ok(resultText(result).length < 2500)
})

test('connection loss marks subscriptions stale; the next call reconnects and resubscribe clears the retired record', async (t) => {
  const fixture = await createMockFixture(t)
  const plugin = mount(t, { servers: { mock: fixture.serverConfig } })

  const subscribed = await plugin.callTool('mcp_resource_subscribe', { uri: 'mock://status' })
  assert.equal(subscribed.isError, false)
  const firstStartup = (await fixture.events()).find(event => event.type === 'startup')
  assert.ok(Number.isInteger(firstStartup?.pid), 'mock server startup event should include its pid')

  process.kill(firstStartup.pid, 'SIGTERM')

  const stale = await waitFor(async () => {
    const result = await plugin.callTool('mcp_resource_read', { uri: 'mock://status', source: 'cache' })
    if (result.isError || result.value.subscription?.stale !== true) return undefined
    return result.value
  }, { label: 'subscription marked stale after mock server exit' })
  assert.equal(stale.subscription.subscribed, false)
  assert.equal(stale.subscription.staleReason, 'connection closed')
  assert.equal(stale.updateCount, 0)

  const servers = await plugin.callTool('mcp_extras_servers')
  assert.equal(servers.value.servers[0].state, 'closed')
  assert.equal(servers.value.servers[0].subscriptions.active, 0)
  assert.equal(servers.value.servers[0].subscriptions.retired, 1)

  // The next operation lazily reconnects; the stale subscription is not re-established automatically.
  const prompts = await plugin.callTool('mcp_prompt_list')
  assert.equal(prompts.isError, false)
  assert.equal(prompts.value.prompts.length, 3)
  const startups = (await fixture.events()).filter(event => event.type === 'startup')
  assert.equal(startups.length, 2, 'a new mock server process should serve the reconnected call')

  const resubscribed = await plugin.callTool('mcp_resource_subscribe', { uri: 'mock://status' })
  assert.equal(resubscribed.isError, false)
  assert.equal(resubscribed.value.updateCount, 0)
  assert.equal(resubscribed.value.subscription.stale, undefined)
  assert.equal(resubscribed.value.subscription.subscribed, true)
  const after = await plugin.callTool('mcp_extras_servers')
  assert.equal(after.value.servers[0].state, 'connected')
  assert.equal(after.value.servers[0].subscriptions.active, 1)
  assert.equal(after.value.servers[0].subscriptions.retired, 0)
})

test('stdio stderr bursts are drained without breaking the protocol', async (t) => {
  const fixture = await createMockFixture(t, { args: ['--stderr-noise'] })
  const plugin = mount(t, { servers: { mock: fixture.serverConfig } })
  const prompts = await plugin.callTool('mcp_prompt_list')
  assert.equal(prompts.isError, false)
  assert.equal(prompts.value.prompts.length, 3)
  const config = await plugin.callTool('mcp_resource_read', { uri: 'mock://config' })
  assert.equal(config.isError, false)
})
