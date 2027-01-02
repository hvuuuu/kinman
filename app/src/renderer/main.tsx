import '@fontsource/be-vietnam-pro/400.css'
import '@fontsource/be-vietnam-pro/500.css'
import '@fontsource/be-vietnam-pro/600.css'
import './style.css'
import { Fragment, type ReactNode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import type { Mode, Monitor, Preset, Sample, Scene, Settings, State, Theme } from '../shared/types'
import { SCENE_OF } from '../shared/geometry'
import { homeOf, parseDisplay, rates, sizeLabel, sizes, withSize, type Size } from '../shared/display'
import { type Text, text } from './i18n'
import { Stage } from './Stage'

const api = window.brimcast
const MODES: Mode[] = ['auto', 'fit', 'fill', 'stretch']
/** mỗi tình huống một kiểu hình riêng, xem trước bằng mẫu tương ứng */
const TABS: Sample[] = ['video', 'full', 'portrait']
const PRESETS: Preset[] = ['auto', 'smooth', 'sharp', 'max', 'custom']
const set = (p: Partial<Settings>): void => void api.set(p)

function App() {
  const [s, setS] = useState<State | null>(null)
  const [sample, setSample] = useState<Sample>('video')
  /** bản mới mà người dùng đã bấm Để sau */
  const [skipped, setSkipped] = useState('')
  useEffect(() => { void api.get().then(setS); return api.onState(setS) }, [])
  const lang = s?.settings.lang
  useEffect(() => { if (lang) document.documentElement.lang = lang }, [lang])
  if (!s) return null
  const t = text[s.settings.lang]
  const mon = s.monitors.find((m) => m.id === s.settings.monitor) ?? s.monitors.find((m) => m.primary) ?? s.monitors[0]
  const da = mon ? mon.w / mon.h : 16 / 9
  const pick = (x: Sample) => { setSample(x); if (s.demo) void api.demo(x) }
  // đang chiếu thật thì sửa cho thứ đang xem, còn lại sửa cho mẫu đang chọn
  const scene: Scene = s.phase === 'streaming' && !s.demo && s.stats?.scene ? s.stats.scene : SCENE_OF[s.demo ?? sample]
  const mode = s.settings.modes[scene]
  const live = s.phase === 'streaming' && !s.demo
  return (
    <main>
      <section className="view">
        <Status s={s} t={t} skipped={skipped} skip={setSkipped} />
        {(s.phase === 'waiting' || s.phase === 'starting') && !s.demo && <Connect s={s} t={t} />}
        {live
          ? <p className="scene" id="scene">{t.sceneLabel[scene]}</p>
          : <div className="tabs" id="scene" role="group" aria-label={t.sampleLabel}>{TABS.map((k) => <button key={k} type="button" aria-pressed={SCENE_OF[k] === scene} onClick={() => pick(k)}>{t.samples[k]}</button>)}</div>}
        <Stage s={s} t={t} sample={s.demo ?? sample} mode={mode} da={da} small={!live} />
        <div className="modes" role="radiogroup" aria-labelledby="scene">
          {MODES.map((m) => (
            <button key={m} type="button" role="radio" aria-checked={mode === m} onClick={() => set({ modes: { ...s.settings.modes, [scene]: m } })}>{t.modes[m]}</button>
          ))}
        </div>
        <p className="hint center">{mode === 'auto' ? t.autoMode[scene] : t.modeHint[mode]}</p>
        {live ? <Live s={s} t={t} /> : <Idle s={s} t={t} sample={s.demo ?? sample} />}
      </section>
      <aside><Panel s={s} t={t} mon={mon} skipped={skipped} /></aside>
    </main>
  )
}

function Connect({ s, t }: { s: State; t: Text }) {
  return (
    <div className="connect">
      <ol>{t.steps.map((x) => <li key={x}>{x}</li>)}<li>{t.pick(s.settings.name)}</li></ol>
      {s.phase === 'starting' && <p className="hint">{t.slowStart}</p>}
      <details><summary>{t.helpTitle}</summary><ul>{t.help.map((x) => <li key={x}>{x}</li>)}</ul></details>
    </div>
  )
}

function Status({ s, t, skipped, skip }: { s: State; t: Text; skipped: string; skip(v: string): void }) {
  const reconnect = s.needsReconnect && s.phase === 'streaming'
  const [later, setLater] = useState(false)
  useEffect(() => { if (!reconnect) setLater(false) }, [reconnect])
  const lower = s.notice === 'downgraded'
  return (
    <header>
      <h1><span className={`dot ${s.phase}`} />{t[s.phase]}{s.phase === 'streaming' && s.client && !s.demo ? <small>{s.client}</small> : null}</h1>
      <div className="lang" role="radiogroup" aria-label="Ngôn ngữ / Language">
        {(['vi', 'en'] as const).map((l) => (
          <button key={l} type="button" role="radio" aria-checked={s.settings.lang === l} onClick={() => set({ lang: l })}>{l === 'vi' ? 'Tiếng Việt' : 'English'}</button>
        ))}
      </div>
      {s.pin && (
        <div className="pin" role="alert">
          <p>{t.pinTitle}</p>
          <strong>{s.pin}</strong>
          <p>{t.pinWhy}</p>
          <button type="button" onClick={() => void api.dismiss()}>{t.close}</button>
        </div>
      )}
      {s.notice && !(lower && reconnect) && (
        <div className={`notice${s.notice === 'control-ready' ? ' good' : ''}`} role="alert">
          <p>{t.notices[s.notice]}</p>
          {s.phase === 'failed'
            ? <span className="acts"><button type="button" onClick={() => void api.saveLog()}>{t.saveLog}</button><button type="button" onClick={() => void api.reconnect()}>{t.retry}</button></span>
            : <button type="button" onClick={() => void api.dismiss()}>{t.close}</button>}
        </div>
      )}
      {s.logSaved && (
        <div className="notice" role="status">
          <p>{t.logSaved(s.logSaved)}</p>
          <span className="acts"><button type="button" onClick={() => void api.openHelp('issues')}>{t.openIssue}</button><button type="button" onClick={() => void api.dismiss()}>{t.close}</button></span>
        </div>
      )}
      {s.update.version !== skipped && <UpdateNotice s={s} t={t} skip={skip} />}
      {reconnect && !later && (
        <div className="notice" role="status">
          <p>{lower ? t.lowerNeeded : t.reconnectNeeded}</p>
          <span className="acts"><button type="button" onClick={() => void api.reconnect()}>{t.reconnect}</button><button type="button" onClick={() => { setLater(true); if (lower) void api.dismiss() }}>{t.later}</button></span>
        </div>
      )}
    </header>
  )
}

function UpdateNotice({ s, t, skip }: { s: State; t: Text; skip(v: string): void }) {
  const { phase, version, percent, canInstall } = s.update
  if (phase !== 'ready' && phase !== 'installing' && phase !== 'available' && phase !== 'downloading') return null
  const live = s.phase === 'streaming' && !s.demo
  return (
    <div className="notice update" role="status">
      <p>{phase === 'downloading' ? t.downloading(version, percent) : <>{t.updateFound(version)}{canInstall && ` ${live ? t.updateLive : t.updateHow}`}</>}</p>
      {phase !== 'downloading' && <span className="acts">
        <button type="button" disabled={phase === 'installing'} onClick={() => void api.update()}>{phase === 'installing' ? t.updating : canInstall ? t.updateNow : t.download}</button>
        {phase !== 'installing' && <button type="button" onClick={() => skip(version)}>{t.later}</button>}
      </span>}
    </div>
  )
}

function Idle({ s, t, sample }: { s: State; t: Text; sample: Sample }) {
  return (
    <div className="idle">
      <div className="try"><button type="button" disabled={s.phase === 'failed'} onClick={() => void api.demo(s.demo ? null : sample)}>{s.demo ? t.stopTry : t.tryIt}</button></div>
      {!s.demo && <p className="hint center">{t.drm}</p>}
      {s.demo && s.stats && <Live s={s} t={t} />}
    </div>
  )
}

const n = (v: number, d = 0): string => v.toFixed(d)
function Live({ s, t }: { s: State; t: Text }) {
  const x = s.stats
  if (!x) return null
  return (
    <div className="live">
      <dl>
        <div><dt>{t.got}</dt><dd>{x.w ? `${x.w} × ${x.h}` : '–'}</dd></div>
        <div><dt>{t.shown}</dt><dd>{n(x.shown)} fps</dd></div>
        <div><dt>{t.rate}</dt><dd>{`${n(x.mbps, 1)} Mb/s`}</dd></div>
        <div><dt>{t.lost}</dt><dd>{x.dropped} {t.perSec}</dd></div>
      </dl>
      {!s.demo && <><p className="hint">{t.still}</p><button type="button" onClick={() => void api.reconnect()}>{t.disconnect}</button></>}
      <p className="hint">{t.keys}</p>
    </div>
  )
}

function Check({ on, set: change, label, hint }: { on: boolean; set(v: boolean): void; label: string; hint?: string }) {
  return (
    <label className="check"><input type="checkbox" checked={on} onChange={(e) => change(e.target.checked)} /><span>{label}{hint && <small>{hint}</small>}</span></label>
  )
}

function Panel({ s, t, mon, skipped }: { s: State; t: Text; mon: Monitor | undefined; skipped: string }) {
  const c = s.settings
  const top = mon ? Math.max(mon.h, ...mon.modes.map((m) => m[1])) : 2160
  const no4k = top < 1440
  const tier = Math.max(no4k ? 1 : 0, c.autoTier)
  /** đã tự hạ xuống dưới mức cao nhất mà màn này dùng được */
  const lowered = c.preset === 'auto' && tier > (no4k ? 1 : 0)
  const hint = (p: Preset): ReactNode =>
    p === 'auto' ? (lowered ? t.autoLow : t.autoHint)(tier === 0 ? 2160 : 1080, tier === 2 ? 30 : 60) : no4k && (p === 'sharp' || p === 'max') ? t.no4k : t.presetHint[p]
  const now = parseDisplay(c.display)
  const home = mon && homeOf(mon)
  const size = now ?? home
  const list = mon ? sizes(mon, c.display) : { common: [], other: [] }
  const option = (x: Size): ReactNode => <option key={`${x.w}x${x.h}`} value={`${x.w}x${x.h}`}>{sizeLabel(x.w, x.h)}</option>
  const resize = (v: string): void => { const [w, h] = v.split('x').map(Number); set({ display: mon && w && h ? withSize(mon, c.display, w, h) : '' }) }
  return (
    <>
      <fieldset>
        <legend>{t.quality}</legend>
        {PRESETS.map((p) => (
          <Fragment key={p}><label className="radio">
            <input type="radio" name="preset" checked={c.preset === p} disabled={no4k && (p === 'sharp' || p === 'max')} onChange={() => set({ preset: p })} />
            <span>{t.presets[p]}{hint(p) && <small>{hint(p)}</small>}</span>
          </label>{p === 'auto' && lowered && <button type="button" className="plain forget" onClick={() => set({ preset: 'auto' })}>{t.autoRetry}</button>}</Fragment>
        ))}
        {c.preset === 'custom' && (
          <div className="custom">
            <label>{t.resolution}
              <select value={c.custom.height} onChange={(e) => set({ custom: { ...c.custom, height: Number(e.target.value) as 1080 } })}>
                {[720, 1080, 1440, 2160].map((h) => <option key={h} value={h} disabled={h > Math.max(1080, top)}>{h === 2160 ? '4K' : `${h}p`}</option>)}
              </select>
            </label>
            <label>{t.fps}
              <select value={c.custom.fps} onChange={(e) => set({ custom: { ...c.custom, fps: Number(e.target.value) as 60 } })}>
                {[30, 60].map((f) => <option key={f} value={f}>{f} fps</option>)}
              </select>
            </label>
            <Check on={c.custom.lowLatency} set={(v) => set({ custom: { ...c.custom, lowLatency: v } })} label={t.lowLatency} hint={t.lowLatencyHint} />
          </div>
        )}
      </fieldset>
      {s.control.available && <ControlBox s={s} t={t} />}
      <fieldset>
        <legend>{t.screen}</legend>
        <select aria-label={t.screen} value={mon?.id ?? ''} onChange={(e) => set({ monitor: e.target.value })}>
          {s.monitors.map((m, i) => <option key={m.id} value={m.id}>{`${m.name || `${t.screen} ${i + 1}`}${m.primary ? ` (${t.primary})` : ''}`}</option>)}
        </select>
        <div className="pair">
          <label>{t.resolution}
            <select value={now ? `${now.w}x${now.h}` : ''} onChange={(e) => resize(e.target.value)}>
              <option value="">{t.keep(home ? sizeLabel(home.w, home.h, false) : '–')}</option>
              {list.common.map(option)}
              {list.other.length > 0 && <optgroup label={t.otherSizes}>{list.other.map(option)}</optgroup>}
            </select>
          </label>
          <label>{t.refresh}
            <select value={now?.hz ?? ''} disabled={!mon} onChange={(e) => size && set({ display: `${size.w}x${size.h}@${e.target.value}` })}>
              {!now && <option value="">{t.keep(home ? `${home.hz} Hz` : '–')}</option>}
              {mon && size && rates(mon, size.w, size.h, now?.hz).map((z) => <option key={z} value={z}>{z} Hz</option>)}
            </select>
          </label>
          <small>{t.outputHint}</small>
        </div>
        <Check on={c.fullscreen} set={(v) => set({ fullscreen: v })} label={t.fullscreen} />
        <Check on={c.hud} set={(v) => set({ hud: v })} label={t.hud} />
        <Check on={c.keys} set={(v) => set({ keys: v })} label={t.showKeys} hint={t.showKeysHint} />
      </fieldset>
      <details>
        <summary>{t.more}</summary>
        <label className="field">{t.theme}
          <select value={c.theme} onChange={(e) => set({ theme: e.target.value as Theme })}>
            {(['system', 'light', 'dark'] as const).map((k) => <option key={k} value={k}>{t.themes[k]}</option>)}
          </select>
        </label>
        <Name key={c.name} value={c.name} label={t.name} />
        <Check on={c.pin} set={(v) => set({ pin: v })} label={t.pin} hint={c.pinEvery ? undefined : t.pinHint} />
        {c.pin && <div className="sub"><Check on={c.pinEvery} set={(v) => set({ pinEvery: v })} label={t.pinEvery} hint={t.pinEveryHint} /></div>}
        {c.pin && !c.pinEvery && <button type="button" className="plain forget" onClick={() => void api.forgetPins()}>{t.pinForget}</button>}
        <Check on={c.onTop} set={(v) => set({ onTop: v })} label={t.onTop} />
        {s.update.canInstall && <Check on={c.autoUpdate} set={(v) => set({ autoUpdate: v })} label={t.autoUpdate} hint={t.autoUpdateHint} />}
      </details>
      <footer>
        <span>{s.version}</span>
        {!s.store && <Check4Update s={s} t={t} skipped={skipped} />}
        <button type="button" onClick={() => void api.openHelp('repo')}>{t.source}</button>
        <button type="button" onClick={() => void api.saveLog()}>{t.report}</button>
      </footer>
    </>
  )
}

function ControlBox({ s, t }: { s: State; t: Text }) {
  const c = s.control
  const on = s.settings.control
  const busy = c.phase === 'setup'
  const now = c.phase === 'connecting' ? t.controlSteps[c.step] : c.phase === 'on' ? t.controlState[c.paused ? 'paused' : 'live'] : t.controlState[on ? 'wait' : 'off']
  const setup = <button type="button" className={c.phone === null ? '' : 'plain'} disabled={busy} onClick={() => void api.control('setup')}>{c.phone === null ? t.controlSetup : t.controlAgain}</button>
  const [open, setOpen] = useState(false)
  if (c.phone === null && !open && !busy && !c.error) return (
    <div className="row"><span>{t.control}<small>{t.controlNeeds}</small></span><button type="button" onClick={() => setOpen(true)}>{t.controlOpen}</button></div>
  )
  return (
    <fieldset>
      <legend>{t.control}</legend>
      {c.phone === null ? <>
        <small>{t.controlIntro}</small>
        <ol className="guide">{t.controlGuide.map((x, i) => <li key={x}>{x}{i === 0 && <> <button type="button" className="plain" onClick={() => void api.openHelp('apple-devices')}>{t.getDevices}</button></>}</li>)}</ol>
      </> : <Check on={on} set={(v) => set({ control: v })} label={t.controlOn} hint={c.error || busy ? undefined : now} />}
      {busy && <p className="step" role="status">{t.controlSteps[c.step]}</p>}
      {c.error && <p className="problem" role="alert">{t.controlErrors[c.error]}</p>}
      {c.phone !== null && c.error && on && s.phase === 'streaming' && <button type="button" onClick={() => void api.control('retry')}>{t.controlRetry}</button>}
      {c.phase === 'on' && <button type="button" onClick={() => void api.press('control')}>{c.paused ? t.keyResume : t.keyPause}</button>}
      {c.phone !== null && on && <Check on={s.settings.clipboard} set={(v) => set({ clipboard: v })} label={t.clipboard} hint={t.clipboardHint} />}
      {c.phone !== null && on && !c.error && <small>{t.controlNote}</small>}
      {setup}
    </fieldset>
  )
}

function Check4Update({ s, t, skipped }: { s: State; t: Text; skipped: string }) {
  const { phase, version, canInstall } = s.update
  if (version && version === skipped && (phase === 'available' || phase === 'ready')) return <button type="button" onClick={() => void api.update()}>{canInstall ? t.updateTo(version) : t.download}</button>
  if (phase === 'checking') return <span>{t.checking}</span>
  if (phase !== 'none' && phase !== 'failed' && phase !== 'latest') return null
  return <>{phase === 'latest' && <span>{t.latest}</span>}<button type="button" className="check" onClick={() => void api.update()}>{phase === 'failed' ? t.checkFailed : t.check}</button></>
}

/** Chỉ lưu khi gõ xong, vì đổi tên phải khởi động lại phần nhận hình. */
function Name({ value, label }: { value: string; label: string }) {
  const [v, setV] = useState(value)
  const commit = (): void => { if (v.trim() && v !== value) set({ name: v.trim() }); else setV(value) }
  return <label className="field">{label}<input value={v} maxLength={50} onChange={(e) => setV(e.target.value)} onBlur={commit} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
}

createRoot(document.getElementById('root')!).render(<App />)
