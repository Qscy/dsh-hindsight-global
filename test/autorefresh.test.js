import assert from 'node:assert/strict'
import test from 'node:test'

import { hasNewMemories, isStale, needsRefresh, refreshStaleModels, resetAutoRefreshState } from '../lib/autorefresh.js'

const STATS = { last_memory_write_at: '2026-11-12T16:43:21.604177+00:00' }

test('没有新记忆时不认为模型落后', () => {
  const model = { id: 'a', last_memory_seen_at: '2026-11-12T18:00:00.000000+00:00', last_refreshed_at: '2026-11-12T18:00:00Z' }
  assert.equal(hasNewMemories(model, STATS), false)
})

test('bank 有新写入而模型没见过时判定落后', () => {
  const model = { id: 'a', last_memory_seen_at: '2026-11-10T12:32:23.324663+00:00', last_refreshed_at: '2026-11-10T12:32:23Z' }
  assert.equal(hasNewMemories(model, STATS), true)
})

test('从未见过记忆但已刷新过也算落后', () => {
  const model = { id: 'a', last_memory_seen_at: null, last_refreshed_at: '2026-11-10T12:32:23Z' }
  assert.equal(hasNewMemories(model, STATS), true)
})

test('从未刷新过的模型不排队（创建还在进行）', () => {
  assert.equal(hasNewMemories({ id: 'a', last_memory_seen_at: null, last_refreshed_at: null }, STATS), false)
})

test('没有写入时间时不排队', () => {
  assert.equal(hasNewMemories({ id: 'a', last_memory_seen_at: null, last_refreshed_at: '2026-11-10T12:00:00Z' }, {}), false)
})

test('refreshes stale models once and honours the cooldown', async () => {
  resetAutoRefreshState()
  const calls = []
  const models = [
    { id: 'stale', last_memory_seen_at: '2026-11-01T00:00:00Z', last_refreshed_at: '2026-11-01T00:00:00Z' },
    { id: 'fresh', last_memory_seen_at: '2026-11-13T00:00:00Z', last_refreshed_at: '2026-11-13T00:00:00Z' },
  ]
  const fakeRefresh = async (_config, _token, id) => {
    calls.push(id)
    return { operation_id: 'op-' + id }
  }

  const quiet = () => {}
  const first = await refreshStaleModels({ bank: 'b' }, 't', { models, stats: STATS, now: 1_000_000, refresh: fakeRefresh, log: quiet })
  assert.deepEqual(first.queued, ['stale'])
  assert.deepEqual(first.skipped, [])
  assert.deepEqual(calls, ['stale'])

  const second = await refreshStaleModels({ bank: 'b' }, 't', { models, stats: STATS, now: 1_000_100, refresh: fakeRefresh, log: quiet })
  assert.deepEqual(second.queued, [])
  assert.deepEqual(second.skipped, ['stale'])
  assert.deepEqual(calls, ['stale'])
})

test('is_stale 标记优先于写入水位', () => {
  const model = { id: 'a', last_memory_seen_at: '2026-11-13T00:00:00Z', last_refreshed_at: '2026-11-13T00:00:00Z', is_stale: true }
  assert.equal(isStale(model), true)
  assert.equal(needsRefresh(model, STATS, 'update'), true)
  assert.equal(needsRefresh(model, STATS, 'new'), false)
})

test('没有 is_stale 字段时 update 策略回退到写入水位', () => {
  const stale = { id: 'a', last_memory_seen_at: '2026-11-01T00:00:00Z', last_refreshed_at: '2026-11-01T00:00:00Z' }
  assert.equal(needsRefresh(stale, STATS, 'update'), true)
  const fresh = { id: 'a', last_memory_seen_at: '2026-11-13T00:00:00Z', last_refreshed_at: '2026-11-13T00:00:00Z' }
  assert.equal(needsRefresh(fresh, STATS, 'update'), false)
})

test('scheduled 策略每个周期都排队', () => {
  const model = { id: 'a', last_memory_seen_at: '2026-11-13T00:00:00Z', last_refreshed_at: '2026-11-13T00:00:00Z' }
  assert.equal(needsRefresh(model, STATS, 'scheduled'), true)
  assert.equal(needsRefresh(model, STATS, 'new'), false)
})

test('scheduled 策略下最短刷新间隔依然生效', async () => {
  resetAutoRefreshState()
  const calls = []
  const models = [{ id: 'm', last_refreshed_at: '2026-11-13T00:00:00Z' }]
  const fakeRefresh = async (_config, _token, id) => {
    calls.push(id)
    return {}
  }
  const options = { models, stats: STATS, strategy: 'scheduled', cooldownMs: 60_000, refresh: fakeRefresh, log: () => {} }
  const base = 2_000_000

  const first = await refreshStaleModels({}, 't', { ...options, now: base })
  assert.deepEqual(first.queued, ['m'])
  const second = await refreshStaleModels({}, 't', { ...options, now: base + 30_000 })
  assert.deepEqual(second.queued, [])
  assert.deepEqual(second.skipped, ['m'])
  const third = await refreshStaleModels({}, 't', { ...options, now: base + 70_000 })
  assert.deepEqual(third.queued, ['m'])
  assert.deepEqual(calls, ['m', 'm'])
})
