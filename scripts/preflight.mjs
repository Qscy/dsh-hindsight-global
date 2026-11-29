#!/usr/bin/env node
/**
 * Pre-install gate for dsh-hindsight-global.
 *
 * DSH boots all-or-nothing and the desktop profile cannot be dry-run from the
 * CLI, so the only cheap way to catch a startup-breaking plugin is to load it
 * here the same way the host would, with fakes: module load, `apply()` wiring,
 * client bundle shape, and one simulated pre-step injection.
 *
 *   node scripts/preflight.mjs
 *
 * Exit code 0 = safe to install.
 *
 * Nothing here spawns a subprocess: the sandboxed host may deny spawn (EPERM),
 * and a gate that fails for its own reasons is worse than no gate. A real ESM
 * `import()` already proves the file parses, and the client bundle is executed
 * in a `vm` context with a React stub, which proves both shape and syntax.
 */
import { accessSync, constants, existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const failures = []
const notes = []

function ok(text) {
  process.stdout.write('  ✓ ' + text + '\n')
}

function bad(text) {
  failures.push(text)
  process.stdout.write('  ✗ ' + text + '\n')
}

function note(text) {
  notes.push(text)
  process.stdout.write('  · ' + text + '\n')
}

process.stdout.write('1) 模块加载（等价于语法检查）\n')
process.env.DSH_HINDSIGHT_GLOBAL_DISABLE = ''
for (const file of ['lib/config.js', 'lib/core.js', 'lib/inject.js', 'lib/hindsight.js', 'lib/service.js', 'lib/routes.js']) {
  const path = join(root, file)
  if (!existsSync(path)) {
    bad('缺少文件 ' + file)
    continue
  }
  try {
    await import(pathToFileURL(path).href)
    ok('import ' + file)
  } catch (error) {
    bad('import ' + file + ' — ' + String(error?.message ?? error))
  }
}

const entry = await import(pathToFileURL(join(root, 'index.js')).href).catch((error) => {
  bad('import index.js — ' + String(error?.message ?? error))
  return null
})
if (entry) {
  if (entry.name === 'hindsight-global') ok('index.js name = hindsight-global')
  else bad('index.js name 异常: ' + String(entry.name))
  if (typeof entry.apply === 'function') ok('index.js 导出 apply()')
  else bad('index.js 缺少 apply()')
}

process.stdout.write('2) 客户端 bundle 形态（vm 执行）\n')
{
  const text = readFileSync(join(root, 'client.js'), 'utf8')
  if (!text.includes('__ModuleLoader__.load')) bad('client.js 缺少 __ModuleLoader__.load 包装')
  else ok('client.js 使用 __ModuleLoader__.load')
  if (/^\s*import\s/m.test(text)) bad('client.js 含顶层 import（bundle 环境不支持）')
  else ok('client.js 无顶层 import')

  let captured = null
  const sandbox = { window: { __ModuleLoader__: { load: (mod) => (captured = mod) } }, console }
  try {
    vm.runInNewContext(text, sandbox, { timeout: 2000, filename: 'client.js' })
    ok('client.js 语法通过 vm 编译')
  } catch (error) {
    bad('client.js 无法编译 — ' + String(error?.message ?? error))
  }
  if (!captured || typeof captured.factory !== 'function') {
    bad('client.js 未向 __ModuleLoader__ 提交 factory')
  } else {
    const react = {
      createElement: () => null,
      Fragment: Symbol('Fragment'),
      useState: (value) => [value, () => {}],
      useEffect: () => {},
      useMemo: (factory) => factory(),
      useCallback: (fn) => fn,
      useRef: (value) => ({ current: value }),
      useReducer: (_reducer, value) => [value, () => {}],
    }
    try {
      const module = { exports: {} }
      const returned = captured.factory((id) => {
        if (id === 'react') return react
        throw new Error('unexpected require: ' + id)
      })
      const exported = returned ?? module.exports
      if (typeof exported.apply === 'function') ok('client factory 导出 apply()')
      else bad('client factory 未导出 apply()')
      // Cordis only injects a client service the plugin asks for. Without this the
      // entry mounts, `ctx.slots` stays undefined, and the page silently never appears.
      const inject = Array.isArray(exported.inject) ? exported.inject : []
      for (const service of ['slots', 'locale']) {
        if (inject.includes(service)) ok('client inject 声明 ' + service)
        else bad('client 未声明 inject: ' + service + '（设置页会静默消失）')
      }
      const slots = []
      const fakeLocale = {
        register: () => () => {},
        subscribe: () => () => {},
        getSnapshot: () => ({ active: 'zh' }),
        getLocale: () => 'zh',
      }
      const fakeCtx = {
        slots: {
          inject: (_name, callback) => callback(),
          register: (options) => {
            slots.push(options)
            return () => {}
          },
        },
        locale: fakeLocale,
        effect: (fn) => fn(),
      }
      try {
        exported.apply(fakeCtx)
        const ours = slots.find((options) => options.id === 'hindsight-global')
        if (ours && ours.name === 'settings.section') ok('client apply() 注册 settings.section 页面')
        else bad('client apply() 未注册设置页')
      } catch (error) {
        bad('client apply() 冒烟失败 — ' + String(error?.message ?? error))
      }
    } catch (error) {
      bad('client factory 执行失败 — ' + String(error?.message ?? error))
    }
  }
}

process.stdout.write('3) apply() 接线冒烟\n')
const routes = []
const tools = []
const handlers = {}

const fakeCredentials = {
  async resolve() {
    return { value: 'test-token-value', source: 'store' }
  },
  async describe() {
    return { configured: true, source: 'store', writable: true }
  },
  async set() {},
  async unset() {},
}

function makeCtx(extra = {}) {
  const ctx = {
    ...extra,
    get: (name) => (name === 'credentials' ? fakeCredentials : undefined),
    on(event, handler) {
      handlers[event] = handler
      return () => {}
    },
    // The host hands the SAME context (same services) to every inject callback,
    // so fakes must do the same or tools/routes registered inside them vanish.
    inject(_deps, callback) {
      return callback(ctx)
    },
    effect(fn) {
      return fn()
    },
  }
  return ctx
}

function stubFetch({ models = [], memories = [] } = {}) {
  return async (url, init = {}) => {
    const target = String(url)
    const method = init.method ?? 'GET'
    if (target.includes('/mental-models') && method === 'POST') {
      // A duplicate caller-chosen id answers 409; the plugin must treat that as
      // "already exists" instead of failing the injection.
      return new Response(JSON.stringify({ detail: 'duplicate id' }), { status: 409 })
    }
    if (target.includes('/mental-models')) {
      return new Response(JSON.stringify({ items: models }), { status: 200 })
    }
    if (target.includes('/memories/recall')) {
      return new Response(JSON.stringify({ results: memories }), { status: 200 })
    }
    if (target.includes('/memories')) {
      return new Response(JSON.stringify({ operation_id: 'op' }), { status: 200 })
    }
    if (target.includes('/stats')) {
      return new Response(JSON.stringify({ total_memories: 3 }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }
}

const realFetch = globalThis.fetch
try {
  entry?.apply(
    makeCtx({
      webServer: {
        register(route) {
          routes.push(route.path)
          return () => {}
        },
      },
      tools: {
        register(definition) {
          tools.push(definition.name)
          return () => {}
        },
      },
    }),
  )
  ok('apply() 未抛错')
} catch (error) {
  bad('apply() 抛错: ' + String(error?.stack ?? error))
}

const EXPECTED_ROUTES = [
  '/api/hindsight-global/config',
  '/api/hindsight-global/token',
  '/api/hindsight-global/import-hindsight',
  '/api/hindsight-global/test',
  '/api/hindsight-global/bank',
  '/api/hindsight-global/refresh-model',
  '/api/hindsight-global/operations',
]
const missingRoutes = EXPECTED_ROUTES.filter((path) => !routes.includes(path))
const extraRoutes = routes.filter((path) => !EXPECTED_ROUTES.includes(path))
if (missingRoutes.length === 0 && extraRoutes.length === 0) ok('注册全部 ' + EXPECTED_ROUTES.length + ' 个路由路径')
else bad('路由不符 — 缺少 ' + (missingRoutes.join(', ') || '无') + '；多出 ' + (extraRoutes.join(', ') || '无'))

for (const expected of ['hindsight_global_remember', 'hindsight_global_recall', 'hindsight_global_status']) {
  if (tools.includes(expected)) ok('注册工具 ' + expected)
  else bad('缺少工具 ' + expected)
}

process.stdout.write('4) pre-step 注入冒烟\n')
{
  const handler = handlers['agent/pre-step']
  if (typeof handler !== 'function') {
    bad('未注册 agent/pre-step')
  } else {
    globalThis.fetch = stubFetch({
      models: [{ id: 'm1', name: '画像', content: '# 稳定事实\n用户偏好中文。' }],
      memories: [{ text: '用户使用 DSH 桌面版。' }],
    })
    const agentOf = (origin) => ({ session: { header: { cwd: process.cwd(), ...(origin ? { origin } : {}) } } })
    // One stable agent object per session: the plugin's per-session cache is a
    // WeakMap keyed by the session, exactly like the real host reuses it.
    const agent = agentOf()
    const userMessage = (text) => ({ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] })
    try {
      const first = await handler({ agent, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [userMessage('帮我看看这个仓库')] }))
      if (first?.kind === 'enter' && first.messages.length === 2) ok('首步追加了一条注入消息')
      else bad('未追加注入消息（messages=' + String(first?.messages?.length) + '）')
      const injected = first?.messages?.[1]
      if (injected?.source?.kind === 'plugin:hindsight-global') ok('注入消息 source.kind 正确')
      else bad('注入消息 source.kind 异常: ' + String(injected?.source?.kind))
      const injectedText = injected?.content?.[0]?.text ?? ''
      if (
        injectedText.includes('## 用户偏好与对话风格') &&
        injectedText.includes('## 编辑与编码规范') &&
        injectedText.includes('## 相关记忆')
      )
        ok('注入文本包含两个核心页与记忆')
      else bad('注入文本内容不完整 — ' + JSON.stringify(injectedText.slice(0, 200)))
      if (injectedText.indexOf('用户偏好与对话风格') < injectedText.indexOf('相关记忆')) ok('核心页排在记忆前面')
      else bad('核心页没有排在记忆前面')

      const second = await handler({ agent, signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [userMessage('第二轮')] }))
      if (second?.messages?.length === 1) ok('同一会话不重复注入')
      else bad('同一会话发生了重复注入')

      const subagent = await handler({ agent: agentOf('subagent'), signal: new AbortController().signal }, async () => ({ kind: 'enter', messages: [userMessage('x')] }))
      if (subagent?.messages?.length === 1) ok('子代理会话不注入')
      else bad('子代理会话被注入')

      const rejected = await handler({ agent, signal: new AbortController().signal }, async () => ({ kind: 'reject' }))
      if (rejected?.kind === 'reject' && !rejected.messages) ok('非 enter 决策原样返回')
      else bad('非 enter 决策被改写')
    } catch (error) {
      bad('pre-step 冒烟抛错: ' + String(error?.stack ?? error))
    }
  }
}

globalThis.fetch = realFetch

process.stdout.write('4b) 系统提示词 section 冒烟\n')
{
  const sectionCalls = []
  const store = {}
  const registry = {
    getSectionOrder: (name) => (name === 'DEPLOYMENT_PERSONA_SUFFIX' ? 10200 : 0),
    section(definition) {
      sectionCalls.push(definition)
      return () => {}
    },
  }
  const ctx = {
    get: (name) => (name === 'credentials' ? fakeCredentials : undefined),
    on(event, handler) {
      store[event] = handler
      return () => {}
    },
    inject(_deps, callback) {
      return callback(ctx)
    },
    effect(fn) {
      return fn()
    },
    systemPrompt: registry,
    webServer: { register() { return () => {} } },
    tools: { register() { return () => {} } },
  }
  const realFetchForSection = globalThis.fetch
  try {
    entry?.apply(ctx)
    const definition = sectionCalls.find((candidate) => candidate.name === 'hindsight-global:global-memory')
    if (definition) ok('注册系统提示词 section')
    else bad('未注册系统提示词 section')
    if (definition?.order === 11200) ok('section 排在部署后缀之后（order=11200）')
    else bad('section order 异常: ' + String(definition?.order))

    globalThis.fetch = stubFetch({
      models: [{ id: 'm1', name: '画像', content: '# 稳定事实\n用户偏好中文。' }],
      memories: [{ text: '用户使用 DSH 桌面版。' }],
    })
    const agent = { session: { header: { cwd: process.cwd() } } }
    const decision = await store['agent/pre-step']?.({ agent, signal: new AbortController().signal }, async () => ({
      kind: 'enter',
      messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '帮我看看这个仓库' }] }],
    }))
    const promptText = definition?.text?.() ?? ''
    if (promptText.includes('## 用户偏好与对话风格') && promptText.includes('## 记录约定')) ok('核心页与记录约定进入系统提示词')
    else bad('系统提示词未拿到核心页 — ' + JSON.stringify(promptText.slice(0, 120)))
    const messageText = decision?.messages?.[1]?.content?.[0]?.text ?? ''
    if (messageText !== '' && !messageText.includes('## 记录约定') && !messageText.includes('## 编辑与编码规范')) ok('消息里不再重复核心页')
    else bad('消息内容不符合拆分预期 — ' + JSON.stringify(messageText.slice(0, 120)))
  } catch (error) {
    bad('section 冒烟抛错: ' + String(error?.stack ?? error))
  } finally {
    globalThis.fetch = realFetchForSection
  }
}

