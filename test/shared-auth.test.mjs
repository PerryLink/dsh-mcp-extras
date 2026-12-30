import test from 'node:test'
import assert from 'node:assert/strict'
import { discoverSharedManagerServers, resolveSharedManagerAuth } from '../index.js'

test('discoverSharedManagerServers reads server metadata from official ctx.mcpManager', () => {
  const fakeCtx = {
    get(key) {
      if (key === 'mcpManager') {
        return {
          listServers: () => [
            { name: 'github', transport: 'streamable-http', url: 'https://mcp.example.invalid/gh', oauth: true },
            { name: 'local-fs', transport: 'stdio' },
          ],
        }
      }
      return undefined
    },
  }

  const servers = discoverSharedManagerServers(fakeCtx)
  assert.equal(servers.length, 2)
  assert.equal(servers[0].name, 'github')
  assert.equal(servers[0].hasOAuth, true)
  assert.equal(servers[1].hasOAuth, false)
})

test('resolveSharedManagerAuth reuses official OAuth token without leaking secret in summary', async () => {
  const secretToken = 'oauth-access-token-secret-xyz'
  const fakeCtx = {
    mcpManager: {
      async getAccessToken(name) {
        return name === 'github' ? secretToken : null
      },
    },
  }

  const res = await resolveSharedManagerAuth(fakeCtx, 'github', { 'X-Custom': '1' })
  assert.equal(res.source, 'mcpManager-oauth')
  assert.equal(res.headers.Authorization, `Bearer ${secretToken}`)
  assert.equal(res.headers['X-Custom'], '1')
  assert.doesNotMatch(res.redactedSummary, /oauth-access-token-secret-xyz/)
})

test('resolveSharedManagerAuth hydrates ${credential:REF} via keyseam/credentials and falls back cleanly', async () => {
  const fakeCtx = {
    keyseam: {
      async hydrateRef({ ref, confirmed }) {
        if (confirmed && ref === '${credential:mcp/docs}') return { value: 'hydrated-token-123' }
        return null
      },
    },
  }

  const res = await resolveSharedManagerAuth(fakeCtx, 'docs', {
    Authorization: 'Bearer ${credential:mcp/docs}',
  })
  assert.equal(res.source, 'credentials-ref')
  assert.equal(res.headers.Authorization, 'Bearer hydrated-token-123')
  assert.doesNotMatch(res.redactedSummary, /hydrated-token-123/)

  const fallback = await resolveSharedManagerAuth(null, 'plain', {})
  assert.equal(fallback.source, 'none')
})
