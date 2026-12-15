import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'

import { resolveConfig, serverNames, CONFIG_DEFAULTS } from '../src/config.js'
import { McpExtrasConfigError, McpExtrasError, describeError } from '../src/errors.js'
import { buildChildEnv, collectSecrets, createRedactor, scrubParentEnv } from '../src/env.js'
import { assertRequestUrlAllowed, createGuardedFetch, isLoopbackHostname, validateHttpUrl } from '../src/http.js'
import {
  boundRenderer,
  clipText,
  projectPrompt,
  projectPromptResult,
  projectResource,
  projectResourceContents,
  projectResourceTemplate,
  renderPromptGet,
  renderPromptList,
  renderResourceList,
  renderResourceRead,
  renderServers,
  renderSubscribe,
  renderUnsubscribe,
} from '../src/render.js'

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------

test('resolveConfig accepts stdio and HTTP servers and applies defaults', () => {
  const config = resolveConfig({
    servers: {
      local: { transport: 'stdio', command: 'node', args: ['server.js'], env: { FOO: 'bar' }, cwd: '/tmp' },
      remote: {
        transport: 'streamable-http',
        url: 'https://mcp.example.com/mcp',
        headers: { Authorization: 'Bearer secret-token' },
      },
      loopback: { transport: 'streamable-http', url: 'http://127.0.0.1:3000/mcp' },
    },
  })
  assert.equal(config.servers.size, 3)
  assert.equal(config.connectTimeoutMs, CONFIG_DEFAULTS.connectTimeoutMs)
  assert.equal(config.requestTimeoutMs, 30_000)
  assert.equal(config.maxSubscriptions, 16)
  assert.equal(config.maxResultChars, 30_000)
  assert.equal(config.promptSection, true)
  assert.equal(config.allowInsecureHttp, false)

  const local = config.servers.get('local')
  assert.deepEqual(local.args, ['server.js'])
  assert.deepEqual(local.env, { FOO: 'bar' })
  assert.equal(local.cwd, '/tmp')

  const remote = config.servers.get('remote')
  assert.equal(remote.url.href, 'https://mcp.example.com/mcp')
  assert.deepEqual(remote.headers, { Authorization: 'Bearer secret-token' })
  assert.equal(remote.allowInsecure, false)

  const loopback = config.servers.get('loopback')
  assert.equal(loopback.url.hostname, '127.0.0.1')
  assert.equal(loopback.allowInsecure, false)
  assert.deepEqual(serverNames(config), ['local', 'loopback', 'remote'])
})

test('resolveConfig is idle with no servers and tolerates undefined config', () => {
  assert.equal(resolveConfig(undefined).servers.size, 0)
  assert.equal(resolveConfig({}).servers.size, 0)
  assert.equal(resolveConfig({ servers: {} }).servers.size, 0)
})

