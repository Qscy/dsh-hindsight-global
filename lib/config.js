/**
 * Configuration for dsh-hindsight-global.
 *
 * Two hard rules live here:
 *  1. The API token NEVER enters this file. Only a credential reference does;
 *     the value lives in DSH's credential store (ctx.credentials).
 *  2. Nothing in this module may throw at the top level or on a broken file:
 *     DSH boots all-or-nothing, so a corrupt config must degrade to defaults.
 */
import { appendFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

export const CONFIG_DIR = join(homedir(), '.dsh', 'hindsight-global')
export const CONFIG_PATH = join(homedir(), '.dsh', 'hindsight-global.json')
export const DISABLED_MARKER = join(CONFIG_DIR, 'DISABLED')
export const BOOT_LOG = join(CONFIG_DIR, 'boot.log')
export const BACKUP_ROOT = join(homedir(), '.dsh', 'backups', 'hindsight-global')
export const HINDSIGHT_AGENT_CONFIG = join(homedir(), '.hindsight', 'coding-agent.json')

export const DEFAULT_TOKEN_REF = 'DSH_HINDSIGHT_GLOBAL_TOKEN'
export const DEFAULT_API_URL = 'https://api.hindsight.vectorize.io'
export const DEFAULT_BANK = 'coding-agent::global'

export const DEFAULTS = Object.freeze({
  enabled: true,
  apiUrl: DEFAULT_API_URL,
  bank: DEFAULT_BANK,
  inject: true,
  tools: true,
  tokenRef: DEFAULT_TOKEN_REF,
  corePages: true,
  autoCreatePages: true,
  panelPageSize: 20,
  budget: 6000,
  coreChars: 1800,
  modelCount: 4,
  memoryCount: 6,
  sessionArchive: false,
  archiveAfterTurns: 7,
  autoRefreshModels: true,
  autoRefreshStrategy: 'new',
  autoRefreshMinutes: 15,
  autoRefreshMinMinutes: 10,
})

/** Accepted ranges for the injection knobs, used by both the panel and sanitize. */
export const BUDGET_LIMITS = Object.freeze({
  budget: [2000, 20000],
  coreChars: [600, 4000],
  modelCount: [0, 10],
  memoryCount: [0, 20],
  archiveAfterTurns: [1, 100],
  autoRefreshMinutes: [1, 1440],
  autoRefreshMinMinutes: [1, 1440],
})

/** How the periodic check decides a mental model needs a refresh. */
export const AUTO_REFRESH_STRATEGIES = Object.freeze(['new', 'update', 'scheduled'])

const MAX_LOG_BYTES = 256 * 1024

/** Normalize a user-entered base URL: trim, default scheme https, strip trailing slashes. */
export function normalizeApiUrl(value) {
  if (typeof value !== 'string') return DEFAULT_API_URL
  let url = value.trim()
  if (url === '') return DEFAULT_API_URL
  // A foreign scheme (ftp://, file://) is a typo, not a host: fall back instead of
  // producing a nonsense URL like https://ftp//example.com.
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(url) && !/^https?:\/\//i.test(url)) return DEFAULT_API_URL
  if (!/^https?:\/\//i.test(url)) url = 'https://' + url
  url = url.replace(/\/+$/, '')
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return DEFAULT_API_URL
    return parsed.toString().replace(/\/+$/, '')
  } catch {
    return DEFAULT_API_URL
  }
}

/** A bank name that is safe to place in a URL path segment and readable in a panel. */
export function normalizeBank(value) {
  if (typeof value !== 'string') return DEFAULT_BANK
  const bank = value.trim()
  if (bank === '' || bank.length > 128) return DEFAULT_BANK
  if (!/^[A-Za-z0-9._:/-]+$/.test(bank)) return DEFAULT_BANK
  return bank
}

export function normalizeTokenRef(value) {
  if (typeof value !== 'string') return DEFAULT_TOKEN_REF
  const ref = value.trim()
  if (!/^[A-Z][A-Z0-9_]{2,63}$/.test(ref)) return DEFAULT_TOKEN_REF
  return ref
}

function pickBoolean(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/** How many rows one panel list page shows; kept small enough to stay scrollable. */
export function normalizePageSize(value) {
  const size = Number(value)
  if (!Number.isFinite(size)) return DEFAULTS.panelPageSize
  return Math.max(5, Math.min(100, Math.trunc(size)))
}

function clampNumber(value, [min, max], fallback) {
  const number = Number(value)
  if (!Number.isFinite(number)) return fallback
  return Math.max(min, Math.min(max, Math.trunc(number)))
}

/** Total characters the injected block may occupy. */
export function normalizeBudget(value) {
  return clampNumber(value, BUDGET_LIMITS.budget, DEFAULTS.budget)
}

/** Per-core-page character cap (core pages are never dropped, only shortened). */
export function normalizeCoreChars(value) {
  return clampNumber(value, BUDGET_LIMITS.coreChars, DEFAULTS.coreChars)
}

/** How many non-core mental models may be injected. */
export function normalizeModelCount(value) {
  return clampNumber(value, BUDGET_LIMITS.modelCount, DEFAULTS.modelCount)
}

/** How many recall hits may be injected. */
export function normalizeMemoryCount(value) {
  return clampNumber(value, BUDGET_LIMITS.memoryCount, DEFAULTS.memoryCount)
}

/**
 * How many turns a session must exceed before its requests are archived.
 * Round 7 is the documented default; the panel exposes the same range.
 */
export function normalizeArchiveAfterTurns(value) {
  return clampNumber(value, BUDGET_LIMITS.archiveAfterTurns, DEFAULTS.archiveAfterTurns)
}

export function normalizeAutoRefreshMinutes(value) {
  return clampNumber(value, BUDGET_LIMITS.autoRefreshMinutes, DEFAULTS.autoRefreshMinutes)
}

export function normalizeAutoRefreshStrategy(value) {
  return AUTO_REFRESH_STRATEGIES.includes(value) ? value : DEFAULTS.autoRefreshStrategy
}

/** Shortest gap between two automatic refreshes of the same model. */
export function normalizeAutoRefreshMinMinutes(value) {
  return clampNumber(value, BUDGET_LIMITS.autoRefreshMinMinutes, DEFAULTS.autoRefreshMinMinutes)
}

/** Coerce an arbitrary parsed object into a complete, valid config. */
export function sanitize(raw) {
  const input = raw && typeof raw === 'object' ? raw : {}
  return {
    enabled: pickBoolean(input.enabled, DEFAULTS.enabled),
    apiUrl: normalizeApiUrl(typeof input.apiUrl === 'string' ? input.apiUrl : DEFAULTS.apiUrl),
    bank: normalizeBank(typeof input.bank === 'string' ? input.bank : DEFAULTS.bank),
    inject: pickBoolean(input.inject, DEFAULTS.inject),
    tools: pickBoolean(input.tools, DEFAULTS.tools),
    tokenRef: normalizeTokenRef(typeof input.tokenRef === 'string' ? input.tokenRef : DEFAULTS.tokenRef),
    corePages: pickBoolean(input.corePages, DEFAULTS.corePages),
    autoCreatePages: pickBoolean(input.autoCreatePages, DEFAULTS.autoCreatePages),
    panelPageSize: normalizePageSize(input.panelPageSize),
    budget: normalizeBudget(input.budget),
    coreChars: normalizeCoreChars(input.coreChars),
    modelCount: normalizeModelCount(input.modelCount),
    memoryCount: normalizeMemoryCount(input.memoryCount),
    sessionArchive: pickBoolean(input.sessionArchive ?? input.autoCapture, DEFAULTS.sessionArchive),
    archiveAfterTurns: normalizeArchiveAfterTurns(input.archiveAfterTurns),
    autoRefreshModels: pickBoolean(input.autoRefreshModels, DEFAULTS.autoRefreshModels),
    autoRefreshStrategy: normalizeAutoRefreshStrategy(input.autoRefreshStrategy),
    autoRefreshMinutes: normalizeAutoRefreshMinutes(input.autoRefreshMinutes),
    autoRefreshMinMinutes: normalizeAutoRefreshMinMinutes(input.autoRefreshMinMinutes),
  }
}

/**
 * Read the config, tolerating every failure mode.
 * @returns {{ config: object, exists: boolean, error: string | null }}
 */
export function loadConfig() {
  try {
    if (!existsSync(CONFIG_PATH)) return { config: { ...DEFAULTS }, exists: false, error: null }
    const text = readFileSync(CONFIG_PATH, 'utf8')
    if (!text.trim()) return { config: { ...DEFAULTS }, exists: true, error: 'config is empty' }
    return { config: sanitize(JSON.parse(text)), exists: true, error: null }
  } catch (error) {
    return { config: { ...DEFAULTS }, exists: true, error: String(error?.message ?? error) }
  }
}

/**
 * Merge a patch into the config and persist it atomically.
 * @returns {{ config: object, error: string | null }}
 */
export function saveConfig(patch) {
  const current = loadConfig().config
  const next = sanitize({ ...current, ...(patch && typeof patch === 'object' ? patch : {}) })
  try {
    mkdirSync(dirname(CONFIG_PATH), { recursive: true })
    const tmp = CONFIG_PATH + '.tmp-' + process.pid
    writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 })
    renameSync(tmp, CONFIG_PATH)
    return { config: next, error: null }
  } catch (error) {
    return { config: next, error: String(error?.message ?? error) }
  }
}

