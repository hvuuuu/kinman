// Chụp lại ảnh app cho trang web: cd app && npx electron-vite build, rồi node docs/site/shots.mjs
// Cần playwright và ffmpeg. Không cần Windows: giao diện chạy trong Chromium với trạng thái giả.
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { readFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { extname, join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')

const here = import.meta.dirname
const root = join(here, '../../app/out/renderer')
const { version } = JSON.parse(readFileSync(join(here, '../../app/package.json'), 'utf8'))
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2' }
const server = createServer((q, r) => {
  try { const f = join(root, new URL(q.url, 'http://x').pathname); r.setHeader('content-type', TYPES[extname(f)] ?? 'application/octet-stream'); r.end(readFileSync(f)) } catch { r.statusCode = 404; r.end() }
}).listen(0)
const url = `http://localhost:${server.address().port}/index.html`

const state = (lang, theme) => ({
  settings: { lang, theme, name: 'Brimcast', modes: { video: 'auto', game: 'auto', portrait: 'auto' }, preset: 'auto', autoTier: 0, custom: { height: 1080, fps: 60, lowLatency: false }, monitor: '', display: '', fullscreen: true, onTop: false, hud: false, keys: true, pin: false, pinEvery: false, pinId: '', control: true, clipboard: true, barTip: false, autoUpdate: false },
  monitors: [{ id: 'a', name: lang === 'vi' ? 'Màn hình 4K' : '4K monitor', primary: true, x: 0, y: 0, w: 3840, h: 2160, hz: 60, modes: [[3840, 2160, 60], [2560, 1440, 60], [1920, 1080, 60]] }],
  phase: 'waiting', client: '', pin: '', stats: null, demo: null, needsReconnect: false, notice: null, offer: null, hint: false, toast: null,
  control: { available: true, phase: 'idle', step: 'start', phone: 'iPhone', error: null, paused: false, focused: false, toast: false },
  logSaved: '', version, store: false, update: { phase: 'none', version: '', percent: 0, canInstall: true }
})
const browser = await chromium.launch()
for (const lang of ['en', 'vi']) for (const theme of ['light', 'dark']) {
  const page = await browser.newPage({ viewport: { width: 1040, height: 740 }, deviceScaleFactor: 2, colorScheme: theme })
  await page.addInitScript((s) => { window.brimcast = new Proxy({ get: async () => s, onState: () => () => {} }, { get: (o, k) => o[k] ?? (async () => {}) }) }, state(lang, theme))
  await page.goto(url)
  await page.waitForSelector('.stage')
  await page.evaluate(() => document.fonts.ready)
  const png = join(here, `public/app-${lang}-${theme}.png`)
  await page.screenshot({ path: png })
  execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', png, '-quality', '88', join(here, `public/app-${lang}-${theme}.webp`)])
  rmSync(png)
}
await browser.close()
server.close()
