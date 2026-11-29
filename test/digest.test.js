import assert from 'node:assert/strict'
import test from 'node:test'

import { buildDigest, CAPTURE_TAGS, DEFAULT_ARCHIVE_AFTER_TURNS, MAX_PROMPT_CHARS, shouldCapture } from '../lib/digest.js'

test('archive needs more turns than the threshold, seven by default', () => {
  assert.equal(DEFAULT_ARCHIVE_AFTER_TURNS, 7)
  assert.equal(shouldCapture({ turns: 7 }), false)
  assert.equal(shouldCapture({ turns: 8 }), true)
})

test('the archive threshold is configurable', () => {
  assert.equal(shouldCapture({ turns: 4, afterTurns: 3 }), true)
  assert.equal(shouldCapture({ turns: 3, afterTurns: 3 }), false)
  assert.equal(shouldCapture({ turns: 20, afterTurns: 25 }), false)
})

test('a session that already wrote or already captured is skipped', () => {
  assert.equal(shouldCapture({ turns: 20, wrote: true }), false)
  assert.equal(shouldCapture({ turns: 20, captured: true }), false)
  assert.equal(shouldCapture({}), false)
})

test('digest keeps provenance and the user wording', () => {
  const text = buildDigest({
    prompts: ['以后都用中文回答', '不要用 goto'],
    cwd: 'C:/work/agent',
    sessionId: 's-1',
    now: new Date('2026-11-11T12:00:00Z'),
  })
  assert.ok(text.includes('C:/work/agent'))
  assert.ok(text.includes('s-1'))
  assert.ok(text.includes('2026-11-11T12:00:00.000Z'))
  assert.ok(text.includes('轮数：2'))
  assert.ok(text.includes('以后都用中文回答'))
  assert.ok(text.includes('不要用 goto'))
  assert.ok(text.includes('未经模型润色'))
})

test('digest truncates long prompts and caps how many it keeps', () => {
  const prompts = Array.from({ length: 12 }, (_, index) => 'p' + index + ':' + 'x'.repeat(900))
  const text = buildDigest({ prompts })
  assert.ok(!text.includes('p0:'), 'oldest prompts are dropped')
  assert.ok(text.includes('p11:'))
  assert.ok(text.includes('仅保留最近 8 条，共 12 条'))
  const line = text.split('\n').find((item) => item.startsWith('8. '))
  assert.ok(line.length < MAX_PROMPT_CHARS + 20)
})

test('an empty session produces no digest', () => {
  assert.equal(buildDigest({ prompts: [] }), '')
  assert.equal(buildDigest({ prompts: ['   '] }), '')
  assert.equal(buildDigest(), '')
})

test('archive tags are stable', () => {
  assert.deepEqual([...CAPTURE_TAGS], ['session-archive', 'session-digest'])
})
