/**
 * The two "core pages" of the global bank.
 *
 * They are ordinary Hindsight mental models with caller-chosen, deterministic
 * ids: upstream answers 409 for a duplicate id, so POST behaves as an
 * idempotent "create if absent" and there is no read-then-write race.
 *
 * Import-time safety: nothing here may throw or do I/O. DSH boots
 * all-or-nothing, and a top-level failure would take the whole app down.
 */
import { log, redact } from './config.js'
import { createMentalModel, listMentalModels, retain, updateMentalModel } from './hindsight.js'

export const CORE_PAGES = Object.freeze([
  Object.freeze({
    id: 'core:user-preferences',
    name: '用户偏好与对话风格',
    sourceQuery:
      '这个用户在任意仓库、任意项目中都成立的协作偏好是什么：语言、回答风格、详细程度、提问与确认方式、明确禁止的做法。只写换一个仓库仍然成立的内容；凡只在某个具体项目、业务系统、客户或服务器上成立的，一律不写，宁可少写。',
    maxTokens: 1200,
    seed: [
      '（内置初始内容，服务端生成后会替换）',
      '- 用中文回答；技术名词、命令、代码保留原文。',
      '- 先给结论，再给依据；不堆砌无关背景。',
      '- 不确定就说不确定，不编造已完成的验证。',
      '- 大改动先给方案；用户说"先别动"时只出方案，不改文件。',
    ].join('\n'),
  }),
  Object.freeze({
    id: 'core:editing-standards',
    name: '编辑与编码规范',
    sourceQuery:
      '这个用户在任何代码或文档仓库里都成立的编辑与编码规范是什么：命名、格式、注释、测试、提交。只写跨仓库通用的规范；与单个仓库绑定的内容（该仓库的 AGENTS.md、特定框架或目标平台、特定构建工具、业务规则、内网地址）不写。',
    maxTokens: 1600,
    seed: [
      '（内置初始内容，服务端生成后会替换）',
      '- 改文件前先读文件；做最小改动，不整文件重写。',
      '- 沿用仓库既有风格与工具链，不擅自新增依赖。',
      '- 交付前运行仓库已有的校验/测试命令，并如实给出结果。',
      '- 路径、命令、错误信息按原样引用，不改写、不美化。',
    ].join('\n'),
  }),
])

/** Core page ids already untagged in this process. */
const migrated = new Set()

/** Core page source queries already patched in this process. */
const synced = new Set()

const COOLDOWN_MS = 60_000
const BANK_SEED_CONTEXT = 'bank bootstrap'

let lastCreateAt = 0
let running = null

/** True when the model is one of the two core pages (id first, then name). */
export function isCoreModel(model) {
  if (!model) return false
  return CORE_PAGES.some((page) => model.id === page.id || (typeof model.name === 'string' && model.name.trim() === page.name))
}

function matchCore(page, models) {
  const byId = models.find((model) => model?.id === page.id)
  if (byId) return byId
  return models.find((model) => typeof model?.name === 'string' && model.name.trim() === page.name)
}

/**
 * Turn whatever the server returned into the two-page view used by the
 * injection renderer and the panel: server content when present, otherwise the
 * built-in seed so the very first session is not empty.
 */
export function corePageViews(models) {
  const list = Array.isArray(models) ? models : []
  return CORE_PAGES.map((page) => {
    const found = matchCore(page, list)
    const content = typeof found?.content === 'string' ? found.content.trim() : ''
    return {
      id: page.id,
      name: page.name,
      content,
      text: content || page.seed,
      exists: Boolean(found),
      generated: content !== '',
      isStale: found?.is_stale === true,
      lastRefreshedAt: found?.last_refreshed_at ?? null,
    }
  })
}

/** Resolve with `value` after `ms`, and with `null` when the promise is slower. */
export function withTimeout(promise, ms) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value)
    }
    const timer = setTimeout(() => finish(null), Math.max(1, ms))
    Promise.resolve(promise).then(finish, () => finish(null))
  })
}

function bankSeed() {
  return (
    '全局记忆 bank 由 DSH 插件 hindsight-global 初始化（' +
    new Date().toISOString() +
    '）。本 bank 跨仓库共享：用户偏好与对话风格、编辑与编码规范、长期约定。'
  )
}

