/**
 * dsh-hindsight-global — cross-repository global memory for DeepSeek Harness.
 *
 * Hindsight's own plugin keeps one bank per repository. This plugin adds a
 * single GLOBAL bank: it injects that bank's mental models and most relevant
 * memories into the first step of a session, exposes tools to write/read it,
 * and serves the settings panel's HTTP surface.
 *
 * Boot safety is a hard requirement: DSH boots all-or-nothing, so nothing here
 * may throw, block, or do I/O at module scope.
 */
import { randomUUID } from 'node:crypto'
import { isInert, log } from './lib/config.js'
import { startAutoRefresh } from './lib/autorefresh.js'
import { corePageViews, ensureCore, isCoreModel, withTimeout } from './lib/core.js'
import { buildDigest, CAPTURE_TAGS, shouldCapture } from './lib/digest.js'
import { listMentalModels, recall, retain, getStats } from './lib/hindsight.js'
import { renderInjection } from './lib/inject.js'
import { registerRoutes } from './lib/routes.js'
import { createService } from './lib/service.js'

export const name = 'hindsight-global'

function safe(fn, label) {
  return (...args) => {
    try {
      const result = fn(...args)
      if (result && typeof result.then === 'function') {
        return result.catch((error) => log(label + '-failed ' + String(error?.stack ?? error)))
      }
      return result
    } catch (error) {
      log(label + '-failed ' + String(error?.stack ?? error))
      return undefined
    }
  }
}

/** Text of the last user-authored message entering this step. */
function lastUserText(messages) {
  const texts = (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.source?.kind === 'user')
    .flatMap((message) => message.content || [])
    .filter((block) => block?.type === 'text' && typeof block.text === 'string')
    .map((block) => block.text.trim())
    .filter((text) => text !== '')
  return texts.length > 0 ? texts[texts.length - 1] : ''
}

/** Text of the user-authored messages entering this step. */
function promptOf(messages) {
  return (Array.isArray(messages) ? messages : [])
    .filter((message) => message?.source?.kind === 'user')
    .flatMap((message) => (Array.isArray(message.content) ? message.content : []))
    .filter((block) => block?.type === 'text' && typeof block.text === 'string' && block.text !== '')
    .map((block) => block.text)
    .join('\n')
    .trim()
}

function injectionMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'plugin:hindsight-global', form: 'recall' },
  }
}

/**
 * Build the global-memory block for one session.
 *
 * The core pages and the write-back guidance are session-independent, so when a
 * system-prompt section is available they are handed to it and never appear as
 * messages at all — that is what keeps them alive once context compression has
 * folded the early conversation away. The other models and the recall hits
 * depend on the opening prompt, so they stay a normal injected message.
 *
 * @returns {Promise<{ core: string, text: string }>} `core` is rendered by the
 *   prompt section, `text` is appended as a message. Without a prompt section
 *   both collapse into `text`, which is the pre-section behaviour.
 */
async function buildInjection(service, config, prompt, signal, sectionReady) {
  const token = await service.resolveToken(config.tokenRef)
  // Without a key there is nothing real to inject; do not pad the prompt with
  // the built-in seed pages of an unconfigured plugin.
  if (!token) return { core: '', text: '' }
  const coreEnabled = config.corePages !== false
  const recallLimit = Math.max(1, Math.min(20, Number(config.memoryCount) || 6))
  const recallPromise = recall(config, token, prompt, { limit: recallLimit, signal }).catch((error) => {
    log('inject:recall-failed ' + String(error?.message ?? error))
    return []
  })

  let models = []
  let corePages = []
  if (coreEnabled) {
    // Never add server-creation latency to the first turn: the pages are
    // created in the background and THIS session still gets the seed text.
    const ensured = await withTimeout(
      ensureCore(config, token, { create: config.autoCreatePages !== false, wait: false }),
      3000,
    )
    models = ensured?.models ?? []
    corePages = corePageViews(models)
    if (ensured?.pending?.length) log('inject:core-pending ' + ensured.pending.join(','))
  } else {
    models = await listMentalModels(config, token, { limit: 8 }).catch((error) => {
      log('inject:models-failed ' + String(error?.message ?? error))
      return []
    })
  }

  const memories = await recallPromise
  const others = models.filter((model) => !isCoreModel(model))
  const base = {
    bank: config.bank,
    corePages,
    models: others,
    memories,
    budget: config.budget,
    coreChars: config.coreChars,
    modelCount: config.modelCount,
    memoryCount: config.memoryCount,
  }
  if (!sectionReady) return { core: '', text: renderInjection(base) }
  return {
    core: renderInjection({ ...base, scope: 'core' }),
    text: renderInjection({ ...base, scope: 'recall' }),
  }
}

