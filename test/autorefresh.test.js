import assert from 'node:assert/strict'
import test from 'node:test'

import { hasNewMemories, refreshStaleModels, resetAutoRefreshState } from '../lib/autorefresh.js'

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
