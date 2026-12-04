// Capturas de la app real en modo demo, a 320, 393 y 1024 px de ancho (Node 22 o posterior).
//   1) cd frontend && VITE_DEMO=1 npx vite --port 5199 --strictPort
//   2) node docs/mockups/rediseno/app/capturar.mjs      (CHROME=ruta para otro navegador)
// Falla (código 1) si algo se sale a lo ancho, corta su texto, se solapa con otro texto, parte
// una palabra o una cifra con su unidad, o si un botón de la sesión mide menos de 44 px.
// En alemán solo comprueba; los PNG son en español.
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
  '--user-data-dir=' + mkdtempSync(join(tmpdir(), 'cap-'))], { stdio: 'ignore' })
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
  for (const e of document.querySelectorAll('#app *, #timer, #timer *, #tabbar *')) {
    const r = e.getBoundingClientRect(), s = getComputedStyle(e)
    if (!r.width || !e.textContent.trim() || !visible(e)) continue
    const clipX = s.overflowX !== 'visible' && s.overflowX !== 'auto' && e.scrollWidth > e.clientWidth + 1
    const clipY = (s.overflowY === 'hidden' || s.overflowY === 'clip') && e.scrollHeight > e.clientHeight + 1
    if (r.right > innerWidth + 1 || r.left < -1) bad.push('fuera: ' + nombre(e))
    if (clipX || clipY) bad.push('cortado: ' + nombre(e))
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
    if (!el.closest('#app, #timer, #tabbar') || !n.data.trim() || !visible(el)) continue
    const layer = el.closest('#timer, #tabbar, .whdr')?.className ?? 'app'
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
  const timer = document.querySelector('#timer')?.getBoundingClientRect()
  const tabbar = document.querySelector('#tabbar')?.getBoundingClientRect()
  if (timer && tabbar && timer.bottom > tabbar.top + 1 && timer.top < tabbar.bottom - 1
    && timer.right > tabbar.left && timer.left < tabbar.right) bad.push('solape: temporizador / barra inferior')
  if (location.hash.includes('workout')) for (const e of document.querySelectorAll('#app .btn, #timer .btn')) {
    const r = e.getBoundingClientRect()
    if (r.height && r.height < 43.5) bad.push('menos de 44 px: ' + nombre(e) + ' ' + Math.round(r.height))
  }
  return bad
}

let problemas = 0
let guardar = true
const shot = async name => {
  const bad = await run(`(${revisar})()`)
  problemas += bad.length
  if (bad.length) console.log(name, bad)
  if (guardar) {
    const { data } = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'))
  }
  console.log(bad.length ? 'MAL' : 'ok', name)
}
const load = async () => { await send('Page.navigate', { url: URL_APP }); await sleep(3000) }

// Modo demo con textos largos: nombre de rutina largo y pesos de tres cifras con decimal.
// `primero` cambia el primer ejercicio de la rutina de hoy (unilateral, por tiempo).
const preparar = async (lang, primero = {}) => {
  await load()
  await run(`localStorage.clear(); localStorage.setItem('gym_guest', '1')`)
  await load()
  await run(`(() => {
    const S = JSON.parse(localStorage.getItem('gym_state_v1'))
    S.lang = ${JSON.stringify(lang)}
    S.routines.forEach(r => { r.name = 'Pierna y glúteo: fuerza máxima de invierno'; r.ex.forEach(e => { e.weight = 182.5 }) })
    S.week[new Date().getDay()] = S.routines[2].id
    Object.assign(S.routines[2].ex[0], ${JSON.stringify(primero)})
    localStorage.setItem('gym_state_v1', JSON.stringify(S))
  })()`)
  await load()
}

await send('Page.enable')
for (const [w, h, lang] of [[320, 568, 'es'], [393, 852, 'es'], [1024, 768, 'es'], [320, 568, 'de'], [1024, 768, 'de']]) {
  const p = lang === 'es' ? String(w) : w + '-' + lang
  guardar = lang === 'es'
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: w < 1000 ? 2 : 1, mobile: w < 1000 })

  await preparar(lang)
  await shot(p + '-1-inicio')
  await run('scrollTo(0, 420)'); await sleep(300)
  await shot(p + '-2-inicio-ejercicios')
  await click('#tabbar button.start')
  await shot(p + '-3-sesion-pendiente')
  await click('.setrow .chk')
  await shot(p + '-4-descanso')
  await run('(() => { const now = Date.now; Date.now = () => now() + 900000 })()'); await sleep(2000)
  await shot(p + '-5-descanso-terminado')
  // Completa lo que quede, ejercicio a ejercicio, hasta la pantalla final.
  for (let i = 0; i < 60; i++) {
    const more = await run(`(() => { const c = document.querySelector('.setrow:not(.done) .chk'); c?.click(); return !!c })()`)
    if (!more) break
    await sleep(300)
  }
  await run('scrollTo(0, document.body.scrollHeight)'); await sleep(700)
  await shot(p + '-6-final')

  await preparar(lang, { mode: 'reps', side: true, reps: 16 })
  await click('#tabbar button.start')
  await click('.setrow.side .chk')
  await run(`document.querySelector('.setrow.side').scrollIntoView({ block: 'center' })`); await sleep(300)
  await shot(p + '-7-unilateral')

  await preparar(lang, { mode: 'time', sec: 600 })
  await click('#tabbar button.start')
  await click('.setgo')
  await shot(p + '-8-serie-por-tiempo')
}
ws.close()
console.log(problemas ? problemas + ' problemas' : 'sin problemas')
process.exit(problemas ? 1 : 0)
