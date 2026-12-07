import assert from 'node:assert/strict'
import test from 'node:test'

import {
  DEFAULT_API_URL,
  DEFAULT_BANK,
  DEFAULTS,
  disabledByEnv,
  normalizeApiUrl,
  normalizeBank,
  normalizeBudget,
  normalizeCoreChars,
  normalizeMemoryCount,
  normalizeModelCount,
  normalizeTokenRef,
  redact,
  sanitize,
} from '../lib/config.js'

test('normalizeApiUrl keeps the host path and drops trailing slashes', () => {
  assert.equal(normalizeApiUrl('https://hindsight.qsc.ink/agent/'), 'https://hindsight.qsc.ink/agent')
  assert.equal(normalizeApiUrl('hindsight.qsc.ink/agent'), 'https://hindsight.qsc.ink/agent')
  assert.equal(normalizeApiUrl('http://127.0.0.1:9088/'), 'http://127.0.0.1:9088')
})

test('normalizeApiUrl falls back instead of throwing', () => {
  assert.equal(normalizeApiUrl(''), DEFAULT_API_URL)
  assert.equal(normalizeApiUrl('   '), DEFAULT_API_URL)
  assert.equal(normalizeApiUrl(null), DEFAULT_API_URL)
  assert.equal(normalizeApiUrl('ftp://example.com'), DEFAULT_API_URL)
})

test('normalizeBank rejects names that would break a URL path', () => {
  assert.equal(normalizeBank('coding-agent::global'), 'coding-agent::global')
  assert.equal(normalizeBank('team/alpha.v2'), 'team/alpha.v2')
  assert.equal(normalizeBank('has space'), DEFAULT_BANK)
  assert.equal(normalizeBank('x'.repeat(200)), DEFAULT_BANK)
  assert.equal(normalizeBank(undefined), DEFAULT_BANK)
})

test('normalizeTokenRef enforces the credential-reference shape', () => {
  assert.equal(normalizeTokenRef('DSH_HINDSIGHT_GLOBAL_TOKEN'), 'DSH_HINDSIGHT_GLOBAL_TOKEN')
  assert.equal(normalizeTokenRef('lowercase'), DEFAULTS.tokenRef)
  assert.equal(normalizeTokenRef('has space'), DEFAULTS.tokenRef)
})

test('sanitize always returns a complete config', () => {
  assert.deepEqual(sanitize(undefined), { ...DEFAULTS })
  assert.deepEqual(sanitize({}), { ...DEFAULTS })
  const config = sanitize({ enabled: false, inject: false, bank: 'my bank' })
  assert.equal(config.enabled, false)
  assert.equal(config.inject, false)
  assert.equal(config.tools, true)
  assert.equal(config.bank, DEFAULT_BANK)
})

test('disabledByEnv only treats explicit truthy values as disabled', () => {
  assert.equal(disabledByEnv({}), false)
  assert.equal(disabledByEnv({ DSH_HINDSIGHT_GLOBAL_DISABLE: '' }), false)
  assert.equal(disabledByEnv({ DSH_HINDSIGHT_GLOBAL_DISABLE: '0' }), false)
  assert.equal(disabledByEnv({ DSH_HINDSIGHT_GLOBAL_DISABLE: 'false' }), false)
  assert.equal(disabledByEnv({ DSH_HINDSIGHT_GLOBAL_DISABLE: '1' }), true)
  assert.equal(disabledByEnv({ DSH_HINDSIGHT_GLOBAL_DISABLE: 'yes' }), true)
})

test('redact removes the token and any bearer header', () => {
  const token = 'abcdef123456'
  assert.equal(redact('bad key ' + token, token), 'bad key [redacted]')
  assert.equal(redact('Authorization: Bearer abcdef1234567890'), 'Authorization: Bearer [redacted]')
  assert.equal(redact('nothing to hide'), 'nothing to hide')
})

