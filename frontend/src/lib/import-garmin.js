// Import of Garmin Connect's official exports: the activities list CSV (Activities.csv, headers
// in the account's language) and summarizedActivities.json from the full account export.
// Each cardio activity becomes its own workout; strength and the rest are counted and ignored.
// Merging dedupes by activity id (`gid`), never by day — a run on a lifting day still counts.

import { parseCSV } from './import-csv.js'
import { uid } from './format.js'
import { withDistanceKm } from './cardio.js'

const GARMIN_EX = {
  running: 'bx-run-out', treadmill_running: 'bx-run-tread',
  cycling: 'bx-bike-out', indoor_cycling: 'bx-bike-in',
  lap_swimming: 'bx-swim-mix', open_water_swimming: 'bx-swim-mix',
  indoor_rowing: 'bx-rower',
}
const METRES = new Set(['bx-swim-mix', 'bx-rower']) // Garmin logs pool and rowing distance in metres
const SWIM_EX = new Set(['bx-swim-mix'])
const round3 =n => Math.round(n * 1000) / 1000

// CSV "Activity Type" labels (es / en), accents and case folded.
const CSV_TYPE = {
  'natacion en piscina': 'lap_swimming', 'pool swim': 'lap_swimming', 'lap swimming': 'lap_swimming',
  'natacion en aguas abiertas': 'open_water_swimming', 'open water swimming': 'open_water_swimming',
  'carrera': 'running', 'running': 'running',
  'carrera en cinta': 'treadmill_running', 'treadmill running': 'treadmill_running',
  'ciclismo': 'cycling', 'cycling': 'cycling',
  'ciclismo en interior': 'indoor_cycling', 'indoor cycling': 'indoor_cycling',
  'remo en interior': 'indoor_rowing', 'indoor rowing': 'indoor_rowing',
}

const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
const round2 = n => Math.round(n * 100) / 100

// "1,500" / "1.500" (thousands, when `integer`), "5,25" / "5.25" (decimal), "1,234.5".
function num(s, integer) {
  const v = String(s ?? '').trim()
  if (!v || v === '--') return 0
  let x = v
  const lc = v.lastIndexOf(','), ld = v.lastIndexOf('.')
  if (lc >= 0 && ld >= 0) x = lc > ld ? v.replace(/\./g, '').replace(',', '.') : v.replace(/,/g, '')
  else if (integer) x = v.replace(/[.,]/g, '')
  else x = v.replace(',', '.')
  const n = parseFloat(x)
  return Number.isFinite(n) ? n : 0
}

/** "00:06:56.3" → 6.938… minutes; "16:20" → mm:ss. */
function minutesOf(s) {
  const p = String(s || '').trim().split(':').map(x => parseFloat(x))
  if (!p.length || p.some(x => !Number.isFinite(x))) return 0
  const [h, m, sec] = p.length === 3 ? p : [0, ...(p.length === 2 ? p : [0, p[0]])]
  return (h * 3600 + m * 60 + sec) / 60
}

const HEAD = {
  type: ['tipo de actividad', 'activity type'],
  date: ['fecha', 'date'],
  dist: ['distancia', 'distance'],
  time: ['tiempo', 'time'],
  elapsed: ['tiempo transcurrido', 'elapsed time'],
}

