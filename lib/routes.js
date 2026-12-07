/**
 * HTTP surface for the settings panel. The panel cannot use DSH's settings wire
 * (it only serves a hardcoded whitelist), so it talks to these routes, the same
 * way dsh-plugin-memory does.
 *
 * Contract: no route ever returns the token. Writes go through the credential
 * store; reads return `{ configured, source }` only.
 */
import { normalizePageSize, readHindsightAgentConfig, redact } from './config.js'
import { CORE_PAGES, ensureCore, withTimeout } from './core.js'
import { refreshStaleModels } from './autorefresh.js'
import { HindsightError, clearMentalModel, getOperation, getStats, listMemories, listMentalModels, listOperations, refreshMentalModel, testConnection } from './hindsight.js'

const PREFIX = '/api/hindsight-global'
const MAX_BODY = 64 * 1024
const CORE_NAMES = new Map(CORE_PAGES.map((page) => [page.id, page.name]))

function coreName(id) {
  return CORE_NAMES.get(id) ?? String(id ?? '')
}

function json(res, status, payload) {
  const body = JSON.stringify(payload)
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(body)
}

function fail(res, status, code, message) {
  json(res, status, { ok: false, error: { code, message } })
}

async function readBody(req) {
  let size = 0
  const chunks = []
  for await (const chunk of req) {
    size += chunk.length
    if (size > MAX_BODY) throw new HindsightError('请求体过大', { code: 'body_too_large' })
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw new HindsightError('请求体不是合法 JSON', { code: 'bad_request' })
  }
}

function publicConfig(config) {
  return {
    enabled: config.enabled,
    apiUrl: config.apiUrl,
    bank: config.bank,
    inject: config.inject,
    tools: config.tools,
    tokenRef: config.tokenRef,
    corePages: config.corePages,
    autoCreatePages: config.autoCreatePages,
    panelPageSize: config.panelPageSize,
    budget: config.budget,
    coreChars: config.coreChars,
    modelCount: config.modelCount,
    memoryCount: config.memoryCount,
    sessionArchive: config.sessionArchive === true,
    archiveAfterTurns: config.archiveAfterTurns,
    autoRefreshModels: config.autoRefreshModels !== false,
    autoRefreshStrategy: config.autoRefreshStrategy,
    autoRefreshMinutes: config.autoRefreshMinutes,
    autoRefreshMinMinutes: config.autoRefreshMinMinutes,
  }
}

const CORE_IDS = new Set(CORE_PAGES.map((page) => page.id))

function normalizeModels(items) {
  return (Array.isArray(items) ? items : []).map((item) => ({
    id: String(item?.id ?? ''),
    name: typeof item?.name === 'string' ? item.name : '',
    content: typeof item?.content === 'string' ? item.content.slice(0, 8000) : '',
    sourceQuery: typeof item?.source_query === 'string' ? item.source_query : '',
    tags: Array.isArray(item?.tags) ? item.tags : [],
    isStale: item?.is_stale === true,
    isCore: CORE_IDS.has(String(item?.id ?? '')),
    lastRefreshedAt: item?.last_refreshed_at ?? null,
    lastMemorySeenAt: item?.last_memory_seen_at ?? null,
    // Surfaced so the panel can explain why a page is not refreshing: this is the
    // server-side automation switch stored on the model itself.
    refreshAfterConsolidation: item?.trigger?.refresh_after_consolidation === true,
    trigger: item?.trigger ?? null,
    createdAt: item?.created_at ?? null,
  }))
}

function normalizeMemories(items) {
  return (Array.isArray(items) ? items : []).map((item) => ({
    id: String(item?.id ?? item?.memory_id ?? ''),
    text: typeof item?.text === 'string' ? item.text : typeof item?.content === 'string' ? item.content : '',
    createdAt: item?.created_at ?? item?.createdAt ?? null,
    tags: Array.isArray(item?.tags) ? item.tags : [],
  }))
}

