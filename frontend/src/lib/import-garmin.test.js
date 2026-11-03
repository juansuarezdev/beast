import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { parseGarmin, parseGarminCSV, parseGarminJSON, mergeGarmin } from './import-garmin.js'

const fx = n => readFileSync(new URL('./__fixtures__/garmin/' + n, import.meta.url), 'utf8')
const mins = p => p.workouts.reduce((a, w) => a + w.entries[0].sets[0].min, 0)
const km = p => p.workouts.reduce((a, w) => a + w.entries[0].sets[0].dist, 0)
const fresh = () => ({ workouts: [] })

describe('Garmin CSV (real export, Spanish account)', () => {
  const p = parseGarminCSV(fx('activities-es.csv'))
  it('reads the 5 pool swims', () => {
    expect(p.workouts).toHaveLength(5)
    expect(p.workouts.every(w => w.entries[0].id === 'bx-swim-mix' && w.src === 'garmin')).toBe(true)
    expect(p.from).toBe('2026-09-11')
    expect(p.to).toBe('2026-10-29')
  })
  it('converts metres to km and keeps the stopwatch time', () => {
    expect(km(p)).toBeCloseTo(1.65, 2)
    expect(mins(p)).toBeCloseTo(83.84, 1)
    const w = p.workouts.find(x => x.d === '2026-10-09')
    expect(w.entries[0].sets[0].dist).toBe(0.575)
    expect(w.entries[0].sets[0].min).toBeCloseTo(35.93, 2)
    expect(new Date(w.start).getHours()).toBe(18)
    expect(w.end).toBeGreaterThan(w.start)
  })
  it('keeps the extra figures for the server-side store', () => {
    expect(p.rows).toHaveLength(5)
    const r = p.rows.find(x => x.d === '2026-10-29')
    expect(r).toMatchObject({ gid: 'gcsv:2026-10-29 19:04:00|lap_swimming', type: 'lap_swimming', duration_s: 980, distance_m: 425, avg_hr: 135, max_hr: 168, calories: 170 })
    expect(r.raw['Brazadas totales']).toBe('166')
  })
  it('English headers give the same result', () => {
    const e = parseGarminCSV(fx('activities-en.csv'))
    expect(e.workouts.map(w => [w.d, w.entries[0].sets[0].dist, w.entries[0].sets[0].min]))
      .toEqual(p.workouts.map(w => [w.d, w.entries[0].sets[0].dist, w.entries[0].sets[0].min]))
    expect(e.workouts.map(w => w.gid)).toEqual(p.workouts.map(w => w.gid))
  })
  it('sniffs CSV vs JSON', () => {
    expect(parseGarmin(fx('activities-es.csv')).workouts).toHaveLength(5)
  })
  it('rejects other files', () => {
    expect(parseGarminCSV('a,b\n1,2').error).toBe('unrecognised')
    expect(parseGarminCSV('').error).toBe('empty')
  })
})

// SYNTHETIC rows (not from a real export) for the types the real file does not contain.
describe('Garmin CSV (synthetic rows)', () => {
  const H = 'Activity Type,Date,Title,Distance,Time'
  it('maps types, units and ignores the rest', () => {
    const csv = [H,
      'Running,2026-10-01 07:00:00,"Run","10.5","00:50:00"',
      'Treadmill Running,2026-10-02 07:00:00,"T","5.00","00:30:00"',
      'Cycling,2026-10-03 07:00:00,"B","20","01:00:00"',
      'Indoor Cycling,2026-10-04 07:00:00,"B","0.00","00:45:00"',
      'Indoor Rowing,2026-10-05 07:00:00,"R","2,000","00:09:30"',
      'Strength Training,2026-10-06 07:00:00,"S","0.00","01:00:00"',
    ].join('\n')
    const p = parseGarminCSV(csv)
    expect(p.workouts.map(w => w.entries[0].id)).toEqual(['bx-run-out', 'bx-run-tread', 'bx-bike-out', 'bx-bike-in', 'bx-rower'])
    expect(p.workouts[0].entries[0].sets[0].dist).toBe(10.5)
    expect(p.workouts[4].entries[0].sets[0].dist).toBe(2) // rowing is in metres, "2,000" is a thousands separator
    expect(p.skipped).toBe(1)
    expect(p.ignoredTypes).toEqual({ 'Strength Training': 1 })
  })
  it('miles and yards', () => {
    const csv = [H, 'Running,2026-10-01 07:00:00,"R","3.1","00:30:00"', 'Pool Swim,2026-10-02 07:00:00,"S","1,000","00:30:00"'].join('\n')
    const p = parseGarminCSV(csv, { distUnit: 'mi', swimUnit: 'yd' })
    expect(p.workouts[0].entries[0].sets[0].dist).toBeCloseTo(4.99, 1)
    expect(p.workouts[1].entries[0].sets[0].dist).toBeCloseTo(0.91, 2)
  })
})

describe('Garmin JSON (SYNTHETIC sample — replace with a real export)', () => {
  const p = parseGarminJSON(fx('summarizedActivities.sample.json'))
  it('reads cm and ms, uses the activity id and skips strength', () => {
    expect(p.workouts).toHaveLength(2)
    expect(p.workouts.map(w => w.gid).sort()).toEqual(['g:1000000001', 'g:1000000002'])
    const run = p.workouts.find(w => w.gid === 'g:1000000001')
    expect(run.entries[0].sets[0].dist).toBe(10)
    expect(run.entries[0].sets[0].min).toBe(30)
    expect(p.ignoredTypes).toEqual({ strength_training: 1 })
  })
})

describe('mergeGarmin', () => {
  it('re-importing the same file adds nothing', () => {
    const S = fresh()
    expect(mergeGarmin(S, parseGarminCSV(fx('activities-es.csv'))).added).toBe(5)
    const again = mergeGarmin(S, parseGarminCSV(fx('activities-es.csv')))
    expect(again.added).toBe(0)
    expect(S.workouts).toHaveLength(5)
  })
  it('keeps a strength day and adds the activity beside it', () => {
    const S = { workouts: [{ id: 'a', d: '2026-10-29', start: 1, entries: [{ id: 'bench', sets: [{ w: 60, r: 5 }] }] }] }
    expect(mergeGarmin(S, parseGarminCSV(fx('activities-es.csv'))).added).toBe(5)
    expect(S.workouts.filter(w => w.d === '2026-10-29')).toHaveLength(2)
  })
  it('skips cardio already logged by hand (±10 % duration)', () => {
    const S = { workouts: [{ id: 'm', d: '2026-10-09', start: 1, entries: [{ id: 'bx-swim-mix', sets: [{ min: 38, dist: 0.5 }] }] }] }
    const r = mergeGarmin(S, parseGarminCSV(fx('activities-es.csv')))
    expect(r.added).toBe(4)
    expect(r.dupes).toBe(1)
    const far = { workouts: [{ id: 'm', d: '2026-10-09', start: 1, entries: [{ id: 'bx-swim-mix', sets: [{ min: 20 }] }] }] }
    expect(mergeGarmin(far, parseGarminCSV(fx('activities-es.csv'))).added).toBe(5)
  })
})
