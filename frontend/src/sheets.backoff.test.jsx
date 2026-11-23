// @vitest-environment happy-dom
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { EXDB } from './lib/exercises.js'
import { useStore } from './store/useStore.js'
import { useUI } from './store/useUI.js'
import { exConfigSheet } from './sheets.jsx'

// The back-off weight is a percentage of the top set's or a fixed weight (lib/topset.js): a weighted
// pull-up at +15 with back-offs at +5, a weighted dip followed by plain dips.
const pullUp = EXDB.find(e => e.id === '0652')   // pull-up: bodyweight, the weight is the added load
const mounted = []

function renderConfig(cfg) {
  const onSave = vi.fn()
  exConfigSheet(pullUp, { sets: 3, reps: 6, weight: 15, mode: 'reps', ...cfg }, onSave)
  const sheet = useUI.getState().sheets.at(-1)
  const host = document.createElement('div')
  document.body.appendChild(host)
  const root = createRoot(host)
  mounted.push(root)
  act(() => root.render(sheet.render(() => useUI.getState().closeSheet(sheet.id))))
  return { host, onSave }
}
const labels = host => [...host.querySelectorAll('.stp-l')].map(l => l.textContent)
const field = (host, label) => [...host.querySelectorAll('.stp-w')].find(w => w.querySelector('.stp-l')?.textContent === label).querySelector('input.num')
const button = (host, text) => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === text)
function type(el, value) {
  Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set.call(el, value)
  el.dispatchEvent(new Event('input', { bubbles: true }))
}

describe('exercise settings: back-off by percentage or fixed weight', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    useUI.setState({ sheets: [] })
    useStore.setState(s => ({ S: { ...s.S, unit: 'kg' } }))
    document.body.innerHTML = ''
  })
  afterEach(() => { act(() => { mounted.splice(0).forEach(root => root.unmount()) }) })

  it('keeps an existing percentage back-off as it was', () => {
    const { host, onSave } = renderConfig({ backoff: { pct: 85, repsMin: 8, reps: 12 } })
    expect(button(host, '% of the top set').getAttribute('aria-pressed')).toBe('true')
    expect(labels(host)).toContain('Back-off weight (% of the top set)')
    act(() => button(host, 'Save').click())
    expect(onSave.mock.calls[0][0].backoff).toEqual({ pct: 85, repsMin: 8, reps: 12 })
  })

  it('switches to a fixed added weight and saves it in place of the percentage', () => {
    const { host, onSave } = renderConfig({ backoff: { pct: 85, repsMin: 6, reps: 10 } })
    act(() => button(host, 'Fixed weight').click())
    expect(labels(host)).not.toContain('Back-off weight (% of the top set)')
    const w = field(host, 'Back-off added weight (kg)')
    act(() => type(w, '5'))
    act(() => button(host, 'Save').click())
    expect(onSave.mock.calls[0][0].backoff).toEqual({ weight: 5, repsMin: 6, reps: 10 })
  })

  it('saves 0 as no added load, and goes back to a percentage without the weight', () => {
    const { host, onSave } = renderConfig({ weight: 12, backoff: { weight: 0, repsMin: 8, reps: 12 } })
    expect(field(host, 'Back-off added weight (kg)').value).toBe('0')
    act(() => button(host, 'Save').click())
    expect(onSave.mock.calls[0][0].backoff).toEqual({ weight: 0, repsMin: 8, reps: 12 })
    act(() => button(host, '% of the top set').click())
    act(() => button(host, 'Save').click())
    expect(onSave.mock.calls.at(-1)[0].backoff).toEqual({ pct: 85, repsMin: 8, reps: 12 })
  })
})