/** Create the bank implicitly by writing one seed memory; true on success. */
async function seedBank(config, token) {
  try {
    await retain(config, token, { content: bankSeed(), context: BANK_SEED_CONTEXT, tags: ['core', 'bootstrap'] })
    return true
  } catch (error) {
    log('core:bank-seed-failed ' + redact(error?.message, token))
    return false
  }
}

async function createPage(config, token, page) {  const payload = {
    id: page.id,
    name: page.name,
    sourceQuery: page.sourceQuery,
    maxTokens: page.maxTokens,
  }
  try {
    await createMentalModel(config, token, payload)
    return { id: page.id, ok: true, created: true }
  } catch (error) {
    if (error?.code === 'conflict') return { id: page.id, ok: true, created: false }
    if (error?.code !== 'not_found') {
      log('core:create-failed ' + page.id + ' ' + redact(error?.message, token))
      return { id: page.id, ok: false, error: error?.code ?? 'failed' }
    }
    // The bank does not exist yet; the first retain creates it implicitly.
    await seedBank(config, token)
    try {
      await createMentalModel(config, token, payload)
      return { id: page.id, ok: true, created: true, bankCreated: true }
    } catch (retryError) {
      if (retryError?.code === 'conflict') return { id: page.id, ok: true, created: false, bankCreated: true }
      log('core:create-retry-failed ' + page.id + ' ' + redact(retryError?.message, token))
      return { id: page.id, ok: false, error: retryError?.code ?? 'failed' }
    }
  }
}

async function createPages(config, token, pages) {
  const results = []
  for (const page of pages) results.push(await createPage(config, token, page))
  return results
}

/**
 * Core pages used to be created with tags, and a model's tags restrict which
 * memories its refresh reads. Existing models therefore refresh to nothing; clear
 * the tags once so the next refresh can see the whole bank.
 */
async function untagCorePages(config, token, models) {
  const patched = []
  for (const page of CORE_PAGES) {
    const model = models.find((item) => item?.id === page.id)
    if (!model || !Array.isArray(model.tags) || model.tags.length === 0) continue
    if (migrated.has(page.id)) continue
    try {
      await updateMentalModel(config, token, page.id, { tags: [] })
      migrated.add(page.id)
      patched.push(page.id)
      log('core:untagged ' + page.id)
    } catch (error) {
      log('core:untag-failed ' + page.id + ' ' + redact(error?.message, token))
    }
  }
  return patched
}

/**
 * A page's `source_query` is written once at creation, so editing
 * `CORE_PAGES` never reaches pages that already exist. Patch the stored query
 * when it differs: the next refresh then summarises the bank with the new
 * wording instead of the one the page was created with.
 */
async function syncSourceQueries(config, token, models) {
  const patched = []
  for (const page of CORE_PAGES) {
    if (synced.has(page.id)) continue
    const model = models.find((item) => item?.id === page.id)
    if (!model || typeof model.source_query !== 'string') continue
    if (model.source_query.trim() === page.sourceQuery) {
      synced.add(page.id)
      continue
    }
    try {
      await updateMentalModel(config, token, page.id, { source_query: page.sourceQuery })
      synced.add(page.id)
      patched.push(page.id)
      log('core:source-query-synced ' + page.id)
    } catch (error) {
      log('core:source-query-sync-failed ' + page.id + ' ' + redact(error?.message, token))
    }
  }
  return patched
}

/**
 * Read the bank's models and, when pages are missing, create them.
 *
 * @param {object} config effective plugin config
 * @param {string} token resolved token
 * @param {{ create?: boolean, wait?: boolean, limit?: number }} options
 *   `create:false` only inspects; `wait:false` starts creation in the
 *   background and returns immediately (used by the pre-step hook, which must
 *   not add latency to the first model turn).
 * @returns {Promise<{ skipped: string|null, bankCreated: boolean, created: string[],
 *   pending: string[], missing: string[], models: object[], errors: object[] }>}
 */
