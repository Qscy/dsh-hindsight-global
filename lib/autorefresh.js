/**
 * Keep mental models in step with the bank.
 *
 * The server's own `refresh_after_consolidation` trigger is the documented way to
 * refresh a model after new memories land, but on a self-hosted deployment it is
 * not reliable — models sat with `last_refreshed_at` days old while memories kept
 * arriving. So the plugin checks periodically instead, and the check follows the
 * configured strategy:
 *
 *  - `new`       — queue a model when the bank's newest write is newer than what
 *                  the model has seen (the plugin's original behaviour).
 *  - `update`    — trust Hindsight's own `is_stale` flag: the server marks a
 *                  model stale when anything in its scope changed, including
 *                  updates the write watermark cannot tell apart from arrivals.
 *  - `scheduled` — refresh every model on the timer regardless of changes.
 *
 * Refreshes are fired and forgotten (the server runs them asynchronously and they
 * can take a minute), with a per-model minimum gap so a stuck model cannot be
 * hammered on every tick.
 */

import {
  log,
  normalizeAutoRefreshMinMinutes,
  normalizeAutoRefreshStrategy,
  redact,
} from './config.js'
import { getStats, listMentalModels, refreshMentalModel } from './hindsight.js'

export const DEFAULT_AUTO_REFRESH_MINUTES = 15
export const MIN_AUTO_REFRESH_MINUTES = 1
export const MAX_AUTO_REFRESH_MINUTES = 1440

const lastQueued = new Map()

function timeOf(value) {
  if (!value) return 0
  const parsed = Date.parse(String(value))
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * @param {{ lastMemorySeenAt?: string|null, lastRefreshedAt?: string|null }} model
 * @param {{ last_memory_write_at?: string|null }} stats
 * @returns {boolean} true when the model has not seen the bank's newest memory
 */
export function hasNewMemories(model, stats) {
  const written = timeOf(stats?.last_memory_write_at ?? stats?.lastMemoryWriteAt)
  if (written === 0) return false
  // Accepts both the raw API object (snake_case) and the panel's camelCase view.
  const seen = timeOf(model?.lastMemorySeenAt ?? model?.last_memory_seen_at)
  if (seen === 0) {
    // Never refreshed against this bank: only worth queuing when the model has
    // been refreshed at least once, otherwise creation is still in flight.
    return timeOf(model?.lastRefreshedAt ?? model?.last_refreshed_at) > 0
  }
  return written > seen
}

/**
 * Hindsight's own staleness flag: true when anything in the model's scope changed
 * after the model last saw the bank. Used by the `update` strategy so the plugin
 * does not have to re-derive "was there an update" from timestamps.
 *
 * @param {object} model raw mental-model object from the API
 * @returns {boolean}
 */
export function isStale(model) {
  return model?.isStale === true || model?.is_stale === true
}

function hasStaleFlag(model) {
  return typeof model?.isStale === 'boolean' || typeof model?.is_stale === 'boolean'
}

/**
 * @param {object} model raw mental-model object from the API
 * @param {{ last_memory_write_at?: string|null }} stats
 * @param {'new'|'update'|'scheduled'} strategy
 * @returns {boolean} true when this mental model should be queued now
 */
export function needsRefresh(model, stats, strategy = 'new') {
  if (strategy === 'scheduled') return true
  // Prefer the server's judgment when it is available; older servers that do not
  // return is_stale fall back to the write watermark.
  if (strategy === 'update' && hasStaleFlag(model)) return isStale(model)
  return hasNewMemories(model, stats)
}

/**
 * Queue refreshes for every model the configured strategy says needs one.
 *
 * @param {object} config effective plugin config
 * @param {string} token resolved token
 * @param {{ models?: object[], stats?: object, strategy?: string, minMinutes?: number,
 *   cooldownMs?: number, now?: number,
 *   refresh?: (config: object, token: string, id: string) => Promise<unknown> }} options
 * @returns {Promise<{ queued: string[], skipped: string[], errors: object[] }>}
 */
export async function refreshStaleModels(config, token, options = {}) {
  const queued = []
  const skipped = []
  const errors = []
  const now = Number.isFinite(options.now) ? Number(options.now) : Date.now()
  const strategy = normalizeAutoRefreshStrategy(options.strategy ?? config?.autoRefreshStrategy)
  const minMinutes = normalizeAutoRefreshMinMinutes(options.minMinutes ?? config?.autoRefreshMinMinutes)
  const cooldown = Number.isFinite(options.cooldownMs) ? Number(options.cooldownMs) : minMinutes * 60_000
  const refresh = typeof options.refresh === 'function' ? options.refresh : refreshMentalModel
  const write = typeof options.log === 'function' ? options.log : log

  try {
    const stats = options.stats ?? (await getStats(config, token))
    const models = Array.isArray(options.models) ? options.models : await listMentalModels(config, token, { limit: 100 })
    for (const model of models) {
      const id = String(model?.id ?? '')
      if (id === '') continue
      if (!needsRefresh(model, stats, strategy)) continue
      const previous = lastQueued.get(id) ?? 0
      if (now - previous < cooldown) {
        skipped.push(id)
        continue
      }
      lastQueued.set(id, now)
      try {
        await refresh(config, token, id)
        queued.push(id)
        write('autorefresh:queued id=' + id)
      } catch (error) {
        errors.push({ id, code: error?.code ?? 'failed', message: redact(error?.message, token) })
        write('autorefresh:failed id=' + id + ' ' + redact(error?.message, token))
      }
    }
  } catch (error) {
    if (error?.code !== 'unauthorized' && error?.code !== 'no-token') {
      write('autorefresh:error ' + redact(error?.message, token))
    }
    errors.push({ code: error?.code ?? 'failed', message: redact(error?.message, token) })
  }
  return { queued, skipped, errors }
}

/** Test hook: forget the per-model cooldowns. */
export function resetAutoRefreshState() {
  lastQueued.clear()
}

/**
 * Start the periodic check. Returns a disposer; every failure is swallowed and
 * logged, because a background timer must never take the host down.
 */
export function startAutoRefresh(service, state, options = {}) {
  const everyMs = Number.isFinite(options.everyMs) ? Number(options.everyMs) : 0
  let running = false

  const tick = async () => {
    if (running) return
    running = true
    try {
      const config = service.config()
      if (config.autoRefreshModels === false) return
      const token = await service.resolveToken(config.tokenRef)
      if (!token) return
      const result = await refreshStaleModels(config, token)
      if (result.queued.length > 0) state.lastAutoRefresh = new Date().toISOString()
    } catch (error) {
      log('autorefresh:tick-failed ' + String(error?.message ?? error))
    } finally {
      running = false
    }
  }

  if (!(everyMs > 0)) return () => {}
  const handle = setInterval(() => void tick(), everyMs)
  if (typeof handle?.unref === 'function') handle.unref()
  return () => clearInterval(handle)
}
