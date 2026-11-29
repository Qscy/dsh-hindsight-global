import assert from 'node:assert/strict'
import test from 'node:test'

import { HindsightError, bankUrl, listMentalModels, recall, request, testConnection } from '../lib/hindsight.js'

const config = { apiUrl: 'https://hindsight.qsc.ink/agent/', bank: 'coding-agent::global' }

function withFetch(handler, run) {
  const original = globalThis.fetch
  globalThis.fetch = handler
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original
    })
}

test('bankUrl normalizes the base and encodes the bank', () => {
  assert.equal(bankUrl(config, '/stats'), 'https://hindsight.qsc.ink/agent/v1/default/banks/coding-agent%3A%3Aglobal/stats')
  assert.equal(bankUrl({ apiUrl: 'http://x.test', bank: 'a/b' }, ''), 'http://x.test/v1/default/banks/a%2Fb')
})

test('request sends the bearer token and parses JSON', async () => {
  let seen = null
  await withFetch(
    async (url, init) => {
      seen = { url, init }
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    },
    async () => {
      const data = await request(config, 'secret-token', '/stats')
      assert.deepEqual(data, { ok: true })
    },
  )
  assert.equal(seen.url, 'https://hindsight.qsc.ink/agent/v1/default/banks/coding-agent%3A%3Aglobal/stats')
  assert.equal(seen.init.headers.Authorization, 'Bearer secret-token')
  assert.equal(seen.init.method, 'GET')
})

test('request maps authentication failures to a typed error', async () => {
  await withFetch(
    async () => new Response(JSON.stringify({ detail: 'invalid token' }), { status: 401 }),
    async () => {
      await assert.rejects(
        () => request(config, 'bad', '/stats'),
        (error) => {
          assert.equal(error instanceof HindsightError, true)
          assert.equal(error.code, 'unauthorized')
          assert.equal(error.status, 401)
          assert.equal(error.message, 'invalid token')
          return true
        },
      )
    },
  )
})

test('request turns an expired deadline into a timeout error', async () => {
  await withFetch(
    (url, init) =>
      new Promise((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }),
    async () => {
      await assert.rejects(
        () => request(config, 't', '/stats', { timeoutMs: 500 }),
        (error) => {
          assert.equal(error.code, 'timeout')
          return true
        },
      )
    },
  )
})

test('recall posts a bounded query and returns results', async () => {
  let body = null
  await withFetch(
    async (url, init) => {
      body = JSON.parse(init.body)
      return new Response(JSON.stringify({ results: [{ text: '记忆' }] }), { status: 200 })
    },
    async () => {
      const results = await recall(config, 't', 'query', { limit: 99 })
      assert.deepEqual(results, [{ text: '记忆' }])
    },
  )
  assert.equal(body.limit, 20)
  assert.equal(body.query, 'query')
})

test('listMentalModels asks for content detail', async () => {
  let url = ''
  await withFetch(
    async (target) => {
      url = String(target)
      return new Response(JSON.stringify({ items: [{ id: 'm', content: '# x' }] }), { status: 200 })
    },
    async () => {
      const items = await listMentalModels(config, 't', { limit: 3 })
      assert.equal(items.length, 1)
    },
  )
  assert.match(url, /\/mental-models\?detail=content&limit=3$/)
})

test('testConnection reports latency and stats, and never throws', async () => {
  await withFetch(
    async () => new Response(JSON.stringify({ total_memories: 12 }), { status: 200 }),
    async () => {
      const result = await testConnection(config, 't')
      assert.equal(result.ok, true)
      assert.equal(result.stats.totalMemories, 12)
      assert.equal(typeof result.latencyMs, 'number')
    },
  )
  await withFetch(
    async () => {
      throw new Error('offline')
    },
    async () => {
      const result = await testConnection(config, 't')
      assert.equal(result.ok, false)
      assert.equal(result.code, 'network_error')
    },
  )
})
