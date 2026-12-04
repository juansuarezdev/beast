// Scrolls the window just enough to show `el` between the sticky session header and whatever
// covers the bottom of the screen: the rest panel, the finish button or the keyboard. The top of
// `el` wins when the room is too short for all of it.
const GAP = 8

export function reveal(el) {
  const r = el?.getBoundingClientRect()
  if (!r?.height) return
  const rect = selector => {
    const box = document.querySelector(selector)?.getBoundingClientRect()
    return box?.height ? box : null
  }
  const view = window.visualViewport
  const top = Math.max(view?.offsetTop || 0, rect('.whdr.stick')?.bottom || 0) + GAP
  const covers = [rect('#timer.rest')?.top, rect('.sessiondock')?.top].filter(y => y > top)
  const bottom = Math.min(view ? view.offsetTop + view.height : window.innerHeight, ...covers) - GAP
  const by = r.top < top ? r.top - top : Math.max(0, Math.min(r.bottom - bottom, r.top - top))
  if (by) window.scrollBy(0, by)
}
