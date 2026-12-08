// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { reveal } from './reveal.js'

const add = (attrs, top, height) => {
  const el = Object.assign(document.createElement('div'), attrs)
  el.getBoundingClientRect = () => ({ top, height, bottom: top + height })
  document.body.appendChild(el)
  return el
}

beforeEach(() => {
  window.scrollBy = vi.fn()
  window.innerHeight = 568
  add({ className: 'whdr stick' }, 0, 150)
})
afterEach(() => { document.body.innerHTML = '' })

it('lifts a row hidden behind the finish button', () => {
  add({ className: 'sessiondock' }, 490, 78)
  reveal(add({}, 460, 100))
  expect(window.scrollBy).toHaveBeenCalledWith(0, 78)
})

it('clears the rest panel, but never pushes the row under the header', () => {
  add({ id: 'timer', className: 'rest' }, 200, 360)
  reveal(add({}, 300, 100))
  expect(window.scrollBy).toHaveBeenCalledWith(0, 142)
})

it('brings down a row that is above the header', () => {
  reveal(add({}, 100, 40))
  expect(window.scrollBy).toHaveBeenCalledWith(0, -58)
})

it('leaves a visible row where it is', () => {
  reveal(add({}, 200, 40))
  expect(window.scrollBy).not.toHaveBeenCalled()
})
