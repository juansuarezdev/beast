import { useEffect } from 'react'
import { create } from 'zustand'
import { useUI } from '../store/useUI.js'
import { useStore } from '../store/useStore.js'
import { t, tk, exerciseNameFor } from '../lib/i18n.js'
import { exOr } from '../lib/exercises.js'
import { fmtNum } from '../lib/format.js'
import { isSideSet, isWarmupRow } from '../lib/workout-model.js'
import { roleOf } from '../lib/topset.js'
import { Button } from './ui.jsx'

const clock = sec => Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0')

// Filled in while the live session is on screen, so the panel can tick the current set once the
// rest is over. Anywhere else it stays empty and the panel offers no "Set done".
export const useRestActions = create(() => ({ setDone: null }))

// One bar, two meanings: the rest countdown between sets, and the work countdown during a
// timed set (issue #16). They are mutually exclusive by construction — startWork() stops any
// running rest — so the bar can never have to show both, and a work set gets its own colour
// plus a "Done" that logs the time actually held.
export default function RestTimer() {
  const timer = useUI(s => s.timer)
  const work = useUI(s => s.work)
  const { addRest, stopRest, pauseRest, resumeRest, finishWorkEarly, stopWork } = useUI()
  const on = work || timer
  const active = useStore(s => s.S?.active)
  const unit = useStore(s => s.S?.unit)
  const setDone = useRestActions(s => s.setDone)
  const entry = active?.entries?.[active.cur]
  const setIdx = entry ? entry.sets.findIndex(x => !x.done) : -1
  const next = setIdx >= 0 ? entry.sets[setIdx] : null
  // Numbered as the table numbers it: warm-ups and work sets count separately.
  const warm = !!next && isWarmupRow(next)
  const phaseNum = next ? entry.sets.slice(0, setIdx + 1).filter(x => isWarmupRow(x) === warm).length : 0
  // With a top set + back-off plan the set is named by its phase, like the table.
  const cfg = next ? { ...(entry.target || {}), id: entry.id } : null
  const role = next ? roleOf(cfg, entry.sets, setIdx) : null
  const nextName = !next ? ''
    : warm ? t('Warm-up') + ' ' + phaseNum
    : role === 'top' ? tk('phase.top', 'Top set')
    : role === 'backoff' ? t('Back-off') + ' ' + entry.sets.slice(0, setIdx + 1).filter((x, i) => roleOf(cfg, entry.sets, i) === 'backoff').length
    : t('Set {0}', phaseNum)
  // A per-side row shows the numbers of the side still to do.
  const load = next && isSideSet(next) ? next.sides[next.sides.L.done ? 'R' : 'L'] : next
  // The bar is fixed above the tab bar and floats over whatever is beneath it — during a
  // rest that was the next set's row. Extra bottom padding lets the page scroll clear.
  useEffect(() => {
    document.body.classList.toggle('resting', !!on)
    return () => document.body.classList.remove('resting')
  }, [!!on])
  if (!on) return null
  const pct = Math.max(0, Math.min(100, (on.left / on.total) * 100))

  if (work) return (
    <div id="timer" className="working">
      <div className="t">{work.left <= 0 && work.overtime ? '+' + clock(-work.left) : clock(work.left)}</div>
      <div className="grow">
        {work.label && <div className="lbl">{work.label}</div>}
        <div className="bar"><i style={{ width: pct + '%' }} /></div>
      </div>
      <Button size="sm" onClick={stopWork}>{t('Cancel')}</Button>
      <Button size="sm" variant="primary" icon="check" onClick={finishWorkEarly}>{t('Done')}</Button>
    </div>
  )
  // Three controls plus the clock don't fit one line on a phone — at 360px the bar is left
  // with about 30px and stops saying anything. So the rest variant stacks: clock and bar
  // read at a glance, controls get their own row. −15 and +15 sit together in number-line
  // order; Skip is pushed to the far edge, away from the button you tap to buy more time.
  // Pause sits between them as an icon (#193): it holds the time, it neither adds nor ends it.
  // A rest that is over has nothing left to hold, so Ready offers no pause.
  // Over, with the set at hand to tick: only Dismiss and Set done, as in the mockup.
  const canTick = !!(timer.ready && next && setDone)
  return (
    <div id="timer" className={'rest' + (timer.paused ? ' paused' : '') + (timer.ready ? ' ready' : '')}>
      <div className="kicker">{t(timer.ready ? 'Rest finished' : 'Rest')}</div>
      <div className="head">
        <div className="t" role={timer.ready ? 'status' : undefined}>{timer.ready ? t('Ready') : clock(timer.left)}</div>
        <div className="bar"><i style={{ width: pct + '%' }} /></div>
      </div>
      {next && <div className="nextset">
        <span className="kicker2">{t('Next')}</span>
        <b>{nextName}{load.w > 0 && load.r > 0 ? ' · ' + fmtNum(load.w) + '\u00a0' + unit + '\u00a0×\u00a0' + load.r : ''}</b>
        {/* in a superset the next set may be on another exercise, so its name always shows */}
        <span className={entry.sg ? 'exn' : 'exn same'}>{exerciseNameFor(exOr(entry.id))}</span>
      </div>}
      <div className="acts">
        {!canTick && <>
          <Button size="sm" icon="minus" onClick={() => addRest(-15)}>15s</Button>
          <Button size="sm" icon="plus" onClick={() => addRest(15)}>15s</Button>
        </>}
        {!timer.ready && <Button size="sm" className="pause" icon={timer.paused ? 'play' : 'pause'}
          aria-label={t(timer.paused ? 'Resume' : 'Pause')} aria-pressed={!!timer.paused}
          onClick={timer.paused ? resumeRest : pauseRest} />}
        <Button size="sm" variant={canTick ? 'plain' : 'primary'} className="skip" onClick={stopRest}>{t(timer.ready ? 'Dismiss' : 'Skip')}</Button>
        {canTick && <Button size="sm" variant="primary" icon="check" className="setdone" onClick={() => { stopRest(); setDone() }}>{t('Set done')}</Button>}
      </div>
    </div>
  )
}