export async function ensureCore(config, token, options = {}) {
  const create = options.create !== false
  const wait = options.wait !== false
  const limit = Number.isFinite(options.limit) ? Number(options.limit) : 100
  const empty = { skipped: null, bankCreated: false, created: [], pending: [], missing: [], models: [], errors: [], sourceQuerySynced: [] }

  if (typeof token !== 'string' || token.trim() === '') {
    return { ...empty, skipped: 'no-token', missing: CORE_PAGES.map((page) => page.id) }
  }
  if (running) return running

  running = (async () => {
    let models = []
    let seeded = false
    const errors = []
    try {
      models = await listMentalModels(config, token, { limit })
    } catch (error) {
      if (error?.code === 'unauthorized') {
        return { ...empty, skipped: 'unauthorized', missing: CORE_PAGES.map((page) => page.id) }
      }
      if (error?.code === 'not_found' && create) {
        // A missing bank answers 404 here too: seed it, because the first
        // memory write is what creates the bank server-side.
        seeded = await seedBank(config, token)
        if (seeded) {
          try {
            models = await listMentalModels(config, token, { limit })
          } catch (retryError) {
            errors.push({ part: 'models', code: retryError?.code ?? 'failed', message: redact(retryError?.message, token) })
            return { ...empty, bankCreated: true, errors, missing: CORE_PAGES.map((page) => page.id) }
          }
        } else {
          errors.push({ part: 'models', code: error?.code ?? 'failed', message: redact(error?.message, token) })
          return { ...empty, errors, missing: CORE_PAGES.map((page) => page.id) }
        }
      } else {
        errors.push({ part: 'models', code: error?.code ?? 'failed', message: redact(error?.message, token) })
        return { ...empty, errors, missing: CORE_PAGES.map((page) => page.id) }
      }
    }

    const untagged = await untagCorePages(config, token, models)
    if (untagged.length > 0) {
      try {
        models = await listMentalModels(config, token, { limit })
      } catch (error) {
        log('core:relist-failed ' + redact(error?.message, token))
      }
    }

    const syncedQueries = await syncSourceQueries(config, token, models)
    const missing = CORE_PAGES.filter((page) => !matchCore(page, models))
    if (missing.length === 0 || !create) {
      return { ...empty, bankCreated: seeded, untagged, sourceQuerySynced: syncedQueries, missing: missing.map((page) => page.id), models, errors }
    }

    const now = Date.now()
    if (now - lastCreateAt < COOLDOWN_MS) {
      // Someone just tried; do not hammer the server on every refresh.
      return { ...empty, bankCreated: seeded, sourceQuerySynced: syncedQueries, missing: missing.map((page) => page.id), models, errors }
    }
    lastCreateAt = now

    if (!wait) {
      void createPages(config, token, missing).catch((error) => log('core:background-failed ' + redact(error?.message, token)))
      return {
        ...empty,
        bankCreated: seeded,
        missing: missing.map((page) => page.id),
        pending: missing.map((page) => page.id),
        sourceQuerySynced: syncedQueries,
        models,
        errors,
      }
    }

    const results = await createPages(config, token, missing)
    const created = results.filter((item) => item.ok && item.created).map((item) => item.id)
    const failed = results.filter((item) => !item.ok)
    for (const item of failed) errors.push({ part: 'create', id: item.id, code: item.error })
    const bankCreated = seeded || results.some((item) => item.bankCreated === true)

    if (results.some((item) => item.ok)) {
      try {
        models = await listMentalModels(config, token, { limit })
      } catch (error) {
        log('core:relist-failed ' + redact(error?.message, token))
      }
    }
    const stillMissing = CORE_PAGES.filter((page) => !matchCore(page, models))
    return {
      skipped: null,
      bankCreated,
      created,
      sourceQuerySynced: syncedQueries,
      pending: [],
      missing: stillMissing.map((page) => page.id),
      models,
      errors,
    }
  })()

  try {
    return await running
  } finally {
    running = null
  }
}

/** Test hook: forget the migration memo so a unit test can re-run it. */
export function resetCoreMigration() {
  migrated.clear()
  synced.clear()
}

/** Test hook: forget the cooldown so a unit test can create twice. */
export function resetCoreState() {
  lastCreateAt = 0
  running = null
}
