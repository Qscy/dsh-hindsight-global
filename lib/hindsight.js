/**
 * Minimal Hindsight HTTP client for one bank.
 *
 * Networking follows DSH's own rule: issue plain `fetch()` and let the host's
 * proxy policy apply. `@deepseek-ai/dsh-http-proxy` installs the undici global
 * dispatcher before plugins load ("every caller that issues a plain fetch() is
 * covered without knowing this package exists"), and Node's built-in fetch
 * resolves exactly that dispatcher. Never pass `dispatcher`, never build a
 * ProxyAgent here: a dispatcher from a different undici copy is rejected with
 * UND_ERR_INVALID_ARG.
 */
import { normalizeApiUrl, redact } from './config.js'

export class HindsightError extends Error {
  constructor(message, { code = 'request_failed', status = 0, detail = '' } = {}) {
    super(message)
    this.name = 'HindsightError'
    this.code = code
    this.status = status
    this.detail = detail
  }
}

/** Absolute URL for a bank-scoped path, e.g. bankUrl(cfg, '/stats'). */
export function bankUrl(config, suffix = '') {
  const base = normalizeApiUrl(config?.apiUrl)
  const bank = encodeURIComponent(String(config?.bank ?? '').trim() || 'coding-agent::global')
  return base + '/v1/default/banks/' + bank + suffix
}

function authHeaders(token) {
  const headers = { Accept: 'application/json', 'Accept-Encoding': 'identity' }
  if (typeof token === 'string' && token.trim() !== '') headers.Authorization = 'Bearer ' + token.trim()
  return headers
}

function classify(status) {
  if (status === 401 || status === 403) return 'unauthorized'
  if (status === 404) return 'not_found'
  if (status === 409) return 'conflict'
  if (status === 422) return 'invalid_request'
  if (status === 429) return 'rate_limited'
  if (status >= 500) return 'server_error'
  return 'http_error'
}

function extractMessage(text, status) {
  if (!text) return 'HTTP ' + status
  try {
    const parsed = JSON.parse(text)
    const detail = parsed?.detail ?? parsed?.message ?? parsed?.error
    if (typeof detail === 'string' && detail.trim() !== '') return detail.trim()
    if (Array.isArray(detail) && detail.length > 0) {
      const first = detail[0]
      if (typeof first?.msg === 'string') return first.msg
    }
  } catch {
    // fall through to the raw body
  }
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > 300 ? compact.slice(0, 300) + '…' : compact
}

/**
 * One request against Hindsight.
 * @param {object} config effective plugin config
 * @param {string} token resolved token (may be empty)
 * @param {string} suffix bank-scoped path beginning with '/'
 * @param {{ method?: string, body?: unknown, timeoutMs?: number, signal?: AbortSignal }} options
 */
export async function request(config, token, suffix, options = {}) {
  const { method = 'GET', body, timeoutMs = 15000, signal } = options
  const url = bankUrl(config, suffix)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), Math.max(500, timeoutMs))
  const onAbort = () => controller.abort(new Error('aborted'))
  // Defensive: callers may pass a signal-shaped object; only a real AbortSignal
  // can be subscribed to, and a bad one must not turn a request into a crash.
  const subscribable = signal && typeof signal.addEventListener === 'function'
  if (subscribable) {
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  }
  let response
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? authHeaders(token) : { ...authHeaders(token), 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
      redirect: 'follow',
    })
  } catch (error) {
    const aborted = controller.signal.aborted
    const reason = String(controller.signal.reason?.message ?? '')
    const timedOut = aborted && reason === 'timeout'
    throw new HindsightError(
      timedOut ? '请求超时（' + timeoutMs + 'ms）：' + url.replace(/\?.*$/, '') : '无法连接服务器：' + (error?.message ?? String(error)),
      { code: timedOut ? 'timeout' : aborted ? 'aborted' : 'network_error', detail: redact(error?.message, token) },
    )
  } finally {
    clearTimeout(timer)
    if (subscribable) signal.removeEventListener('abort', onAbort)
  }

  const text = await response.text().catch(() => '')
  if (!response.ok) {
    throw new HindsightError(extractMessage(text, response.status), {
      code: classify(response.status),
      status: response.status,
      detail: redact(text.slice(0, 500), token),
    })
  }
  if (text.trim() === '') return {}
  try {
    return JSON.parse(text)
  } catch {
    throw new HindsightError('服务器返回了非 JSON 响应', { code: 'bad_response', status: response.status, detail: redact(text.slice(0, 200), token) })
  }
}

export async function getStats(config, token, options = {}) {
  return await request(config, token, '/stats', { timeoutMs: 12000, ...options })
}

export async function listMemories(config, token, { limit = 50, offset = 0, q = '' } = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(Math.max(1, Math.min(100, limit))))
  if (offset > 0) params.set('offset', String(offset))
  if (q) params.set('q', q)
  const data = await request(config, token, '/memories/list?' + params.toString(), { timeoutMs: 15000 })
  return Array.isArray(data?.items) ? data.items : []
}