/** Truthy when the environment asks the plugin to stay completely inert. */
export function disabledByEnv(env = process.env) {
  const value = env.DSH_HINDSIGHT_GLOBAL_DISABLE
  if (value === undefined) return false
  const text = String(value).trim().toLowerCase()
  return !(text === '' || text === '0' || text === 'false' || text === 'no' || text === 'off')
}

/** Truthy when the operator created the marker file (recover.mjs disable does this). */
export function disabledByMarker() {
  try {
    return existsSync(DISABLED_MARKER)
  } catch {
    return false
  }
}

/** The single decision point every entry checks before doing any work. */
export function isInert(config) {
  if (disabledByEnv()) return 'env'
  if (disabledByMarker()) return 'marker'
  if (config && config.enabled === false) return 'config'
  return null
}

/**
 * Read Hindsight's own config for the optional import button.
 * The token is returned only when explicitly asked for (a user click), and is
 * meant to be written straight into the credential store, never into a response.
 */
export function readHindsightAgentConfig(options = {}) {
  const includeToken = options && options.includeToken === true
  try {
    const text = readFileSync(HINDSIGHT_AGENT_CONFIG, 'utf8')
    const parsed = JSON.parse(text)
    const apiUrl = typeof parsed.apiUrl === 'string' ? normalizeApiUrl(parsed.apiUrl) : null
    const apiToken = typeof parsed.apiToken === 'string' ? parsed.apiToken.trim() : ''
    const out = { apiUrl, hasToken: apiToken.length > 0, error: null }
    if (includeToken) out.apiToken = apiToken
    return out
  } catch (error) {
    return { apiUrl: null, hasToken: false, error: String(error?.message ?? error) }
  }
}

/** Append one line to the boot log, rotating it once it grows past the cap. */
export function log(line) {
  const text = String(line ?? '')
  try {
    mkdirSync(CONFIG_DIR, { recursive: true })
    try {
      if (statSync(BOOT_LOG).size > MAX_LOG_BYTES) writeFileSync(BOOT_LOG, '')
    } catch {
      // missing log file: nothing to rotate
    }
    const stamp = new Date().toISOString()
    appendFileSync(BOOT_LOG, stamp + ' ' + text + '\n', 'utf8')
  } catch {
    // Logging must never take the process down.
  }
}

/** Human readable error text with the token stripped, for logs and responses. */
export function redact(value, token) {
  let text = String(value ?? '')
  if (typeof token === 'string' && token.length >= 4) text = text.split(token).join('[redacted]')
  return text.replace(/(bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, '$1[redacted]')
}