function makePreStep(service, state) {
  return async function preStep(payload, next) {
    const decision = await next()
    if (!decision || decision.kind !== 'enter') return decision
    try {
      const agent = payload?.agent
      if (!agent) return decision
      const config = service.config()
      if (isInert(config)) return decision
      const session = agent.session
      if (!session) return decision
      if (session.header?.origin === 'subagent') return decision
      if (payload?.signal?.aborted) return decision

      // Tracked before the inject switch: 会话归档 must keep counting turns even
      // when the user turned injection off.
      trackPrompt(state, agent, session, lastUserText(decision.messages))

      if (!config.inject) return decision

      const entry = state.cache.get(session) ?? { promise: null, injected: false }
      state.cache.set(session, entry)
      if (entry.injected) return decision

      const prompt = promptOf(decision.messages)
      if (!prompt) return decision

      if (!entry.promise) {
        entry.promise = buildInjection(service, config, prompt, payload?.signal, state.sectionReady === true)
      }
      const built = await entry.promise
      if (!built) {
        entry.promise = null
        return decision
      }
      // The prompt section reads this on every assembly, so a core-only session
      // still shows the memory to the model — it just never becomes a message.
      if (built.core) state.coreText = built.core
      entry.injected = true
      if (!built.text) {
        if (!built.core) {
          entry.promise = null
          return decision
        }
        log('inject:prompt-only chars=' + built.core.length)
        return decision
      }
      log('inject:ok chars=' + built.text.length)
      return { ...decision, messages: [...decision.messages, injectionMessage(built.text)] }
    } catch (error) {
      log('inject:error ' + String(error?.stack ?? error))
      return decision
    }
  }
}

/**
 * Stable key for one conversation.
 *
 * `agent.session` is a facade the host may rebuild between steps, while `agent.id`
 * is the session id and stays put — keying on the object alone would lose the turn
 * count and make 会话归档 silently never fire.
 */
function trackingKey(agent, session) {
  const id = agent?.id ?? session?.header?.id
  return typeof id === 'string' && id !== '' ? 'id:' + id : session
}

function trackingOf(state, agent, session) {
  const key = trackingKey(agent, session)
  let entry = state.tracking.get(key)
  if (!entry) {
    // Process-wide map: keep it bounded so a long-running host cannot grow it forever.
    if (state.tracking.size > 200) {
      const oldest = state.tracking.keys().next()
      if (!oldest.done) state.tracking.delete(oldest.value)
    }
    entry = { prompts: [], lastPrompt: '', wrote: false, captured: false, capturing: false }
    state.tracking.set(key, entry)
  }
  return entry
}

function trackPrompt(state, agent, session, text) {
  if (!text) return
  const entry = trackingOf(state, agent, session)
  if (text === entry.lastPrompt) return
  entry.lastPrompt = text
  entry.prompts.push(text)
  if (entry.prompts.length > 64) entry.prompts.splice(0, entry.prompts.length - 64)
}

/**
 * 会话归档: when a long session never called the write tool, keep the user's own
 * requirements — not a transcript — so the global bank still learns something.
 * Off by default; the panel controls `sessionArchive` and `archiveAfterTurns`.
 */
