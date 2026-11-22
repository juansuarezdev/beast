import { describe, it, expect } from 'vitest'
import { daySessions, nextSessionIds, effectiveRoutineIds } from './history.js'

// 2026-11-23 is a Monday (getDay() === 1).
const MON = '2026-11-23'
const gym = { id: 'gym', name: 'Upper', ex: [{ id: 'a' }] }
const mob = { id: 'mob', name: 'Mobility', morning: true, ex: [{ id: 'b' }] }
const S = (week, workouts = [], routines = [gym, mob], dayPlan = {}) => ({ routines, week, dayPlan, workouts })

describe('daySessions — a morning routine is its own session', () => {
  it('splits a weekday with a morning routine and a gym routine, morning first', () => {
    expect(daySessions(S({ 1: ['gym', 'mob'] }), MON)).toEqual([['mob'], ['gym']])
  })
  it('keeps a day without a morning routine as the one combined session it always was', () => {
    const other = { id: 'other', name: 'Core', ex: [] }
    const st = S({ 1: ['gym', 'other'] }, [], [gym, other])
    expect(daySessions(st, MON)).toEqual([effectiveRoutineIds(st, MON)])
  })
  it('a morning routine alone is one session; a rest day is none', () => {
    expect(daySessions(S({ 1: ['mob'] }), MON)).toEqual([['mob']])
    expect(daySessions(S({}), MON)).toEqual([])
  })
  it('a per-date override still wins over the weekly plan', () => {
    expect(daySessions(S({ 1: ['gym', 'mob'] }, [], [gym, mob], { [MON]: 'gym' }), MON)).toEqual([['gym']])
  })
})

describe('nextSessionIds', () => {
  it('starts with the morning routine, then the gym session once the morning one is logged', () => {
    const week = { 1: ['gym', 'mob'] }
    expect(nextSessionIds(S(week), MON)).toEqual(['mob'])
    const afterMorning = S(week, [{ d: MON, routineIds: ['mob'], entries: [] }])
    expect(nextSessionIds(afterMorning, MON)).toEqual(['gym'])
  })
  it('a gym session logged first leaves the morning one next', () => {
    expect(nextSessionIds(S({ 1: ['gym', 'mob'] }, [{ d: MON, routineIds: ['gym'], entries: [] }]), MON)).toEqual(['mob'])
  })
  it('falls back to the last session once every session is logged', () => {
    const done = [{ d: MON, routineIds: ['mob'], entries: [] }, { d: MON, routineIds: ['gym'], entries: [] }]
    expect(nextSessionIds(S({ 1: ['gym', 'mob'] }, done), MON)).toEqual(['gym'])
  })
  it('ignores workouts from other days and is [] on a rest day', () => {
    expect(nextSessionIds(S({ 1: ['gym', 'mob'] }, [{ d: '2026-11-22', routineIds: ['mob'], entries: [] }]), MON)).toEqual(['mob'])
    expect(nextSessionIds(S({}), MON)).toEqual([])
  })
})