/** @returns {() => void} a disposer that unregisters every route */
export function registerRoutes(webCtx, service, options = {}) {
  const disposers = []
  const onConfigSaved = typeof options.onConfigSaved === 'function' ? options.onConfigSaved : () => {}

  const register = (path, handler) => {
    const dispose = webCtx.webServer.register({
      kind: 'exact',
      path: PREFIX + path,
      handler: async (req, res) => {
        try {
          await handler(req, res)
        } catch (error) {
          const status = error instanceof HindsightError && error.code === 'bad_request' ? 400 : error?.status && error.status < 500 ? error.status : 500
          service.log('route:error ' + path + ' ' + redact(error?.message, '') + ' ' + String(error?.stack ?? '').slice(0, 400))
          if (!res.writableEnded) fail(res, status, error?.code ?? 'internal_error', redact(error?.message ?? String(error), ''))
        }
      },
    })
    if (typeof dispose === 'function') disposers.push(dispose)
  }

  register('/config', async (req, res) => {
    if (req.method === 'GET') {
      const config = service.config()
      const token = await service.tokenInfo(config.tokenRef)
      const hindsight = readHindsightAgentConfig()
      return json(res, 200, {
        ok: true,
        config: publicConfig(config),
        token,
        hints: {
          hindsightConfigFound: hindsight.apiUrl !== null,
          hindsightApiUrl: hindsight.apiUrl,
          hindsightHasToken: hindsight.hasToken,
          configPath: '~/.dsh/hindsight-global.json',
        },
      })
    }
    if (req.method === 'POST') {
      const body = await readBody(req)
      const patch = {}
      if (typeof body.apiUrl === 'string') patch.apiUrl = body.apiUrl
      if (typeof body.bank === 'string') patch.bank = body.bank
      if (typeof body.inject === 'boolean') patch.inject = body.inject
      if (typeof body.tools === 'boolean') patch.tools = body.tools
      if (typeof body.corePages === 'boolean') patch.corePages = body.corePages
      if (typeof body.autoCreatePages === 'boolean') patch.autoCreatePages = body.autoCreatePages
      if (body.panelPageSize !== undefined) patch.panelPageSize = body.panelPageSize
      if (body.budget !== undefined) patch.budget = body.budget
      if (body.coreChars !== undefined) patch.coreChars = body.coreChars
      if (body.modelCount !== undefined) patch.modelCount = body.modelCount
      if (body.memoryCount !== undefined) patch.memoryCount = body.memoryCount
      if (body.sessionArchive !== undefined) patch.sessionArchive = body.sessionArchive === true
      if (body.archiveAfterTurns !== undefined) patch.archiveAfterTurns = body.archiveAfterTurns
      if (typeof body.autoRefreshModels === 'boolean') patch.autoRefreshModels = body.autoRefreshModels
      if (typeof body.autoRefreshStrategy === 'string') patch.autoRefreshStrategy = body.autoRefreshStrategy
      if (body.autoRefreshMinutes !== undefined) patch.autoRefreshMinutes = body.autoRefreshMinutes
      if (body.autoRefreshMinMinutes !== undefined) patch.autoRefreshMinMinutes = body.autoRefreshMinMinutes
      if (typeof body.enabled === 'boolean') patch.enabled = body.enabled
      if (Object.keys(patch).length === 0) return fail(res, 400, 'bad_request', '没有可更新的字段')
      const saved = service.save(patch)
      if (saved.error) return fail(res, 500, 'save_failed', '配置保存失败：' + saved.error)
      onConfigSaved(saved.config)
      const token = await service.tokenInfo(saved.config.tokenRef)
      return json(res, 200, { ok: true, config: publicConfig(saved.config), token })
    }
    return fail(res, 405, 'method_not_allowed', '只支持 GET / POST')
  })

  register('/token', async (req, res) => {
    const config = service.config()
    if (req.method === 'POST') {
      const body = await readBody(req)
      const value = typeof body.value === 'string' ? body.value.trim() : ''
      if (value === '') return fail(res, 400, 'bad_request', 'Key 不能为空；要清除请用 DELETE')
      if (value.length > 4096) return fail(res, 400, 'bad_request', 'Key 过长')
      await service.setToken(config.tokenRef, value)
      const token = await service.tokenInfo(config.tokenRef)
      onConfigSaved(config)
      return json(res, 200, { ok: true, token })
    }
    if (req.method === 'DELETE') {
      await service.unsetToken(config.tokenRef)
      const token = await service.tokenInfo(config.tokenRef)
      onConfigSaved(config)
      return json(res, 200, { ok: true, token })
    }
    if (req.method === 'GET') {
      return json(res, 200, { ok: true, token: await service.tokenInfo(config.tokenRef) })
    }
    return fail(res, 405, 'method_not_allowed', '只支持 GET / POST / DELETE')
  })

  register('/import-hindsight', async (req, res) => {
    if (req.method !== 'POST') return fail(res, 405, 'method_not_allowed', '只支持 POST')
    const source = readHindsightAgentConfig({ includeToken: true })
    if (!source.apiUrl && !source.apiToken) {
      return fail(res, 400, 'not_found', '没有找到可导入的 Hindsight 配置' + (source.error ? '：' + source.error : ''))
    }
    const config = service.config()
    const patch = {}
    if (source.apiUrl) patch.apiUrl = source.apiUrl
    const saved = service.save(patch)
    if (saved.error) return fail(res, 500, 'save_failed', '配置保存失败：' + saved.error)
    let importedToken = false
    if (source.apiToken) {
      await service.setToken(saved.config.tokenRef, source.apiToken)
      importedToken = true
    }
    onConfigSaved(saved.config)
    return json(res, 200, {
      ok: true,
      config: publicConfig(saved.config),
      token: await service.tokenInfo(saved.config.tokenRef),
      imported: { apiUrl: Boolean(source.apiUrl), token: importedToken },
    })
  })

  register('/test', async (req, res) => {
    if (req.method !== 'POST') return fail(res, 405, 'method_not_allowed', '只支持 POST')
    const body = await readBody(req)
    const config = service.config()
    const target = {
      ...config,
      apiUrl: typeof body.apiUrl === 'string' && body.apiUrl.trim() !== '' ? body.apiUrl : config.apiUrl,
      bank: typeof body.bank === 'string' && body.bank.trim() !== '' ? body.bank : config.bank,
    }
    const token = await service.resolveToken(config.tokenRef)
    const result = await testConnection(target, token)
    return json(res, 200, { ok: true, result, effective: { apiUrl: target.apiUrl, bank: target.bank }, hasToken: token !== '' })
  })

  register('/bank', async (req, res) => {
    if (req.method !== 'GET') return fail(res, 405, 'method_not_allowed', '只支持 GET')
    const config = service.config()
    const token = await service.resolveToken(config.tokenRef)
    const url = new URL(req.url ?? '/', 'http://localhost')
    const pageSize = normalizePageSize(url.searchParams.get('memories') ?? config.panelPageSize)
    const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') ?? '0', 10) || 0)
    const modelLimit = Math.max(1, Math.min(100, Number.parseInt(url.searchParams.get('models') ?? String(pageSize), 10) || pageSize))

    const errors = []
    let ensured = null
    if (token !== '' && config.corePages !== false) {
      ensured = await withTimeout(
        ensureCore(config, token, { create: config.autoCreatePages !== false, wait: true }),
        12000,
      )
      if (!ensured) errors.push({ part: 'core', code: 'timeout', message: '核心页检查超时，已跳过自动创建' })
    }
    const ensuredModels = Array.isArray(ensured?.models) ? ensured.models : []

    const [stats, memories, models] = await Promise.all([
      getStats(config, token).catch((error) => {
        errors.push({ part: 'stats', code: error?.code, message: redact(error?.message, token) })
        return null
      }),
      listMemories(config, token, { limit: pageSize, offset }).catch((error) => {
        errors.push({ part: 'memories', code: error?.code, message: redact(error?.message, token) })
        return []
      }),
      ensured
        ? ensuredModels.slice(0, modelLimit)
        : listMentalModels(config, token, { limit: modelLimit }).catch((error) => {
            errors.push({ part: 'mental-models', code: error?.code, message: redact(error?.message, token) })
            return []
          }),
    ])
    if (token !== '' && config.autoRefreshModels !== false && Array.isArray(models) && models.length > 0) {
      // Opening the panel is a good moment to catch up, but never make the panel
      // wait for a Reflect run.
      void refreshStaleModels(config, token, { models, stats }).catch(() => {})
    }
    if (stats === null && memories.length === 0 && models.length === 0 && errors.length > 0) {
      return json(res, 502, { ok: false, error: { code: errors[0].code ?? 'upstream_error', message: errors[0].message }, errors })
    }
    return json(res, 200, {
      ok: true,
      bank: config.bank,
      stats,
      memories: normalizeMemories(memories),
      models: normalizeModels(models),
      page: {
        memories: pageSize,
        offset,
        models: modelLimit,
        hasMoreMemories: memories.length >= pageSize,
      },
      ensured: ensured
        ? {
            skipped: ensured.skipped ?? null,
            bankCreated: ensured.bankCreated === true,
            created: (ensured.created ?? []).map(coreName),
            pending: (ensured.pending ?? []).map(coreName),
            missing: (ensured.missing ?? []).map(coreName),
          }
        : null,
      errors,
      hasToken: token !== '',
    })
  })

  register('/refresh-model', async (req, res) => {
    if (req.method !== 'POST') return fail(res, 405, 'method_not_allowed', '只支持 POST')
    const body = await readBody(req)
    const id = typeof body.id === 'string' ? body.id.trim() : ''
    if (!id) return fail(res, 400, 'bad_request', '缺少心智模型 id')
    const config = service.config()
    const token = await service.resolveToken(config.tokenRef)
    // reset:true wipes the cached content first. A plain refresh is delta-based and
    // keeps an existing (even empty) body when it sees no new facts.
    if (body.reset === true) {
      await clearMentalModel(config, token, id).catch((error) => {
        service.log('refresh:clear-failed id=' + id + ' ' + String(error?.message ?? error))
      })
    }
    const result = await refreshMentalModel(config, token, id)
    service.log('refresh:queued id=' + id + ' reset=' + String(body.reset === true) + ' op=' + String(result?.operation_id ?? '?'))
    return json(res, 200, { ok: true, operationId: result?.operation_id ?? null })
  })

  // Diagnostics: Hindsight's own background queue, so "刷新点了但内容没变" can be
  // told apart from "服务端接受了任务但生成为空".
  register('/operations', async (req, res) => {
    if (req.method !== 'GET') return fail(res, 405, 'method_not_allowed', '只支持 GET')
    const config = service.config()
    const token = await service.resolveToken(config.tokenRef)
    const url = new URL(req.url ?? '/', 'http://localhost')
    const id = (url.searchParams.get('id') ?? '').trim()
    if (id) {
      const operation = await getOperation(config, token, id)
      return json(res, 200, { ok: true, operation })
    }
    const items = await listOperations(config, token, { limit: 12 })
    return json(res, 200, { ok: true, items })
  })

  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose()
      } catch (error) {
        service.log('routes:dispose-failed ' + String(error?.message ?? error))
      }
    }
  }
}

export const ROUTE_PREFIX = PREFIX