function makeTurnStopping(service, state) {
  return async function turnStopping(payload) {
    try {
      const session = payload?.agent?.session
      if (!session) return
      const config = service.config()
      if (isInert(config)) return
      const entry = state.tracking.get(trackingKey(payload?.agent, session))
      if (!entry) {
        noteSkip(state.untracked ?? (state.untracked = new Set()), 'untracked', 0, trackingKey(payload?.agent, session))
        return
      }
      if (entry.capturing) return
      if (config.sessionArchive !== true) {
        noteSkip(entry, 'disabled', entry.prompts.length)
        return
      }
      if (entry.wrote === true) {
        noteSkip(entry, 'already-written', entry.prompts.length)
        return
      }
      if (
        !shouldCapture({
          turns: entry.prompts.length,
          wrote: entry.wrote,
          captured: entry.captured,
          afterTurns: config.archiveAfterTurns,
        })
      ) {
        return
      }
      const text = buildDigest({
        prompts: entry.prompts,
        cwd: session.header?.cwd ?? '',
        sessionId: session.header?.id ?? '',
      })
      if (!text) return
      const token = await service.resolveToken(config.tokenRef)
      if (!token) return
      entry.capturing = true
      entry.captured = true
      const result = await withTimeout(
        retain(config, token, { content: text, context: 'session digest', tags: [...CAPTURE_TAGS] }),
        8000,
      )
      entry.capturing = false
      if (result) log('archive:ok prompts=' + entry.prompts.length + ' bank=' + config.bank)
      else log('archive:no-response prompts=' + entry.prompts.length)
    } catch (error) {
      log('archive:error ' + String(error?.stack ?? error))
    }
  }
}

/**
 * Log a skipped archive once per session, so "钩子好像没触发" can be answered from
 * boot.log without turning on noisy per-turn logging.
 */
function noteSkip(holder, reason, turns, key) {
  if (!holder) return
  if (holder instanceof Set) {
    if (key === undefined || holder.has(key)) return
    holder.add(key)
    log('archive:skip reason=' + reason)
    return
  }
  if (!Number.isFinite(turns)) return
  holder.noted = holder.noted || {}
  if (holder.noted[reason]) return
  holder.noted[reason] = true
  log('archive:skip reason=' + reason + ' turns=' + turns)
}

function toolsUnavailable(exec) {
  if (exec?.agent?.session?.header?.origin === 'subagent') return '全局记忆工具在子代理会话中不可用，请由主会话调用。'
  return ''
}

