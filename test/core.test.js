import assert from 'node:assert/strict'
import test from 'node:test'

import {
  CORE_PAGES,
  corePageViews,
  ensureCore,
  isCoreModel,
  resetCoreMigration,
  resetCoreState,
  withTimeout,
} from '../lib/core.js'

const config = { apiUrl: 'https://hindsight.example/agent/', bank: 'coding-agent::global' }
const TOKEN = 'test-token'
const MODELS_URL = '/v1/default/banks/coding-agent%3A%3Aglobal/mental-models'

function withFetch(handler, run) {
  const original = globalThis.fetch
  globalThis.fetch = handler
  return Promise.resolve()
    .then(run)
    .finally(() => {
      globalThis.fetch = original
      resetCoreState()
    })
}

/** A bank that starts empty and grows when a mental model is POSTed. */
function makeBank({ failWith = null, preloaded = [] } = {}) {
  const pages = preloaded.slice()
  const calls = { list: 0, create: [], retain: 0, patch: [] }
  // A missing bank answers 404 for every bank-scoped path until the first
  // memory write creates it server-side.
  let bankExists = failWith !== 404
  const handler = async (url, init = {}) => {
    const method = init.method ?? 'GET'
    const pathname = new URL(url).pathname
    // The memory write is what creates a missing bank, so it is allowed first.
    if (pathname.endsWith('/memories') && method === 'POST') {
      calls.retain += 1
      bankExists = true
      return new Response(JSON.stringify({ operation_id: 'op' }), { status: 200 })
    }
    if (!bankExists) return new Response(JSON.stringify({ detail: 'bank not found' }), { status: 404 })
    if (failWith && failWith !== 404) return new Response(JSON.stringify({ detail: 'nope' }), { status: failWith })
    if (pathname.includes('/mental-models/') && method === 'PATCH') {
      const id = decodeURIComponent(pathname.split('/mental-models/')[1])
      const body = JSON.parse(init.body)
      calls.patch.push({ id, body })
      const page = pages.find((item) => item.id === id)
      if (page) page.source_query = body.source_query
      return new Response(JSON.stringify({ ok: true }), { status: 200 })
    }
    if (pathname.endsWith('/mental-models') && method === 'GET') {
      calls.list += 1
      return new Response(JSON.stringify({ items: pages }), { status: 200 })
    }
    if (pathname.endsWith('/mental-models') && method === 'POST') {
      const body = JSON.parse(init.body)
      calls.create.push(body.id)
      if (pages.some((page) => page.id === body.id)) {
        return new Response(JSON.stringify({ detail: 'duplicate id' }), { status: 409 })
      }
      pages.push({ id: body.id, name: body.name, content: '# 已生成\n- 由服务端生成' })
      return new Response(JSON.stringify({ operation_id: 'op-create' }), { status: 200 })
    }
    return new Response(JSON.stringify({ detail: 'unexpected ' + method + ' ' + url }), { status: 500 })
  }
  return { handler, calls, pages }
}

test('corePageViews falls back to the built-in seed before generation', () => {
  const views = corePageViews([])
  assert.equal(views.length, CORE_PAGES.length)
  assert.equal(views[0].exists, false)
  assert.equal(views[0].generated, false)
  assert.equal(views[0].text, CORE_PAGES[0].seed)
  assert.equal(views[1].text, CORE_PAGES[1].seed)
})

test('corePageViews prefers server content and keeps the id order', () => {
  const views = corePageViews([
    { id: 'core:editing-standards', name: '编辑与编码规范', content: '  服务端内容  ' },
    { id: 'other', name: '无关模型', content: 'x' },
  ])
  assert.equal(views[0].id, 'core:user-preferences')
  assert.equal(views[0].exists, false)
  assert.equal(views[1].generated, true)
  assert.equal(views[1].text, '服务端内容')
  assert.equal(isCoreModel({ id: 'core:editing-standards' }), true)
  assert.equal(isCoreModel({ name: ' 用户偏好与对话风格 ' }), true)
  assert.equal(isCoreModel({ id: 'other' }), false)
})

test('ensureCore never touches the network without a token', async () => {
  await withFetch(
    async () => {
      throw new Error('fetch must not run')
    },
    async () => {
      const result = await ensureCore(config, '')
      assert.equal(result.skipped, 'no-token')
      assert.deepEqual(result.missing, CORE_PAGES.map((page) => page.id))
    },
  )
})