process.stdout.write('5) 配置与密钥卫生\n')
{
  const configPath = join(process.env.HOME || process.env.USERPROFILE || '', '.dsh', 'hindsight-global.json')
  if (existsSync(configPath)) {
    const text = readFileSync(configPath, 'utf8')
    if (/"(apiToken|token|apiKey)"\s*:/.test(text)) bad('配置文件中出现了明文密钥字段')
    else ok('配置文件不含明文密钥字段')
    const size = statSync(configPath).size
    if (size < 8192) ok('配置文件体积正常 (' + size + ' B)')
    else note('配置文件异常偏大: ' + size + ' B')
    try {
      const config = JSON.parse(text)
      if (config.enabled === false) note('注意：配置里 enabled=false，插件当前被面板关闭')
      if (config.tokenRef) ok('配置仅保存凭据引用 tokenRef=' + config.tokenRef)
    } catch {
      bad('配置文件不是合法 JSON')
    }
  } else {
    note('尚未生成 ~/.dsh/hindsight-global.json（首次保存设置时创建）')
  }
}

process.stdout.write('6) 会话归档冒烟\n')
const turnStopping = handlers['agent/turn-stopping']
if (typeof turnStopping !== 'function') {
  bad('未注册 agent/turn-stopping 钩子')
} else {
  ok('注册了 agent/turn-stopping 钩子')
  const posted = []
  globalThis.fetch = async (url, init = {}) => {
    if (String(url).includes('/memories') && (init.method ?? 'GET') === 'POST') {
      posted.push(String(init.body ?? ''))
      return new Response(JSON.stringify({ operation_id: 'op-capture' }), { status: 200 })
    }
    return new Response(JSON.stringify({ ok: true }), { status: 200 })
  }
  const session = { header: { cwd: root, origin: 'user' } }
  try {
    // Default config has sessionArchive:false, so even a long session must not write.
    await turnStopping({ agent: { session }, turn: 12, signal: undefined })
    if (posted.length === 0) ok('默认关闭时不写入记忆')
    else bad('默认关闭却写入了记忆')
    await turnStopping({ agent: undefined, turn: 12 })
    ok('缺少 agent 时安全返回')
  } catch (error) {
    bad('turn-stopping 抛错: ' + String(error?.message ?? error))
  } finally {
    globalThis.fetch = realFetch
  }
}