function registerTools(toolCtx, service, state) {
  const tools = toolCtx?.tools
  if (!tools || typeof tools.register !== 'function') return
  const disposers = []
  const register = (definition) => {
    try {
      const dispose = tools.register(definition)
      if (typeof dispose === 'function') disposers.push(dispose)
    } catch (error) {
      log('tools:register-failed ' + definition?.name + ' ' + String(error?.message ?? error))
    }
  }

  const render = (_args, value) => [{ type: 'text', text: String(value ?? '') }]
  const output = { schema: { type: 'string' }, render }

  register({
    name: 'hindsight_global_remember',
    description:
      '把一条值得长期保留的事实写入“全局记忆” Hindsight bank（跨仓库、跨会话共享）。适合：用户偏好、长期约定、跨项目的工作方式、本人身份与工具链。不适合：当前任务的一次性细节、可从代码直接读到的东西。',
    parameters: {
      type: 'object',
      properties: {
        content: { type: 'string', description: '要记住的事实本身，一句到几句话，自包含（不要写“上面提到”这类指代）。' },
        context: { type: 'string', description: '可选：为什么重要 / 适用场景。' },
        tags: { type: 'array', items: { type: 'string' }, description: '可选：标签，例如 ["preference","tooling"]。' },
      },
      required: ['content'],
      additionalProperties: false,
    },
    output,
    async execute(args, exec) {
      const blocked = toolsUnavailable(exec)
      if (blocked) return blocked
      const config = service.config()
      if (!config.tools) return '全局记忆工具已在设置中关闭。'
      if (isInert(config)) return '全局记忆当前处于停用状态。'
      const content = typeof args?.content === 'string' ? args.content.trim() : ''
      if (content === '') return 'content 不能为空。'
      const token = await service.resolveToken(config.tokenRef)
      if (!token) return '尚未配置 API Key，请到「设置 → 插件 → 全局记忆」中填写。'
      try {
        const result = await retain(config, token, { content, context: args?.context, tags: Array.isArray(args?.tags) ? args.tags : undefined })
        const session = exec?.agent?.session
        if (session) trackingOf(state, session).wrote = true
        state.cache = new WeakMap()
        const operation = result?.operation_id ?? result?.operationId
        return '已写入全局记忆。' + (operation ? '（operation_id: ' + operation + '，异步抽取中）' : '')
      } catch (error) {
        return '写入失败：' + String(error?.message ?? error)
      }
    },
  })

  register({
    name: 'hindsight_global_recall',
    description: '从“全局记忆” Hindsight bank 检索与查询相关的长期记忆（跨仓库）。会话开始时已自动注入一批，仅在需要更具体的信息时调用。',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: '检索问题或关键词。' },
        limit: { type: 'number', description: '返回条数，默认 8，最大 20。' },
      },
      required: ['query'],
      additionalProperties: false,
    },
    output,
    async execute(args, exec) {
      const blocked = toolsUnavailable(exec)
      if (blocked) return blocked
      const config = service.config()
      if (!config.tools) return '全局记忆工具已在设置中关闭。'
      if (isInert(config)) return '全局记忆当前处于停用状态。'
      const query = typeof args?.query === 'string' ? args.query.trim() : ''
      if (query === '') return 'query 不能为空。'
      const token = await service.resolveToken(config.tokenRef)
      if (!token) return '尚未配置 API Key，请到「设置 → 插件 → 全局记忆」中填写。'
      try {
        const limit = Number.isFinite(args?.limit) ? Number(args.limit) : 8
        const results = await recall(config, token, query, { limit })
        if (results.length === 0) return '没有检索到相关记忆。'
        return results.map((item, index) => index + 1 + '. ' + String(item?.text ?? item?.content ?? '').trim()).join('\n')
      } catch (error) {
        return '检索失败：' + String(error?.message ?? error)
      }
    },
  })

  register({
    name: 'hindsight_global_status',
    description: '查看“全局记忆” bank 的状态：bank 名、记忆总数、心智模型数量、最近写入时间。用于自检，不修改任何数据。',
    parameters: { type: 'object', properties: {}, additionalProperties: false },
    output,
    async execute(_args, exec) {
      const blocked = toolsUnavailable(exec)
      if (blocked) return blocked
      const config = service.config()
      if (isInert(config)) return '全局记忆当前处于停用状态。'
      const token = await service.resolveToken(config.tokenRef)
      if (!token) return '尚未配置 API Key，请到「设置 → 插件 → 全局记忆」中填写。'
      try {
        const stats = await getStats(config, token)
        return [
          'bank: ' + config.bank,
          'server: ' + config.apiUrl,
          '记忆总数: ' + String(stats?.total_memories ?? stats?.memory_count ?? '未知'),
          '心智模型: ' + String(stats?.total_mental_models ?? stats?.mental_models_count ?? '未知'),
          '最近写入: ' + String(stats?.last_memory_write_at ?? '未知'),
        ].join('\n')
      } catch (error) {
        return '状态查询失败：' + String(error?.message ?? error)
      }
    },
  })

  return () => {
    for (const dispose of disposers.splice(0).reverse()) {
      try {
        dispose()
      } catch (error) {
        log('tools:dispose-failed ' + String(error?.message ?? error))
      }
    }
  }
}

