import assert from 'node:assert/strict'
import test from 'node:test'

import { apply, registerPromptSection } from '../index.js'

/**
 * Minimal SystemPrompt stand-in: records the registered section and exposes the
 * order lookup the plugin uses to place itself after the deployment persona.
 */
function fakeCtx(registry) {
  const calls = { inject: [], sections: [] }
  const promptCtx = registry === null ? {} : {
    systemPrompt: registry ?? {
      getSectionOrder: (name) => (name === 'DEPLOYMENT_PERSONA_SUFFIX' ? 10200 : 0),
      section: (section) => {
        calls.sections.push(section)
        return () => {}
      },
    },
  }
  return {
    calls,
    ctx: {
      inject(names, callback) {
        calls.inject.push(names)
        callback(promptCtx)
      },
    },
  }
}

test('registers the memory block as a section after the deployment persona', () => {
  const { ctx, calls } = fakeCtx()
  const state = { coreText: '', sectionReady: false }

  registerPromptSection(ctx, state)

  assert.deepEqual(calls.inject, [['systemPrompt']])
  assert.equal(calls.sections.length, 1)
  const [section] = calls.sections
  assert.equal(section.name, 'hindsight-global:global-memory')
  assert.equal(section.order, 11200)
  assert.equal(section.interpolate, false)
  assert.equal(state.sectionReady, true)
})

test('the section text follows coreText instead of being frozen at registration', () => {
  const { ctx, calls } = fakeCtx()
  const state = { coreText: '', sectionReady: false }

  registerPromptSection(ctx, state)
  const [section] = calls.sections
  assert.equal(section.text(), '')

  state.coreText = '## 用户偏好\n- 中文回答'
  assert.equal(section.text(), '## 用户偏好\n- 中文回答')
})

test('a host without the prompt registry is not an error', () => {
  const { ctx, calls } = fakeCtx(null)
  const state = { coreText: '', sectionReady: false }

  assert.doesNotThrow(() => registerPromptSection(ctx, state))
  assert.equal(calls.sections.length, 0)
  assert.equal(state.sectionReady, false)
})

test('a rejected section (duplicate name) leaves the message path in charge', () => {
  const registry = {
    getSectionOrder: () => 10200,
    section: () => {
      throw new TypeError('prompt section "hindsight-global:global-memory" already registered')
    },
  }
  const { ctx } = fakeCtx(registry)
  const state = { coreText: '', sectionReady: false }

  assert.doesNotThrow(() => registerPromptSection(ctx, state))
  assert.equal(state.sectionReady, false)
})

test('apply survives without a systemPrompt registry', () => {
  // apply() wires far more than the section; here it only has to prove that a
  // missing registry cannot take the whole plugin down. Everything it touches is
  // either stubbed or guarded, so an inert config is the realistic case.
  const { ctx } = fakeCtx(null)
  ctx.on = () => {}
  ctx.inject = (names, callback) => {
    if (names[0] === 'systemPrompt') callback({})
  }

  assert.doesNotThrow(() => apply(ctx))
})