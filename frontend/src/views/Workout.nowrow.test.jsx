// The redesign outlines the row that is up next (`.setrow.now`): straight sets and both open
// sides of a unilateral one.
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { parseHTML } from 'linkedom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import Workout from './Workout.jsx'

const mocks = vi.hoisted(() => ({ S: null }))
vi.mock('../store/useStore.js', () => {
  const snap = () => ({ S: mocks.S, user: null, update: () => {} })
  const useStore = selector => selector(snap())
  useStore.getState = snap
  return { useStore }
})
vi.mock('../store/useUI.js', () => {
  const snap = () => ({ timer: null, work: null })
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

let root, container
async function mount(entry) {
  const { window } = parseHTML('<!doctype html><html><body><div id="root"></div></body></html>')
  globalThis.window = window
  globalThis.document = window.document
  Object.defineProperty(globalThis, 'navigator', { configurable: true, value: window.navigator })
  for (const key of ['HTMLElement', 'Node', 'Element', 'Event', 'Blob']) globalThis[key] = window[key]
  window.Element.prototype.scrollIntoView = () => {}
  window.requestAnimationFrame = () => 0
  window.cancelAnimationFrame = () => {}
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  mocks.S = {
    unit: 'kg', restSec: 90, sound: false, effort: 'none', gifSize: 'full', workouts: [], exWeights: {}, routines: [],
    active: { id: 'a', name: 'Test', start: Date.now(), cur: 0, entries: [{ id: 'plain-bench', ...entry }] },
  }
  container = window.document.getElementById('root')
  root = createRoot(container)
  await act(async () => { root.render(<Workout />) })
}
afterEach(async () => { await act(async () => { root.unmount() }) })

const rows = selector => [...container.querySelectorAll(selector)]
const unilateral = (left, right) => ({
  target: { mode: 'reps', side: true, reps: 16, weight: 20, bodyweight: false },
  sets: [{ w: 20, r: 16, done: false, sides: { L: { w: 20, r: 8, done: left }, R: { w: 20, r: 8, done: right } } }],
})

describe('the row that is up next', () => {
  it('is only the first open set of the current exercise', async () => {
    await mount({
      target: { mode: 'reps', reps: 5, weight: 60, bodyweight: false },
      sets: [true, false, false].map(done => ({ w: 60, r: 5, done })),
    })
    expect(rows('.setrow.now')).toEqual([rows('.setrow')[1]])
  })

  it('covers both open sides of a unilateral set', async () => {
    await mount(unilateral(false, false))
    expect(rows('.setrow.side.now')).toHaveLength(2)
  })

  it('leaves the side already ticked unmarked', async () => {
    await mount(unilateral(true, false))
    expect(rows('.setrow.side.now')).toEqual([rows('.setrow.side')[1]])
  })
})
