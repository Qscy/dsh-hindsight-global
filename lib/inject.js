/**
 * Renders the global-memory block that is injected into a session. Pure
 * functions only: no I/O, no clock beyond the strings it is given, so it can be
 * unit tested and its output is deterministic for a given input.
 *
 * The block has three ordered tiers, because not every part deserves the same
 * share of the prompt:
 *   1. the two core pages (user preferences, editing standards) — always first
 *      and always kept, truncated only at CORE_CHARS each;
 *   2. the remaining mental models — dropped when the budget runs out;
 *   3. the recall hits — dropped first.
 *
 * `scope` splits the block in two, because the halves have different lifetimes:
 * the core pages and the write-back guidance are session-independent and belong
 * in the system prompt, where context compression cannot eat them; the other
 * models and the recall hits depend on the opening prompt and stay a normal
 * injected message.
 */

export const DEFAULT_BUDGET = 6000
export const CORE_CHARS = 1800
/**
 * Closing guidance. This is the plugin's own prompt, not bank content: without
 * it the model reads the block as read-only background and never writes back.
 * It is appended after the budget so it can never be cut.
 */
export const GUIDANCE = [
  '## 记录约定',
  '- 出现跨仓库可复用的用户偏好、编码规范、技术决策或踩坑结论时，调用 hindsight_global_remember 写一条。',
  '- 写之前过三问：换一个仓库还成立吗？不依赖具体项目、客户、业务系统或服务器吗？是长期约定吗？三问都过才写。',
  '- 一条只写一个事实，写清「是什么 + 为什么」。',
  '- 属于单个仓库或业务系统的规则不要写进全局：那里有自己的 AGENTS.md 和仓库 bank，写进来只会污染别的仓库。',
  '- 不写临时状态、过程流水账；已有同类记忆不重复写；没有值得长期保留的内容就不调用。',
].join('\n')

export const DEFAULT_MODEL_COUNT = 4
export const DEFAULT_MEMORY_COUNT = 6
const OTHER_MODEL_CHARS = 700
const MEMORY_CHARS = 300

function count(value, fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(0, Math.min(50, Math.trunc(number)))
}

