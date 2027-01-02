import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import './style.css'
import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Mode, State } from '../shared/types'
import { text } from './i18n'

const MODES: Mode[] = ['auto', 'fit', 'fill', 'stretch']      // đúng thứ tự phím M

function Hud() {
  const [s, setS] = useState<State | null>(null)
  useEffect(() => { void window.brimcast.get().then(setS); return window.brimcast.onState(setS) }, [])
  if (!s?.stats) return null
  const x = s.stats
  const t = text[s.settings.lang]
  const c = s.control
  document.documentElement.style.zoom = String(s.scale)
  const live = c.phase === 'on' && !c.paused
  const told = c.error ? 'failed' : c.phase === 'on' ? (c.paused ? 'paused' : 'on') : 'connecting'
  return (
    <>
    {s.away && !s.toast && !c.toast && <div className={`hudbox toast${s.bar ? ' low' : ''}`}><strong>{t.awayTitle}</strong><span className="why">{t.away}</span></div>}
    {c.toast && !s.toast && <div className={`hudbox toast${s.bar ? ' low' : ''}`}>
      <strong>{t.controlToast[told]}</strong>
      <span className="why">{c.error ? t.controlErrors[c.error] : c.phase === 'on' ? `F8: ${c.paused ? t.keyResume : t.keyPause}` : t.controlSteps[c.step]}</span>
    </div>}
    {s.toast && <div className={`hudbox toast${s.bar ? ' low' : ''}`}>
      <strong>{t.modes[s.toast.mode]}</strong>
      <span className="steps">{MODES.map((m) => <span key={m} className={m === s.toast!.mode ? 'on' : ''}>{t.modes[m]}</span>)}</span>
    </div>}
    {s.offer && <div className="hudbox offer"><strong>{t.offerTitle}</strong><span>{t.offer(s.offer.height, s.offer.fps)}</span></div>}
    <div className="hudrow">
    {s.settings.hud && <div className="hudbox">
      <strong>{Math.round(x.shown)} fps</strong>
      <span>{x.w} × {x.h}</span>
      <span>{t.modes[x.mode]}{`, ${x.mbps.toFixed(1)} Mb/s`}{x.dropped > 0 && `, ${t.lost.toLowerCase()} ${x.dropped}`}</span>
    </div>}
    {s.settings.keys && s.hint && <div className="hudbox hudkeys">
      <span><kbd>F1</kbd>{t.hideKeys}</span>
      <span><kbd>F2</kbd>{s.settings.hud ? t.hideStats : t.showStats}</span>
      <span><kbd>F3</kbd>{t.keyMode}: {t.modes[x.mode]}</span>
      <span><kbd>F11</kbd>{t.fullscreen}</span>
      {c.available && <span><kbd>F8</kbd>{c.phase === 'on' ? (live ? t.keyPause : t.keyResume) : t.keyControl}</span>}
      {live && <span><kbd>{t.mouseRight}</kbd>{t.keyHome}</span>}
      {live && <span><kbd>{t.mouseMiddle}</kbd>{t.keyRecents}</span>}
      {live && <span><kbd>{t.mouseSide}</kbd>{t.keyBack}</span>}
    </div>}
    </div>
    </>
  )
}
createRoot(document.getElementById('root')!).render(<Hud />)
