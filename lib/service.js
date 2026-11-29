/**
 * Small facade shared by the host hooks, the tools and the HTTP routes.
 * It owns two things: reading the config and turning a credential reference
 * into a token. It never caches the token value on disk.
 */
import { loadConfig, log, saveConfig } from './config.js'

export function createService(ctx) {
  function config() {
    const { config, error } = loadConfig()
    if (error) log('config:defaults (' + error + ')')
    return config
  }

  function credentials() {
    try {
      const service = ctx.get('credentials')
      if (service) return service
    } catch {
      // service not mounted yet
    }
    try {
      return ctx.credentials
    } catch {
      return undefined
    }
  }

  /** @returns {Promise<string>} the token, or '' when unset/unavailable (never throws) */
  async function resolveToken(ref) {
    const service = credentials()
    if (!service) return ''
    try {
      const resolved = await service.resolve(ref)
      const value = resolved?.value
      return typeof value === 'string' ? value : ''
    } catch (error) {
      log('credentials:resolve-failed ' + String(error?.message ?? error))
      return ''
    }
  }

  async function tokenInfo(ref) {
    const service = credentials()
    if (!service) return { configured: false, source: null, writable: false, unavailable: true }
    try {
      const info = await service.describe(ref)
      return {
        configured: info?.configured === true,
        source: typeof info?.source === 'string' ? info.source : null,
        writable: info?.writable !== false,
        unavailable: false,
      }
    } catch (error) {
      log('credentials:describe-failed ' + String(error?.message ?? error))
      return { configured: false, source: null, writable: false, unavailable: true }
    }
  }

  async function setToken(ref, value) {
    const service = credentials()
    if (!service) throw new Error('credential store unavailable')
    await service.set(ref, String(value))
  }

  async function unsetToken(ref) {
    const service = credentials()
    if (!service) throw new Error('credential store unavailable')
    await service.unset(ref)
  }

  return { config, save: saveConfig, resolveToken, tokenInfo, setToken, unsetToken, log, ctx }
}