test('budget normalizers clamp to their documented ranges', () => {
  assert.equal(normalizeBudget(99999), 20000)
  assert.equal(normalizeBudget(10), 2000)
  assert.equal(normalizeBudget('8000'), 8000)
  assert.equal(normalizeBudget('nope'), DEFAULTS.budget)
  assert.equal(normalizeCoreChars(1), 600)
  assert.equal(normalizeCoreChars(9999), 4000)
  assert.equal(normalizeModelCount(30), 10)
  assert.equal(normalizeModelCount(0), 0)
  assert.equal(normalizeMemoryCount(-2), 0)
  assert.equal(normalizeMemoryCount(12.9), 12)
})

test('sanitize keeps the injection budget inside its limits', () => {
  const config = sanitize({ budget: 3, coreChars: 99999, modelCount: 99, memoryCount: -1 })
  assert.equal(config.budget, 2000)
  assert.equal(config.coreChars, 4000)
  assert.equal(config.modelCount, 10)
  assert.equal(config.memoryCount, 0)
})

test('sessionArchive is off by default and only accepts booleans', () => {
  assert.equal(DEFAULTS.sessionArchive, false)
  assert.equal(sanitize({}).sessionArchive, false)
  assert.equal(sanitize({ sessionArchive: true }).sessionArchive, true)
  assert.equal(sanitize({ sessionArchive: 'true' }).sessionArchive, false)
  // The old key keeps working for configs written before the rename.
  assert.equal(sanitize({ autoCapture: true }).sessionArchive, true)
})

test('auto refresh is on by default and clamps its interval to 1-1440 minutes', () => {
  assert.equal(DEFAULTS.autoRefreshModels, true)
  assert.equal(DEFAULTS.autoRefreshMinutes, 15)
  assert.equal(sanitize({}).autoRefreshModels, true)
  assert.equal(sanitize({ autoRefreshModels: false }).autoRefreshModels, false)
  assert.equal(sanitize({ autoRefreshModels: 'yes' }).autoRefreshModels, true)
  assert.equal(sanitize({ autoRefreshMinutes: 30 }).autoRefreshMinutes, 30)
  assert.equal(sanitize({ autoRefreshMinutes: 0 }).autoRefreshMinutes, 1)
  assert.equal(sanitize({ autoRefreshMinutes: 99999 }).autoRefreshMinutes, 1440)
})

test('refresh strategy defaults to new and only accepts known values', () => {
  assert.equal(DEFAULTS.autoRefreshStrategy, 'new')
  assert.equal(sanitize({}).autoRefreshStrategy, 'new')
  assert.equal(sanitize({ autoRefreshStrategy: 'update' }).autoRefreshStrategy, 'update')
  assert.equal(sanitize({ autoRefreshStrategy: 'scheduled' }).autoRefreshStrategy, 'scheduled')
  assert.equal(sanitize({ autoRefreshStrategy: 'hourly' }).autoRefreshStrategy, 'new')
  assert.equal(sanitize({ autoRefreshStrategy: null }).autoRefreshStrategy, 'new')
})

test('minimum refresh gap defaults to ten and clamps to 1-1440 minutes', () => {
  assert.equal(DEFAULTS.autoRefreshMinMinutes, 10)
  assert.equal(sanitize({}).autoRefreshMinMinutes, 10)
  assert.equal(sanitize({ autoRefreshMinMinutes: 45 }).autoRefreshMinMinutes, 45)
  assert.equal(sanitize({ autoRefreshMinMinutes: 0 }).autoRefreshMinMinutes, 1)
  assert.equal(sanitize({ autoRefreshMinMinutes: 99999 }).autoRefreshMinMinutes, 1440)
  assert.equal(sanitize({ autoRefreshMinMinutes: 'abc' }).autoRefreshMinMinutes, 10)
})

test('archiveAfterTurns defaults to seven and clamps to 1-100', () => {
  assert.equal(DEFAULTS.archiveAfterTurns, 7)
  assert.equal(sanitize({}).archiveAfterTurns, 7)
  assert.equal(sanitize({ archiveAfterTurns: 12 }).archiveAfterTurns, 12)
  assert.equal(sanitize({ archiveAfterTurns: 0 }).archiveAfterTurns, 1)
  assert.equal(sanitize({ archiveAfterTurns: 999 }).archiveAfterTurns, 100)
  assert.equal(sanitize({ archiveAfterTurns: 'abc' }).archiveAfterTurns, 7)
})
