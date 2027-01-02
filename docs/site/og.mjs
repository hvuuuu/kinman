// Ảnh hiện khi chia sẻ link, chụp từ chính trang chủ: node build.mjs && node og.mjs && node build.mjs
import { createRequire } from 'node:module'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
const { chromium } = createRequire(import.meta.url)('playwright')
const here = import.meta.dirname
const TYPES = { html: 'text/html', css: 'text/css', svg: 'image/svg+xml', js: 'text/javascript' }
const server = createServer((q, r) => {
  const p = new URL(q.url, 'http://x').pathname
  const f = p === '/' ? '/index.html' : /\.\w+$/.test(p) ? p : `${p}.html`
  try { const b = readFileSync(join(here, 'dist', f)); r.setHeader('content-type', TYPES[f.split('.').pop()] ?? 'application/octet-stream'); r.end(b) } catch { r.statusCode = 404; r.end() }
}).listen(0)
const browser = await chromium.launch()
for (const [lang, path] of [['en', '/'], ['vi', '/vi']]) {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, reducedMotion: 'reduce' })
  await page.goto(`http://localhost:${server.address().port}${path}`)
  await page.addStyleTag({ content: '.hero .lead,.get,.fine,.pickers,.top a:not(.logo),.top button{display:none!important}.hero{height:600px;padding:0 0 70px;display:grid;align-items:center}.top .in{padding-bottom:0}h1{font-size:54px}' })
  await page.evaluate(() => document.fonts.ready)
  await page.screenshot({ path: join(here, `public/og-${lang}.png`) })
}
await browser.close()
server.close()
