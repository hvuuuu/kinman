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
// Sáng, tối: mặc định theo hệ thống. Bấm là đổi và nhớ trên máy người xem; đổi về trùng với hệ thống thì lại đi theo hệ thống
const root = document.documentElement
const system = () => (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')
const button = document.getElementById('theme')
button.hidden = false
button.addEventListener('click', () => {
  const next = (root.dataset.theme ?? system()) === 'dark' ? 'light' : 'dark'
  const follow = next === system()
  if (follow) delete root.dataset.theme
  else root.dataset.theme = next
  try { if (follow) localStorage.removeItem('theme'); else localStorage.theme = next } catch {}
})
