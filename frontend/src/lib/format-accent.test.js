import { describe, expect, it } from 'vitest'
import { ACCENTS, effectiveAccent } from './format.js'

describe('effectiveAccent', () => {
  it('resolves the old lime default, a missing value and an unknown key to red', () => {
    for (const key of ['lime', undefined, null, '', 'nope']) expect(effectiveAccent(key)).toBe('red')
  })

  it('keeps every other accent as chosen', () => {
    for (const key of Object.keys(ACCENTS).filter(k => k !== 'lime')) expect(effectiveAccent(key)).toBe(key)
  })
})
