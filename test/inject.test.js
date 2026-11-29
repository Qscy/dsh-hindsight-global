import assert from 'node:assert/strict'
import test from 'node:test'

import { DEFAULT_BUDGET, describeBank, GUIDANCE, renderInjection, truncate } from '../lib/inject.js'

const models = [
  { id: 'm1', name: '用户画像', content: '# 偏好\n- 中文回答\n- 喜欢简短结论', last_refreshed_at: '2026-11-01T00:00:00Z' },
  { id: 'm2', name: '工作环境', content: 'Windows 11 + DSH 桌面版', is_stale: true },
]

const memories = [{ text: '用户在做 L2Studio 库管系统的排查工作' }, { text: '用户偏好 TypeScript' }]

test('nothing to inject yields an empty string', () => {
  assert.equal(renderInjection({}), '')
  assert.equal(renderInjection({ models: [], memories: [], bank: 'x' }), '')
  assert.equal(renderInjection({ models: [{ name: 'empty', content: '' }] }), '')
})

test('models and memories render under stable headings', () => {
  const text = renderInjection({ bank: 'coding-agent::global', models, memories })
  assert.match(text, /^# 全局记忆（跨仓库，来自 Hindsight bank: coding-agent::global）/)
  assert.match(text, /## 心智模型/)
  assert.match(text, /## 用户画像（更新于 2026-11-01T00:00:00Z）/)
  assert.match(text, /可能已过期/)
  assert.match(text, /## 相关记忆/)
  assert.match(text, /- 用户偏好 TypeScript/)
  assert.equal(text.length < DEFAULT_BUDGET, true)
})

test('blob content is marked when the budget is exhausted', () => {
  const big = { name: '大模型', content: 'x'.repeat(4000) }
  const text = renderInjection({ bank: 'b', models: [big, big], memories, budget: 1200 })
  assert.match(text, /已截断/)
  assert.equal(text.length < 1400, true)
})

test('truncate keeps short text intact and cuts long text with an ellipsis', () => {
  assert.equal(truncate('short', 10), 'short')
  const long = truncate('word '.repeat(60), 40)
  assert.equal(long.endsWith('…'), true)
  assert.equal(long.length <= 40, true)
})

test('describeBank counts both collections', () => {
  assert.equal(describeBank(models, memories), '心智模型 2 条 / 记忆 2 条')
  assert.equal(describeBank(undefined, undefined), '心智模型 0 条 / 记忆 0 条')
})

test('core pages render first and survive a tiny budget', () => {
  const text = renderInjection({
    bank: 'b',
    corePages: [{ name: '用户偏好与对话风格', text: '- 中文回答' }, { name: '编辑与编码规范', text: '- 先读后改' }],
    models,
    memories,
    budget: 260,
  })
  assert.match(text, /## 用户偏好与对话风格\n- 中文回答/)
  assert.match(text, /## 编辑与编码规范\n- 先读后改/)
  assert.equal(text.indexOf('用户偏好与对话风格') < text.indexOf('其它心智模型'), true)
  assert.match(text, /已截断/)
})

test('other models collapse under one heading once core pages exist', () => {
  const text = renderInjection({ bank: 'b', corePages: [{ name: '核心', text: 'x' }], models })
  assert.match(text, /## 其它心智模型/)
  assert.match(text, /### 用户画像/)
  assert.doesNotMatch(text, /## 心智模型\n/)
})

test('a core page with only a seed still renders its text', () => {
  const text = renderInjection({ bank: 'b', corePages: [{ name: '核心', content: '', text: '内置内容' }] })
  assert.match(text, /## 核心\n内置内容/)
})

test('budget, coreChars, modelCount and memoryCount are honoured', () => {
  const long = 'x'.repeat(5000)
  const text = renderInjection({
    bank: 'b',
    corePages: [{ id: 'core:a', name: 'A', text: long }],
    models: [{ name: 'M1', content: 'm1' }, { name: 'M2', content: 'm2' }, { name: 'M3', content: 'm3' }],
    memories: [{ text: 'r1' }, { text: 'r2' }, { text: 'r3' }],
    budget: 20000,
    coreChars: 900,
    modelCount: 1,
    memoryCount: 2,
  })
  assert.ok(text.includes('A'))
  assert.ok(!text.includes(long), 'core page should be cut to coreChars')
  assert.ok(text.includes('M1'))
  assert.ok(!text.includes('M2'), 'modelCount should cap other models')
  assert.ok(text.includes('r1') && text.includes('r2'))
  assert.ok(!text.includes('r3'), 'memoryCount should cap memories')
})

test('zero model and memory counts drop those sections entirely', () => {
  const text = renderInjection({
    bank: 'b',
    corePages: [{ id: 'core:a', name: 'A', text: 'alpha' }],
    models: [{ name: 'M1', content: 'm1' }],
    memories: [{ text: 'r1' }],
    modelCount: 0,
    memoryCount: 0,
  })
  assert.ok(text.includes('alpha'))
  assert.ok(!text.includes('M1'))
  assert.ok(!text.includes('r1'))
})

test('every injection ends with the write-back guidance', () => {
  const text = renderInjection({ bank: 'b', memories: [{ text: 'r1' }] })
  assert.ok(text.includes('## 记录约定'))
  assert.ok(text.includes('hindsight_global_remember'))
  assert.ok(text.trimEnd().endsWith(GUIDANCE.split('\n').at(-1)))
})

test('guidance survives a tiny budget', () => {
  const text = renderInjection({
    bank: 'b',
    corePages: [{ id: 'core:a', name: 'A', text: 'x'.repeat(3000) }],
    memories: [{ text: 'r1' }],
    budget: 2000,
    coreChars: 1800,
  })
  assert.ok(text.includes('## 记录约定'))
})

test('scope core renders the durable half only, and keeps the guidance', () => {
  const text = renderInjection({
    bank: 'b',
    scope: 'core',
    corePages: [{ id: 'core:a', name: 'A', text: '偏好' }],
    models: [{ name: 'M1', content: '模型内容' }],
    memories: [{ text: 'r1' }],
  })
  assert.ok(text.includes('偏好'))
  assert.ok(text.includes('## 记录约定'))
  assert.ok(!text.includes('模型内容'))
  assert.ok(!text.includes('r1'))
})

test('scope recall renders the prompt-specific half only, without guidance', () => {
  const text = renderInjection({
    bank: 'b',
    scope: 'recall',
    corePages: [{ id: 'core:a', name: 'A', text: '偏好' }],
    models: [{ name: 'M1', content: '模型内容' }],
    memories: [{ text: 'r1' }],
  })
  assert.ok(text.includes('模型内容'))
  assert.ok(text.includes('r1'))
  assert.ok(!text.includes('偏好'))
  // The guidance is session-independent, so it lives in the prompt section and
  // must not be duplicated into the injected message.
  assert.ok(!text.includes('## 记录约定'))
})

test('an unknown scope falls back to the whole block', () => {
  const text = renderInjection({
    bank: 'b',
    scope: 'nonsense',
    corePages: [{ id: 'core:a', name: 'A', text: '偏好' }],
    models: [{ name: 'M1', content: '模型内容' }],
  })
  assert.ok(text.includes('偏好'))
  assert.ok(text.includes('模型内容'))
  assert.ok(text.includes('## 记录约定'))
})
