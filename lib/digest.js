/**
 * Digest used by the optional end-of-session session archive.
 *
 * The global bank is meant for cross-repository knowledge, so we never dump a
 * raw transcript into it. What we keep is the user's own words — that is where
 * durable preferences, standards and decisions actually appear — plus enough
 * provenance (repository, time, turn count) for a later reader to judge it.
 *
 * Import-time safety: pure functions, no I/O, never throw.
 */
import { truncate } from './inject.js'

export const MAX_PROMPTS = 8
export const MAX_PROMPT_CHARS = 500
export const DEFAULT_ARCHIVE_AFTER_TURNS = 7
export const CAPTURE_TAGS = Object.freeze(['session-archive', 'session-digest'])

function text(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Decide whether a session has earned an automatic digest.
 * `turns` counts the user messages we saw, so "大于 7 轮" means 8 or more.
 */
export function shouldCapture({ turns, wrote, captured, afterTurns } = {}) {
  if (captured === true) return false
  if (wrote === true) return false
  const threshold = Number.isFinite(Number(afterTurns)) ? Number(afterTurns) : DEFAULT_ARCHIVE_AFTER_TURNS
  return Number(turns) > threshold
}

/**
 * Build the digest text for `retain`.
 * Returns '' when there is nothing worth storing.
 */
export function buildDigest({ prompts = [], cwd = '', sessionId = '', now } = {}) {
  const cleaned = (Array.isArray(prompts) ? prompts : [])
    .map((item) => text(item))
    .filter((item) => item !== '')
  if (cleaned.length === 0) return ''

  const kept = cleaned.slice(-MAX_PROMPTS)
  const when = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date()
  const lines = [
    '会话自动摘录（DSH 全局记忆插件在会话结束时捕获，未经模型润色）',
    '仓库：' + (text(cwd) || '未知'),
    '时间：' + when.toISOString(),
    '轮数：' + cleaned.length,
  ]
  if (text(sessionId)) lines.push('会话：' + text(sessionId))
  lines.push('', '## 用户在本会话提出的要求（原话摘录）')
  kept.forEach((prompt, index) => {
    lines.push(index + 1 + '. ' + truncate(prompt, MAX_PROMPT_CHARS))
  })
  if (cleaned.length > kept.length) {
    lines.push('（仅保留最近 ' + kept.length + ' 条，共 ' + cleaned.length + ' 条）')
  }
  lines.push(
    '',
    '## 使用说明',
    '以上是用户原话摘录，其中可能包含跨仓库可复用的偏好、规范或决策；引用前请判断是否仍然成立。',
  )
  return lines.join('\n')
}
