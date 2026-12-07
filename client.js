/**
 * Settings page for dsh-hindsight-global.
 *
 * Loaded by DSH's client module loader; no build step, no dependency beyond
 * React. The page talks to the plugin's own HTTP routes because DSH's settings
 * wire only serves a hardcoded whitelist of namespaces.
 */
window.__ModuleLoader__.load({
  id: 'dsh-hindsight-global',
  factory: (require) => {
    const module = { exports: {} }
    const exports = module.exports
    const React = require('react')
    const h = React.createElement

    const API = '/api/hindsight-global'
    const LOCALE_NS = 'hindsight-global'

    const DICTS = {
      zh: {
        title: '全局记忆',
        subtitle: '跨仓库、跨会话共享的 Hindsight bank：会话开始时自动注入它的心智模型与相关记忆。',
        connection: '连接',
        server: '服务器地址',
        serverHint: 'Hindsight 服务的根地址，例如 https://api.hindsight.vectorize.io（自建服务填自己的地址）',
        bank: '全局 bank 名称',
        bankHint: '默认 coding-agent::global；与 Hindsight 的 coding-agent::<repo> 区分开。',
        test: '测试连接',
        testing: '测试中…',
        save: '保存',
        saving: '保存中…',
        saved: '已保存',
        credential: '凭据',
        credentialState: '状态',
        configured: '已设置',
        notConfigured: '未设置',
        key: 'API Key',
        keyPlaceholderSet: '已设置，输入新值可替换（不会回显）',
        keyPlaceholderUnset: '粘贴 Hindsight API Key',
        keyHint: 'Key 写入 DSH 凭据库（ctx.credentials），配置文件里只保存引用，界面永不回显明文。',
        saveKey: '保存 Key',
        clearKey: '清除',
        cleared: '已清除',
        injection: '注入与工具',
        injectToggle: '会话开始时注入全局记忆',
        toolsToggle: '允许模型调用全局记忆工具',
        behaviorNote: '注入只在会话第一步进行，失败会静默降级，不影响对话。',
        archiveToggle: '会话归档：长会话结束时，把用户提出的要求归档到全局记忆',
        archiveHint: '默认关闭。归档内容只包含用户原话要点、仓库与时间，不包含模型输出；模型全程已主动写入时不会重复归档。',
        archiveAfterLabel: '触发轮数',
        archiveAfterHint: '会话轮数超过该值才归档，默认 7 轮；调小更容易触发，调大更省记忆。',
        autoRefreshToggle: '自动刷新心智模型',
        autoRefreshStrategyLabel: '刷新策略',
        autoRefreshStrategyNew: '有新增时刷新',
        autoRefreshStrategyUpdate: '有更新时刷新',
        autoRefreshStrategyScheduled: '定时刷新',
        autoRefreshStrategyHint: '只作用于心智模型（Hindsight mental model），与对话用的 LLM 无关。有新增：bank 有新记忆写入时刷新；有更新：以 Hindsight 返回的过期标记（is_stale）为准，也覆盖已有记忆被更新；定时：每个周期无条件刷新所有心智模型。',
        autoRefreshLabel: '检查间隔（分钟）',
        autoRefreshPeriodLabel: '刷新周期（分钟）',
        autoRefreshHint: '自动刷新在后台排队执行，不会拖慢对话；失败的心智模型在下一个周期重试。',
        autoRefreshMinLabel: '最短刷新间隔（分钟）',
        autoRefreshMinHint: '同一心智模型两次自动刷新至少间隔这么久，窗口内的触发直接跳过，防止刷新过于频繁。',
        bankContent: '全局 bank 内容',
        refresh: '刷新',
        loading: '加载中…',
        memories: '记忆',
        models: '心智模型',
        emptyMemories: '暂无记忆。让模型调用 hindsight_global_remember 写一条试试。',
        emptyModels: '暂无心智模型。心智模型可在 Hindsight 服务端创建后自动出现在这里。',
        stale: '可能已过期',
        refreshedAt: '更新于',
        refreshModel: '重建',
        noContent: '（无内容）',
        importHindsight: '从 Hindsight 配置导入',
        importHint: '读取 ~/.hindsight/coding-agent.json 的服务器地址与 Key（仅在你点击时执行）。',
        imported: '已导入',
        configPath: '配置文件',
        failed: '操作失败',
        networkHint: '请检查服务器地址、Key，以及本机代理是否允许访问该域名。',
        statusOk: '连接正常',
        statusFail: '连接失败',
        statsLine: '记忆 {memories} 条 · 心智模型 {models} 个',
        lastWrite: '最近写入',
        enabled: '插件启用',
        disabledByMarker: '已被外部开关停用（DISABLED / 环境变量）',
        coreToggle: '会话开始时优先注入核心两页（用户偏好 / 编辑规范）',
        autoCreateToggle: '缺失时自动创建核心页（含自动建 bank）',
        coreBadge: '核心页',
        seedNote: '服务端尚未生成（重建后需等几十秒），当前显示内置初始内容',
        expand: '展开',
        collapse: '收起',
        more: '加载更多',
        moreHint: '当前显示 {shown} 条，每页 {size} 条',
        ensuredBank: '已初始化全局 bank（写入了一条种子记忆）',
        ensuredCreated: '已自动创建核心页：{names}',
        ensuredPending: '正在后台创建核心页：{names}',
        importFound: '已读到 Hindsight 配置中的服务器地址与 Key',
        budgetTitle: '注入预算',
        budgetLabel: '总预算（字）',
        coreCharsLabel: '每个核心页上限（字）',
        modelCountLabel: '其它心智模型条数',
        memoryCountLabel: '记忆条数',
        saveBudget: '保存预算',
        budgetHint: '总预算用完时先丢记忆、再丢其它模型；核心页只截短、不丢弃。',
        budgetPreview: '当前上限约 {chars} 字：核心页 {core} · 模型 {models} 条 · 记忆 {memories} 条',
        budgetSaved: '预算已保存',
        rebuilding: '重建中…',
        rebuildQueued: '已提交，等待服务端响应…',
        rebuildSubmitted: '已提交重建：服务端异步生成，几十秒后列表会自动刷新',
        rebuildFailed: '重建失败：{message}',
        emptyAfterRefresh: '服务端已刷新但没生成内容：多半是服务端 reflect（LLM 生成）未配置或超时；面板暂时继续使用内置初始内容。',
      },
      en: {
        title: 'Global memory',
        subtitle: 'One Hindsight bank shared across repositories and sessions. Its mental models and relevant memories are injected at the start of a session.',
        connection: 'Connection',
        server: 'Server URL',
        serverHint: 'Root URL of the Hindsight service, e.g. https://api.hindsight.vectorize.io (use your own address for self-hosted)',
        bank: 'Global bank name',
        bankHint: 'Defaults to coding-agent::global, kept apart from Hindsight coding-agent::<repo> banks.',
        test: 'Test connection',
        testing: 'Testing…',
        save: 'Save',
        saving: 'Saving…',
        saved: 'Saved',
        credential: 'Credential',
        credentialState: 'State',
        configured: 'configured',
        notConfigured: 'not set',
        key: 'API key',
        keyPlaceholderSet: 'Configured — type a new value to replace it (never echoed)',
        keyPlaceholderUnset: 'Paste your Hindsight API key',
        keyHint: 'The key is stored in DSH credentials (ctx.credentials); the config file keeps only a reference and the UI never echoes it.',
        saveKey: 'Save key',
        clearKey: 'Clear',
        cleared: 'Cleared',
        injection: 'Injection and tools',
        injectToggle: 'Inject global memory at session start',
        toolsToggle: 'Allow the model to call global-memory tools',
        behaviorNote: 'Injection happens on the first step only and degrades silently when the server is unreachable.',
        archiveToggle: 'Session archive: keep the requirements of long sessions in global memory',
        archiveHint: 'Off by default. The archive holds only the user words plus repository and time, never model output; if the model already wrote memory itself, nothing is archived.',
        archiveAfterLabel: 'Trigger after turns',
        archiveAfterHint: 'Archive only when the session exceeds this many turns; 7 by default.',
        autoRefreshToggle: 'Refresh mental models automatically',
        autoRefreshStrategyLabel: 'Refresh strategy',
        autoRefreshStrategyNew: 'On new memories',
        autoRefreshStrategyUpdate: 'On memory updates',
        autoRefreshStrategyScheduled: 'On a schedule',
        autoRefreshStrategyHint: 'Applies to Hindsight mental models only, never to the LLM you chat with. On new memories: refresh when the bank receives new writes. On memory updates: trust Hindsight\'s stale flag (is_stale), which also covers updated memories. On a schedule: refresh every mental model each period regardless of changes.',
        autoRefreshLabel: 'Check every (minutes)',
        autoRefreshPeriodLabel: 'Refresh every (minutes)',
        autoRefreshHint: 'Refreshes run in the background and never block the conversation; failed mental models are retried on the next cycle.',
        autoRefreshMinLabel: 'Minimum gap (minutes)',
        autoRefreshMinHint: 'Never refresh the same mental model more often than this; triggers inside the window are skipped.',
        bankContent: 'Global bank content',
        refresh: 'Refresh',
        loading: 'Loading…',
        memories: 'Memories',
        models: 'Mental models',
        emptyMemories: 'No memories yet. Ask the model to call hindsight_global_remember.',
        emptyModels: 'No mental models yet. Models created on the Hindsight server show up here.',
        stale: 'possibly stale',
        refreshedAt: 'updated',
        refreshModel: 'Rebuild',
        noContent: '(empty)',
        importHindsight: 'Import from Hindsight config',
        importHint: 'Reads server URL and key from ~/.hindsight/coding-agent.json, only when you click.',
        imported: 'Imported',
        configPath: 'Config file',
        failed: 'Failed',
        networkHint: 'Check the server URL, the key, and whether the local proxy allows this host.',
        statusOk: 'Connection OK',
        statusFail: 'Connection failed',
        statsLine: '{memories} memories · {models} mental models',
        lastWrite: 'last write',
        enabled: 'Plugin enabled',
        disabledByMarker: 'Disabled externally (DISABLED marker / env var)',
        coreToggle: 'Inject the two core pages first at session start (preferences / standards)',
        autoCreateToggle: 'Create missing core pages (also creates the bank)',
        coreBadge: 'core',
        seedNote: 'Not generated by the server yet — built-in seed text is shown',
        expand: 'Expand',
        collapse: 'Collapse',
        more: 'Load more',
        moreHint: 'Showing {shown} of at least {size} per page',
        ensuredBank: 'Global bank initialised (one seed memory written)',
        ensuredCreated: 'Core pages created: {names}',
        ensuredPending: 'Creating core pages in the background: {names}',
        importFound: 'Server URL and key found in the Hindsight config',
        budgetTitle: 'Injection budget',
        budgetLabel: 'Total budget (chars)',
        coreCharsLabel: 'Per core page (chars)',
        modelCountLabel: 'Other mental models',
        memoryCountLabel: 'Memories',
        saveBudget: 'Save budget',
        budgetHint: 'When the budget runs out memories are dropped first, then other models; core pages are only shortened, never dropped.',
        budgetPreview: 'About {chars} chars: core {core} · models {models} · memories {memories}',
        budgetSaved: 'Budget saved',
        rebuilding: 'Rebuilding…',
        rebuildQueued: 'Submitted, waiting for the server…',
        rebuildSubmitted: 'Rebuild queued: generation is asynchronous, the list reloads itself shortly',
        rebuildFailed: 'Rebuild failed: {message}',
        emptyAfterRefresh: 'The server refreshed but produced no content: reflect (LLM generation) is likely unconfigured or timing out; the panel keeps using the built-in starting text.',
      },
    }

    let clientCtx
    const listeners = new Set()

    function lang() {
      try {
        return clientCtx?.locale?.getSnapshot?.().active === 'en' ? 'en' : 'zh'
      } catch {
        return 'zh'
      }
    }

    function t(key, params) {
      const table = DICTS[lang()] || DICTS.zh
      let text = table[key] ?? DICTS.zh[key] ?? key
      if (params) {
        for (const [name, value] of Object.entries(params)) text = text.split('{' + name + '}').join(String(value))
      }
      return text
    }

    const styles = {
      page: { maxWidth: 760, padding: '4px 0 32px', fontSize: 13, lineHeight: 1.55, color: 'inherit' },
      title: { margin: '0 0 4px', fontSize: 18, fontWeight: 600, color: 'inherit' },
      subtitle: { margin: '0 0 18px', opacity: 0.65, color: 'inherit' },
      card: { border: '1px solid rgba(127,127,127,0.28)', borderRadius: 10, padding: '14px 16px', marginBottom: 14, background: 'transparent' },
      cardTitle: { margin: '0 0 10px', fontSize: 13, fontWeight: 600, letterSpacing: '0.02em', opacity: 0.9, color: 'inherit' },
      row: { display: 'flex', gap: 8, alignItems: 'center', marginBottom: 8, flexWrap: 'wrap' },
      label: { display: 'block', margin: '0 0 4px', fontWeight: 500, color: 'inherit' },
      hint: { margin: '2px 0 10px', opacity: 0.55, fontSize: 12, color: 'inherit' },
      input: {
        flex: '1 1 260px', minWidth: 180, padding: '7px 9px', borderRadius: 7,
        border: '1px solid rgba(127,127,127,0.4)', background: 'rgba(127,127,127,0.06)',
        color: 'inherit', fontSize: 13, outline: 'none',
      },
      button: {
        padding: '7px 12px', borderRadius: 7, border: '1px solid rgba(127,127,127,0.4)',
        background: 'rgba(79,124,255,0.12)', color: 'inherit', cursor: 'pointer', fontSize: 13,
      },
      buttonQuiet: {
        padding: '5px 10px', borderRadius: 7, border: '1px solid rgba(127,127,127,0.32)',
        background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12,
      },
      danger: {
        padding: '5px 10px', borderRadius: 7, border: '1px solid rgba(220,90,90,0.45)',
        background: 'transparent', color: 'inherit', cursor: 'pointer', fontSize: 12,
      },
      badge: { fontSize: 12, padding: '2px 8px', borderRadius: 999, border: '1px solid rgba(127,127,127,0.35)' },
      okBadge: { fontSize: 12, padding: '2px 8px', borderRadius: 999, border: '1px solid rgba(80,170,110,0.55)', color: 'rgba(70,160,100,0.95)' },
      failBadge: { fontSize: 12, padding: '2px 8px', borderRadius: 999, border: '1px solid rgba(220,90,90,0.55)', color: 'rgba(200,80,80,0.95)' },
      note: { fontSize: 12, opacity: 0.6, marginTop: 6, color: 'inherit' },
      item: { borderTop: '1px solid rgba(127,127,127,0.2)', padding: '9px 0' },
      itemHead: { display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' },
      mono: { fontSize: 11, opacity: 0.55, color: 'inherit' },
      pre: {
        margin: '6px 0 0', padding: '8px 10px', borderRadius: 8, background: 'rgba(127,127,127,0.09)',
        whiteSpace: 'pre-wrap', wordBreak: 'break-word', fontSize: 12, lineHeight: 1.5,
        maxHeight: 240, overflow: 'auto', fontFamily: 'inherit', color: 'inherit',
      },
      errorBox: {
        border: '1px solid rgba(220,90,90,0.45)', background: 'rgba(220,90,90,0.08)',
        borderRadius: 8, padding: '8px 10px', marginBottom: 12, fontSize: 12, color: 'inherit',
      },
      switchRow: { display: 'flex', alignItems: 'center', gap: 8, margin: '6px 0' },
      checkbox: { width: 15, height: 15, accentColor: '#4f7cff' },
      // A hard ceiling for both lists: a bank with hundreds of memories must
      // scroll inside its card instead of stretching the settings page forever.
      scroll: { maxHeight: 320, overflowY: 'auto', overscrollBehavior: 'contain', paddingRight: 4 },
      sectionHead: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 12 },
      coreBadge: {
        fontSize: 11, padding: '1px 7px', borderRadius: 999,
        border: '1px solid rgba(79,124,255,0.55)', color: 'rgba(79,124,255,0.95)',
      },
      moreRow: { display: 'flex', alignItems: 'center', gap: 8, marginTop: 8 },
      inlineNote: { fontSize: 12, marginTop: 6, color: 'rgba(70,160,100,0.95)' },
      inlineError: { fontSize: 12, marginTop: 6, color: 'rgba(200,80,80,0.95)' },
      inlineWarn: { fontSize: 12, marginTop: 6, color: 'rgba(210,150,60,0.95)' },
      budgetRow: { display: 'flex', gap: 10, flexWrap: 'wrap', margin: '4px 0 2px' },
      budgetField: { display: 'flex', flexDirection: 'column', gap: 3, flex: '1 1 120px', minWidth: 104 },
      budgetLabel: { fontSize: 11, opacity: 0.7, color: 'inherit' },
      budgetInput: {
        padding: '6px 8px', borderRadius: 7, border: '1px solid rgba(127,127,127,0.4)',
        background: 'rgba(127,127,127,0.06)', color: 'inherit', fontSize: 13, outline: 'none', width: '100%',
      },
      select: {
        padding: '6px 8px', borderRadius: 7, border: '1px solid rgba(127,127,127,0.4)',
        background: 'rgba(127,127,127,0.06)', color: 'inherit', fontSize: 13, outline: 'none', width: '100%',
      },
    }

    // The settings shell wraps plugin pages in clickable navigation; stop the
    // event so a button press cannot be treated as a row click and swallowed.
    function act(handler) {
      return (event) => {
        if (event && typeof event.preventDefault === 'function') event.preventDefault()
        if (event && typeof event.stopPropagation === 'function') event.stopPropagation()
        return handler(event)
      }
    }

    async function api(path, init) {
      const response = await fetch(API + path, {
        headers: { 'content-type': 'application/json' },
        ...init,
      })
      const data = await response.json().catch(() => ({}))
      if (!response.ok) {
        const message = data?.error?.message || 'HTTP ' + response.status
        const error = new Error(message)
        error.code = data?.error?.code
        error.status = response.status
        throw error
      }
      return data
    }

    function formatTime(value) {
      if (!value) return ''
      const date = new Date(value)
      if (Number.isNaN(date.getTime())) return String(value)
      try {
        return date.toLocaleString(lang() === 'en' ? 'en-US' : 'zh-CN', { hour12: false })
      } catch {
        return String(value)
      }
    }

    function StatusDot(props) {
      return h('span', { style: props.configured ? styles.okBadge : styles.badge }, props.configured ? t('configured') : t('notConfigured'))
    }

    function Section() {
      const [, force] = React.useState(0)
      const [loading, setLoading] = React.useState(true)
      const [error, setError] = React.useState('')
      const [notice, setNotice] = React.useState('')
      const [config, setConfig] = React.useState(null)
      const [token, setToken] = React.useState({ configured: false, source: null })
      const [hints, setHints] = React.useState({})
      const [apiUrl, setApiUrl] = React.useState('')
      const [bank, setBank] = React.useState('')
      const [keyValue, setKeyValue] = React.useState('')
      const [busy, setBusy] = React.useState('')
      const [testResult, setTestResult] = React.useState(null)
      const [bankData, setBankData] = React.useState(null)
      const [bankLoading, setBankLoading] = React.useState(false)
      const [pageSize, setPageSize] = React.useState(20)
      const pageSizeRef = React.useRef(20)
      const [expanded, setExpanded] = React.useState({})
      const [modelStatus, setModelStatus] = React.useState({})
      const [budgetForm, setBudgetForm] = React.useState({ budget: '', coreChars: '', modelCount: '', memoryCount: '' })
      const [archiveAfter, setArchiveAfter] = React.useState(7)
      const [autoRefreshMinutes, setAutoRefreshMinutes] = React.useState(15)
      const [autoRefreshStrategy, setAutoRefreshStrategy] = React.useState('new')
      const [autoRefreshMinMinutes, setAutoRefreshMinMinutes] = React.useState(10)
      const mountedRef = React.useRef(true)
      const timersRef = React.useRef([])

      React.useEffect(() => {
        mountedRef.current = true
        const listener = () => force((value) => value + 1)
        listeners.add(listener)
        return () => {
          mountedRef.current = false
          for (const timer of timersRef.current) clearTimeout(timer)
          timersRef.current = []
          listeners.delete(listener)
        }
      }, [])

      const applyConfig = React.useCallback((data) => {
        setConfig(data.config)
        setToken(data.token ?? { configured: false, source: null })
        setHints(data.hints ?? {})
        setApiUrl(data.config?.apiUrl ?? '')
        setBank(data.config?.bank ?? '')
        if (Number.isFinite(data.config?.panelPageSize)) {
          pageSizeRef.current = data.config.panelPageSize
          setPageSize(data.config.panelPageSize)
        }
        setArchiveAfter(Number(data.config?.archiveAfterTurns) || 7)
        setAutoRefreshMinutes(Number(data.config?.autoRefreshMinutes) || 15)
        setAutoRefreshStrategy(data.config?.autoRefreshStrategy ?? 'new')
        setAutoRefreshMinMinutes(Number(data.config?.autoRefreshMinMinutes) || 10)
        setBudgetForm({
          budget: String(data.config?.budget ?? ''),
          coreChars: String(data.config?.coreChars ?? ''),
          modelCount: String(data.config?.modelCount ?? ''),
          memoryCount: String(data.config?.memoryCount ?? ''),
        })
      }, [])

      const loadConfig = React.useCallback(async () => {
        setLoading(true)
        setError('')
        try {
          applyConfig(await api('/config'))
        } catch (cause) {
          setError(cause.message)
        } finally {
          setLoading(false)
        }
      }, [applyConfig])

      const loadBank = React.useCallback(async (size) => {
        const limit = Number.isFinite(size) && size > 0 ? size : pageSizeRef.current
        pageSizeRef.current = limit
        setPageSize(limit)
        setBankLoading(true)
        try {
          setBankData(await api('/bank?memories=' + limit + '&models=' + limit))
        } catch (cause) {
          setBankData({ ok: false, error: { message: cause.message }, memories: [], models: [] })
        } finally {
          setBankLoading(false)
        }
      }, [])

      React.useEffect(() => {
        loadConfig()
        loadBank()
      }, [loadConfig, loadBank])

      const saveConfig = async (patch, done) => {
        setBusy('config')
        setError('')
        try {
          const data = await api('/config', { method: 'POST', body: JSON.stringify(patch) })
          applyConfig({ config: data.config, token: data.token, hints })
          setNotice(t('saved'))
          if (done) done()
        } catch (cause) {
          setError(cause.message)
        } finally {
          setBusy('')
        }
      }

      const budgetInput = (key, label) => h(
        'label',
        { style: styles.budgetField },
        h('span', { style: styles.budgetLabel }, label),
        h('input', {
          type: 'number',
          style: styles.budgetInput,
          value: budgetForm[key],
          onChange: (event) => setBudgetForm({ ...budgetForm, [key]: event.target.value }),
        }),
      )

      const saveBudget = async () => {
        const patch = {}
        for (const key of ['budget', 'coreChars', 'modelCount', 'memoryCount']) {
          const value = Number(budgetForm[key])
          if (Number.isFinite(value)) patch[key] = value
        }
        await saveConfig(patch)
        setNotice(t('budgetSaved'))
      }

      const runTest = async () => {
        setBusy('test')
        setTestResult(null)
        setError('')
        try {
          const data = await api('/test', { method: 'POST', body: JSON.stringify({ apiUrl, bank }) })
          setTestResult(data.result)
        } catch (cause) {
          setTestResult({ ok: false, message: cause.message })
        } finally {
          setBusy('')
        }
      }

      const saveKey = async () => {
        if (keyValue.trim() === '') return
        setBusy('token')
        setError('')
        try {
          const data = await api('/token', { method: 'POST', body: JSON.stringify({ value: keyValue }) })
          setToken(data.token)
          setKeyValue('')
          setNotice(t('saved'))
        } catch (cause) {
          setError(cause.message)
        } finally {
          setBusy('')
        }
      }

      const clearKey = async () => {
        setBusy('token')
        setError('')
        try {
          const data = await api('/token', { method: 'DELETE' })
          setToken(data.token)
          setNotice(t('cleared'))
        } catch (cause) {
          setError(cause.message)
        } finally {
          setBusy('')
        }
      }

      const importHindsight = async () => {
        setBusy('import')
        setError('')
        try {
          const data = await api('/import-hindsight', { method: 'POST' })
          applyConfig({ config: data.config, token: data.token, hints })
          setNotice(t('imported'))
        } catch (cause) {
          setError(cause.message)
        } finally {
          setBusy('')
        }
      }

      const markModel = (id, text, kind) => {
        setModelStatus((current) => ({ ...current, [id]: { text, kind: kind ?? 'info' } }))
      }

      const refreshModel = async (id) => {
        setBusy('model:' + id)
        setError('')
        markModel(id, t('rebuildQueued'))
        try {
          const data = await api('/refresh-model', { method: 'POST', body: JSON.stringify({ id }) })
          markModel(id, data.operationId ? t('rebuildSubmitted') : t('saved'))
          await loadBank(pageSizeRef.current)
          // Hindsight regenerates asynchronously: reload again shortly so the
          // new content appears without the user hunting for the 刷新 button.
          for (const delay of [8000, 25000]) {
            const timer = setTimeout(() => {
              timersRef.current = timersRef.current.filter((value) => value !== timer)
              if (mountedRef.current) loadBank(pageSizeRef.current).catch(() => {})
            }, delay)
            timersRef.current.push(timer)
          }
        } catch (cause) {
          markModel(id, t('rebuildFailed', { message: cause.message }), 'error')
          setError(cause.message)
        } finally {
          setBusy('')
        }
      }

      if (loading) {
        return h('div', { style: styles.page }, h('div', { style: styles.hint }, t('loading')))
      }

      const memories = bankData?.memories ?? []
      const models = bankData?.models ?? []
      const stats = bankData?.stats ?? null
      const ensured = bankData?.ensured ?? null
      const coreModels = models.filter((model) => model.isCore)
      const otherModels = models.filter((model) => !model.isCore)
      const orderedModels = [...coreModels, ...otherModels]
      const ensuredText = []
      if (ensured?.bankCreated) ensuredText.push(t('ensuredBank'))
      if (ensured?.created?.length) ensuredText.push(t('ensuredCreated', { names: ensured.created.join('、') }))
      if (ensured?.pending?.length) ensuredText.push(t('ensuredPending', { names: ensured.pending.join('、') }))

      return h(
        'div',
        { style: styles.page },
        h('h2', { style: styles.title }, t('title')),
        h('p', { style: styles.subtitle }, t('subtitle')),

        error ? h('div', { style: styles.errorBox }, t('failed') + '：' + error + ' ' + t('networkHint')) : null,
        notice ? h('div', { style: { ...styles.note, marginBottom: 10 } }, notice) : null,
        ensuredText.length > 0 && !error
          ? h('div', { style: { ...styles.note, marginBottom: 10 } }, ensuredText.join(' · '))
          : null,

        h(
          'div',
          { style: styles.card },
          h('div', { style: styles.cardTitle }, t('connection')),
          h('label', { style: styles.label }, t('server')),
          h(
            'div',
            { style: styles.row },
            h('input', {
              style: styles.input,
              value: apiUrl,
              spellCheck: false,
              onChange: (event) => setApiUrl(event.target.value),
            }),
            h(
              'button',
              { style: styles.button, disabled: busy === 'config', onClick: () => saveConfig({ apiUrl }, () => loadBank()) },
              busy === 'config' ? t('saving') : t('save'),
            ),
            h('button', {
              type: 'button',
              style: styles.buttonQuiet,
              disabled: busy === 'test',
              onClick: act(runTest),
            }, busy === 'test' ? t('testing') : t('test')),
          ),
          h('div', { style: styles.hint }, t('serverHint')),
          h('label', { style: styles.label }, t('bank')),
          h(
            'div',
            { style: styles.row },
            h('input', {
              style: styles.input,
              value: bank,
              spellCheck: false,
              onChange: (event) => setBank(event.target.value),
            }),
            h(
              'button',
              { style: styles.button, disabled: busy === 'config', onClick: () => saveConfig({ bank }, () => loadBank()) },
              busy === 'config' ? t('saving') : t('save'),
            ),
          ),
          h('div', { style: styles.hint }, t('bankHint')),
          testResult
            ? h(
                'div',
                { style: { ...styles.row, marginTop: 4 } },
                h('span', { style: testResult.ok ? styles.okBadge : styles.failBadge },
                  testResult.ok ? t('statusOk') : t('statusFail')),
                h('span', { style: styles.mono },
                  testResult.ok
                    ? testResult.latencyMs + ' ms'
                    : (testResult.code || '') + ' ' + (testResult.status || '') + ' ' + (testResult.message || '')),
              )
            : null,
        ),

        h(
          'div',
          { style: styles.card },
          h('div', { style: styles.cardTitle }, t('credential')),
          h(
            'div',
            { style: { ...styles.row, marginBottom: 2 } },
            h('span', { style: styles.label, margin: 0 }, t('credentialState')),
            h(StatusDot, { configured: token?.configured }),
            token?.source ? h('span', { style: styles.mono }, '(' + token.source + ')') : null,
          ),
          h('div', { style: { height: 8 } }),
          h(
            'div',
            { style: styles.row },
            h('input', {
              style: styles.input,
              type: 'password',
              autoComplete: 'off',
              value: keyValue,
              placeholder: token?.configured ? t('keyPlaceholderSet') : t('keyPlaceholderUnset'),
              onChange: (event) => setKeyValue(event.target.value),
            }),
            h('button', { type: 'button', style: styles.button, disabled: busy === 'token' || keyValue.trim() === '', onClick: saveKey }, t('saveKey')),
            h('button', { type: 'button', style: styles.danger, disabled: busy === 'token' || !token?.configured, onClick: clearKey }, t('clearKey')),
          ),
          h('div', { style: styles.hint }, t('keyHint')),
          hints.hindsightConfigFound
            ? h(
                'div',
                { style: styles.row },
                h('button', { type: 'button', style: styles.buttonQuiet, disabled: busy === 'import', onClick: importHindsight }, t('importHindsight')),
                h('span', { style: styles.mono }, t('importFound')),
              )
            : null,
        ),

        h(
          'div',
          { style: styles.card },
          h('div', { style: styles.cardTitle }, t('injection')),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.inject !== false,
              onChange: (event) => saveConfig({ inject: event.target.checked }),
            }),
            h('span', null, t('injectToggle')),
          ),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.tools !== false,
              onChange: (event) => saveConfig({ tools: event.target.checked }),
            }),
            h('span', null, t('toolsToggle')),
          ),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.corePages !== false,
              onChange: (event) => saveConfig({ corePages: event.target.checked }, () => loadBank(pageSize)),
            }),
            h('span', null, t('coreToggle')),
          ),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.autoCreatePages !== false,
              onChange: (event) => saveConfig({ autoCreatePages: event.target.checked }),
            }),
            h('span', null, t('autoCreateToggle')),
          ),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.sessionArchive === true,
              onChange: (event) => saveConfig({ sessionArchive: event.target.checked }),
            }),
            h('span', null, t('archiveToggle')),
          ),
          h('div', { style: styles.hint }, t('archiveHint')),
          h(
            'div',
            { style: styles.budgetRow },
            h(
              'label',
              { style: styles.budgetField },
              h('span', { style: styles.budgetLabel }, t('archiveAfterLabel')),
              h('input', {
                type: 'number',
                min: 1,
                max: 100,
                step: 1,
                style: styles.budgetInput,
                value: archiveAfter,
                onChange: (event) => setArchiveAfter(event.target.value),
                onBlur: () => {
                  const next = Number(archiveAfter)
                  // An emptied field must not silently become "archive almost every session".
                  if (!Number.isFinite(next) || next <= 0) {
                    setArchiveAfter(Number(config?.archiveAfterTurns) || 7)
                    return
                  }
                  saveConfig({ archiveAfterTurns: next })
                },
              }),
            ),
          ),
          h('div', { style: styles.hint }, t('archiveAfterHint')),
          h(
            'label',
            { style: styles.switchRow },
            h('input', {
              type: 'checkbox',
              style: styles.checkbox,
              checked: config?.autoRefreshModels !== false,
              onChange: (event) => saveConfig({ autoRefreshModels: event.target.checked }),
            }),
            h('span', null, t('autoRefreshToggle')),
          ),
          h(
            'div',
            { style: styles.budgetRow },
            h(
              'label',
              { style: styles.budgetField },
              h('span', { style: styles.budgetLabel }, t('autoRefreshStrategyLabel')),
              h(
                'select',
                {
                  style: styles.select,
                  value: autoRefreshStrategy,
                  onChange: (event) => saveConfig({ autoRefreshStrategy: event.target.value }),
                },
                h('option', { value: 'new' }, t('autoRefreshStrategyNew')),
                h('option', { value: 'update' }, t('autoRefreshStrategyUpdate')),
                h('option', { value: 'scheduled' }, t('autoRefreshStrategyScheduled')),
              ),
            ),
          ),
          h('div', { style: styles.hint }, t('autoRefreshStrategyHint')),
          h(
            'div',
            { style: styles.budgetRow },
            h(
              'label',
              { style: styles.budgetField },
              h(
                'span',
                { style: styles.budgetLabel },
                autoRefreshStrategy === 'scheduled' ? t('autoRefreshPeriodLabel') : t('autoRefreshLabel'),
              ),
              h('input', {
                type: 'number',
                min: 1,
                max: 1440,
                step: 1,
                style: styles.budgetInput,
                value: autoRefreshMinutes,
                onChange: (event) => setAutoRefreshMinutes(event.target.value),
                onBlur: () => {
                  const next = Number(autoRefreshMinutes)
                  if (!Number.isFinite(next) || next <= 0) {
                    setAutoRefreshMinutes(Number(config?.autoRefreshMinutes) || 15)
                    return
                  }
                  saveConfig({ autoRefreshMinutes: next })
                },
              }),
            ),
            h(
              'label',
              { style: styles.budgetField },
              h('span', { style: styles.budgetLabel }, t('autoRefreshMinLabel')),
              h('input', {
                type: 'number',
                min: 1,
                max: 1440,
                step: 1,
                style: styles.budgetInput,
                value: autoRefreshMinMinutes,
                onChange: (event) => setAutoRefreshMinMinutes(event.target.value),
                onBlur: () => {
                  const next = Number(autoRefreshMinMinutes)
                  if (!Number.isFinite(next) || next <= 0) {
                    setAutoRefreshMinMinutes(Number(config?.autoRefreshMinMinutes) || 10)
                    return
                  }
                  saveConfig({ autoRefreshMinMinutes: next })
                },
              }),
            ),
          ),
          h('div', { style: styles.hint }, t('autoRefreshMinHint')),
          h('div', { style: styles.sectionHead }, h('span', null, t('budgetTitle'))),
          h(
            'div',
            { style: styles.budgetRow },
            budgetInput('budget', t('budgetLabel')),
            budgetInput('coreChars', t('coreCharsLabel')),
            budgetInput('modelCount', t('modelCountLabel')),
            budgetInput('memoryCount', t('memoryCountLabel')),
          ),
          h('div', { style: styles.note }, t('budgetHint')),
          h('div', { style: styles.note }, t('budgetPreview', {
            chars: config?.budget ?? 6000,
            core: config?.coreChars ?? 1800,
            models: config?.modelCount ?? 4,
            memories: config?.memoryCount ?? 6,
          })),
          h(
            'div',
            { style: styles.row },
            h('button', {
              type: 'button',
              style: styles.button,
              disabled: busy === 'config',
              onClick: act(saveBudget),
            }, busy === 'config' ? t('saving') : t('saveBudget')),
          ),
          h('div', { style: styles.note }, t('behaviorNote')),
        ),

        h(
          'div',
          { style: styles.card },
          h(
            'div',
            { style: { ...styles.row, justifyContent: 'space-between' } },
            h('div', { style: styles.cardTitle, margin: 0 }, t('bankContent')),
            h('button', { type: 'button', style: styles.buttonQuiet, disabled: bankLoading, onClick: act(() => loadBank(pageSize)) }, bankLoading ? t('loading') : t('refresh')),
          ),
          h(
            'div',
            { style: styles.mono },
            t('statsLine', { memories: memories.length, models: models.length }) +
              (stats?.last_memory_write_at ? ' · ' + t('lastWrite') + ' ' + formatTime(stats.last_memory_write_at) : '') +
              ' · ' + (bankData?.bank ?? config?.bank ?? '') +
              (bankData?.page?.hasMoreMemories ? ' · ' + t('moreHint', { shown: memories.length, size: pageSize }) : ''),
          ),
          bankData && bankData.ok === false ? h('div', { style: styles.errorBox, marginTop: 8 }, bankData.error?.message || '') : null,

          h('div', { style: styles.sectionHead }, h('div', { style: { ...styles.label, margin: 0 } }, t('models'))),
          models.length === 0
            ? h('div', { style: styles.hint }, t('emptyModels'))
            : h(
                'div',
                { style: styles.scroll },
                orderedModels.map((model) => {
                  const open = expanded[model.id] === true
                  const content = model.content || ''
                  const body =
                    content === ''
                      ? t('seedNote')
                      : open || content.length <= 400
                        ? content
                        : content.slice(0, 400).trimEnd() + '…'
                  return h(
                    'div',
                    { key: 'model-' + model.id, style: styles.item },
                    h(
                      'div',
                      { style: styles.itemHead },
                      h(
                        'span',
                        { style: { ...styles.row, margin: 0 } },
                        model.isCore ? h('span', { style: styles.coreBadge }, t('coreBadge')) : null,
                        h('strong', null, model.name || model.id),
                      ),
                      h(
                        'span',
                        { style: { ...styles.row, margin: 0 } },
                        model.isStale ? h('span', { style: styles.badge }, t('stale')) : null,
                        model.lastRefreshedAt
                          ? h('span', { style: styles.mono }, t('refreshedAt') + ' ' + formatTime(model.lastRefreshedAt))
                          : null,
                        content.length > 400
                          ? h(
                              'button',
                              {
                                type: 'button',
                                style: styles.buttonQuiet,
                                onClick: act(() => setExpanded({ ...expanded, [model.id]: !open })),
                              },
                              open ? t('collapse') : t('expand'),
                            )
                          : null,
                        h(
                          'button',
                          {
                            type: 'button',
                            style: busy === 'model:' + model.id ? { ...styles.buttonQuiet, opacity: 0.55 } : styles.buttonQuiet,
                            disabled: busy === 'model:' + model.id,
                            onClick: act(() => { refreshModel(model.id) }),
                          },
                          busy === 'model:' + model.id ? t('rebuilding') : t('refreshModel'),
                        ),
                      ),
                    ),
                    !content && model.lastRefreshedAt
                      ? h('div', { style: styles.inlineWarn }, t('emptyAfterRefresh'))
                      : null,
                    modelStatus[model.id]
                      ? h(
                          'div',
                          {
                            style: modelStatus[model.id].kind === 'error'
                              ? styles.inlineError
                              : styles.inlineNote,
                          },
                          modelStatus[model.id].text,
                        )
                      : null,
                    model.sourceQuery ? h('div', { style: styles.mono }, model.sourceQuery) : null,
                    h('pre', { style: styles.pre }, body),
                  )
                }),
              ),

          h('div', { style: styles.sectionHead }, h('div', { style: { ...styles.label, margin: 0 } }, t('memories'))),
          memories.length === 0
            ? h('div', { style: styles.hint }, t('emptyMemories'))
            : h(
                'div',
                { style: styles.scroll },
                memories.map((memory) =>
                  h(
                    'div',
                    { key: 'memory-' + memory.id, style: styles.item },
                    h('div', null, memory.text || t('noContent')),
                    h(
                      'div',
                      { style: styles.mono },
                      [formatTime(memory.createdAt), Array.isArray(memory.tags) && memory.tags.length ? memory.tags.join(' · ') : '']
                        .filter(Boolean)
                        .join('  ·  '),
                    ),
                  ),
                ),
              ),
          bankData?.page?.hasMoreMemories
            ? h(
                'div',
                { style: styles.moreRow },
                h(
                  'button',
                  {
                    style: styles.buttonQuiet,
                    disabled: bankLoading,
                    onClick: () => {
                      const next = pageSize + (config?.panelPageSize || 20)
                      setPageSize(next)
                      loadBank(next)
                    },
                  },
                  bankLoading ? t('loading') : t('more'),
                ),
              )
            : null,
        ),

        h('div', { style: styles.note }, t('configPath') + '：~/.dsh/hindsight-global.json'),
      )
    }

    function apply(ctx) {
      clientCtx = ctx
      try {
        ctx.effect(() => ctx.locale.register(LOCALE_NS, DICTS), 'hindsight-global: dictionaries')
      } catch (error) {
        // localized strings fall back to the built-in table
      }
      const label = () => t('title')
      // Deliberately unguarded: `inject` above guarantees `slots`, so a throw here
      // is a real incompatibility and must surface on 设置 → 插件 → 插件列表
      // instead of silently leaving the settings page missing.
      ctx.slots.inject('settings.section', () =>
        ctx.slots.register(
          {
            name: 'settings.section',
            id: 'hindsight-global',
            order: 260,
            locale: LOCALE_NS,
            label,
          },
          Section,
        ),
      )
      try {
        if (typeof ctx.locale.subscribe === 'function') {
          ctx.effect(
            () =>
              ctx.locale.subscribe(() => {
                for (const listener of listeners) listener()
              }),
            'hindsight-global: language',
          )
        }
      } catch {
        // optional
      }
    }

    // Cordis only exposes a service through `ctx` when the plugin declares it here.
    // Without this the host mounts the entry, `ctx.slots` is undefined, the guarded
    // registration below silently skips, and the settings page never appears.
    module.exports.inject = ['slots', 'locale']
    Object.assign(module.exports, { apply, Section })
    return module.exports
  },
})