test('resolveConfig rejects malformed configuration with named paths', () => {
  const cases = [
    [123, /plugin config must be an object/],
    [[], /plugin config must be an object/],
    [{ bogus: true }, /unknown option "bogus"/],
    [{ servers: [] }, /servers must be an object/],
    [{ servers: { 'bad name!': { transport: 'stdio', command: 'node' } } }, /server name "bad name!" must match/],
    [{ servers: { a: { command: 'node' } } }, /servers\.a\.transport must be "stdio" or "streamable-http"/],
    [{ servers: { a: { transport: 'websocket' } } }, /transport must be "stdio" or "streamable-http"/],
    [{ servers: { a: { transport: 'stdio' } } }, /servers\.a\.command must be a non-empty string/],
    [{ servers: { a: { transport: 'stdio', command: 'node', url: 'https://x' } } }, /servers\.a\.url is not supported for stdio/],
    [{ servers: { a: { transport: 'stdio', command: 'node', args: ['ok', 2] } } }, /servers\.a\.args\[1\] must be a string/],
    [{ servers: { a: { transport: 'stdio', command: 'node', env: { FOO: 2 } } } }, /servers\.a\.env\.FOO must be a string/],
    [{ servers: { a: { transport: 'streamable-http', command: 'node', url: 'https://x' } } }, /servers\.a\.command is not supported for streamable-http/],
    [{ servers: { a: { transport: 'streamable-http', url: 'http://mcp.example.com/mcp' } } }, /cleartext http for non-loopback host "mcp\.example\.com"/],
    [{ servers: { a: { transport: 'streamable-http', url: 'https://user:pass@mcp.example.com/mcp' } } }, /embedded credentials/],
    [{ servers: { a: { transport: 'streamable-http', url: 'ftp://example.com/mcp' } } }, /must use https:\/\/ or http:\/\//],
    [{ servers: { a: { transport: 'streamable-http', url: 'https://x', headers: { 'bad header': 'v' } } } }, /invalid HTTP header name/],
    [{ servers: { a: { transport: 'streamable-http', url: 'https://x', headers: { 'X-Test': 'a\nb' } } } }, /must not contain CR, LF, or NUL/],
    [{ connectTimeoutMs: 0 }, /connectTimeoutMs must be a positive finite number/],
    [{ requestTimeoutMs: 'fast' }, /requestTimeoutMs must be a positive finite number/],
    [{ closeTimeoutMs: 10_000_000 }, /closeTimeoutMs must be a positive finite number no greater than 600000/],
    [{ maxSubscriptions: 1.5 }, /maxSubscriptions must be an integer/],
    [{ maxListPages: 0 }, /maxListPages must be a positive finite number/],
    [{ allowInsecureHttp: 'yes' }, /allowInsecureHttp must be true or false/],
    [{ promptSection: 1 }, /promptSection must be true or false/],
  ]
  for (const [raw, pattern] of cases) {
    assert.throws(() => resolveConfig(raw), error => {
      assert.ok(error instanceof McpExtrasConfigError, `expected config error, got ${error}`)
      assert.match(error.message, pattern)
      return true
    })
  }
})

test('resolveConfig allows cleartext HTTP only with explicit opt-in', () => {
  const globalOptIn = resolveConfig({
    allowInsecureHttp: true,
    servers: { internal: { transport: 'streamable-http', url: 'http://mcp.internal.lan:3000/mcp' } },
  })
  assert.equal(globalOptIn.servers.get('internal').allowInsecure, true)

  const perServer = resolveConfig({
    servers: {
      internal: {
        transport: 'streamable-http',
        url: 'http://mcp.internal.lan:3000/mcp',
        allowInsecureHttp: true,
      },
    },
  })
  assert.equal(perServer.servers.get('internal').allowInsecure, true)
})

// ---------------------------------------------------------------------------
// Environment scrub, redaction, errors
// ---------------------------------------------------------------------------

test('scrubParentEnv follows DSH sensitive/DSH_ rules', () => {
  const scrubbed = scrubParentEnv({
    PATH: '/usr/bin',
    HOME: '/home/tester',
    NORMAL: 'visible',
    API_KEY: 'k',
    db_password: 'p',
    MY_SECRET: 's',
    SOME_TOKEN: 't',
    DSH_PROFILE: 'web',
    dsh_lower: 'x',
    URL: 'https://example.test',
  })
  assert.deepEqual(scrubbed, {
    PATH: '/usr/bin',
    HOME: '/home/tester',
    NORMAL: 'visible',
    URL: 'https://example.test',
  })
})

test('buildChildEnv merges explicit overrides after the scrub', () => {
  const env = buildChildEnv({ NORMAL: 'overridden', MCPX_EXPLICIT_TOKEN: 'explicit' }, {
    PATH: '/bin',
    NORMAL: 'parent',
    PARENT_SECRET: 'hidden',
    DSH_FACT: 'hidden',
  })
  assert.deepEqual(env, {
    PATH: '/bin',
    NORMAL: 'overridden',
    MCPX_EXPLICIT_TOKEN: 'explicit',
  })
})

test('redactor replaces configured secrets longest-first and ignores short values', () => {
  const redact = createRedactor(['supersecret-token', 'secret', 'abc', ''])
  assert.equal(
    redact('failed with supersecret-token and secret and abc'),
    'failed with [redacted] and [redacted] and abc',
  )
  assert.equal(createRedactor([])('unchanged'), 'unchanged')
})

test('collectSecrets gathers stdio env and HTTP header values', () => {
  const secrets = collectSecrets([
    { transport: 'stdio', env: { A_TOKEN: 'env-secret', PLAIN: 'plain-value' } },
    { transport: 'streamable-http', headers: { Authorization: 'Bearer header-secret' } },
  ])
  assert.deepEqual(secrets.sort(), ['Bearer header-secret', 'env-secret', 'plain-value'])
})

test('describeError is bounded and redacted', () => {
  const redact = createRedactor(['topsecret'])
  const error = new Error(`boom topsecret ${'x'.repeat(5000)}`)
  const text = describeError(error, redact)
  assert.match(text, /^boom \[redacted\]/)
  assert.ok(text.length < 2200, `expected bounded message, got ${text.length}`)
  assert.match(text, /error truncated/)

  assert.equal(describeError('plain\ntext'), 'plain text')
  assert.equal(describeError({ code: 'X' }), '{"code":"X"}')
})

// ---------------------------------------------------------------------------
// Rendering and projection
// ---------------------------------------------------------------------------

test('clipText and projections keep binary payloads out of model output', () => {
  assert.deepEqual(clipText('short', 10), { text: 'short', truncated: false, originalLength: 5 })
  const clipped = clipText('abcdefghij', 6)
  assert.equal(clipped.truncated, true)
  assert.match(clipped.text, /truncated 4 characters/)

  const prompt = projectPromptResult({
    description: 'Demo',
    messages: [
      { role: 'user', content: { type: 'text', text: 'hello' } },
      { role: 'assistant', content: { type: 'image', mimeType: 'image/png', data: 'AAAA'.repeat(50) } },
      { role: 'user', content: { type: 'resource', resource: { uri: 'mock://x', mimeType: 'text/plain', text: 'embedded' } } },
      { role: 'user', content: { type: 'resource', resource: { uri: 'mock://bin', mimeType: 'application/octet-stream', blob: 'BBBB'.repeat(30) } } },
    ],
  }, 5_000)
  assert.equal(prompt.description, 'Demo')
  assert.equal(prompt.messages[0].content.text, 'hello')
  assert.equal(prompt.messages[1].content.dataOmitted, true)
  assert.equal(prompt.messages[1].content.base64Length, 200)
  assert.equal(prompt.messages[2].content.resource.kind, 'text')
  assert.equal(prompt.messages[3].content.resource.kind, 'binary')
  assert.equal(JSON.stringify(prompt).includes('BBBB'), false)

  const resources = projectResourceContents([
    { uri: 'mock://text', mimeType: 'text/plain', text: 'hello' },
    { uri: 'mock://bin', mimeType: 'application/octet-stream', blob: 'CCCC'.repeat(10) },
  ], 5_000)
  assert.equal(resources.contents[0].kind, 'text')
  assert.equal(resources.contents[1].kind, 'binary')
  assert.equal(resources.contents[1].binary.base64Length, 40)
  assert.equal(resources.contents[1].binary.approxBytes, 30)
  assert.equal(JSON.stringify(resources).includes('CCCC'), false)
})

test('projections enforce the text budget and mark truncation', () => {
  const resources = projectResourceContents([{ uri: 'mock://big', text: 'z'.repeat(200) }], 120)
  assert.equal(resources.truncated, true)
  assert.ok(resources.contents[0].text.length <= 120)

  const prompts = projectPromptResult({
    messages: [
      { role: 'user', content: { type: 'text', text: 'a'.repeat(50) } },
      { role: 'user', content: { type: 'text', text: 'b'.repeat(50) } },
    ],
  }, 30)
  assert.equal(prompts.truncated, true)
  assert.equal(JSON.stringify(prompts).includes('b'.repeat(50)), false)
})

test('projectPrompt and projectResource keep only safe public fields', () => {
  assert.deepEqual(projectPrompt({
    name: 'p', title: 'P', description: 'D', arguments: [{ name: 'x', required: true }, { name: 'y' }], _meta: { secret: 'no' },
  }), {
    name: 'p', title: 'P', description: 'D', arguments: [{ name: 'x', required: true }, { name: 'y', required: false }],
  })
  assert.deepEqual(projectResource({ uri: 'mock://a', name: 'a', mimeType: 'text/plain', size: 3, _meta: { x: 1 } }), {
    uri: 'mock://a', name: 'a', mimeType: 'text/plain',
  })
  assert.deepEqual(projectResourceTemplate({ uriTemplate: 'mock://{id}', name: 't', title: 'T' }), {
    uriTemplate: 'mock://{id}', name: 't', title: 'T',
  })
})

test('renderers produce bounded, readable tool text', () => {
  const promptList = renderPromptList({}, {
    server: 'mock',
    supported: true,
    prompts: [{ name: 'code_review', title: 'Code review', description: 'Review code', arguments: [{ name: 'code', required: true, description: 'Source' }] }],
  })
  assert.match(promptList, /MCP prompts from server "mock" \(1\)/)
  assert.match(promptList, /code_review — Code review: Review code\. Arguments: code\* \(Source\)\./)
  assert.equal(renderPromptList({}, { server: 'mock', supported: false, prompts: [] }), 'MCP server "mock" does not advertise prompts.')

  const promptGet = renderPromptGet({ name: 'deploy_checklist' }, {
    server: 'mock',
    name: 'deploy_checklist',
    description: 'Checklist',
    messages: [
      { role: 'user', content: { type: 'text', text: 'Prepare deployment.' } },
      { role: 'assistant', content: { type: 'text', text: '1. Test\n2. Deploy' } },
    ],
    truncated: false,
  })
  assert.match(promptGet, /--- user ---\nPrepare deployment\./)
  assert.match(promptGet, /--- assistant ---\n1\. Test\n2\. Deploy/)

  const resourceList = renderResourceList({}, {
    server: 'mock',
    kind: 'resources',
    supported: true,
    items: [{ uri: 'mock://config', name: 'config', title: 'Config', mimeType: 'application/json', description: 'Static' }],
  })
  assert.match(resourceList, /MCP resources from server "mock" \(1\)/)
  assert.match(resourceList, /mock:\/\/config — config \(Config\) \[application\/json\]: Static/)
  const templateList = renderResourceList({}, {
    server: 'mock',
    kind: 'templates',
    supported: true,
    items: [{ uriTemplate: 'mock://items/{id}', name: 'item', mimeType: 'application/json' }],
  })
  assert.match(templateList, /MCP resource templates from server "mock" \(1\)/)
  assert.match(templateList, /mock:\/\/items\/\{id\} — item \[application\/json\]/)

  const cacheRead = renderResourceRead({}, {
    server: 'mock',
    uri: 'mock://status',
    source: 'cache',
    truncated: false,
    contents: [{ uri: 'mock://status', mimeType: 'application/json', kind: 'text', text: '{"revision":2}' }],
    subscription: { subscribed: true, updateCount: 1, lastNotificationAt: '2026-01-01T00:00:00.000Z', lastUpdatedAt: '2026-01-01T00:00:01.000Z' },
  })
  assert.match(cacheRead, /source: cache/)
  assert.match(cacheRead, /Subscription: subscribed=true, updates=1, lastNotificationAt=/)
  assert.match(cacheRead, /\{"revision":2\}/)

  const binaryRead = renderResourceRead({}, {
    server: 'mock',
    uri: 'mock://binary',
    source: 'live',
    contents: [{ uri: 'mock://binary', mimeType: 'application/octet-stream', kind: 'binary', binary: { base64Length: 12, approxBytes: 9 } }],
  })
  assert.match(binaryRead, /\[binary content omitted: 9 bytes, 12 base64 characters\]/)

  const subscribe = renderSubscribe({}, {
    server: 'mock', uri: 'mock://status', alreadySubscribed: false, updateCount: 0,
    subscription: { subscribed: true, updateCount: 0 },
    contents: [{ uri: 'mock://status', kind: 'text', text: '{"revision":1}' }],
  })
  assert.match(subscribe, /^Subscribed to MCP resource mock:\/\/status on server "mock"/)
  assert.match(subscribe, /re-reads the resource whenever the server sends notifications\/resources\/updated/)

  assert.match(renderUnsubscribe({}, { server: 'mock', uri: 'mock://status', updateCount: 3 }), /^Unsubscribed from MCP resource mock:\/\/status on server "mock"/)
  assert.equal(renderUnsubscribe({}, { server: 'mock', uri: 'mock://status', alreadyUnsubscribed: true }), 'No active subscription for MCP resource mock://status on server "mock"; nothing to cancel.')

  const servers = renderServers({}, {
    servers: [
      { name: 'idle', transport: 'stdio', state: 'idle', capabilities: { prompts: null, resources: null, subscribe: null }, subscriptions: { active: 0, retired: 0 } },
      { name: 'mock', transport: 'stdio', state: 'connected', capabilities: { prompts: true, resources: true, subscribe: true }, subscriptions: { active: 1, retired: 0 } },
    ],
  })
  assert.match(servers, /- idle \[stdio, idle\]: capabilities=unknown \(not connected yet\)/)
  assert.match(servers, /- mock \[stdio, connected\]: prompts=yes, resources=yes, subscribe=yes; subscriptions active=1, previously subscribed=0/)

  const block = boundRenderer(renderPromptList, 12)({}, { server: 'mock', supported: true, prompts: [{ name: 'x' }] })
  assert.equal(block[0].type, 'text')
  assert.match(block[0].text, /truncated/)
})

// ---------------------------------------------------------------------------
// HTTP guards
// ---------------------------------------------------------------------------

test('validateHttpUrl and assertRequestUrlAllowed enforce scheme, loopback, and credential rules', () => {
  assert.equal(isLoopbackHostname('localhost'), true)
  assert.equal(isLoopbackHostname('127.0.0.1'), true)
  assert.equal(isLoopbackHostname('[::1]'), true)
  assert.equal(isLoopbackHostname('example.com'), false)

  assert.doesNotThrow(() => validateHttpUrl('https://mcp.example.com/mcp', { path: 'servers.a.url' }))
  assert.doesNotThrow(() => validateHttpUrl('http://localhost:3000/mcp', { path: 'servers.a.url' }))
  assert.throws(() => validateHttpUrl('http://mcp.example.com/mcp', { path: 'servers.a.url' }), /cleartext http/)
  assert.doesNotThrow(() => validateHttpUrl('http://mcp.example.com/mcp', { path: 'servers.a.url', allowInsecureHttp: true }))
  assert.throws(() => validateHttpUrl('https://u:p@example.com/mcp', { path: 'servers.a.url' }), /embedded credentials/)
  assert.throws(() => validateHttpUrl('ws://example.com/mcp', { path: 'servers.a.url' }), /must use https/)
  assert.throws(() => validateHttpUrl('not a url', { path: 'servers.a.url' }), /not a valid URL/)

  assert.doesNotThrow(() => assertRequestUrlAllowed(new URL('http://127.0.0.1:9/mcp'), { serverName: 's', allowInsecure: false }))
  assert.throws(() => assertRequestUrlAllowed(new URL('http://example.com/mcp'), { serverName: 's', allowInsecure: false }), /refused cleartext http/)
  assert.throws(() => assertRequestUrlAllowed(new URL('ftp://example.com/x'), { serverName: 's', allowInsecure: false }), /refused non-HTTP URL scheme/)
  assert.throws(() => assertRequestUrlAllowed(new URL('https://u:p@example.com/x'), { serverName: 's', allowInsecure: false }), /embedded credentials/)
})

test('guardedFetch refuses redirects, non-loopback cleartext, and oversized bodies', async (t) => {
  const server = createServer((request, response) => {
    if (request.url === '/redirect') {
      response.writeHead(302, { location: 'http://example.com/elsewhere' })
      response.end()
    } else if (request.url === '/declared-big') {
      response.writeHead(200, { 'content-type': 'text/plain', 'content-length': '500' })
      response.end('x'.repeat(500))
    } else if (request.url === '/stream-big') {
      response.writeHead(200, { 'content-type': 'text/plain' })
      response.write('y'.repeat(60))
      response.write('y'.repeat(60))
      response.end()
    } else if (request.url === '/ok') {
      response.writeHead(200, { 'content-type': 'application/json' })
      response.end(JSON.stringify({ ok: true }))
    } else {
      response.writeHead(404)
      response.end()
    }
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const { port } = server.address()
  const base = `http://127.0.0.1:${port}`

  const guarded = createGuardedFetch({ serverName: 'mock-http', allowInsecure: false, maxResponseBytes: 100 })

  await assert.rejects(() => guarded(`${base}/redirect`), /redirects are refused/)
  await assert.rejects(() => guarded(`${base}/declared-big`), /above maxResponseBytes \(100\)/)
  const streamed = await guarded(`${base}/stream-big`)
  await assert.rejects(() => streamed.text(), /exceeded maxResponseBytes \(100\)/)
  const ok = await guarded(`${base}/ok`)
  assert.deepEqual(await ok.json(), { ok: true })

  let called = false
  const offline = createGuardedFetch({
    serverName: 'mock-http',
    allowInsecure: false,
    maxResponseBytes: 100,
    fetchImpl: async () => {
      called = true
      throw new Error('must not be called')
    },
  })
  await assert.rejects(() => offline('http://example.com/mcp'), /refused cleartext http/)
  assert.equal(called, false)
})

test('McpExtrasError exposes a stable name, code, and cause', () => {
  const cause = new Error('root cause')
  const error = new McpExtrasError('outer', 'MCP_EXTRAS_TEST', { cause })
  assert.equal(error.name, 'McpExtrasError')
  assert.equal(error.code, 'MCP_EXTRAS_TEST')
  assert.equal(error.cause, cause)
  assert.equal(error.message, 'outer')
})