export async function recall(config, token, query, { limit = 8, signal } = {}) {
  const data = await request(config, token, '/memories/recall', {
    method: 'POST',
    body: { query: String(query ?? '').slice(0, 2000), limit: Math.max(1, Math.min(20, limit)) },
    timeoutMs: 6000,
    signal,
  })
  return Array.isArray(data?.results) ? data.results : []
}

export async function retain(config, token, { content, context, tags } = {}) {
  const item = { content: String(content ?? '') }
  if (typeof context === 'string' && context.trim() !== '') item.context = context.trim()
  if (Array.isArray(tags) && tags.length > 0) item.tags = tags.map((tag) => String(tag))
  const data = await request(config, token, '/memories', { method: 'POST', body: { items: [item], async: true }, timeoutMs: 20000 })
  return data
}

export async function listMentalModels(config, token, { limit = 50 } = {}) {
  const params = new URLSearchParams()
  params.set('detail', 'content')
  params.set('limit', String(Math.max(1, Math.min(100, limit))))
  const data = await request(config, token, '/mental-models?' + params.toString(), { timeoutMs: 12000 })
  return Array.isArray(data?.items) ? data.items : []
}

/**
 * Create a mental model. Passing a deterministic `id` makes this an idempotent
 * "create if absent": a duplicate id is answered with 409 (code `conflict`).
 */
export async function createMentalModel(config, token, { id, name, sourceQuery, tags, maxTokens, trigger } = {}) {
  const body = {
    name: String(name ?? '').slice(0, 200),
    source_query: String(sourceQuery ?? '').slice(0, 2000),
    trigger: trigger && typeof trigger === 'object' ? trigger : { refresh_after_consolidation: true },
  }
  if (typeof id === 'string' && id.trim() !== '') body.id = id.trim()
  if (Array.isArray(tags) && tags.length > 0) body.tags = tags.map((tag) => String(tag))
  if (Number.isFinite(maxTokens)) body.max_tokens = Math.max(256, Math.min(8192, Math.trunc(maxTokens)))
  return await request(config, token, '/mental-models', { method: 'POST', body, timeoutMs: 15000 })
}

export async function refreshMentalModel(config, token, id) {
  const safeId = encodeURIComponent(String(id ?? '').trim())
  if (!safeId) throw new HindsightError('缺少心智模型 id', { code: 'invalid_request' })
  return await request(config, token, '/mental-models/' + safeId + '/refresh', { method: 'POST', body: { mode: 'full' }, timeoutMs: 15000 })
}

export async function updateMentalModel(config, token, id, patch = {}) {
  const safeId = encodeURIComponent(String(id ?? '').trim())
  if (!safeId) throw new HindsightError('缺少心智模型 id', { code: 'invalid_request' })
  return await request(config, token, '/mental-models/' + safeId, { method: 'PATCH', body: patch, timeoutMs: 15000 })
}

/**
 * Drop the cached content before refreshing.
 *
 * A refresh is delta-based: when it decides there are "no new facts" it keeps the
 * previous content — including an empty one, which would otherwise pin the model
 * at zero bytes forever.
 */
export async function clearMentalModel(config, token, id) {
  const safeId = encodeURIComponent(String(id ?? '').trim())
  if (!safeId) throw new HindsightError('缺少心智模型 id', { code: 'invalid_request' })
  return await request(config, token, '/mental-models/' + safeId + '/clear', { method: 'POST', timeoutMs: 15000 })
}

/**
 * Bank operations are Hindsight's own background queue (retain, consolidation,
 * mental-model refresh). Reading them is how we distinguish "the plugin did not
 * ask for a refresh" from "the server accepted it and produced nothing".
 */
export async function listOperations(config, token, { limit = 10, status = '' } = {}) {
  const params = new URLSearchParams()
  params.set('limit', String(Math.max(1, Math.min(50, limit))))
  if (status) params.set('status', status)
  const data = await request(config, token, '/operations?' + params.toString(), { timeoutMs: 12000 })
  return Array.isArray(data?.items) ? data.items : []
}

export async function getOperation(config, token, id) {
  const safeId = encodeURIComponent(String(id ?? '').trim())
  if (!safeId) throw new HindsightError('缺少 operation id', { code: 'invalid_request' })
  return await request(config, token, '/operations/' + safeId, { timeoutMs: 12000 })
}

/** Probe used by the settings panel's 测试连接 button. */
export async function testConnection(config, token) {
  const startedAt = Date.now()
  try {
    const stats = await getStats(config, token)
    return {
      ok: true,
      latencyMs: Date.now() - startedAt,
      stats: {
        totalMemories: stats?.total_memories ?? stats?.memory_count ?? null,
        mentalModels: stats?.total_mental_models ?? stats?.mental_models_count ?? null,
        lastWriteAt: stats?.last_memory_write_at ?? null,
      },
    }
  } catch (error) {
    return {
      ok: false,
      latencyMs: Date.now() - startedAt,
      code: error?.code ?? 'request_failed',
      status: error?.status ?? 0,
      message: redact(error?.message, token),
    }
  }
}