test('ensureCore creates both pages with their deterministic ids', async () => {
  const bank = makeBank()
  await withFetch(bank.handler, async () => {
    const result = await ensureCore(config, TOKEN)
    assert.equal(result.skipped, null)
    assert.deepEqual(result.created, CORE_PAGES.map((page) => page.id))
    assert.deepEqual(result.missing, [])
    assert.deepEqual(bank.calls.create, CORE_PAGES.map((page) => page.id))
    assert.equal(result.models.length, 2)
  })
})

test('ensureCore tolerates a 409 and treats the page as existing', async () => {
  const bank = makeBank({
    preloaded: [{ id: CORE_PAGES[0].id, name: CORE_PAGES[0].name, content: '# 已存在' }],
  })
  await withFetch(bank.handler, async () => {
    const result = await ensureCore(config, TOKEN)
    assert.deepEqual(bank.calls.create, [CORE_PAGES[1].id])
    assert.deepEqual(result.created, [CORE_PAGES[1].id])
    assert.deepEqual(result.missing, [])
  })
})

test('ensureCore creates the bank first when the model POST answers 404', async () => {
  const bank = makeBank({ failWith: 404 })
  await withFetch(bank.handler, async () => {
    const result = await ensureCore(config, TOKEN)
    assert.equal(bank.calls.retain, 1)
    assert.equal(result.bankCreated, true)
    assert.equal(result.created.length, 2)
  })
})

test('ensureCore reports an unauthorized bank instead of throwing', async () => {
  const bank = makeBank({ failWith: 401 })
  await withFetch(bank.handler, async () => {
    const result = await ensureCore(config, TOKEN)
    assert.equal(result.skipped, 'unauthorized')
    assert.equal(result.models.length, 0)
  })
})

test('ensureCore shares one flight between concurrent callers', async () => {
  const bank = makeBank()
  await withFetch(bank.handler, async () => {
    const [first, second] = await Promise.all([ensureCore(config, TOKEN), ensureCore(config, TOKEN)])
    assert.equal(bank.calls.list, 2) // one list + one re-list after creation
    assert.deepEqual(first.created, second.created)
  })
})

test('ensureCore respects the creation cooldown', async () => {
  const bank = makeBank()
  await withFetch(bank.handler, async () => {
    await ensureCore(config, TOKEN)
    const before = bank.calls.create.length
    const again = await ensureCore(config, TOKEN, { create: true })
    assert.equal(bank.calls.create.length, before)
    assert.deepEqual(again.created, [])
  })
})

test('create:false inspects without writing', async () => {
  const bank = makeBank()
  await withFetch(bank.handler, async () => {
    const result = await ensureCore(config, TOKEN, { create: false })
    assert.equal(bank.calls.create.length, 0)
    assert.deepEqual(result.missing, CORE_PAGES.map((page) => page.id))
  })
})

test('withTimeout resolves null instead of hanging', async () => {
  assert.equal(await withTimeout(new Promise(() => {}), 20), null)
  assert.equal(await withTimeout(Promise.resolve('v'), 200), 'v')
  assert.equal(await withTimeout(Promise.reject(new Error('x')), 200), null)
})

test('ensureCore patches a stale source_query instead of keeping the old prompt', async () => {
  const bank = makeBank({
    preloaded: CORE_PAGES.map((page) => ({ id: page.id, name: page.name, content: 'x', source_query: '旧提示词' })),
  })
  await withFetch(bank.handler, async () => {
    resetCoreMigration()
    const result = await ensureCore(config, TOKEN)
    assert.deepEqual(bank.calls.patch.map((call) => call.id), CORE_PAGES.map((page) => page.id))
    assert.deepEqual(bank.calls.patch[0].body, { source_query: CORE_PAGES[0].sourceQuery })
    assert.deepEqual(result.sourceQuerySynced, CORE_PAGES.map((page) => page.id))
    assert.equal(bank.pages[1].source_query, CORE_PAGES[1].sourceQuery)
  })
})

test('ensureCore leaves an up-to-date source_query alone', async () => {
  const bank = makeBank({
    preloaded: CORE_PAGES.map((page) => ({ id: page.id, name: page.name, content: 'x', source_query: page.sourceQuery })),
  })
  await withFetch(bank.handler, async () => {
    resetCoreMigration()
    const result = await ensureCore(config, TOKEN)
    assert.deepEqual(bank.calls.patch, [])
    assert.deepEqual(result.sourceQuerySynced, [])
  })
})
