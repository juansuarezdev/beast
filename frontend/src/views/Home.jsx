import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useStore } from '../store/useStore.js'
import { daySessions, nextSessionIds, nextTrainingDay, streakWeeks, lastBW, setsDoneActive, workUnitsTotal } from '../lib/history.js'
import { buildSessionEntries } from '../lib/session-start.js'
import { clockOfMinutes, goalsProgress } from '../lib/goals.js'
import { EXIDX } from '../lib/exercises.js'
import { fmtNum, fmtDate, todayISO, isoOf, weekKey, weekStartOf, weekDayOffset, DAYS, DAYN } from '../lib/format.js'
import { t, dateLocale, exerciseNameFor } from '../lib/i18n.js'
import { goalsSheet, bwSheet, goalSheet, dayOverrideSheet, calendarSheet, startFlow, starterPlanSheet, bwDeltaColor, weighInsSheet } from '../sheets.jsx'
import LineChart from '../components/LineChart.jsx'
import Icon from '../components/Icon.jsx'
import { Button } from '../components/ui.jsx'
import { tappable } from '../lib/use-sheet-keyboard.js'
import { glyphOf } from '../lib/glyphs.js'

// Home = what to do now + a quick glance. Deep charts & history live in Stats.
export default function Home() {
  const nav = useNavigate()
  const S = useStore(s => s.S)
  const user = useStore(s => s.user)
  const [weekOffset, setWeekOffset] = useState(0)

  const today = new Date()
  // A weekday can hold several routines. `todayRoutines` is the whole day; `routine` is the
  // first, kept for the one-routine glyph. The derived session name joins them (§9). A morning
  // routine is a session of its own: the row shows whichever of today's sessions is next.
  const todayIds = nextSessionIds(S, todayISO())
  const todayRoutines = todayIds.map(id => S.routines.find(r => r.id === id)).filter(Boolean)
  const routine = todayRoutines[0] || null
  const todayName = todayRoutines.map(r => r.name).join(' + ')
  const todayOvr = S.dayPlan[todayISO()] !== undefined
  // An open editor on a saved workout (lib/session-edit.js) holds S.active too, but it is not a
  // session in progress: the row takes you back to it as an edit, the way the tab bar does.
  const editingSaved = !!S.active?.editingWorkoutId
  // On a rest day, saying when you train next beats leaving the row as a full stop.
  const next = !S.active && !todayRoutines.length ? nextTrainingDay(S, todayISO()) : null
  const bw = lastBW(S)
  const prevBW = S.bodyweight.length > 1 ? S.bodyweight[S.bodyweight.length - 2] : null
  const delta = bw && prevBW ? bw.w - prevBW.w : null

  const ws = weekStartOf(S)
  // The first day of the shown week. Named for the role, not for Monday — which day that is
  // is the setting.
  const wkStart = new Date(today)
  wkStart.setDate(today.getDate() - weekDayOffset(today.getDay(), ws) + weekOffset * 7)
  const doneDays = new Set(S.workouts.map(w => w.d))
  // The last session logged for today, if any — what the row below reports instead of asking
  // you to start the one you already did. Last wins, so a second session names itself.
  // On a day split into sessions (a morning routine plus the gym one) the day is done once
  // each has a workout; until then the row moves on to the session still to do.
  const sessionsToday = daySessions(S, todayISO())
  const shares = (g, x) => g.some(id => [].concat(x?.routineIds || [], x?.routineId || []).includes(id))
  const loggedFor = (g, iso) => S.workouts.filter(w => w.d === iso && shares(g, w)).at(-1)
  const sessionPending = sessionsToday.length > 1 && sessionsToday.some(g => !loggedFor(g, todayISO()))
  const doneToday = sessionPending ? null : S.workouts.filter(w => w.d === todayISO()).at(-1) || null
  const strip = []
  for (let i = 0; i < 7; i++) {
    const d = new Date(wkStart); d.setDate(wkStart.getDate() + i)
    const iso = isoOf(d)
    const sessions = daySessions(S, iso), ovr = S.dayPlan[iso] !== undefined, done = doneDays.has(iso)
    const planned = sessions.length ? (ovr ? ' ovr' : ' plan') : ''
    // One dot per session on a day with several, each turning green on its own.
    const dots = sessions.length > 1 ? sessions.map(g => loggedFor(g, iso) ? ' done' : planned) : [done ? ' done' : planned]
    strip.push(<div key={i} className={'wday' + (iso === todayISO() ? ' today' : '')} {...tappable(() => dayOverrideSheet(iso))}>
      <div className="lbl">{t(DAYS[d.getDay()])}</div><div className="num">{d.getDate()}</div><div className="dots">{dots.map((dot, j) => <div key={j} className={'dot' + dot} />)}</div></div>)
  }
  const wkEnd = new Date(wkStart); wkEnd.setDate(wkStart.getDate() + 6)
  const wkLabel = weekOffset === 0 ? t('This week') : `${wkStart.getDate()} ${wkStart.toLocaleDateString(dateLocale(), { month: 'short' })} – ${wkEnd.getDate()} ${wkEnd.toLocaleDateString(dateLocale(), { month: 'short' })}`

  const wThisWeek = S.workouts.filter(w => weekKey(w.d, ws) === weekKey(todayISO(), ws)).length
  const goals = goalsProgress(S, todayISO(), ws, id => EXIDX[id]?.n || '')
  // Days scheduled, not routines — a combined day counts as 1, matching wThisWeek (one w).
  const plannedPerWeek = Object.values(S.week).filter(ids => ids?.length).length
  const bwPoints = S.bodyweight.slice(-30).map(b => ({ t: b.t || new Date(b.d).getTime(), y: b.w, d: b.d }))

  // today's session shown right under the week strip
  const onToday = () => { if (S.active) nav('/workout'); else if (todayRoutines.length) startFlow(todayIds); else dayOverrideSheet(todayISO()) }

  // Without `ids` this is the day's single row; with them, the row of one of its sessions.
  const todayRow = ids => {
    const routines = ids ? ids.map(id => S.routines.find(r => r.id === id)) : todayRoutines
    const first = routines[0] || null
    const name = routines.map(r => r.name).join(' + ')
    const running = !!S.active && (!ids || shares(ids, S.active))
    const done = running ? null : ids ? loggedFor(ids, todayISO()) : doneToday
    const press = !ids ? onToday : () => { if (S.active) nav('/workout'); else startFlow(ids) }
    return <div key={ids ? ids.join() : 'day'} className="today-row" {...tappable(press)}>
      <div className="row" style={{ gap: 9, minWidth: 0 }}>
        <span className="lrow-i" style={{ background: running ? 'var(--orange)' : done ? 'var(--surface-3)' : first ? 'var(--acc)' : 'var(--surface-3)' }}>
          <Icon name={running ? (editingSaved ? 'pencil' : 'timer') : done ? 'checkCircle' : first ? glyphOf(first.emoji) : 'moon'}
            style={done ? { color: 'var(--green)' } : undefined} />
        </span>
        <div style={{ minWidth: 0 }}>
          <div className="lbl2">{t('Today')}</div>
          <div className="ttl">{running ? (editingSaved ? S.active.name : t('{0} — in progress', S.active.name))
            : done ? (done.name ? t('{0} — done', done.name) : t('Workout done'))
            : first ? name : t('Rest day')}{todayOvr && first && !done ? ' · ' + t('rescheduled') : ''}</div>
          {next && !done && <div className="ss">{t('Next session: {0}, {1}', t(DAYN[next.weekday]), next.routine.name)}</div>}
        </div>
      </div>
      {running ? <span className="tag" style={{ color: 'var(--orange)', background: 'color-mix(in srgb,var(--orange) 16%,transparent)' }}>{editingSaved ? t('Edit') : t('Resume')}</span>
        : done ? <span className="tag" style={{ color: 'var(--green)', background: 'color-mix(in srgb,var(--green) 16%,transparent)' }}>{t('Done')}</span>
        : !first ? <Icon name="plus" className="chev" />
        : S.active && ids ? null
        : <span className="tag acc">{t('Start')}</span>}
    </div>
  }

  // The day's exercises, listed under the week card while there is still a session to start.
  // Sets are counted from the rows a session would open (warm-ups, both sides), as its header does.
  const plan = !S.active && !doneToday ? todayRoutines.flatMap(r => buildSessionEntries(S, r)
    .map(e => ({ id: e.id, n: workUnitsTotal([e]) }))) : []

  return <div className="narrow">
    <div className="hdr">
      <div><h1>{user ? t('Hi {0}', user.name) : 'Beast'}</h1><div className="sub">{today.toLocaleDateString(dateLocale(), { weekday: 'long', day: 'numeric', month: 'long' })}</div></div>
      <button className="iconbtn" onClick={() => nav('/settings')} aria-label={t('Settings')}><Icon name="gear" /></button>
    </div>

    <div className="card">
      <div className="row between" style={{ marginBottom: 8 }}>
        <button className="iconbtn" style={{ fontSize: 15 }} onClick={() => setWeekOffset(w => w - 1)} aria-label={t('Previous week')}><Icon name="chevronLeft" /></button>
        <div className="small muted" style={{ fontWeight: 500 }}>{wkLabel}</div>
        <button className="iconbtn" style={{ fontSize: 15 }} onClick={() => setWeekOffset(w => w + 1)} aria-label={t('Next week')}><Icon name="chevronRight" /></button>
      </div>
      <div className="week">{strip}</div>
      {/* Once today's session is logged the row stops asking for it. The week strip already
          knew (its dot goes 'done'); this row did not, so a finished day kept showing the
          routine name behind a green Start tag and read as still outstanding (issue #4).
          An in-progress session still wins — that one is happening right now. Tapping the
          row keeps working, so a second session in one day is a tap away, just not urged. */}
      {/* A day with several sessions gets a row for each; a running session that is none of
          them keeps a row of its own above. */}
      {sessionsToday.length > 1 ? <>
        {S.active && !sessionsToday.some(g => shares(g, S.active)) && todayRow()}
        {sessionsToday.map(g => todayRow(g))}
      </> : todayRow()}
      {/* The row above starts today's plan in one tap, and so does the Start button in the tab
          bar — which is the whole problem when you want something else. Both jump straight into
          the planned session whenever there is one, so the Start screen (a freestyle session,
          and your other routines) is only reachable on a day with nothing planned. The one other
          way in, "Choose a different workout" on the weigh-in sheet, does not exist when the
          weigh-in is switched off. This is that door, and it starts nothing on its own. */}
      {!S.active && <div style={{ display: 'flex', justifyContent: 'center', marginTop: 4 }}>
        <Button size="sm" variant="ghost" className="dim" icon="reset" onClick={() => nav('/workout')}>
          {t('Choose a different workout')}
        </Button>
      </div>}
    </div>

    {plan.length > 0 && <div className="dayplan">
      <div className="daystats">
        <div><strong>{plan.length}</strong><span>{t('Exercises')}</span></div>
        <div><strong>{plan.reduce((n, e) => n + e.n, 0)}</strong><span>{t('Sets')}</span></div>
      </div>
      <Button variant="primary" icon="play" onClick={onToday}>{t('Start workout')}</Button>
      {plan.map((e, i) => <div key={i} className="card dayex">
        <span className="dayex-n">{i + 1}</span>
        <div className="dayex-t">
          <div className="dayex-name">{exerciseNameFor(EXIDX[e.id] || { n: t('Unknown exercise') })}</div>
          <div className="muted small">{t('{0} sets', e.n)}</div>
        </div>
      </div>)}
    </div>}

    {/* Jump to the gym check-in cards (QR membership codes). Shown here as a quick tap on
        arrival at the gym; folds away per user via the "Gym check-in" switch in Settings. */}
    {S.checkIn !== false && (
      <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => nav('/checkin'))}>
        <div className="row between">
          <div className="row" style={{ gap: 9 }}>
            <span className="lrow-i" style={{ background: 'var(--blue)' }}><Icon name="qr" /></span>
            <div>
              <div className="lbl2">{t('At the gym')}</div>
              <div className="ttl">{t('Check in')}</div>
            </div>
          </div>
          <Icon name="chevronRight" className="chev" />
        </div>
      </div>
    )}

    {!S.routines.length && !S.active && (
      <div className="card">
        <div className="row" style={{ gap: 10, marginBottom: 6 }}>
          <span className="lrow-i"><Icon name="sparkles" /></span>
          <div className="big" style={{ fontSize: 22 }}>{t('Welcome!')}</div>
        </div>
        <div className="muted small" style={{ marginBottom: 12 }}>{t('Set up your weekly routine to get going — or load a ready-made starter plan.')}</div>
        <Button variant="primary" icon="sparkles" onClick={starterPlanSheet}>{t('Load starter plan')}</Button>
        <div style={{ height: 8 }} /><Button onClick={() => nav('/plan')}>{t('Build my own plan')}</Button>
      </div>
    )}

    {goals.length > 0 && <div className="card">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{t('Goals')}</h2>
        <Button size="sm" icon="target" onClick={goalsSheet}>{t('Edit goals')}</Button>
      </div>
      {goals.map(g => {
        const title = g.kind === 'weight' ? t('Body weight')
          : g.kind === 'sessions' ? t('Sessions this week')
            : g.kind === 'cardio' ? t('Cardio this week')
              : g.kind === 'lift' ? exerciseNameFor(EXIDX[g.exId] || { n: t('Unknown exercise') }) + ' · ' + t('Est. 1RM')
                : fmtNum(g.km) + ' km'
        const text = g.kind === 'weight' ? fmtNum(g.current) + ' → ' + fmtNum(g.target) + ' ' + S.unit
          : g.kind === 'sessions' ? g.current + ' / ' + g.target
            : g.kind === 'cardio' ? t('{0} of {1} min', fmtNum(g.current), g.target)
              : g.kind === 'lift' ? (g.current ? fmtNum(g.current) : '—') + ' → ' + fmtNum(g.target) + ' ' + S.unit
                : (g.current == null ? '—' : clockOfMinutes(g.current)) + ' → ' + clockOfMinutes(g.target)
        return <div key={g.key} style={{ marginTop: 12 }}>
          <div className="row between" style={{ gap: 8 }}>
            <span style={{ minWidth: 0 }}>{title}</span>
            <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{text}{g.done ? ' ✓' : ''}</span>
          </div>
          <div role="progressbar" aria-valuemin={0} aria-valuemax={1} aria-valuenow={g.share}
            style={{ height: 8, borderRadius: 4, background: 'rgba(127,127,127,.25)', marginTop: 6, overflow: 'hidden' }}>
            <div style={{ width: g.share * 100 + '%', height: '100%', background: g.done ? 'var(--green)' : 'var(--acc)' }} />
          </div>
        </div>
      })}
    </div>}

    {S.showWeightCard !== false && <div className="card">
      <div className="row between bw-head" style={{ marginBottom: 6 }}>
        <h2 style={{ margin: 0 }}>{t('Body weight')}</h2>
        <div className="row" style={{ gap: 8 }}>
          <Button size="sm" icon="target" style={S.targetW ? { color: 'var(--yellow)' } : undefined} onClick={goalSheet}>{S.targetW ? fmtNum(S.targetW) : t('Goal')}</Button>
          <Button size="sm" icon="plus" onClick={() => bwSheet()}>{t('Log')}</Button>
        </div>
      </div>
      {bw ? <>
        <div className="row" style={{ gap: 8, alignItems: 'baseline' }}>
          <div className="big">{fmtNum(bw.w)} <span className="muted" style={{ fontSize: '1rem' }}>{S.unit}</span></div>
          {/* only when it actually moved — an unchanged weight used to read as "− 0" */}
          {!!delta && (
            <span className="small row" style={{ gap: 2, fontWeight: 500, color: bwDeltaColor(delta, bw.w) }}>
              <Icon name={delta > 0 ? 'arrowUp' : 'arrowDown'} style={{ fontSize: 12 }} />
              {fmtNum(Math.abs(delta))}
            </span>
          )}
          <span className="dim small" style={{ marginInlineStart: 'auto' }}>{fmtDate(bw.d, true)}</span>
        </div>
        {S.targetW && (
          <div className="small row" style={{ color: 'var(--yellow)', marginTop: 4, gap: 5 }}>
            <Icon name="target" style={{ fontSize: 13 }} />
            <span>{t('Goal')} {fmtNum(S.targetW)} {S.unit} · {Math.abs(S.targetW - bw.w) < 0.05 ? t('reached!') : t(S.targetW > bw.w ? '{0} to gain' : '{0} to lose', fmtNum(Math.abs(S.targetW - bw.w)) + ' ' + S.unit)}</span>
          </div>
        )}
        <div className="chart" style={{ marginTop: 8 }}><LineChart points={bwPoints} h={130} unit={S.unit} goal={S.targetW} /></div>
        {/* every weigh-in, week by week with its average (Discord 'Weight') */}
        <div className="row" style={{ justifyContent: 'flex-end', marginTop: 4 }}>
          <Button size="sm" variant="ghost" trailingIcon="chevronRight" onClick={weighInsSheet}>{t('All weigh-ins')}</Button>
        </div>
      </> : <div className="muted small">{S.weighIn === false
        ? t('No entries yet — log your weight to start the curve.')
        : t("No entries yet — log your weight to start the curve. It's also asked before every workout.")}</div>}
    </div>}

    <div className="card tappable" style={{ cursor: 'pointer' }} {...tappable(() => calendarSheet())}>
      <div className="row between">
        <div>
          <div className="row" style={{ gap: 7, fontSize: 22, fontWeight: 600, letterSpacing: '-.021em' }}>
            <Icon name="flame" style={{ color: 'var(--orange)' }} />
            {t('{0} week streak', streakWeeks(S))}
          </div>
          <div className="muted small" style={{ marginTop: 2 }}>{wThisWeek}{plannedPerWeek ? ' / ' + plannedPerWeek : ''} {t('this week')} · {t(S.workouts.length === 1 ? '{0} workout total' : '{0} workouts total', S.workouts.length)}</div>
        </div>
        <Icon name="calendar" className="chev" style={{ fontSize: 20 }} />
      </div>
    </div>
  </div>
}