process.stdout.write('7) 会话归档阈值与写入\n')
{
  // The hook reads the real config file, so exercise the enabled path against it
  // and always restore the user's own file afterwards.
  const configPath = join(process.env.HOME || process.env.USERPROFILE || '', '.dsh', 'hindsight-global.json')
  const preStepHandler = handlers['agent/pre-step']
  const stopper = handlers['agent/turn-stopping']
  if (typeof preStepHandler !== 'function' || typeof stopper !== 'function') {
    bad('缺少 pre-step / turn-stopping 钩子，无法验证归档阈值')
  } else if (!existsSync(configPath)) {
    note('没有配置文件，跳过归档阈值验证')
  } else if (!(() => { try { accessSync(configPath, constants.W_OK); return true } catch { return false } })()) {
    // Sandboxed or read-only home: patching the user's config here would either
    // fail halfway or leave test values behind. Skipping is the honest answer.
    note('配置文件不可写（沙箱或只读），跳过归档阈值验证')
  } else {
    const original = readFileSync(configPath, 'utf8')
    const posted = []
    let touched = false
    try {
      const patched = { ...JSON.parse(original), sessionArchive: true, archiveAfterTurns: 7 }
      writeFileSync(configPath, JSON.stringify(patched, null, 2) + '\n', 'utf8')
      touched = true

      globalThis.fetch = async (url, init = {}) => {
        // `recall` is a POST to /memories/recall too — only a retain counts as a write.
        if (String(url).includes('/memories') && !String(url).includes('/recall') && (init.method ?? 'GET') === 'POST') {
          posted.push(String(init.body ?? ''))
          return new Response(JSON.stringify({ operation_id: 'op-capture' }), { status: 200 })
        }
        if (String(url).includes('/mental-models')) return new Response(JSON.stringify({ items: [] }), { status: 200 })
        if (String(url).includes('/memories/recall')) return new Response(JSON.stringify({ results: [] }), { status: 200 })
        return new Response(JSON.stringify({ ok: true }), { status: 200 })
      }

      const say = (text) => async () => ({ kind: 'enter', messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text }] }] })
      const length = (agent) => async () => ({ kind: 'enter', messages: [{ role: 'user', source: { kind: 'user' }, content: [{ type: 'text', text: '问题 ' + agent.n }] }] })

      // Exactly 7 turns: below the "大于 7 轮" rule.
      const seven = { n: 0, session: { header: { cwd: root, origin: 'user' } } }
      for (let i = 0; i < 7; i += 1) {
        seven.n = i
        await preStepHandler({ agent: seven, signal: new AbortController().signal }, length(seven))
      }
      await stopper({ agent: seven, turn: 7 })
      if (posted.length === 0) ok('7 轮不归档（阈值是“大于 7”）')
      else bad('7 轮就归档了，阈值判定错误')

      // 8 turns: the hook must write one digest carrying the archive tag.
      const eight = { n: 0, session: { header: { cwd: root, origin: 'user' } } }
      for (let i = 0; i < 8; i += 1) {
        eight.n = i
        await preStepHandler({ agent: eight, signal: new AbortController().signal }, length(eight))
      }
      await stopper({ agent: eight, turn: 8 })
      if (posted.length === 1) ok('8 轮触发一次归档')
      else bad('8 轮没有归档（实际写入 ' + posted.length + ' 次）')
      if (posted[0]?.includes('session-archive')) ok('归档记忆带 session-archive 标签')
      else bad('归档记忆缺少 session-archive 标签')
      if (posted[0]?.includes('问题 7')) ok('归档内容包含用户原话')
      else bad('归档内容缺少用户原话')

      await stopper({ agent: eight, turn: 9 })
      if (posted.length === 1) ok('同一会话不重复归档')
      else bad('同一会话重复归档了')
    } catch (error) {
      if (error?.code === 'EPERM' || error?.code === 'EACCES' || error?.code === 'EROFS') {
        note('配置文件不可写（沙箱或只读），跳过归档阈值验证')
      } else {
        bad('归档阈值验证抛错: ' + String(error?.stack ?? error))
      }
    } finally {
      if (touched) {
        try {
          writeFileSync(configPath, original, 'utf8')
        } catch (error) {
          bad('恢复配置文件失败，请手工检查 ' + configPath + '：' + String(error?.message ?? error))
        }
      }
      globalThis.fetch = realFetch
    }
  }
}

process.stdout.write('\n')
if (failures.length === 0) {
  process.stdout.write('PASS — 可以安装（' + notes.length + ' 条提示）\n')
} else {
  process.stdout.write('FAIL — ' + failures.length + ' 项失败\n')
  for (const failure of failures) process.stdout.write('  - ' + failure + '\n')
  process.exitCode = 1
}
