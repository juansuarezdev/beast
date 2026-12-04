// @vitest-environment happy-dom
// The day's exercises listed on Home, only while there is still a session to start.
import React, { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRoot } from 'react-dom/client'
import { useStore } from '../store/useStore.js'
import { startFlow } from '../sheets.jsx'
import { todayISO } from '../lib/format.js'
import Home from './Home.jsx'

vi.mock('react-router-dom', () => ({ useNavigate: () => vi.fn() }))
vi.mock('../sheets.jsx', () => ({
  starterPlanSheet: vi.fn(), bwSheet: vi.fn(), goalSheet: vi.fn(), dayOverrideSheet: vi.fn(),
  calendarSheet: vi.fn(), startFlow: vi.fn(), bwDeltaColor: () => '', weighInsSheet: vi.fn(),
}))

const routines = [{ id: 'r1', name: 'Push', emoji: null, ex: [{ id: '0025', sets: 3 }, { id: '0047', sets: 4 }] }]

let host, root
beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  startFlow.mockClear()
  host = document.createElement('div')
  document.body.appendChild(host)
  root = createRoot(host)
})
afterEach(() => { act(() => root.unmount()); host.remove() })

const mount = (over = {}) => {
  useStore.setState(s => ({
    S: {
      ...s.S, routines, dayPlan: {}, workouts: [], active: null, weighIn: false,
      week: { 0: ['r1'], 1: ['r1'], 2: ['r1'], 3: ['r1'], 4: ['r1'], 5: ['r1'], 6: ['r1'] }, ...over,
    },
    user: null,
  }))
  act(() => root.render(<Home />))
}
const plan = () => host.querySelector('.dayplan')
const press = el => act(() => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })) })

describe("Home — the day's plan", () => {
  it('lists the exercises and adds up their sets', () => {
    mount()
    expect([...plan().querySelectorAll('.daystats strong')].map(e => e.textContent)).toEqual(['2', '7'])
    expect(plan().querySelectorAll('.dayex')).toHaveLength(2)
  })

  it('counts both sides but not warm-ups, like the session header', () => {
    mount({ routines: [{ ...routines[0], ex: [{ id: '0025', sets: 3, warmupSets: 2 }, { id: '0047', sets: 2, side: true, mode: 'reps' }] }] })
    expect([...plan().querySelectorAll('.daystats strong')].map(e => e.textContent)).toEqual(['2', '7'])
  })

  it('only starts the workout from the button, not from an exercise card', () => {
    mount()
    press(plan().querySelector('.dayex'))
    expect(startFlow).not.toHaveBeenCalled()
    press(plan().querySelector('button'))
    expect(startFlow).toHaveBeenCalledWith(['r1'])
  })

  it('is hidden while a session is running', () => {
    mount({ active: { id: 'a', name: 'Push', start: Date.now(), cur: 0, entries: [] } })
    expect(plan()).toBeNull()
  })

  it('is hidden once today is done', () => {
    mount({ workouts: [{ id: 'w', d: todayISO(), start: Date.now(), end: Date.now(), name: 'Push', rid: 'r1', rids: ['r1'], entries: [] }] })
    expect(plan()).toBeNull()
  })
})
