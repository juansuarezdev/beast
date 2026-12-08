// Capturas de la app real en modo demo, a 320, 393 y 1024 px de ancho (Node 22 o posterior).
//   1) cd frontend && VITE_DEMO=1 npx vite --port 5199 --strictPort
//   2) node docs/mockups/rediseno/app/capturar.mjs      (CHROME=ruta para otro navegador)
// Falla (código 1) si algo se sale a lo ancho, corta su texto, se solapa con otro texto, parte
// una palabra o una cifra con su unidad (también el valor de un campo y el aviso flotante), si no
// llega al resumen final, o si en Inicio o en la sesión un control tiene un área táctil menor de
// 44x44 px (salvo la excepción de ancho a 320 px de `tactil`, que se lista al final).
// En alemán y en las pantallas secundarias solo comprueba; los PNG son en español.
import { spawn } from 'node:child_process'
import { mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'

const URL_APP = process.env.APP_URL || 'http://localhost:5199/'
const OUT = new URL('.', import.meta.url).pathname
const cache = join(homedir(), 'Library/Caches/ms-playwright')
const shell = () => {
  const dir = join(cache, readdirSync(cache).filter(d => d.startsWith('chromium_headless_shell-')).sort().pop())
  return join(dir, readdirSync(dir).find(d => d.startsWith('chrome-')), 'chrome-headless-shell')
}
const sleep = ms => new Promise(r => setTimeout(r, ms))

const chrome = spawn(process.env.CHROME || shell(), ['--headless', '--hide-scrollbars', '--remote-debugging-port=9333',
  '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'cap-')), 'about:blank'], { stdio: 'ignore' })
process.on('exit', () => chrome.kill())

let page
for (let i = 0; i < 50 && !page; i++) {
  await sleep(200)
  page = await fetch('http://127.0.0.1:9333/json/list').then(r => r.json()).then(l => l.find(p => p.type === 'page')).catch(() => null)
}
if (!page) throw new Error('Chromium no arranca')
const ws = new WebSocket(page.webSocketDebuggerUrl)
await new Promise(r => { ws.onopen = r })
let id = 0
const pending = new Map()
ws.onmessage = e => { const m = JSON.parse(e.data); pending.get(m.id)?.(m); pending.delete(m.id) }
const send = (method, params = {}) => new Promise((res, rej) => {
  pending.set(++id, m => m.error ? rej(new Error(m.error.message)) : res(m.result))
  ws.send(JSON.stringify({ id, method, params }))
})
const run = async expression => {
  const r = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || expression)
  return r.result.value
}
const click = async sel => {
  if (!await run(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); e?.click(); return !!e })()`)) throw new Error('No existe ' + sel)
  await sleep(700)
}

// Se ejecuta dentro de la página. Los solapes se comparan por capa: el temporizador y la barra
// inferior flotan a propósito sobre el contenido que se desplaza, pero no uno sobre otro.
function revisar() {
  const bad = []
  const nombre = (e, txt) => e.tagName + '.' + e.className + ' «' + (txt ?? e.textContent).trim().slice(0, 40) + '»'
  const visible = e => e.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  for (const e of document.querySelectorAll('#app *, #timer, #timer *, #tabbar *, #toast, #modal-root *')) {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    if (!r.width || !e.textContent.trim() || !visible(e)) continue
    const clipX = s.overflowX !== 'visible' && s.overflowX !== 'auto' && e.scrollWidth > e.clientWidth + 1
    const clipY = (s.overflowY === 'hidden' || s.overflowY === 'clip') && e.scrollHeight > e.clientHeight + 1
    // Chips y meses del mapa de actividad van en tiras que se desplazan a lo ancho a propósito:
    // lo que queda fuera de la vista ahí no es un fallo.
    if ((r.right > innerWidth + 1 || r.left < -1) && !e.parentElement.closest('.chips, .chips-row, .hm-wrap')) bad.push('fuera: ' + nombre(e))
    if (clipX || clipY) bad.push('cortado: ' + nombre(e))
  }
  // El valor de un campo no es textContent: se mide aparte.
  const ctx = document.createElement('canvas').getContext('2d')
  for (const e of document.querySelectorAll('#app input, #modal-root input')) {
    if (!e.value || /checkbox|radio|range|file|color/.test(e.type) || !visible(e) || !e.getBoundingClientRect().width) continue
    const s = getComputedStyle(e)
    ctx.font = s.fontStyle + ' ' + s.fontWeight + ' ' + s.fontSize + ' ' + s.fontFamily
    const hueco = e.clientWidth - parseFloat(s.paddingLeft) - parseFloat(s.paddingRight)
    if (e.scrollWidth > e.clientWidth + 1 || ctx.measureText(e.value).width > hueco + 0.5) bad.push('cortado: ' + nombre(e, e.value))
  }
  const textos = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  const rects = (n, from, to) => {
    range.setStart(n, from); range.setEnd(n, to)
    return [...range.getClientRects()].filter(r => r.width > 0)
  }
  for (let n; (n = walker.nextNode());) {
    const el = n.parentElement
    if (!el.closest('#app, #timer, #tabbar, #toast, #modal-root') || !n.data.trim() || !visible(el)) continue
    const layer = el.closest('#timer, #tabbar, .whdr, .sessiondock, #toast, #modal-root .center, #modal-root .sheet') ?? 'app'
    for (const r of rects(n, 0, n.length)) textos.push({ r, n, el, layer })
    // Una cifra con su unidad, o una palabra, que ocupa dos líneas.
    for (const m of n.data.matchAll(/\d+(?:[.,]\d+)?\s(?:kg|lb|s)(?![a-z])|[^\s\-/·—]+/g)) {
      const tops = new Set(rects(n, m.index, m.index + m[0].length).map(r => Math.round(r.top)))
      if (tops.size > 1) bad.push('partido: ' + nombre(el, m[0]))
    }
  }
  textos.forEach((a, i) => textos.slice(i + 1).forEach(b => {
    if (a.n === b.n || a.layer !== b.layer) return
    const w = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left)
    const h = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top)
    if (w > 1 && h > 2) bad.push('solape: ' + nombre(a.el, a.n.data) + ' / ' + nombre(b.el, b.n.data))
  }))
  const flotante = sel => { const e = document.querySelector(sel); return e && visible(e) ? e.getBoundingClientRect() : null }
  for (const [a, b] of [['#timer', '#tabbar'], ['#toast', '#timer'], ['#toast', '#tabbar']]) {
    const x = flotante(a), y = flotante(b)
    if (x && y && x.bottom > y.top + 1 && x.top < y.bottom - 1 && x.right > y.left && x.left < y.right) bad.push('solape: ' + a + ' / ' + b)
  }
  return bad
}

// El área táctil se mide tocando: el centro y los puntos a 21,5 px a cada lado, arriba y abajo
// tienen que caer en el control (así cuentan las ampliaciones ::before y lo que tape un vecino).
// Excepciones, solo de ancho y solo a 320 px: no caben en la fila sin cambiar las columnas.
function tactil() {
  const bad = new Set(), excepciones = new Set()
  const y0 = scrollY
  for (const e of document.querySelectorAll('#app button, #app [role=button], #app input, #timer button, #tabbar button')) {
    if (e.disabled || !e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue
    e.scrollIntoView({ block: 'center', inline: 'nearest' })
    const r = e.getBoundingClientRect()
    if (!r.width || !r.height) continue
    const x = r.left + r.width / 2, y = r.top + r.height / 2
    const toca = (dx, dy) => { const h = document.elementFromPoint(x + dx, y + dy); return !!h && (e === h || e.contains(h)) }
    // El temporizador, la barra inferior y la cabecera fija flotan sobre contenido que se
    // desplaza: si tapaban un borde, un control de 44 px o más salía como pequeño (falso positivo).
    const capas = [...document.querySelectorAll('#timer, #tabbar, .whdr.stick, .sessiondock')].filter(c => !c.contains(e))
    capas.forEach(c => { c.style.visibility = 'hidden' })
    const centro = toca(0, 0)
    const ancho = toca(-21.5, 0) && toca(21.5, 0), alto = toca(0, -21.5) && toca(0, 21.5)
    capas.forEach(c => { c.style.visibility = '' })
    if (!centro) continue // tapado por otra cosa
    const quien = e.tagName + '.' + (e.getAttribute('class') || '') + ' «' + (e.getAttribute('aria-label') || e.textContent).trim().slice(0, 30) + '»'
    const soloAncho = innerWidth > 320 ? null
      : e.closest('.stp, .effcell, .effcell-stp') ? 'steppers y campos de la fila'
      : e.matches('.wday') ? 'días de la tira semanal' : null
    if (!alto || (!ancho && !soloAncho)) bad.add('menos de 44 px (' + (alto ? 'ancho' : 'alto') + '): ' + quien + ' ' + Math.round(r.width) + 'x' + Math.round(r.height))
    else if (!ancho) excepciones.add(soloAncho + ': ' + Math.round(r.width) + ' px')
  }
  scrollTo(0, y0)
  return { bad: [...bad], excepciones: [...excepciones] }
}

let problemas = 0
let guardar = true
const excepciones = new Set()
// La captura se hace antes de medir las áreas táctiles, que desplazan la página.
const shot = async (name, { medir = true, png = guardar } = {}) => {
  const bad = await run(`(${revisar})()`)
  // Si algo ensancha la página, en móvil crece innerWidth y las medidas dejan de valer.
  const anchoReal = await run('innerWidth')
  if (anchoReal > ancho) bad.push('la página es más ancha que la pantalla: ' + anchoReal + ' px en ' + ancho)
  if (png) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'))
  }
  if (medir) {
    const t = await run(`(${tactil})()`)
    bad.push(...t.bad)
    t.excepciones.forEach(x => excepciones.add(x))
    await sleep(200)
  }
  problemas += bad.length
  if (bad.length) console.log(name, bad)
  console.log(bad.length ? 'MAL' : 'ok', name)
}
const empezar = async () => {
  await click('#tabbar button.start')
  await run(`(() => { [...document.querySelectorAll('button')].find(b => /sin pesar|without weigh|ohne|без взвеш/i.test(b.textContent))?.click() })()`)
  await sleep(900)
}
// Completa el entreno: marca las series, guarda los pesos que pida cada ejercicio, pasa al
// siguiente, captura «entreno completo», lo termina y captura el resumen.
const terminar = async p => {
  let completo = false
  for (let i = 0; i < 200; i++) {
    const paso = await run(`(() => {
      const modal = [...document.querySelectorAll('#modal-root .center, #modal-root .sheet')].pop()
      if (modal) return modal.querySelector('.tiles') ? 'resumen' : modal.matches('.center') ? 'completo' : 'hoja'
      const serie = document.querySelector('.setrow:not(.done) .chk')
      const sig = document.querySelector('.exmini:not(.done)')
      const e = serie || sig
      e?.click()
      return e ? 'sigue' : 'atascado'
    })()`)
    if (paso === 'atascado') break
    if (paso === 'resumen') {
      await sleep(700)
      await shot(p + '-6-final', { medir: false })
      return
    }
    if (paso === 'completo' && !completo) {
      completo = true
      await sleep(700)
      await shot(p + '-6-entreno-completo', { medir: false })
    }
    if (paso !== 'sigue') await click('#modal-root .btn.primary')
    else await sleep(400)
  }
  problemas++
  console.log('MAL no se llega al resumen final', p)
}
const load = async () => { await send('Page.navigate', { url: URL_APP }); await sleep(3000) }

// Modo demo con textos largos: nombre de usuario y de rutina largos, un ejercicio propio de
// nombre largo en primer lugar y pesos de tres cifras con decimal.
// `primero` cambia el primer ejercicio de la rutina de hoy (unilateral, por tiempo), `ajustes`
// se mezcla en el estado (vista de la sesión) y `superserie` une los dos primeros.
const preparar = async (lang, primero = {}, { ajustes = {}, superserie = false } = {}) => {
  await load()
  await run(`localStorage.clear(); localStorage.setItem('gym_guest', '1')`)
  await load()
  await run(`(() => {
    const S = JSON.parse(localStorage.getItem('gym_state_v1'))
    S.lang = ${JSON.stringify(lang)}
    S.routines.forEach(r => { r.name = 'Pierna y glúteo: fuerza máxima de invierno'; r.ex.forEach(e => { e.weight = 182.5 }) })
    S.week[new Date().getDay()] = S.routines[2].id
    S.customEx = [{ id: 'cx-largo', n: 'Sentadilla búlgara con mancuernas y pausa isométrica profunda', bp: 'upper legs', tg: 'glutes', sm: [], eq: 'dumbbell', custom: true }]
    // En todas las rutinas: qué toca hoy depende del día en que se ejecute.
    S.routines.forEach(({ ex }) => {
      ex[0].id = 'cx-largo'
      Object.assign(ex[0], ${JSON.stringify(primero)})
      if (${superserie}) ex[0].sg = ex[1].sg = 'sg1'
    })
    Object.assign(S, ${JSON.stringify(ajustes)})
    localStorage.setItem('gym_state_v1', JSON.stringify(S))
    localStorage.setItem('gym_user', JSON.stringify({ id: 'u1', name: 'Maximiliano Bartolomé de la Santísima' }))
  })()`)
  await load()
}
let ancho
const pantalla = (width, height) => send('Emulation.setDeviceMetricsOverride',
  { width: (ancho = width), height, deviceScaleFactor: width < 1000 ? 2 : 1, mobile: width < 1000 })

await send('Page.enable')
for (const [w, h, lang] of [[320, 568, 'es'], [393, 852, 'es'], [1024, 768, 'es'], [320, 568, 'de'], [1024, 768, 'de']]) {
  const p = lang === 'es' ? String(w) : w + '-' + lang
  guardar = lang === 'es'
  await pantalla(w, h)

  await preparar(lang)
  await shot(p + '-1-inicio')
  await run('scrollTo(0, 420)'); await sleep(300)
  await shot(p + '-2-inicio-ejercicios')
  await empezar()
  await shot(p + '-3-sesion-pendiente')
  // Un campo abierto enseña sus -/+ encima y debajo del valor.
  // Se enfoca el input (el span que lo envuelve no recibe el foco) y se exige ver los dos botones.
  await run(`document.querySelector('.setrow .stp input')?.focus()`); await sleep(400)
  if (!await run(`[...document.querySelectorAll('.setrow .stp:focus-within > button[data-pm]')].filter(b => b.checkVisibility()).length === 2`)) {
    problemas++
    console.log('MAL el campo abierto no muestra sus -/+', p)
  }
  await shot(p + '-3-sesion-campo-abierto')
  await run('document.activeElement?.blur()'); await sleep(200)
  await click('.setrow .chk')
  await shot(p + '-4-descanso')
  // Un aviso largo con el panel de descanso visible (se pinta a mano y se retira).
  await run(`(() => { const t = document.querySelector('#toast'); t.textContent = 'Sigue entrenando: toca «+ Añadir ejercicio» más abajo'; t.classList.add('show') })()`); await sleep(500)
  await shot(p + '-4-descanso-aviso', { medir: false })
  await run(`(() => { const t = document.querySelector('#toast'); t.textContent = ''; t.classList.remove('show') })()`)
  await run('(() => { const now = Date.now; Date.now = () => now() + 900000 })()'); await sleep(2000)
  await shot(p + '-5-descanso-terminado')
  await terminar(p)

  await preparar(lang, { mode: 'reps', side: true, reps: 16 })
  await empezar()
  await click('.setrow.side .chk')
  await run(`document.querySelector('.setrow.side').scrollIntoView({ block: 'center' })`); await sleep(300)
  await shot(p + '-7-unilateral')

  await preparar(lang, { mode: 'time', sec: 600 })
  await empezar()
  await click('.setgo')
  await shot(p + '-8-serie-por-tiempo')
}

// Con historial y plan por fases: fila «semana pasada» y tabla con calentamiento, top set y back-off.
const hace7 = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10)
const previo = { id: 'w-previo', d: hace7, entries: [{ id: 'cx-largo', sets: [
  { w: 182.5, r: 8, rir: 1, done: true }, { w: 165, r: 10, rir: 2, done: true }, { w: 165, r: 9, rir: 1, done: true }] }] }
for (const [w, h] of [[320, 568], [393, 852]]) {
  await pantalla(w, h)
  await preparar('es', { sets: 3, warmupSets: 2, backoff: { pct: 90, repsMin: 8, reps: 10 } },
    { ajustes: { effort: 'rir', workouts: [previo] } })
  await empezar()
  if (!await run(`!!document.querySelector('.refline') && /back-off/i.test(document.querySelector('#app').innerText)`)) {
    problemas++
    console.log('MAL faltan la semana pasada o las fases', w)
  }
  await shot(w + '-9-semana-pasada-fases', { png: true })
}

// Vistas lista y compacta, y superserie.
for (const [w, h] of [[320, 568], [393, 852]]) {
  await pantalla(w, h)
  for (const [vista, superserie] of [['list', false], ['compact', false], ['cards', true], ['compact', true]]) {
    await preparar('es', {}, { ajustes: { workoutView: vista }, superserie })
    await empezar()
    await shot(w + '-vista-' + vista + (superserie ? '-superserie' : ''), { png: w === 320 })
  }
}

// iPhone en horizontal: el temporizador no puede ocupar más de un tercio del alto.
for (const [w, h] of [[667, 375], [852, 393]]) for (const lang of ['es', 'de']) {
  await pantalla(w, h)
  await preparar(lang)
  await empezar()
  await click('.setrow .chk')
  const alto = Math.round(await run(`document.querySelector('#timer').getBoundingClientRect().height`))
  console.log('temporizador en ' + w + 'x' + h + ': ' + alto + ' px de alto')
  if (alto > h / 3) { problemas++; console.log('MAL temporizador demasiado alto') }
  await shot(w + '-horizontal-' + lang, { png: lang === 'es' && w === 667, medir: false })
}

// Pantallas secundarias a 320 px: solo texto (salidas, cortes, solapes y palabras partidas).
await pantalla(320, 568)
for (const lang of ['es', 'de', 'ru']) {
  await preparar(lang)
  for (const ruta of ['settings', 'plan', 'library', 'stats']) {
    await run(`location.hash = '#/${ruta}'`); await sleep(1200)
    await shot('320-' + lang + '-' + ruta, { medir: false, png: false })
  }
}
ws.close()
if (excepciones.size) console.log('excepciones de ancho táctil:', [...excepciones])
console.log(problemas ? problemas + ' problemas' : 'sin problemas')
process.exit(problemas ? 1 : 0)