const PROMPT_SECTION = 'hindsight-global:global-memory'

/**
 * Register the durable half of the global memory as a system-prompt section.
 *
 * Context compression rewrites messages, never the system prompt, so a section
 * is the only place a memory block survives a long session. The section text is
 * a provider rather than a string: DSH evaluates it at every assembly, so a
 * later refresh shows up on the next request without re-registering.
 *
 * Best-effort by contract. An older host without the registry, or a second mount
 * whose section name is already taken, only costs us the section — injection
 * then falls back to the message path in buildInjection. Requires: `state` is
 * per-mount and `coreText` is written by the pre-step.
 */
export function registerPromptSection(ctx, state) {
  try {
    ctx.inject(['systemPrompt'], (promptCtx) => {
      try {
        const registry = promptCtx?.systemPrompt
        if (!registry || typeof registry.section !== 'function' || typeof registry.getSectionOrder !== 'function') {
          log('prompt:section-unsupported')
          return
        }
        const order = registry.getSectionOrder('DEPLOYMENT_PERSONA_SUFFIX') + 1000
        registry.section({
          name: PROMPT_SECTION,
          order,
          text: () => state.coreText,
          interpolate: false,
        })
        state.sectionReady = true
        log('prompt:section-ok order=' + order)
      } catch (error) {
        log('prompt:section-failed ' + String(error?.message ?? error))
      }
    })
  } catch (error) {
    log('prompt:section-failed ' + String(error?.stack ?? error))
  }
}

export function apply(ctx) {
  log('apply:start')
  try {
    const service = createService(ctx)
    const config = service.config()
    const inert = isInert(config)
    if (inert) {
      log('apply:skip ' + inert)
      return
    }

    const state = {
      cache: new WeakMap(),
      tracking: new Map(),
      untracked: new Set(),
      // Rendered by the system-prompt section on every assembly; empty until the
      // first pre-step has fetched the memory. Compression cannot reach it.
      coreText: '',
      sectionReady: false,
    }

    // Register before the first pre-step, so the session's first request already
    // carries the section once coreText is filled in.
    registerPromptSection(ctx, state)

    ctx.on('agent/pre-step', makePreStep(service, state), { prepend: true })
    ctx.on('agent/turn-stopping', makeTurnStopping(service, state))

    // Refreshing a model is slow (a Reflect run), so it happens on a timer in the
    // background rather than inside a turn.
    try {
      const minutes = Number(config.autoRefreshMinutes)
      const everyMs = config.autoRefreshModels !== false && minutes > 0 ? minutes * 60_000 : 0
      const stopAuto = startAutoRefresh(service, state, { everyMs })
      if (typeof stopAuto === 'function') ctx.on('dispose', stopAuto)
    } catch (error) {
      log('autorefresh:start-failed ' + String(error?.message ?? error))
    }

    ctx.inject(['tools'], (toolCtx) => {
      try {
        const dispose = registerTools(toolCtx, service, state)
        if (typeof dispose === 'function' && typeof toolCtx.effect === 'function') toolCtx.effect(() => dispose, 'hindsight-global.tools()')
        else if (typeof dispose === 'function') ctx.on('dispose', dispose)
      } catch (error) {
        log('tools:inject-failed ' + String(error?.stack ?? error))
      }
    })

    ctx.inject(['webServer'], (webCtx) => {
      try {
        const dispose = registerRoutes(webCtx, service, {
          onConfigSaved: () => {
            state.cache = new WeakMap()
          },
        })
        if (typeof webCtx.effect === 'function') webCtx.effect(() => dispose, 'hindsight-global.routes()')
        else ctx.on('dispose', dispose)
      } catch (error) {
        log('routes:inject-failed ' + String(error?.stack ?? error))
      }
    })

    log('apply:ok bank=' + config.bank + ' server=' + config.apiUrl)
  } catch (error) {
    log('apply:error ' + String(error?.stack ?? error))
  }
}
