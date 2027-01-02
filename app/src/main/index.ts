import { execFile } from 'node:child_process'
import { appendFileSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { hostname, release } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { app, BrowserWindow, clipboard, ClipboardItem, ipcMain, nativeImage, nativeTheme, screen, shell } from 'electron'
import electronUpdater from 'electron-updater'
import { NAME } from '../shared/brand'
import { CONTROL_ERRORS, CONTROL_STEPS, type ControlError, type ControlStep, type Mode, type Notice, type Press, PRESSES, type Sample, type Scene, type Settings, type State } from '../shared/types'
import { barPlace, controlInUse, overlayScale } from '../shared/geometry'
import { LoadWatch } from './adapt'
import { climb, effectiveTier, liveOptions, newPinId, sessionArgs, TIERS } from './args'
import { type Clip, ClipShare } from './clip'
import { Control, type ControlEvent } from './control'
import { Engine } from './engine'
import type { EngineEvent } from './protocol'
import { cleanOld, dataDir, storeDir } from './migrate'
import { buildReport, rotate } from './report'
import { load, merge, save } from './settings'
import { runInstaller, Updater } from './update'

const REPO = 'https://github.com/hvuuuu/Brimcast'
// test tự động: --shot=<thư mục> chụp giao diện rồi thoát
const shotDir = process.argv.find((a) => a.startsWith('--shot='))?.slice(7)

// chạy luồng chính mà không mở cửa sổ nào của app (Wine không vẽ được cửa sổ Electron)
const noWindow = !!shotDir && process.argv.includes('--no-window')
const HIDDEN_CLIP = 'electron application/osclipboard;format="ExcludeClipboardContentFromMonitorProcessing"'
// lúc chụp, cửa sổ app có thể nằm dưới cửa sổ hình
if (shotDir) app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')

// thư mục dữ liệu không dấu, để không phụ thuộc bảng mã của thư viện bên dưới
// bản Microsoft Store: Store lo việc cập nhật, và Windows giữ dữ liệu riêng trong gói
const store = !!process.windowsStore
app.setPath('userData', (store ? storeDir : dataDir)(app.getPath('appData'), shotDir ? '-test' : ''))
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(main)

async function main(): Promise<void> {
  const data = app.getPath('userData')
  mkdirSync(data, { recursive: true })
  if (app.isPackaged && !store && process.env.LOCALAPPDATA) cleanOld(process.env.LOCALAPPDATA)
  const settingsFile = join(data, 'settings.json')
  const logFile = join(data, 'brimcast.log')
  const header = (): string => `${NAME} ${app.getVersion()}${store ? ' (Store)' : ''} ${new Date().toISOString()}`
  rotate(logFile, header())
  const log = (l: string): void => {
    try { if (statSync(logFile).size > 4e6) rotate(logFile, `${header()} (tiếp)`); appendFileSync(logFile, `${new Date().toISOString().slice(11, 23)} ${l}\n`) } catch { /* đĩa đầy: bỏ qua */ }
  }

  const state: State = {
    settings: load(settingsFile, app.getLocale().startsWith('vi') ? 'vi' : 'en'),
    monitors: [], phase: 'starting', client: '', pin: '', stats: null, demo: null, needsReconnect: false, notice: null, offer: null, hint: false, toast: null, bar: false, scale: 1, away: false, control: { available: false, phase: 'idle', step: 'start', phone: null, error: null, paused: false, focused: false, toast: false }, logSaved: '', version: app.getVersion(), store,
    update: { phase: 'none', version: '', percent: 0, canInstall: false }
  }
  state.settings.autoTier = climb(state.settings.autoTier)
  nativeTheme.themeSource = state.settings.theme      // CSS đọc qua prefers-color-scheme
  const watch = new LoadWatch()
  let win: BrowserWindow | null = null
  let hud: BrowserWindow | null = null
  let bar: BrowserWindow | null = null
  let video: Extract<EngineEvent, { ev: 'window' }> | null = null
  let crashes = 0
  let quitting = false
  let runningArgs = ''
  let slowStart: NodeJS.Timeout | undefined

  const engine = new Engine({
    dir: app.isPackaged ? join(process.resourcesPath, 'engine') : (process.env.BRIMCAST_ENGINE_DIR ?? join(app.getAppPath(), '..', 'dist-engine')),
    registry: join(data, 'gstreamer-registry.bin'),
    lang: state.settings.lang,
    onEvent, onLog: log,
    onExit(code, expected) {
      log(`engine exit ${code}${expected ? '' : ' (bất ngờ)'}`)
      if (expected || quitting) return
      video = null; showPin('')
      Object.assign(state, { stats: null, client: '', demo: null })
      if (++crashes > 3) { state.phase = 'failed'; notice('engine-crash'); return }
      state.phase = 'starting'; push()
      setTimeout(() => { if (!quitting) void start() }, 1000 * crashes)
    }
  })

  const control = new Control({
    dir: app.isPackaged ? join(process.resourcesPath, 'control') : (process.env.BRIMCAST_CONTROL_DIR ?? join(app.getAppPath(), '..', 'dist-control')),
    data: join(data, 'control'), onEvent: onControl, onLog: log
  })
  state.control.available = control.available

  const videoDip = (v: { x: number; y: number; w: number; h: number }): Electron.Rectangle => {
    const r = { x: v.x, y: v.y, width: v.w, height: v.h }
    return process.platform === 'win32' ? screen.screenToDipRect(null, r) : r
  }
  /** Không dùng điều khiển thì thanh Menu chỉ hiện khi rê chuột trên hình, như trình xem video. */
  let barUntil = 0
  let lastMouse = ''
  const overBar = (): boolean => {
    if (!bar || bar.isDestroyed() || !bar.isVisible()) return false
    const p = screen.getCursorScreenPoint(), b = bar.getBounds()
    return p.x >= b.x && p.x < b.x + b.width && p.y >= b.y && p.y < b.y + b.height
  }
  setInterval(() => {
    // hình không được chọn nghĩa là có thể bị app khác che, đừng hiện đè lên app đó
    if (noWindow || state.phase !== 'streaming' || !video?.visible || controlInUse(state)) return
    const p = screen.getCursorScreenPoint(), at = `${p.x},${p.y}`, r = videoDip(video)
    const moved = at !== lastMouse && lastMouse !== ''
    lastMouse = at
    const inside = p.x >= r.x && p.x < r.x + r.width && p.y >= r.y && p.y < r.y + r.height
    // đang mở bảng nút thì để yên chuột cũng không ẩn
    if (moved ? overBar() || (inside && state.control.focused) : overBar() && barBox.h > 60 * state.scale) barUntil = Date.now() + 2500
    if ((state.hint || Date.now() < barUntil) !== state.bar) push()
  }, 200)
  const monitor = () => state.monitors.find((m) => m.id === state.settings.monitor) ?? state.monitors.find((m) => m.primary) ?? state.monitors[0]
  const push = (): void => {
    if (video?.visible) { state.scale = overlayScale(videoDip(video).width) }
    state.bar = controlInUse(state) || (state.phase === 'streaming' && (state.hint || Date.now() < barUntil))
    for (const w of [win, hud, bar]) if (w && !w.isDestroyed()) w.webContents.send('state', state)
    placeHud(); placeBar()
  }
  /** Người dùng đã đóng cửa sổ app lúc đang chiếu: hình vẫn chạy, chiếu xong thì thoát hẳn. */
  let closed = false
  let awayTimer: NodeJS.Timeout | undefined
  const notice = (n: Notice | null): void => { state.notice = n; push() }

  function samplePath(s: Sample): string {
    const dir = app.isPackaged ? join(process.resourcesPath, 'samples') : join(app.getAppPath(), '..', 'samples')
    const q = sessionArgs(state.settings, monitor())
    return join(dir, s === 'video' && q.includes('-h265') ? 'video4k.kmv' : `${s}.kmv`)
  }

  /* ---------- mã PIN ---------- */
  const pinFile = join(data, 'pin-devices.txt')
  /** Mất danh sách máy đã ghép thì phải đổi địa chỉ, kẻo iPhone tưởng đã ghép rồi nên không hỏi mã mà vẫn bị từ chối. */
  function preparePin(renew = false): void {
    const s = state.settings
    if (!s.pin || (!renew && s.pinId && existsSync(pinFile))) return
    s.pinId = newPinId()
    try { writeFileSync(pinFile, '') } catch (e) { log(`không tạo được danh sách mã PIN: ${e}`) }
    save(settingsFile, s)
  }
  const engineArgs = (): string[] => { preparePin(); return sessionArgs(state.settings, monitor(), pinFile) }
  /* Hỏi lại mỗi lần: hết một lần kết nối thì mở lại engine với địa chỉ mới, nên iPhone nào cũng thành máy chưa ghép.
   * Chờ vài giây vì kết nối có thể ngắt hết trong chốc lát rồi nối lại. */
  let pinUsed = false
  let pinEnd: NodeJS.Timeout | undefined
  function endPinSession(n: number): void {
    clearTimeout(pinEnd)
    if (n === 0 && pinUsed && state.settings.pin && state.settings.pinEvery && !state.demo) pinEnd = setTimeout(() => void start(), 8000)
  }
  let pinTimer: NodeJS.Timeout | undefined
  /** iPhone đang chờ nhập mã: đưa cửa sổ lên trên cùng mà không cướp bàn phím của app đang dùng. */
  function showPin(code: string): void {
    clearTimeout(pinTimer)
    if (state.pin === code) { if (!code) return } else state.pin = code
    if (code) pinTimer = setTimeout(() => { showPin(''); push() }, 120000)
    if (!win || win.isDestroyed() || noWindow) return
    if (code) { win.showInactive(); win.setAlwaysOnTop(true); win.moveTop() } else win.setAlwaysOnTop(false)
  }

  async function start(): Promise<void> {
    if (!engine.installed) { state.phase = 'failed'; notice('engine-missing'); return }
    video = null; links = 0; clearTimeout(idle)
    if (win && !win.isDestroyed() && !win.isVisible() && closed) win.showInactive()      // cửa sổ đã đóng lúc chiếu mà giờ phải chờ iPhone lại
    Object.assign(state, { phase: 'starting', stats: null, client: '', needsReconnect: false }); offer(null); hint(0); toast(null); showPin('')
    push()
    clearTimeout(pinEnd); pinUsed = false
    if (state.settings.pinEvery) preparePin(true)
    const args = engineArgs()
    runningArgs = args.join('\n')
    if (state.demo) args.push('-kmo', 'demo', samplePath(state.demo), '-as', '0')
    watch.reset()
    sentControl = ''      // engine mới luôn bắt đầu với chuột phím thuộc về Windows
    await engine.start(args, liveOptions(state.settings))
    // lần đầu GStreamer phải quét plugin nên có thể lâu; quá 45 giây là treo
    clearTimeout(slowStart)
    slowStart = setTimeout(() => { if (state.phase === 'starting') { log('engine không sẵn sàng sau 45 giây'); engine.kill() } }, 45000)
  }

  /** Độ phân giải chốt lúc iPhone kết nối nên không hạ giữa chừng được: mời bấm R để kết nối lại ở mức thấp hơn. */
  let offerTimer: NodeJS.Timeout | undefined
  function offer(tier: number | null): void {
    clearTimeout(offerTimer)
    state.offer = tier === null ? null : { height: TIERS[tier]!.height, fps: TIERS[tier]!.fps }
    if (tier !== null) offerTimer = setTimeout(() => { offer(null); push() }, 30000)
  }

  /** Hướng dẫn phím hiện vài giây lúc hình vừa lên rồi tự ẩn. Người dùng tự bật (F1) thì giữ tới khi tắt: ms là Infinity. */
  let hintTimer: NodeJS.Timeout | undefined
  function hint(ms: number): void {
    clearTimeout(hintTimer)
    state.hint = ms > 0
    if (ms > 0 && ms < Infinity) hintTimer = setTimeout(() => { state.hint = false; push() }, ms)
  }

  /** Báo kiểu hình vừa đổi, dù đổi bằng phím M hay trong app */
  let toastTimer: NodeJS.Timeout | undefined
  function toast(scene: Scene | null): void {
    clearTimeout(toastTimer)
    state.toast = scene && { scene, mode: state.settings.modes[scene] }
    if (scene) toastTimer = setTimeout(() => { state.toast = null; push() }, 2500)
  }

  /* ---------- điều khiển iPhone ----------
   * Nối khi iPhone đang chiếu và người dùng đã bật. Chiếu dừng hẳn thì ngắt, để iPhone trả lại camera và micro. */
  let controlIdle: NodeJS.Timeout | undefined
  let controlToast: NodeJS.Timeout | undefined
  let sentControl = ''
  let clicked = false      // đã có cú bấm nào từ cửa sổ hình chưa, chỉ để ghi nhật ký
  let sentShare = false
  let clipsSent = 0
  const clips = new ClipShare({
    async read() {
      try {
        // trình quản lý mật khẩu đánh dấu như vậy để không bị lưu hay gửi đi đâu
        if (await clipboard.has(HIDDEN_CLIP)) return null
        const text = await clipboard.readText()
        if (text) return { text }
        const item = (await clipboard.read()).find((x) => x.types.includes('image/png'))
        return item ? { image: Buffer.from(await (await item.getType('image/png')).arrayBuffer()).toString('base64') } : null
      } catch { return null }      // app khác đang giữ bộ nhớ tạm
    },
    async write(c) {
      try {
        if ('text' in c) { await clipboard.writeText(c.text); return true }
        const img = nativeImage.createFromBuffer(Buffer.from(c.image, 'base64'))
        if (img.isEmpty()) return false
        await clipboard.write([new ClipboardItem({ 'image/png': new Blob([new Uint8Array(img.toPNG())], { type: 'image/png' }) })]); return true
      } catch { return false }
    },
    send(c: Clip) { clipsSent++; control.send({ cmd: 'copy', ...c }) }
  })
  const sharing = (): boolean => { const c = state.control; return state.settings.clipboard && c.phase === 'on' && !c.paused && c.focused }
  const shareClip = (): Promise<unknown> => sharing() ? clips.toPhone(sharing) : Promise.resolve()
  function syncControl(): void {
    const c = state.control
    if (!c.available) return
    if (state.settings.clipboard !== sentShare) { sentShare = state.settings.clipboard; clips.forget(); control.send({ cmd: 'clipboard', on: sentShare }) }
    const mirroring = state.phase === 'streaming' && !state.demo
    if (state.settings.control && mirroring) {
      // lần chiếu mới mà vẫn giữ đường điều khiển của lần trước thì iPhone có thể lặng lẽ bỏ qua chạm: nối lại từ đầu như lần đầu.
      // Phần điều khiển báo idle xong là xuống dòng dưới nối tiếp
      if (controlIdle && (c.phase === 'on' || c.phase === 'connecting')) { log('điều khiển: lần chiếu mới, nối lại'); c.phase = 'connecting'; c.step = 'start'; c.paused = false; control.send({ cmd: 'disconnect' }) }
      clearTimeout(controlIdle); controlIdle = undefined
      if (c.phase === 'idle' && c.phone !== null && !c.error) { c.phase = 'connecting'; c.step = 'start'; c.paused = false; tellControl(); control.send({ cmd: 'clipboard', on: sentShare }); control.send({ cmd: 'connect' }) }
    } else if (c.phase === 'connecting' || c.phase === 'on') {
      if (!state.settings.control) { clearTimeout(controlIdle); controlIdle = undefined; control.send({ cmd: 'disconnect' }) }
      // kết nối lại chỉ mất vài giây
      else controlIdle ??= setTimeout(() => { controlIdle = undefined; control.send({ cmd: 'disconnect' }) }, 15000)
    }
    // 2: chuột phím ở Windows nhưng người này có dùng điều khiển, nên phím chữ không được đổi gì trong app
    const on = c.phase === 'on' && !c.paused && mirroring ? '1' : controlInUse(state) ? '2' : '0'
    if (on !== sentControl) { sentControl = on; clicked = false; log(`chuột phím: ${on === '1' ? 'iPhone' : on === '2' ? `Windows${c.paused ? ' (tạm dừng)' : ''}` : 'không dùng'}`); engine.send('control', on) }
    void shareClip()
  }
  function tellControl(): void {
    clearTimeout(controlToast)
    state.control.toast = true
    controlToast = setTimeout(() => { state.control.toast = false; push() }, state.control.error ? 8000 : 3000)
  }
  function onControl(e: ControlEvent): void {
    const c = state.control
    // không ghi nhật ký: đây là thứ người dùng vừa copy
    if (e.ev === 'clipboard') {
      if (!state.settings.clipboard) return
      if (e.text) void clips.fromPhone({ text: e.text }); else if (e.image) void clips.fromPhone({ image: e.image })
      return
    }
    if (e.ev === 'paired') {
      log(`điều khiển: ${e.name === null ? 'chưa' : 'đã'} thiết lập`)
      const first = c.phase === 'setup' && e.name !== null
      c.phone = e.name
      // vừa thiết lập xong là muốn dùng
      if (first) { c.error = null; state.notice = 'control-ready'; state.settings.control = true; save(settingsFile, state.settings) }
    } else if (e.ev === 'failed') {
      log(`điều khiển lỗi ${e.code}: ${e.detail}`)
      c.error = CONTROL_ERRORS.includes(e.code as ControlError) ? (e.code as ControlError) : 'unknown'
      if (c.error === 'not-paired') c.phone = null
      tellControl()
    } else {
      log(`điều khiển: ${e.phase} ${e.step}`)
      if (e.phase === 'on' && c.phase !== 'on') { c.error = null; hint(10000) }
      const changed = c.phase !== e.phase && e.phase !== 'idle'
      c.phase = e.phase
      if (CONTROL_STEPS.includes(e.step as ControlStep)) c.step = e.step as ControlStep
      if (changed) tellControl()
    }
    syncControl(); push()
  }
  /** F8 trên hình: đang điều khiển thì tạm dừng hoặc tiếp tục, chưa nối thì nối. */
  function toggleControl(): void {
    const c = state.control
    if (!c.available || c.phase === 'setup') return
    if (c.phase === 'on') { c.paused = !c.paused; if (!c.paused) control.send({ cmd: 'refresh' }); tellControl(); syncControl(); push() }
    else if (c.phone === null) { c.error = 'not-paired'; tellControl(); push() }
    else if (c.phase === 'connecting') { tellControl(); push() }
    else { c.error = null; if (state.settings.control) { syncControl(); push() } else void apply({ control: true }) }
  }

  let idle: NodeJS.Timeout | undefined
  let links = 0
  let audioTold = false
  let ticks = 0
  function onEvent(e: EngineEvent): void {
    // trước dòng ghi nhật ký: phím người dùng gõ không được lưu lại
    if (e.ev === 'touch' || e.ev === 'wheel' || e.ev === 'keys' || e.ev === 'action') { if (e.ev === 'touch' && !clicked) { clicked = true; log('chuột phím: cửa sổ hình nhận cú bấm đầu tiên') } const { ev, ...m } = e; control.send({ cmd: ev, ...m }); return }
    if (e.ev !== 'stats') log(`@ ${JSON.stringify(e.ev === 'pin' ? { ev: e.ev } : e)}`)
    switch (e.ev) {
      case 'ready': clearTimeout(slowStart); state.phase = 'waiting'; syncControl(); push(); updater.resume(); break
      case 'client': state.client = e.name; pinUsed = true; showPin(''); push(); break
      // bấm AirPlay trong một app như YouTube thì iPhone chỉ gửi tiếng. Nhắc một lần thôi, vì có thể đang nghe nhạc
      case 'audio': if (!audioTold && !state.notice) { audioTold = true; notice('audio-only') } break
      case 'pin': showPin(e.code); push(); break
      case 'connections': links = e.n; endPinSession(e.n); if (e.n === 0) { state.client = ''; push() } break
      case 'stream':
        clearTimeout(idle)
        if (e.on) { ticks = 0; showPin(''); if (state.phase !== 'streaming') hint(10000); state.phase = 'streaming'; crashes = 0; watch.reset(); state.notice = null; if (state.control.phase === 'idle') state.control.error = null; syncControl(); push() }
        // iPhone kết nối lại thì hình tắt chừng một giây rồi có lại, đừng vội coi là xong
        else idle = setTimeout(() => {
          if (state.phase !== 'streaming') return
          state.phase = 'waiting'; state.stats = null; offer(null); hint(0); toast(null); syncControl(); push()
          // mất mạng thì người dùng còn muốn chiếu lại: mở cửa sổ lên để báo, đừng thoát
          if (closed && !state.needsReconnect) { if (state.notice === 'lost') win?.show(); else { app.quit(); return } }
          updater.resume()
          if (state.needsReconnect && !state.demo) void start()
        }, links > 0 ? 2500 : 0)
        break
      case 'blank': state.notice = 'no-picture'; if (!noWindow) { win?.showInactive(); win?.moveTop() } push(); break
      case 'picture': if (state.notice === 'no-picture') { state.notice = null; push() } break
      case 'stats': {
        const { ev: _ev, ...s } = e
        state.stats = s
        if (++ticks % 10 === 0 || ticks < 4) log(`= ${JSON.stringify(s)}`)
        if (state.settings.preset === 'auto' && !state.demo && watch.add(s)) {
          const t = effectiveTier(state.settings, monitor())
          if (t < TIERS.length - 1) {
            log(`hạ bậc ${t} -> ${t + 1}: ${JSON.stringify(s)}`)
            state.settings.autoTier = t + 1
            save(settingsFile, state.settings)
            state.needsReconnect = true
            state.notice = 'downgraded'
            offer(t + 1)
          }
        }
        push(); break
      }
      case 'mode':
        if (state.stats) Object.assign(state.stats, { scene: e.scene, mode: e.mode })
        // khác với cài đặt nghĩa là vừa bấm M trên hình
        if (state.settings.modes[e.scene] !== e.mode) { state.settings.modes[e.scene] = e.mode; save(settingsFile, state.settings); toast(e.scene) }
        push(); break
      case 'window':
        video = e
        if (e.visible && state.settings.fullscreen !== e.fullscreen) { state.settings.fullscreen = e.fullscreen; save(settingsFile, state.settings) }
        push(); raise(); break
      case 'key':
        if (e.key === 'stats' || e.key === 'keys' || e.key === 'control') press(e.key)
        else if (e.key === 'lower') { if (state.offer) { state.notice = null; void start() } }
        else disconnect()      // đóng cửa sổ hình
        break
      case 'focus': state.control.focused = e.on; void shareClip(); push(); raise(); break
      case 'error':
        if (e.code === 'lost') notice('lost')
        else if (e.code === 'display-mode') { state.settings.display = ''; save(settingsFile, state.settings); notice('display-mode') }
        break
    }
  }

  function disconnect(): void { state.demo = null; if (closed) app.quit(); else void start() }

  /** Phím tắt và nút trên hình đi chung một đường, nên luôn làm cùng một việc. */
  function press(what: Press): void {
    const s = state.settings
    if (what === 'control') toggleControl()
    else if (what === 'tip') void apply({ barTip: false })
    else if (what === 'stats') void apply({ hud: !s.hud })
    else if (what === 'keys') { if (s.keys && state.hint) void apply({ keys: false }); else if (s.keys) { hint(Infinity); push() } else void apply({ keys: true }) }
    else if (what === 'fullscreen') void apply({ fullscreen: !s.fullscreen })
    else if (what === 'mode') {
      const scene = state.stats?.scene
      const next: Record<Mode, Mode> = { auto: 'fit', fit: 'fill', fill: 'stretch', stretch: 'auto' }
      if (scene) void apply({ modes: { ...s.modes, [scene]: next[s.modes[scene]] } })
    } else if (what === 'open') { if (win?.isMinimized()) win.restore(); win?.show(); win?.moveTop(); win?.focus() }
    else if (what === 'disconnect') disconnect()
    else if (state.control.phase === 'on') control.send({ cmd: 'action', name: what })
  }

  async function apply(patch: Partial<Settings>): Promise<void> {
    const old = state.settings
    const next = merge(old, { ...old, ...patch })
    if (patch.preset === 'auto') next.autoTier = 0      // chọn lại Tự động là cho thử lại từ mức cao nhất
    if (next.monitor !== old.monitor) next.display = '' // chế độ màn chỉ đúng cho từng màn
    state.settings = next
    nativeTheme.themeSource = next.theme
    save(settingsFile, next)
    if (next.control !== old.control) state.control.error = null
    if (next.control !== old.control || next.clipboard !== old.clipboard) syncControl()
    if (next.keys !== old.keys) hint(next.keys && state.phase === 'streaming' ? Infinity : 0)
    const now = state.stats?.scene
    if (now && next.modes[now] !== old.modes[now]) toast(now)
    const before = liveOptions(old)
    liveOptions(next).forEach(([k, v], i) => { if (v !== before[i]![1]) engine.send(k, v) })
    // vừa chọn hỏi lại mỗi lần: máy đã nhớ từ trước cũng phải nhập lại; đang chiếu thì đợi hết lần này
    const renew = next.pin && next.pinEvery && !old.pinEvery && state.phase !== 'streaming'
    if (renew || engineArgs().join('\n') !== runningArgs) {
      if (state.phase === 'streaming' && !state.demo) state.needsReconnect = true
      else if (state.phase !== 'failed') { push(); await start(); return }
    } else state.needsReconnect = false
    if (patch.autoUpdate) updater.resume()
    push()
  }

  /* ---------- cập nhật ---------- */
  const feed = electronUpdater.autoUpdater
  feed.disableWebInstaller = true
  feed.logger = { info: (m: unknown) => log(`cập nhật: ${m}`), warn: (m: unknown) => log(`cập nhật: ${m}`), error: () => {} }
  const updater = new Updater({
    feed,
    canInstall: process.platform === 'win32' && existsSync(join(dirname(process.execPath), `Uninstall ${NAME}.exe`)),
    busy: () => state.phase === 'streaming' && !state.demo,
    auto: () => state.settings.autoUpdate && state.phase !== 'streaming',
    changed: (u) => { state.update = u; push() },
    log,
    run: (file) => runInstaller(join(process.resourcesPath, 'elevate.exe'), file, log),
    quit: () => app.quit()
  })

  state.update = updater.state

  /* ---------- bảng số liệu nổi trên hình ---------- */
  function placeHud(): void {
    if (!hud || hud.isDestroyed() || noWindow) return
    const v = video
    if (!v?.visible || (!state.settings.hud && !state.offer && !(state.hint && state.settings.keys) && !state.toast && !state.control.toast && !state.away) || v.w < 300) { if (hud.isVisible()) hud.hide(); return }
    const dip = videoDip(v)
    const b = { x: Math.round(dip.x) + 16, y: Math.round(dip.y) + 16, width: Math.round(dip.width) - 32, height: Math.round((state.offer || dip.width < 1832 ? 460 : 200) * state.scale) }
    const c = hud.getBounds()
    if (c.x !== b.x || c.y !== b.y || c.width !== b.width || c.height !== b.height) hud.setBounds(b)
    if (!hud.isVisible()) { hud.showInactive(); hud.setAlwaysOnTop(true, 'screen-saver') }
  }

  /** Thanh nhỏ bấm được: cho biết chuột phím đang ở đâu, mở ra có đủ các nút. Không nhận tiêu điểm nên đang gõ vào iPhone vẫn gõ tiếp được. */
  let barBox = { w: 190, h: 30 }
  function placeBar(): void {
    if (!bar || bar.isDestroyed() || noWindow) return
    const v = video
    if (!v?.visible || v.w < 300 || !state.bar) { if (bar.isVisible()) bar.hide(); return }
    const dip = videoDip(v)
    const at = barPlace(state.stats, dip.width, dip.height, barBox.w, state.scale)
    const b = { x: Math.round(dip.x) + at.x, y: Math.round(dip.y) + at.y, width: barBox.w, height: barBox.h }
    const c = bar.getBounds()
    if (c.x !== b.x || c.y !== b.y || c.width !== b.width || c.height !== b.height) bar.setBounds(b)
    if (!bar.isVisible()) { bar.showInactive(); bar.setAlwaysOnTop(true, 'screen-saver') }
  }
  /** Hình để luôn nổi mà vừa được bấm vào thì nhảy lên trên cùng, che mất thanh nhỏ và số liệu */
  function raise(): void {
    if (noWindow) return
    for (const w of [hud, bar]) if (w && !w.isDestroyed() && w.isVisible()) w.moveTop()
  }
  ipcMain.handle('bar-over', overBar)
  ipcMain.on('bar-size', (e, w: number, h: number) => {
    if (e.sender !== bar?.webContents || !(w > 0 && w < 1600 && h > 0 && h < 1600)) return
    barBox = { w: Math.ceil(w), h: Math.ceil(h) }; placeBar()
    // moveTop làm hiện cả cửa sổ đang ẩn mà trang bên trong không hay biết: thanh trống trơn, bấm xuyên qua
    if (bar.isVisible()) bar.moveTop()
  })
  ipcMain.handle('press', (_e, what: Press) => { if (PRESSES.includes(what)) press(what) })

  const prefs = { preload: join(import.meta.dirname, '../preload/index.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false }
  const loadPage = (w: BrowserWindow, page: string): Promise<void> =>
    process.env.ELECTRON_RENDERER_URL ? w.loadURL(`${process.env.ELECTRON_RENDERER_URL}/${page}`) : w.loadFile(join(import.meta.dirname, '../renderer', page))

  hud = new BrowserWindow({ width: 960, height: 125, show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, webPreferences: prefs })
  hud.setIgnoreMouseEvents(true)
  void loadPage(hud, 'hud.html')
  bar = new BrowserWindow({ width: barBox.w, height: barBox.h, show: false, frame: false, transparent: true, resizable: false, focusable: false, skipTaskbar: true, hasShadow: false, alwaysOnTop: true, webPreferences: prefs })
  void loadPage(bar, 'bar.html')

  const backdrop = (): string => (nativeTheme.shouldUseDarkColors ? '#141c2c' : '#e6eaf0')
  nativeTheme.on('updated', () => { if (win && !win.isDestroyed()) win.setBackgroundColor(backdrop()) })
  win = new BrowserWindow({
    width: 1000, height: 750, minWidth: 820, minHeight: 600, show: false, title: NAME, autoHideMenuBar: true,
    backgroundColor: backdrop(), webPreferences: prefs
  })
  win.removeMenu()
  for (const w of [win, hud, bar]) {
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
    w.webContents.on('will-navigate', (ev) => ev.preventDefault())
  }
  win.once('ready-to-show', () => { if (!noWindow) win?.show() })
  win.on('close', (ev) => {
    if (quitting || state.phase !== 'streaming' || state.demo) return
    ev.preventDefault(); win?.hide()
    closed = state.away = true; push()
    clearTimeout(awayTimer); awayTimer = setTimeout(() => { state.away = false; push() }, 6000)
  })
  win.on('show', () => { closed = state.away = false; push() })
  win.on('closed', () => { win = null; app.quit() })
  app.on('second-instance', () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus() } })
  app.on('window-all-closed', () => app.quit())
  app.on('before-quit', (ev) => {
    if (quitting) return
    quitting = true
    ev.preventDefault()
    void Promise.all([engine.stop(), control.stop()]).finally(() => app.quit())
  })

  ipcMain.handle('get', () => state)
  ipcMain.handle('set', (_e, p: Partial<Settings>) => apply(p))
  ipcMain.handle('demo', async (_e, s: Sample | null) => {
    if (s !== null && !['video', 'film', 'full', 'portrait'].includes(s)) return
    state.demo = s; state.notice = null; crashes = 0
    await start()
  })
  ipcMain.handle('reconnect', () => { state.demo = null; crashes = 0; state.notice = null; return start() })
  ipcMain.handle('dismiss', () => { state.logSaved = ''; showPin(''); notice(null) })
  ipcMain.handle('forget-pins', () => {
    try { rmSync(pinFile, { force: true }) } catch (e) { log(`không xoá được danh sách mã PIN: ${e}`) }
    state.settings.pinId = ''
    state.demo = null; crashes = 0; state.notice = null
    return start()      // iPhone đang chiếu cũng phải nhập lại mã
  })
  ipcMain.handle('control', (_e, what: string) => {
    const c = state.control
    if (!c.available || c.phase === 'setup') return
    c.error = null
    if (what === 'setup') { c.phase = 'setup'; c.step = 'find'; control.send({ cmd: 'setup' }) }
    else syncControl()
    push()
  })
  const saveLog = (dir: string): string => {
    const name = `${NAME}-log-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.txt`
    const file = join(dir, name)
    const { preset, autoTier, modes, pin, pinEvery } = state.settings
    const own = state.settings.name.startsWith(NAME) ? [] : [state.settings.name]
    writeFileSync(file, buildReport(logFile, [header(), `Windows ${release()}`, `phase ${state.phase}, notice ${state.notice}`, JSON.stringify({ preset, autoTier, modes, pin, pinEvery, control: state.settings.control })],
      [hostname(), ...own, ...(state.control.phone ? [state.control.phone] : [])], ['control.log.1', 'control.log'].map((f) => join(data, 'control', f))))
    return file
  }
  ipcMain.handle('save-log', () => {
    try {
      const file = saveLog(app.getPath('downloads'))
      state.logSaved = basename(file); shell.showItemInFolder(file); push()
    } catch (e) { log(`không lưu được nhật ký: ${e}`); notice('log-failed') }
  })
  ipcMain.handle('update', () => {
    if (store) return
    if (state.update.phase === 'ready' || (state.update.phase === 'available' && state.update.canInstall)) return updater.now()
    if (state.update.phase === 'available') return shell.openExternal(`${REPO}/releases/latest`)
    updater.check(true)
  })
  ipcMain.handle('help', (_e, w: string) => shell.openExternal(w === 'apple-devices' ? 'https://support.apple.com/118290' : w === 'issues' ? `${REPO}/issues/new?${new URLSearchParams({ title: `[${app.getVersion()}] `, body: `${NAME} ${app.getVersion()}, Windows ${release()}\n\n` })}` : REPO))

  await loadPage(win, 'index.html')
  if (state.settings.name === NAME) state.settings.name = `${NAME} (${hostname()})`.slice(0, 50)
  const refresh = async (): Promise<void> => { if (engine.installed) { state.monitors = await engine.monitors(); push() } }
  await refresh()
  let t: NodeJS.Timeout | undefined
  const changed = (): void => { clearTimeout(t); t = setTimeout(() => void refresh(), 800) }
  screen.on('display-added', changed); screen.on('display-removed', changed); screen.on('display-metrics-changed', changed)
  await start()
  control.start()
  if (shotDir && process.argv.includes('--update')) await tryUpdate(shotDir)
  else if (shotDir) await shots(shotDir)
  else if (!store) { setTimeout(() => updater.check(), 5000); setInterval(() => updater.check(), 3600_000) }

  /** Test trong CI: đợi tải xong, chụp, rồi bấm cập nhật như người dùng. */
  async function tryUpdate(dir: string): Promise<void> {
    mkdirSync(dir, { recursive: true })
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    updater.check(true)
    for (let i = 0; i < 1200 && state.update.phase !== 'ready' && state.update.phase !== 'failed'; i++) await wait(100)
    await wait(500)
    try { if (win && !noWindow) writeFileSync(join(dir, 'app-update.png'), (await win.webContents.capturePage()).toPNG()) } catch { /* chỉ để xem */ }
    writeFileSync(join(dir, 'update.json'), JSON.stringify(state.update))
    if (state.update.phase === 'ready') await updater.install()
    else app.quit()
  }

  /** Đi qua các màn hình chính và chụp lại; dùng trong CI. */
  async function shots(dir: string): Promise<void> {
    const res: Record<string, unknown> = {}
    const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
    const until = async (ok: () => boolean, ms: number) => { const end = Date.now() + ms; while (!ok() && Date.now() < end) await wait(100); return ok() }
    const snap = async (w: BrowserWindow | null, name: string) => {
      try { if (w && !noWindow) writeFileSync(join(dir, `${name}.png`), (await w.webContents.capturePage()).toPNG()) } catch (e) { res[`${name}-error`] = String(e) }
    }
    mkdirSync(dir, { recursive: true })
    res.waiting = await until(() => state.phase === 'waiting', 60000)
    res.monitors = state.monitors; res.store = store; res.updateButton = win ? await win.webContents.executeJavaScript("!!document.querySelector('footer .check')") : null
    await wait(800); await snap(win, 'app-waiting')
    await apply({ hud: true, preset: 'smooth', modes: { video: 'auto', game: 'fit', portrait: 'auto' }, lang: 'vi' })
    state.demo = 'video'; await start()
    res.streaming = await until(() => state.phase === 'streaming' && !!state.stats && state.stats.crop[0] > 0, 40000)
    await wait(4000)
    res.stats = state.stats; res.window = video
    await snap(win, 'app-streaming'); await snap(hud, 'hud')
    writeFileSync(join(dir, 'fullscreen-now'), '')      // báo cho script chụp cả màn
    await until(() => existsSync(join(dir, 'screen-done')), 20000)
    await apply({ lang: 'en', modes: { ...state.settings.modes, video: 'fit' }, theme: 'dark' }); await wait(1500); res.fit = state.stats; await snap(win, 'app-en-dark')
    const isDark = (): Promise<unknown> => win ? win.webContents.executeJavaScript("matchMedia('(prefers-color-scheme: dark)').matches") : Promise.resolve(null)
    const dark = await isDark()
    await apply({ theme: 'light' }); await wait(500); await snap(win, 'app-en-light')
    res.theme = [dark, await isDark()]      // cần [true, false]
    await apply({ theme: 'system' })
    hint(0); await apply({ hud: false }); hint(20000); push(); await wait(800); await snap(hud, 'hud-keys'); hint(0); toast('video'); push(); await wait(800); await snap(hud, 'hud-toast'); toast(null); await apply({ hud: true })
    offer(1); push(); await wait(1200); await snap(hud, 'hud-offer'); offer(null)
    // bản cài thử chưa nối iPhone nào: ghi thêm một dòng giả để chắc chắn phần điều khiển có trong nhật ký và được lọc
    mkdirSync(join(data, 'control'), { recursive: true }); appendFileSync(join(data, 'control', 'control.log'), 'WARNING brimcast thử 00008140-001A2B3C4D5E6F78\n')
    state.logSaved = basename(saveLog(dir)); push(); await wait(1500); await snap(win, 'app-log-saved'); state.logSaved = ''
    // game phải dùng kiểu hình riêng, không lấy của video
    await apply({ modes: { ...state.settings.modes, video: 'auto' } })
    state.demo = 'full'; await start()
    await until(() => state.phase === 'streaming' && state.stats?.scene === 'game', 40000); await wait(1500)
    res.scenes = { scene: state.stats?.scene, mode: state.stats?.mode, saved: state.settings.modes }
    // thanh nhỏ trên hình: bấm bằng chuột thật, phải có tác dụng mà cửa sổ hình vẫn giữ bàn phím
    if (bar && !noWindow && process.platform === 'win32') {
      const keep = { ...state.control }, hudWas = state.settings.hud
      state.demo = null; state.settings.control = true
      Object.assign(state.control, { available: true, phone: 'test', phase: 'on', error: null, paused: false }); syncControl(); push(); await wait(1500)
      const seen: unknown[] = []
      // trả về tên cửa sổ nằm ngay dưới con trỏ, để biết bấm có trúng thanh nhỏ không
      const click = (x: number, y: number): Promise<void> => new Promise((done, fail) => {
        const p = screen.dipToScreenPoint({ x: Math.round(x), y: Math.round(y) })
        const ps = `$ErrorActionPreference='Stop'; Add-Type -Name U -Namespace W -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x,int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f,int x,int y,uint d,UIntPtr e); [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(long p); [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h,uint f); [DllImport("user32.dll",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,System.Text.StringBuilder s,int n);'; [void][W.U]::SetCursorPos(${p.x},${p.y}); Start-Sleep -m 300; $t=New-Object System.Text.StringBuilder 200; [void][W.U]::GetWindowText([W.U]::GetAncestor([W.U]::WindowFromPoint(${p.x + p.y * 2 ** 32}),2),$t,200); [W.U]::mouse_event(2,0,0,0,[UIntPtr]::Zero); Start-Sleep -m 60; [W.U]::mouse_event(4,0,0,0,[UIntPtr]::Zero); $t.ToString()`
        execFile(join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'), ['-NoProfile', '-Command', ps], { timeout: 30000 }, (e, out, err) => {
          seen.push({ at: [p.x, p.y], under: out.trim(), bar: bar?.getBounds() })
          if (e) fail(new Error(`${e.message} ${err}`)); else setTimeout(done, 500)
        })
      })
      const isOpen = (): Promise<unknown> => bar!.webContents.executeJavaScript("!!document.querySelector('.menu')")
      try {
        // lần đầu thanh tự mở kèm lời chỉ dẫn, bấm "Đã hiểu" thì đóng và không hiện lại
        const tip = await isOpen(); await snap(bar, 'bar-tip')
        const ok = await bar.webContents.executeJavaScript("(()=>{const r=document.querySelector('.tip button')?.getBoundingClientRect();return r?[r.x+r.width/2,r.y+r.height/2]:null})()") as [number, number] | null
        const f = bar.getBounds()
        if (ok) await click(f.x + ok[0], f.y + ok[1])
        await wait(300)
        const tipDone = !(await isOpen()) && !state.settings.barTip
        const before = state.control.focused, b = bar.getBounds()
        await click(b.x + b.width / 2, b.y + 14)
        const opened = await isOpen()
        await snap(bar, 'bar-open'); await wait(1500)
        const stays = await isOpen()      // con trỏ vẫn nằm trên đó thì không được tự đóng
        const at = await bar.webContents.executeJavaScript("(()=>{const r=document.querySelectorAll('.menu button')[2]?.getBoundingClientRect();return r?[r.x+r.width/2,r.y+r.height/2]:null})()") as [number, number] | null
        const o = bar.getBounds()
        if (at) await click(o.x + at[0], o.y + at[1])
        res.bar = { shown: bar.isVisible(), tip, tipDone, before, opened, stays, pressed: state.settings.hud !== hudWas, after: state.control.focused, seen }
      } catch (e) { res.bar = { error: String(e), seen } }
      // copy dán chung, với bộ nhớ tạm thật của Windows
      try {
        const png = (n: number, v: number): Buffer => nativeImage.createFromBitmap(Buffer.alloc(n * n * 4, v), { width: n, height: n }).toPNG()
        const put = (type: string, b: Buffer): Promise<void> => clipboard.write([new ClipboardItem({ [type]: new Blob([new Uint8Array(b)], { type }) })])
        const size = async (): Promise<unknown> => { const x = (await clipboard.read()).find((i) => i.types.includes('image/png')); return x ? nativeImage.createFromBuffer(Buffer.from(await (await x.getType('image/png')).arrayBuffer())).getSize() : null }
        // trong lúc thử, cửa sổ hình có thể tự báo mất tiêu điểm
        const share = async (): Promise<number> => { const n = clipsSent; for (let i = 0; i < 2; i++) { state.control.focused = true; await shareClip() } return clipsSent - n }
        await apply({ clipboard: true }); await share()
        onControl({ ev: 'clipboard', text: 'từ iPhone ✓' }); const echo = await share(), got = await clipboard.readText()
        await clipboard.writeText('từ Windows'); const text = await share()
        await put('image/png', png(64, 200)); const image = await share()
        onControl({ ev: 'clipboard', image: png(32, 90).toString('base64') }); const imageEcho = await share(), side = await size()
        await put(HIDDEN_CLIP, Buffer.from([1])); const secret = await clipboard.has(HIDDEN_CLIP), hidden = await share()
        state.control.paused = true; await clipboard.writeText('đang ở Windows'); const paused = await share()
        res.clip = { got, echo, text, image, side, imageEcho, secret, hidden, paused }
      } catch (e) { res.clip = { error: String(e) } }
      // không có phần điều khiển (bản Store): rê chuột trên hình thì hiện thanh, để yên thì tự ẩn
      Object.assign(state.control, { available: false, phase: 'idle' }); hint(0); push(); await wait(600)
      try {
        const r = videoDip(video!), x = r.x + r.width / 2, y = r.y + r.height / 2
        await click(x, y); const gone = await until(() => !bar?.isVisible(), 8000)
        await click(x + 30, y + 20)
        const shown = await until(() => !!bar?.isVisible(), 2000); await snap(bar, 'bar-plain')
        // đóng cửa sổ app lúc đang chiếu: hình còn nguyên, mở lại được từ Menu
        win?.close(); await wait(500)
        const gone2 = [win?.isVisible(), state.away, video?.visible]; await snap(hud, 'hud-away')
        press('open'); await wait(500); res.away = [...gone2, win?.isVisible(), state.away]
        res.barPlain = { gone, shown, hidden: await until(() => !bar?.isVisible(), 6000) }
      } catch (e) { res.barPlain = { error: String(e), seen } }
      Object.assign(state.control, keep); await apply({ control: false, clipboard: false, hud: hudWas })
    }
    state.demo = null; await apply({ pin: true }); await start()
    res.waitingAgain = await until(() => state.phase === 'waiting', 30000)
    onEvent({ ev: 'pin', code: '0427' }); await wait(800); await snap(win, 'app-pin')
    res.pin = { shown: state.pin, onTop: win?.isAlwaysOnTop() ?? null, args: runningArgs.includes('\n-pin\n-reg\n'), id: state.settings.pinId, file: existsSync(pinFile) }
    showPin('')
    onEvent({ ev: 'audio' }); const told = state.notice; await wait(300); await snap(win, 'app-audio-only')
    state.notice = null; onEvent({ ev: 'audio' }); res.audioOnly = [told, state.notice]      // nhắc rồi thì thôi
    // hỏi lại mỗi lần: bật lên là đổi địa chỉ, hết một lần kết nối lại đổi nữa
    const ids = [state.settings.pinId]
    await apply({ pinEvery: true }); ids.push(state.settings.pinId)
    await until(() => state.phase === 'waiting', 30000)
    onEvent({ ev: 'client', name: 'iPhone' } as EngineEvent); onEvent({ ev: 'connections', n: 0 }); await wait(9000); ids.push(state.settings.pinId)
    res.pinEvery = new Set(ids).size
    writeFileSync(join(dir, 'result.json'), JSON.stringify(res, null, 2))
    app.quit()
  }
}
