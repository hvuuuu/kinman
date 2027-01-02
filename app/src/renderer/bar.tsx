import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import './style.css'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Press, State } from '../shared/types'
import { controlInUse } from '../shared/geometry'
import { text } from './i18n'

/** Thanh nhỏ trên hình: luôn cho biết chuột phím đang ở đâu, bấm vào thì mở đủ các nút, không cần F8 trước. */
function Bar() {
  const [s, setS] = useState<State | null>(null)
  const [picked, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  const leave = useRef(0)
  useEffect(() => { void window.brimcast.get().then(setS); return window.brimcast.onState(setS) }, [])
  useLayoutEffect(() => { const r = box.current?.getBoundingClientRect(); if (r) window.brimcast.barSize(r.width, r.height) })
  useEffect(() => { if (s && !s.bar) setOpen(false) }, [s?.bar])
  if (!s) return null
  document.documentElement.style.zoom = String(s.scale)
  const t = text[s.settings.lang]
  const c = s.control
  const tip = s.settings.barTip && c.phase === 'on'
  const open = picked || tip
  const known = (): void => { if (s.settings.barTip) void window.brimcast.press('tip') }
  const own = controlInUse(s)
  const live = c.phase === 'on' && !c.paused
  const label = !own ? 'Brimcast' : c.phase === 'connecting' ? t.controlToast.connecting : c.phase !== 'on' ? t.controlToast.failed : !live ? t.controlToast.paused : c.focused ? t.controlToast.on : t.barFocus
  // cửa sổ đổi cỡ dưới con trỏ đứng yên cũng có thể báo là chuột đã rời đi, nên hỏi lại trước khi đóng
  const later = (): void => { clearTimeout(leave.current); leave.current = window.setTimeout(() => void window.brimcast.barOver().then((on) => on ? later() : setOpen(false)), 600) }
  const row = (what: Press, name: string, key?: string) => <button type="button" onClick={() => { known(); void window.brimcast.press(what) }}><span>{name}</span>{key && <kbd>{key}</kbd>}</button>
  return (
    <div ref={box} className={`barbox${open ? ' open' : ''}${live ? ' to-phone' : ''}`}
      onMouseEnter={() => clearTimeout(leave.current)} onMouseLeave={later}>
      <button type="button" className="pill" aria-expanded={open} onClick={() => { known(); setOpen(!open) }}>
        {own && <i />}<span>{label}</span>
        <span className="more">{t.barMenu}<svg viewBox="0 0 12 8" aria-hidden><path d={open ? 'M1 7l5-5 5 5' : 'M1 1l5 5 5-5'} /></svg></span>
      </button>
      {tip && <div className="tip"><p>{t.barTip}</p><button type="button" onClick={known}>{t.barTipOk}</button></div>}
      {open && <div className="menu">
        {own && row('control', c.phase === 'on' ? (live ? t.keyPause : t.keyResume) : t.controlRetry, 'F8')}
        {s.stats && row('mode', `${t.keyMode}: ${t.modes[s.stats.mode]}`, 'F3')}
        {row('stats', s.settings.hud ? t.hideStats : t.showStats, 'F2')}
        {row('keys', s.settings.keys && s.hint ? t.hideKeys : t.showHelp, 'F1')}
        {row('fullscreen', s.settings.fullscreen ? t.leaveFull : t.fullscreen, 'F11')}
        {c.phase === 'on' && <div className="phone-keys">{row('back', t.keyBack)}{row('home', t.keyHome)}{row('recents', t.keyRecents)}</div>}
        {row('open', t.barOpen)}
        {row('disconnect', s.demo ? t.stopTry : t.disconnect)}
      </div>}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<Bar />)
