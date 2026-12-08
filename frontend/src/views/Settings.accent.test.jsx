// @vitest-environment happy-dom
// Green means "completed" only: it is not offered as an accent, and a profile that has it stored
// (the old default) shows red as selected.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useStore } from '../store/useStore.js'
import Settings from './Settings.jsx'

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))

globalThis.__APP_VERSION__ ??= 'test'

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = accent => {
  useStore.setState(s => ({ S: { ...s.S, accent }, user: null }))
  act(() => root.render(<Settings />))
}
const names = sel => [...host.querySelectorAll(sel)].map(e => e.getAttribute('aria-label'))

describe('Settings — accent swatches', () => {
  it('does not offer green and marks red for a profile stored as lime', () => {
    mount('lime')
    expect(names('.swatch')).not.toContain('Green')
    expect(names('.swatch.on')).toEqual(['Red'])
  })

  it('keeps another chosen accent selected', () => {
    mount('sky')
    expect(names('.swatch.on')).toEqual(['Blue'])
  })
})
