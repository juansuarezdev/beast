// Capturas de la app real en modo demo, a 320 y 393 px de ancho (Node 22 o posterior).
//   1) cd frontend && VITE_DEMO=1 npx vite --port 5199 --strictPort
//   2) node docs/mockups/rediseno/app/capturar.mjs      (CHROME=ruta para otro navegador)
// Avisa por consola si algún elemento se sale a lo ancho o corta su texto.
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

// Elementos que sobresalen de la pantalla o cuyo texto no cabe en su caja. El solape entre
// elementos hay que mirarlo en los PNG.
const CHECK = `[...document.querySelectorAll('#app *, #timer *, #tabbar *')].filter(e => {
  const r = e.getBoundingClientRect(), s = getComputedStyle(e)
  if (!r.width || !e.textContent.trim()) return false
  const clips = s.overflowX !== 'visible' && s.overflowX !== 'auto' && e.scrollWidth > e.clientWidth + 1
  return r.right > innerWidth + 1 || r.left < -1 || clips
}).map(e => e.tagName + '.' + e.className + ' «' + e.textContent.trim().slice(0, 40) + '»')`

const shot = async name => {
  const bad = await run(CHECK)
  if (bad.length) console.log(name, bad)
  const { data } = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(join(OUT, name + '.png'), Buffer.from(data, 'base64'))
  console.log('ok', name)
}
const load = async () => { await send('Page.navigate', { url: URL_APP }); await sleep(3000) }

await send('Page.enable')
for (const [w, h] of [[320, 568], [393, 852]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 2, mobile: true })
  await load()
  await run(`localStorage.clear(); localStorage.setItem('gym_guest', '1')`)
  await load()
  // Textos largos: idioma español, nombre de rutina largo y pesos de tres cifras con decimal.
  await run(`(() => {
    const S = JSON.parse(localStorage.getItem('gym_state_v1'))
    S.lang = 'es'
    S.routines.forEach(r => { r.name = 'Pierna y glúteo: fuerza máxima de invierno'; r.ex.forEach(e => { e.weight = 182.5 }) })
    S.week[new Date().getDay()] = S.routines[2].id
    localStorage.setItem('gym_state_v1', JSON.stringify(S))
  })()`)
  await load()
  await shot(w + '-1-inicio')
  await run('scrollTo(0, 420)'); await sleep(300)
  await shot(w + '-2-inicio-ejercicios')
  await click('#tabbar button.start')
  await shot(w + '-3-sesion-pendiente')
  await click('.setrow .chk')
  await shot(w + '-4-descanso')
  await run('(() => { const now = Date.now; Date.now = () => now() + 900000 })()'); await sleep(2000)
  await shot(w + '-5-descanso-terminado')
  // Completa lo que quede, ejercicio a ejercicio, hasta la pantalla final.
  for (let i = 0; i < 60; i++) {
    const more = await run(`(() => { const c = document.querySelector('.setrow:not(.done) .chk'); c?.click(); return !!c })()`)
    if (!more) break
    await sleep(300)
  }
  await run('scrollTo(0, document.body.scrollHeight)'); await sleep(700)
  await shot(w + '-6-final')
}
ws.close()
process.exit(0)
