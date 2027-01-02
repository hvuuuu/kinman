// Dựng trang web ra dist/. Không cần cài gói nào: node build.mjs
// Địa chỉ trang chỉ nằm ở SITE. Trên Vercel, gắn tên miền riêng làm tên miền chính rồi deploy lại là tự đổi theo.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { pages, ui } from './pages.mjs'

const SITE = `https://${process.env.SITE_HOST || process.env.VERCEL_PROJECT_PRODUCTION_URL || 'brimcast.vercel.app'}`
const REPO = 'https://github.com/hvuuuu/Brimcast'
const out = join(import.meta.dirname, 'dist')
const esc = (s) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const abs = (p) => SITE + (p === '/' ? '/' : p)

function html(p) {
  const t = ui[p.lang]
  const twin = pages.find((x) => x.key === p.key && x.lang !== p.lang)
  const home = pages.find((x) => x.key === 'home' && x.lang === p.lang)
  const control = pages.find((x) => x.key === 'control' && x.lang === p.lang)
  const support = pages.find((x) => x.key === 'support' && x.lang === p.lang)
  const versions = twin ? [p, twin] : [p]
  const other = twin ?? pages.find((x) => x.key === 'home' && x.lang !== p.lang)
  const data = p.key === 'home' ? [
    { '@context': 'https://schema.org', '@type': 'WebSite', name: 'Brimcast', url: abs('/') },
    {
      '@context': 'https://schema.org', '@type': 'SoftwareApplication', name: 'Brimcast', url: abs(p.path), description: p.description, inLanguage: ['en', 'vi'],
      applicationCategory: 'MultimediaApplication', operatingSystem: 'Windows 10, Windows 11', isAccessibleForFree: true, license: `${REPO}/blob/main/LICENSE`,
      downloadUrl: `${REPO}/releases/latest`, image: abs('/icon.png'), screenshot: abs(`/app-${p.lang}-light.webp`), offers: { '@type': 'Offer', price: 0, priceCurrency: 'USD' }, sameAs: [REPO]
    }
  ] : []
  return `<!DOCTYPE html>
<html lang="${p.lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(p.title)}</title>
<meta name="description" content="${esc(p.description)}">
${p.noindex ? '<meta name="robots" content="noindex">\n' : ''}<link rel="canonical" href="${abs(p.path)}">
${versions.map((v) => `<link rel="alternate" hreflang="${v.lang}" href="${abs(v.path)}">`).join('\n')}
${twin ? `<link rel="alternate" hreflang="x-default" href="${abs(versions.find((v) => v.lang === 'en').path)}">` : ''}
<meta property="og:type" content="website">
<meta property="og:site_name" content="Brimcast">
<meta property="og:title" content="${esc(p.title)}">
<meta property="og:description" content="${esc(p.description)}">
<meta property="og:url" content="${abs(p.path)}">
<meta property="og:locale" content="${t.locale}">
<meta property="og:image" content="${abs(`/og-${p.lang}.png`)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" media="(prefers-color-scheme: light)" content="#ffffff">
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000000">
<script>{ let t; try { t = localStorage.theme } catch {} document.documentElement.dataset.mode = t === 'light' || t === 'dark' ? t : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light' }</script>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon.png">
<link rel="preload" href="/fonts/latin-800.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="/style.css">
${data.map((d) => `<script type="application/ld+json">${JSON.stringify(d).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body>
<a class="skip" href="#main">${t.skip}</a>
<header class="top"><nav class="in" aria-label="${t.nav}">
<a class="logo" href="${home.path}"><img src="/icon.svg" width="34" height="34" alt="">Brimcast</a>
<a class="hide" href="${control.path}"${p === control ? ' aria-current="page"' : ''}>${t.control}</a>
<a class="hide" href="${REPO}">GitHub</a>
${support ? `<a class="hide" href="${support.path}"${p === support ? ' aria-current="page"' : ''}>${t.support}</a>` : ''}
<a href="${other.path}" hreflang="${other.lang}" lang="${other.lang}">${ui[other.lang].name}</a>
<button id="theme" type="button" aria-label="${t.theme}" title="${t.theme}" hidden><svg class="lt" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z"/></svg><svg class="dk" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.3M12 19.2v2.3M2.5 12h2.3M19.2 12h2.3M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6"/></svg></button>
</nav></header>
<main id="main">
${p.body}
</main>
<footer><div class="in">
<ul>
<li><a href="${control.path}">${t.control}</a></li>
${support ? `<li><a href="${support.path}">${t.support}</a></li>` : ''}
<li><a href="${REPO}">${t.source}</a></li>
<li><a href="${REPO}/releases">${t.releases}</a></li>
<li><a href="${REPO}/issues">${t.report}</a></li>
<li><a href="${REPO}/blob/main/docs/PRIVACY.md">${t.privacy}</a></li>
</ul>
<p>${t.legal}</p>
</div></footer>
<script src="/app.js" defer></script>
</body>
</html>
`
}

rmSync(out, { recursive: true, force: true })
cpSync(join(import.meta.dirname, 'public'), out, { recursive: true })
for (const p of pages) {
  const f = join(out, p.path === '/' ? 'index.html' : `${p.path}.html`)
  mkdirSync(dirname(f), { recursive: true })
  writeFileSync(f, html(p))
}
writeFileSync(join(out, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`)
writeFileSync(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${pages.filter((p) => !p.noindex).map((p) => `<url><loc>${abs(p.path)}</loc>${pages.filter((x) => x.key === p.key && !x.noindex).map((x) => `<xhtml:link rel="alternate" hreflang="${x.lang}" href="${abs(x.path)}"/>`).join('')}</url>`).join('\n')}
</urlset>
`)
console.log(`${pages.length} trang, địa chỉ ${SITE}`)