function workoutOf({ gid, ex, y, mo, d, h, mi, s, km, min, elapsedMin, name }) {
  const day = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`
  const start = new Date(y, mo - 1, d, h, mi, s).getTime()
  const end = start + Math.round(Math.max(elapsedMin || 0, min) * 60000)
  const set = withDistanceKm({ min: round2(min), done: true }, km)
  return {
    id: 'iw' + uid(), d: day, start, end, routineId: null, name: name || 'Garmin',
    entries: [{ id: ex, sets: [set], topW: null }], prs: [], vol: 0, src: 'garmin', gid,
  }
}

// What the server-side Garmin store keeps per activity: the figures Beast's state has no room
// for (heart rate, calories) plus the untouched source row, for the recovery work to come.
function rowOf(w, typeKey, { avgHr, maxHr, calories, raw }) {
  const set = w.entries[0].sets[0]
  return {
    gid: w.gid, d: w.d, started: new Date(w.start).toISOString(), type: typeKey, name: w.name,
    duration_s: Math.round(set.min * 60), distance_m: Math.round(set.dist * 1000),
    avg_hr: Math.round(avgHr) || null, max_hr: Math.round(maxHr) || null, calories: Math.round(calories) || null, raw,
  }
}

function result(workouts, skipped, ignoredTypes, rows) {
  workouts.sort((a, b) => a.start - b.start)
  return {
    kind: 'workouts', source: 'Garmin', garmin: true, workouts, rows, customEx: [],
    matched: new Set(workouts.map(w => w.entries[0].id)).size, created: 0, unmatchedNames: [],
    sets: workouts.length, skipped, ignoredTypes, rirSets: 0, rpeSets: 0,
    from: workouts[0]?.d || null, to: workouts[workouts.length - 1]?.d || null,
  }
}

/** Activities.csv. opts: { distUnit: 'km'|'mi', swimUnit: 'm'|'yd' } (what the account uses). */
export function parseGarminCSV(text, { distUnit = 'km', swimUnit = 'm' } = {}) {
  const rows = parseCSV(text)
  if (!rows.length) return { error: 'empty' }
  const head = rows[0].map(fold)
  const col = {}
  for (const [k, names] of Object.entries(HEAD)) col[k] = head.findIndex(h => names.includes(h))
  if (col.type < 0 || col.date < 0 || col.dist < 0 || col.time < 0) return { error: 'unrecognised' }

  const workouts = [], ignoredTypes = {}, seen = new Set(), out = []
  const rows0 = rows[0]
  let skipped = 0
  for (const r of rows.slice(1)) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec((r[col.date] || '').trim())
    if (!m) { skipped++; continue }
    const typeKey = CSV_TYPE[fold(r[col.type])]
    const ex = GARMIN_EX[typeKey]
    if (!ex) {
      const label = (r[col.type] || '?').trim()
      ignoredTypes[label] = (ignoredTypes[label] || 0) + 1
      skipped++
      continue
    }
    const gid = `gcsv:${r[col.date].trim()}|${typeKey}`
    if (seen.has(gid)) { skipped++; continue }
    seen.add(gid)
    const raw = num(r[col.dist], METRES.has(ex))
    const km = METRES.has(ex) ? (swimUnit === 'yd' && SWIM_EX.has(ex) ? raw * 0.9144 : raw) / 1000 : (distUnit === 'mi' ? raw * 1.609344 : raw)
    const w = workoutOf({
      gid, ex, y: +m[1], mo: +m[2], d: +m[3], h: +m[4], mi: +m[5], s: +m[6],
      km: round3(km), min: minutesOf(r[col.time]),
      elapsedMin: col.elapsed >= 0 ? minutesOf(r[col.elapsed]) : 0, name: (r[col.type] || '').trim(),
    })
    workouts.push(w)
    const at = names => num(r[head.findIndex(h => names.includes(h))])
    out.push(rowOf(w, typeKey, {
      avgHr: at(['frecuencia cardiaca media', 'avg hr']), maxHr: at(['fc maxima', 'max hr']),
      calories: at(['calorias', 'calories']), raw: Object.fromEntries(rows0.map((h, i) => [h, r[i]])),
    }))
  }
  return result(workouts, skipped, ignoredTypes, out)
}

/** summarizedActivities.json: `distance` in cm, `duration` in ms, `startTimeLocal` = local wall
 *  clock as epoch ms. Accepts the export's wrapper or a bare activity array. */
export function parseGarminJSON(text) {
  let data
  try { data = JSON.parse(String(text).replace(/^﻿/, '')) } catch { return { error: 'unrecognised' } }
  const list = Array.isArray(data)
    ? data.flatMap(x => (x && Array.isArray(x.summarizedActivitiesExport) ? x.summarizedActivitiesExport : [x]))
    : Array.isArray(data?.summarizedActivitiesExport) ? data.summarizedActivitiesExport : null
  if (!list) return { error: 'unrecognised' }
  if (!list.length) return { error: 'empty' }

  const workouts = [], ignoredTypes = {}, seen = new Set(), out = []
  let skipped = 0
  for (const a of list) {
    const typeKey = typeof a?.activityType === 'object' ? a.activityType?.typeKey : a?.activityType
    const ex = GARMIN_EX[typeKey]
    if (!ex) {
      const label = typeKey || '?'
      ignoredTypes[label] = (ignoredTypes[label] || 0) + 1
      skipped++
      continue
    }
    if (a.activityId == null || !(a.startTimeLocal > 0) || seen.has(a.activityId)) { skipped++; continue }
    seen.add(a.activityId)
    const t = new Date(a.startTimeLocal) // wall-clock fields live in the UTC accessors
    const w = workoutOf({
      gid: 'g:' + a.activityId, ex,
      y: t.getUTCFullYear(), mo: t.getUTCMonth() + 1, d: t.getUTCDate(),
      h: t.getUTCHours(), mi: t.getUTCMinutes(), s: t.getUTCSeconds(),
      km: round3((a.distance || 0) / 100000), min: (a.duration || 0) / 60000,
      elapsedMin: (a.elapsedDuration || 0) / 60000, name: a.name,
    })
    workouts.push(w)
    out.push(rowOf(w, typeKey, { avgHr: a.avgHr || 0, maxHr: a.maxHr || 0, calories: a.calories || 0, raw: a }))
  }
  return result(workouts, skipped, ignoredTypes, out)
}

/** Sniff by content: JSON starts with [ or {, anything else is read as the CSV. */
export function parseGarmin(text, opts) {
  const s = String(text).replace(/^﻿/, '').trimStart()
  return s[0] === '[' || s[0] === '{' ? parseGarminJSON(s) : parseGarminCSV(s, opts)
}

const cardioMin = w => w.entries.flatMap(e => e.sets.map(s => ({ ex: e.id, min: s.min || 0 })))

/** Has this day already a cardio set of the same exercise with a duration within ±10 %? */
function loggedByHand(S, w) {
  const { id: ex } = w.entries[0], min = w.entries[0].sets[0].min
  return S.workouts.some(x => x.d === w.d && cardioMin(x).some(c => c.ex === ex && min > 0 && Math.abs(c.min - min) <= min * 0.1))
}

/** Adds activities as their own workouts. Existing days do not win here: only the same
 *  activity (gid) or an equivalent cardio set logged by hand is skipped. */
export function mergeGarmin(S, parsed) {
  const have = new Set(S.workouts.map(w => w.gid).filter(Boolean))
  const fresh = []
  let dupes = 0
  for (const w of parsed.workouts) {
    if (have.has(w.gid) || loggedByHand(S, w)) { dupes++; continue }
    fresh.push(w)
  }
  S.workouts = [...S.workouts, ...fresh].sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : (a.start || 0) - (b.start || 0)))
  return { added: fresh.length, skipped: parsed.workouts.length - fresh.length, dupes, ignoredTypes: parsed.ignoredTypes }
}

/** How many of `parsed` the merge would skip, for the summary sheet. */
export function garminDupes(S, parsed) {
  const have = new Set(S.workouts.map(w => w.gid).filter(Boolean))
  return parsed.workouts.filter(w => have.has(w.gid) || loggedByHand(S, w)).length
}
