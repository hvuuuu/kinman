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
// Sáng, tối: mặc định theo hệ thống, chọn khác thì nhớ trên máy người xem
const theme = document.getElementById('theme')
theme.value = document.documentElement.dataset.theme ?? ''
theme.hidden = false
theme.addEventListener('change', () => {
  if (theme.value) document.documentElement.dataset.theme = theme.value
  else delete document.documentElement.dataset.theme
  try { if (theme.value) localStorage.theme = theme.value; else localStorage.removeItem('theme') } catch {}
})
