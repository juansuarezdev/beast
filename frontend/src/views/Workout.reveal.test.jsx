// The rest panel covers the bottom of a short phone: the row you do next has to be brought above
// it for every rest, not only the first. Also the heading of the reference line above the sets.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import Workout from './Workout.jsx'
import { reveal } from '../lib/reveal.js'

const mocks = vi.hoisted(() => ({ S: null, timer: null }))
vi.mock('../store/useStore.js', () => {
  const snap = () => ({ S: mocks.S, user: null, update: () => {} })
  const useStore = selector => selector(snap())
  useStore.getState = snap
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ timer: mocks.timer, work: null })
  const useUI = selector => selector ? selector(snap()) : snap()
  useUI.getState = snap
  return { useUI }
})
vi.mock('react-router-dom', () => ({ useNavigate: () => () => {} }))
vi.mock('../sheets.jsx', () => Object.fromEntries([
  'startFlow', 'exercisePicker', 'exConfigSheet', 'exerciseDetailSheet', 'topWeightSheet', 'finishWorkout',
  'exitWorkoutEdit', 'workoutCompleteSheet', 'confirmSheet', 'swapActiveWorkoutExercise', 'menuSheet',
  'barWeightSheet', 'exerciseNoteSheet', 'sessionNoteSheet', 'renameWorkoutSheet', 'effortPickerSheet',
  'exerciseHistorySheet', 'addRoutineToSessionSheet',
].map(name => [name, vi.fn()])))
vi.mock('../components/Media.jsx', () => ({ default: () => null }))
vi.mock('../lib/api.js', () => ({ api: vi.fn(() => Promise.resolve({})), IS_APPLE: false, IS_ANDROID: false, BIO: 'biometrics' }))
vi.mock('../lib/reveal.js', () => ({ reveal: vi.fn() }))

let root, container
const render = () => act(async () => { root.render(<Workout />) })
async function mount({ workouts = [], weekStart, d = '2026-12-02' } = {}) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  globalThis.window = window
  globalThis.document = window.document
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: window.navigator })
  for (const key of ['HTMLElement', 'Node', 'Element', 'Event', 'Blob']) globalThis[key] = window[key]
  window.Element.prototype.scrollIntoView = () => {}
  window.requestAnimationFrame = callback => { callback(); return 0 }
  window.cancelAnimationFrame = () => {}
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.S = {
    unit: 'kg', restSec: 90, sound: false, effort: 'none', gifSize: 'full', weekStart, workouts, exWeights: {}, routines: [],
    active: {
      id: 'a', d, name: 'Test', start: Date.now(), cur: 0,
      entries: [{
        id: 'plain-bench', target: { mode: 'reps', reps: 5, weight: 60, bodyweight: false },
        sets: [true, false, false].map(done => ({ w: 60, r: 5, done })),
      }],
    },
  }
  container = window.document.getElementById('root')
  root = createRoot(container)
  await render()
}
beforeEach(() => { mocks.timer = null; reveal.mockClear() })
afterEach(async () => { await act(async () => { root.unmount() }) })

describe('bringing the next row above the rest panel', () => {
  const rest = extra => ({ left: 90, total: 90, endsAt: 1, forIdx: 0, ...extra })

  it('does it again for a set ticked while the panel is still up, and when the rest turns ready', async () => {
    await mount()
    expect(reveal).not.toHaveBeenCalled()

    mocks.timer = rest()
    await render()
    expect(reveal).toHaveBeenCalledTimes(1)

    // the clock running down is not a reason to move the page
    mocks.timer = rest({ left: 89 })
    await render()
    expect(reveal).toHaveBeenCalledTimes(1)

    mocks.timer = rest({ left: 0, ready: true })
    await render()
    expect(reveal).toHaveBeenCalledTimes(2)

    // the next set ticked with the panel up: one timer replaces the other
    mocks.S.active.entries[0].sets[1].done = true
    mocks.timer = rest({ endsAt: 2 })
    await render()
    expect(reveal).toHaveBeenCalledTimes(3)
    expect(reveal).toHaveBeenLastCalledWith(container.querySelector('.setrow.now'))
  })
})

describe('the heading of the reference line', () => {
  // 2026-12-02 is a Wednesday
  const on = d => [{ id: 'w', d, entries: [{ id: 'plain-bench', target: { mode: 'reps', reps: 5 }, sets: [{ w: 60, r: 5, done: true }] }] }]

  it.each([
    ['the same week', '2026-11-30', undefined, 'Last time'],
    ['the week before', '2026-11-25', undefined, 'Last week'],
    ['two weeks back', '2026-11-18', undefined, 'Last time'],
    ['a Sunday, weeks starting Monday', '2026-11-29', undefined, 'Last week'],
    ['a Sunday, weeks starting Sunday', '2026-11-29', 0, 'Last time'],
  ])('%s', async (_, d, weekStart, expected) => {
    await mount({ workouts: on(d), weekStart })
    expect(container.querySelector('.refline .kicker').textContent).toBe(expected)
  })
})
