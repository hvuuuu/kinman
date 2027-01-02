// Nút tải: lấy thẳng file cài của bản mới nhất. Không lấy được thì mở trang phát hành như link thường.
for (const a of document.querySelectorAll('[data-dl]')) a.addEventListener('click', async (e) => {
  if (e.button || e.ctrlKey || e.metaKey || e.shiftKey) return
  e.preventDefault()
  let to = a.href
  try {
    const r = await fetch('https://api.github.com/repos/hvuuuu/Brimcast/releases/latest', { signal: AbortSignal.timeout(3000) })
    to = (await r.json()).assets.find((x) => /^Brimcast-Setup-.*\.exe$/.test(x.name)).browser_download_url
  } catch {}
  location.href = to
})
// Đã tự bấm đổi hình thì không chạy lại đoạn mở màn
document.querySelector('.demo')?.addEventListener('change', (e) => e.currentTarget.classList.add('touched'))
// Sáng, tối: mặc định theo hệ thống. Bấm là đổi và nhớ trên máy người xem; đổi về trùng với hệ thống thì lại đi theo hệ thống.
// Dùng data-mode riêng của trang, vì data-theme hay bị khung xem trước ghi đè làm nút bấm không ăn.
{
  const root = document.documentElement
  const dark = matchMedia('(prefers-color-scheme: dark)')
  const system = () => (dark.matches ? 'dark' : 'light')
  let chosen = null
  try { chosen = localStorage.theme ?? null } catch {}
  const button = document.getElementById('theme')
  button.hidden = false
  button.addEventListener('click', () => {
    const next = root.dataset.mode === 'dark' ? 'light' : 'dark'
    root.dataset.mode = next
    chosen = next === system() ? null : next
    try { if (chosen) localStorage.theme = chosen; else localStorage.removeItem('theme') } catch {}
  })
  dark.addEventListener('change', () => { if (!chosen) root.dataset.mode = system() })
}