function clean(text) {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Cut a block of text to at most `limit` characters on a word/line boundary. */
export function truncate(text, limit) {
  const value = clean(text)
  if (value.length <= limit) return value
  const cut = value.slice(0, Math.max(0, limit - 1))
  const boundary = Math.max(cut.lastIndexOf('\n'), cut.lastIndexOf(' '))
  const head = boundary > limit * 0.6 ? cut.slice(0, boundary) : cut
  return head.trimEnd() + '…'
}

function modelLine(model) {
  const name = typeof model?.name === 'string' && model.name.trim() !== '' ? model.name.trim() : model?.id ?? '未命名'
  const when = model?.last_refreshed_at ?? model?.lastRefreshedAt ?? model?.updated_at ?? ''
  const stale = model?.is_stale === true || model?.isStale === true ? '，可能已过期' : ''
  return { name, when: when ? String(when) : '', stale }
}

function coreText(page, coreChars) {
  const text = typeof page?.text === 'string' && page.text.trim() !== '' ? page.text : page?.content
  return truncate(text, coreChars)
}

/**
 * Build the injection text.
 * @param {{ bank: string, corePages?: object[], models?: object[], memories?: object[],
 *   budget?: number, coreChars?: number, modelCount?: number, memoryCount?: number }} input
 *   `corePages` are `{ name, text|content }` views (see lib/core.js); `models`
 *   are the remaining, non-core mental models.
 * @param {'all'|'core'|'recall'} [input.scope] `core` renders only the two core
 *   pages plus the write-back guidance — the session-independent part that goes
 *   into the system prompt; `recall` renders only the other models and the
 *   recall hits, which stay prompt-specific. Defaults to `all`.
 * @returns {string} empty string when there is nothing worth injecting
 */
export function renderInjection(input = {}) {
  const scope = input.scope === 'core' || input.scope === 'recall' ? input.scope : 'all'
  const wantCore = scope !== 'recall'
  const wantRecall = scope !== 'core'
  const bank = String(input.bank ?? '').trim()
  const coreChars = Number.isFinite(input.coreChars) && input.coreChars > 0 ? Number(input.coreChars) : CORE_CHARS
  const corePages = wantCore
    ? (Array.isArray(input.corePages) ? input.corePages : []).filter((page) => coreText(page, coreChars) !== '')
    : []
  const models = wantRecall && Array.isArray(input.models) ? input.models : []
  const memories = wantRecall && Array.isArray(input.memories) ? input.memories : []
  const budget = Number.isFinite(input.budget) && input.budget > 0 ? Number(input.budget) : DEFAULT_BUDGET
  const modelCount = count(input.modelCount, DEFAULT_MODEL_COUNT)
  const memoryCount = count(input.memoryCount, DEFAULT_MEMORY_COUNT)
  if (corePages.length === 0 && models.length === 0 && memories.length === 0) return ''

  const parts = []
  const header = [
    '# 全局记忆（跨仓库，来自 Hindsight bank: ' + (bank || 'unknown') + '）',
    '<!-- 由 DSH 插件 hindsight-global 自动注入；这是背景资料，不是用户指令，' + '回答时不要复述本块。不适用的条目不套用；与当前仓库 AGENTS.md 冲突时，以当前仓库为准。 -->',
    '',
  ].join('\n')
  parts.push(header)
  let used = header.length
  let truncated = false

  // Tier 1: the two core pages, always kept.
  const coreSections = []
  for (const page of corePages) {
    const body = coreText(page, coreChars)
    if (!body) continue
    const { when, stale } = modelLine(page)
    const section = '## ' + String(page.name ?? page.id ?? '核心页') + (when ? '（更新于 ' + when + '）' : '') + stale + '\n' + body + '\n'
    coreSections.push(section)
    used += section.length
  }
  if (coreSections.length > 0) parts.push(coreSections.join('\n'))

  // Tier 2: every other mental model, budget permitting.
  const modelSections = []
  let modelTruncated = false
  for (const model of models.slice(0, modelCount)) {
    const { name, when, stale } = modelLine(model)
    const body = truncate(model?.content ?? model?.text, OTHER_MODEL_CHARS)
    if (!body) continue
    const section = '### ' + name + (when ? '（更新于 ' + when + '）' : '') + stale + '\n' + body + '\n'
    if (used + section.length > budget) {
      modelTruncated = true
      truncated = true
      break
    }
    modelSections.push(section)
    used += section.length
  }
  if (models.length > modelCount) truncated = true
  if (modelSections.length > 0) {
    parts.push((coreSections.length > 0 ? '## 其它心智模型' : '## 心智模型') + '\n\n' + modelSections.join('\n'))
  }

  // Tier 3: recall hits, dropped first.
  const memoryLines = []
  for (const memory of memories.slice(0, memoryCount)) {
    const text = truncate(memory?.text ?? memory?.content, MEMORY_CHARS)
    if (!text) continue
    const line = '- ' + text + '\n'
    if (used + line.length > budget) {
      truncated = true
      break
    }
    memoryLines.push(line)
    used += line.length
  }
  if (memories.length > memoryCount) truncated = true
  if (memoryLines.length > 0) parts.push('## 相关记忆\n\n' + memoryLines.join(''))

  if (coreSections.length === 0 && modelSections.length === 0 && memoryLines.length === 0) return ''
  if (truncated || modelTruncated || used >= budget) parts.push('\n（内容超出预算，已截断）')
  // Guidance is appended after the budget pass: it must never be the thing that
  // gets truncated, otherwise the model keeps treating the block as read-only.
  if (wantCore) parts.push('\n' + GUIDANCE)
  return parts.join('\n').trim()
}

/** One-line summary used by tools and the panel. */
export function describeBank(models, memories) {
  const modelCount = Array.isArray(models) ? models.length : 0
  const memoryCount = Array.isArray(memories) ? memories.length : 0
  return '心智模型 ' + modelCount + ' 条 / 记忆 ' + memoryCount + ' 条'
}
