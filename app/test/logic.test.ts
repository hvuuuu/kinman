import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { LoadWatch } from '../src/main/adapt'
import { cleanName, climb, effectiveTier, newPinId, qualityFor, sessionArgs } from '../src/main/args'
import { type Clip, ClipShare } from '../src/main/clip'
import { Control, type ControlEvent } from '../src/main/control'
import { dataDir, storeDir } from '../src/main/migrate'
import { rotate, buildReport, redact } from '../src/main/report'
import { type EngineEvent, LineReader } from '../src/main/protocol'
import { defaults, merge } from '../src/main/settings'
import { rates, sizeLabel, sizes, withSize } from '../src/shared/display'
import { barPlace, coverage, cropFor, overlayScale, SAMPLES } from '../src/shared/geometry'
import { type Feed, Updater } from '../src/main/update'
import type { Monitor, Stats } from '../src/shared/types'

const mon = (h: number): Monitor => ({ id: '\\\\.\\DISPLAY1', name: '', primary: true, x: 0, y: 0, w: (h * 16) / 9, h, hz: 60, modes: [[(h * 16) / 9, h, 60]] })
const da = 16 / 9
const st = (p: Partial<Stats> = {}): Stats => ({ rx: 60, shown: 60, dropped: 0, mbps: 20, late: 5, w: 1920, h: 884, codec: 'h264', scene: 'game', mode: 'auto', crop: [0, 0, 0, 0], stretch: false, ...p })

describe('preset', () => {
  it('4K dùng H.265, 1080p thì không', () => {
    expect(sessionArgs({ ...defaults('vi'), preset: 'max' }, mon(2160)).join(' ')).toContain('-s 3840x2160@60 -fps 60 -FPSdata -nofreeze -h265')
    const smooth = sessionArgs({ ...defaults('vi'), preset: 'smooth' }, mon(2160)).join(' ')
    expect(smooth).toContain('-s 1920x1080@60 -fps 60'); expect(smooth).toContain('-vsync no'); expect(smooth).not.toContain('-h265')
  })
  it('Tự động không xin 4K cho màn 1080p và hạ dần từng bậc', () => {
    const s = defaults('vi')
    expect(qualityFor(s, mon(2160)).height).toBe(2160)
    expect(effectiveTier(s, mon(1080))).toBe(1)
    expect(qualityFor({ ...s, autoTier: 2 }, mon(2160))).toMatchObject({ height: 1080, fps: 30 })
  })
  it('mở lại app thì Tự động lên lại từng bậc, không kẹt ở mức thấp', () => { expect([2, 1, 0].map(climb)).toEqual([1, 0, 0]) })
  it('tên không thể bị hiểu thành tham số', () => {
    expect(cleanName('-hls')).toBe('hls'); expect(cleanName('  ')).toBe('Brimcast')
    expect(new TextEncoder().encode(cleanName('ế'.repeat(60))).length).toBeLessThanOrEqual(50)
  })
})

describe('tự hạ mức', () => {
  it('màn đứng yên (fps thấp) không bị coi là quá tải', () => {
    const w = new LoadWatch(); for (let i = 0; i < 60; i++) expect(w.add(st({ rx: 2, shown: 2 }))).toBe(false)
  })
  it('bỏ khung kéo dài thì hạ, giật thoáng qua thì không', () => {
    const w = new LoadWatch(); let hit = 0
    for (let i = 0; i < 60; i++) if (w.add(st(i % 10 < 3 ? { shown: 30, dropped: 30 } : {}))) hit++
    expect(hit).toBe(0)
    w.reset(); for (let i = 0; i < 14; i++) if (w.add(st({ shown: 30, dropped: 30 }))) hit++
    expect(hit).toBe(1)
  })
  it('trễ dồn do wifi cũng tính', () => {
    const w = new LoadWatch(); let hit = false; for (let i = 0; i < 14; i++) hit ||= w.add(st({ late: 900 })); expect(hit).toBe(true)
  })
})

it('đọc stdout bị cắt giữa dòng và bỏ qua dòng hỏng', () => {
  const ev: EngineEvent[] = []; const log: string[] = []
  const r = new LineReader((e) => ev.push(e), (l) => log.push(l))
  r.push('UxPlay 1.74\r\n@KM {"ev":"rea'); r.push('dy","port":7}\r\n@KM {hỏng\n')
  expect(ev).toEqual([{ ev: 'ready', port: 7 }]); expect(log).toHaveLength(2)
})

it('chỉ nhận sự kiện có đúng tiền tố của lần chạy', () => {
  const ev: EngineEvent[] = []; const log: string[] = []
  const r = new LineReader((e) => ev.push(e), (l) => log.push(l), '@KMdeadbeef ')
  r.push('@KM {"ev":"ready","port":1}\n')
  r.push('@KMdeadbeef {"ev":"ready","port":7}\n')
  expect(ev).toEqual([{ ev: 'ready', port: 7 }])
  expect(log).toEqual(['@KM {"ev":"ready","port":1}'])
})

it('file cài đặt hỏng không làm sai kiểu', () => {
  const m = merge(defaults('vi'), { modes: { game: 'fit', video: 'x' }, preset: 'max', custom: { height: 9999, fps: 30 }, display: '1;rm', monitor: 'C:', hud: 'yes', keys: 0, theme: 'hồng' })
  expect(m).toMatchObject({ modes: { video: 'auto', game: 'fit', portrait: 'auto' }, preset: 'max', custom: { height: 1080, fps: 30 }, display: '', monitor: '', hud: false, keys: true, theme: 'system' })
  expect(merge(m, { keys: false }).keys).toBe(false)
  // tên mặc định đổi theo tên mới, tên tự đặt thì giữ
  expect(merge(defaults('vi'), { name: 'Kín Màn (MAY-AN)' }).name).toBe('Brimcast (MAY-AN)'); expect(merge(defaults('vi'), { name: 'Phòng khách' }).name).toBe('Phòng khách')
  // nâng từ 0.3.0: một kiểu hình chung thành ba
  expect(merge(defaults('vi'), { mode: 'fill' }).modes).toEqual({ video: 'fill', game: 'fill', portrait: 'fill' })
  expect(merge(defaults('vi'), { theme: 'dark' }).theme).toBe('dark')
})

it('mã PIN: chỉ bật khi có đủ địa chỉ và danh sách máy đã ghép', () => {
  const id = newPinId(), s = { ...defaults('vi'), pin: true, pinId: id }
  expect(id).toMatch(/^[0-9A-F][26AE](:[0-9A-F]{2}){5}$/); expect(newPinId()).not.toBe(id)
  expect(sessionArgs(s, mon(1080), 'C:/x/pin.txt').slice(-5)).toEqual(['-m', id, '-pin', '-reg', 'C:/x/pin.txt'])
  for (const a of [sessionArgs(s, mon(1080)), sessionArgs({ ...s, pin: false }, mon(1080), 'x')]) expect(a).not.toContain('-pin')
  expect(merge(defaults('vi'), { pin: true, pinId: id })).toMatchObject({ pin: true, pinId: id })
  expect(merge(defaults('vi'), { pin: 1, pinId: '-key' })).toMatchObject({ pin: false, pinId: '' })
  expect(merge(defaults('vi'), { pinEvery: true }).pinEvery).toBe(true); expect(merge(defaults('vi'), { pin: true }).pinEvery).toBe(false)
})

it('nhật ký gửi đi không còn thông tin riêng, vẫn đọc được lỗi', () => {
  const t = redact([
    '07:11:44.123 engine exit -1073741819 (bất ngờ)',
    '@ {"ev":"client","name":"iPhone của \\"An\\"","model":"iPhone17,2"}', 'Accepted IPv4 client 192.168.1.23, fe80::1c2d:3e4f:aabb:1 deviceID A1:B2:C3:D4:E5:F6',
    'request from iPhone của "An"', 'location = https://r3.googlevideo.com/play?ip=1.2.3.4&id=abc', 'C:\\Users\\An Nguyen\\AppData\\x.dll', '-n Brimcast (MAY-AN) pk 0123456789abcdef0123456789abcdef',
    'pair-setup-pin:  device_id = 366B4165DD64AD3A', 'registered new client: x DeviceID = 12AB34CD56EF PK = ', 'q83vEjRWeJCrze8SNFZ4kKvN7xI0VniQq83vEjRWeJA='
  ].join('\n'), ['MAY-AN'])
  for (const s of ['của', 'Nguyen', '192.168', 'fe80', 'A1:B2', 'id=abc', '1.2.3.4', 'MAY-AN', '0123456789abcdef', '366B', '12AB', 'q83v', 'eJA=']) expect(t).not.toContain(s)
  expect(redact('iPhone17,2 with deviceID = A1:B2:C3:D4:E5:F6')).toBe('iPhone17,2 with deviceID = <mã>')
  for (const s of ['07:11:44.123 engine exit -1073741819', 'iPhone17,2', 'r3.googlevideo.com', 'x.dll']) expect(t).toContain(s)
})

it('nhật ký giữ năm lần mở trước, không lộ mã PIN', () => {
  const log = join(mkdtempSync(join(tmpdir(), 'km-')), 'brimcast.log')
  for (let n = 1; n <= 8; n++) { rotate(log, `lần ${n}.`); appendFileSync(log, '*** CLIENT MUST NOW ENTER PIN = "2891" AS AIRPLAY PASSWORD\n') }
  const t = buildReport(log, [], [])
  expect([...t.matchAll(/lần (\d)\./g)].map((m) => m[1])).toEqual(['3', '4', '5', '6', '7', '8'])
  expect(t).toContain('ENTER PIN ='); expect(t).not.toContain('2891')
})

it('báo lỗi gom cả nhật ký điều khiển, không lộ mã máy iPhone', () => {
  const d = mkdtempSync(join(tmpdir(), 'km-')), log = join(d, 'brimcast.log'), c = ['control.log.1', 'control.log'].map((f) => join(d, f))
  writeFileSync(log, 'engine exit 0\n')
  expect(buildReport(log, [], [], c)).not.toContain('Control')
  writeFileSync(c[0]!, '2027-01-01 10:00:00,123 WARNING brimcast /hid -> 500 cũ\n')
  writeFileSync(c[1]!, [
    '2027-01-02 10:11:12,345 INFO brimcast iOS 27.0, iPhone17,2', 'udid 00008140-001A2B3C4D5E6F78 UUID 6F1C2D3E-1111-4222-8333-ABCDEF012345', "{'UniqueChipID': 7463920184736291, 'SerialNumber': 'F2LXK0ABCD'}",
    'connect iPhone-cua-An.local. fe80::1c2d:3e4f:aabb:1%12', 'mất kết nối với iPhone của An', '  File "C:\\Users\\An Nguyen\\x.py", line 42, in connect', 'ConnectionTerminatedError: gone'
  ].join('\n'))
  const t = buildReport(log, [], ['iPhone của An'], c)
  for (const s of ['001A2B3C', 'ABCDEF01', '7463920', 'F2LXK0', 'cua-An', 'fe80', 'của An', 'Nguyen']) expect(t).not.toContain(s)
  for (const s of ['engine exit 0', '2027-01-02 10:11:12,345 INFO brimcast iOS 27.0, iPhone17,2', 'line 42, in connect', 'ConnectionTerminatedError: gone']) expect(t).toContain(s)
  expect(t.indexOf('500 cũ')).toBeGreaterThan(0); expect(t.indexOf('500 cũ')).toBeLessThan(t.indexOf('iOS 27.0'))
})

it('copy dán chung: gửi một lần, không dội ngược, bỏ qua thứ bị giấu', async () => {
  let win: Clip | null = { text: 'a\r\nb' }
  const sent: Clip[] = []
  // ảnh ghi vào rồi đọc ra thường khác byte
  const s = new ClipShare({ read: async () => win, write: async (c) => { win = 'image' in c ? { image: `${c.image}-win` } : { text: c.text.replace(/\n/g, '\r\n') }; return true }, send: (c) => { sent.push(c) } })
  expect([await s.toPhone(), await s.toPhone()]).toEqual([true, false]); expect(sent).toEqual([{ text: 'a\nb' }])
  for (const c of [{ text: 'từ\niPhone' }, { image: 'AAAA' }]) { void s.fromPhone(c); expect(await s.toPhone()).toBe(false) }
  win = null; expect(await s.toPhone()).toBe(false)
  win = { text: 'x'.repeat(17 * 1024 * 1024) }; expect(await s.toPhone()).toBe(false)
  win = { text: 'mới' }; expect(await s.toPhone()).toBe(true); s.forget(); expect(await s.toPhone()).toBe(true)
  win = { text: 'rời đi' }; let on = true; const p = s.toPhone(() => on); await Promise.resolve(); on = false; expect(await p).toBe(false)
  expect(sent).toHaveLength(3)
})

describe('hình minh hoạ khớp với engine', () => {
  const cov = (mode: 'auto' | 'fit' | 'fill' | 'stretch', k: keyof typeof SAMPLES) => { const d = SAMPLES[k]; const c = cropFor(mode, d.w, d.h, d.bars, da); return coverage(c.stretch, d.w, d.h, c.crop, d.bars, da) }
  it('video 16:9 kín màn ở Tự động, 67% ở Vừa khung', () => { expect(cov('auto', 'video')).toBeGreaterThan(0.995); expect(cov('fit', 'video')).toBeCloseTo(0.669, 2) })
  it('game xoay ngang kín màn ở Tự động, không mất mép nào', () => {
    const c = cropFor('auto', 2868, 1320, [0, 0, 0, 0], da)
    expect(cov('auto', 'full')).toBeCloseTo(1); expect(cov('fill', 'full')).toBeCloseTo(1)
    expect(c).toEqual({ crop: [0, 0, 0, 0], stretch: true })
    expect(cropFor('auto', 1440, 1080, [0, 0, 0, 0], da).stretch).toBe(false)
  })
  it('phim màn rộng giữ đúng tỉ lệ', () => { expect(cropFor('auto', 2868, 1320, SAMPLES.film.bars, da)).toEqual({ crop: SAMPLES.film.bars, stretch: false }) })
  it('video hơi lệch 16:9 vẫn kín', () => { const c = cropFor('auto', 3840, 1768, [280, 0, 280, 0], da); expect(coverage(c.stretch, 3840, 1768, c.crop, [280, 0, 280, 0], da)).toBeCloseTo(1) })
  it('cầm dọc không bị Phủ kín cắt', () => { expect(cropFor('fill', 1320, 2868, [0, 0, 0, 0], da).crop).toEqual([0, 0, 0, 0]) })
})

it('thanh nhỏ nằm trong viền đen khi cầm dọc, giữa mép trên khi hình kín màn', () => {
  expect(barPlace(st({ w: 1320, h: 2868 }), 1920, 1080, 190)).toEqual({ x: 1714, y: 16 })
  expect(barPlace(st({ w: 2868, h: 1320, stretch: true }), 1920, 1080, 190)).toEqual({ x: 865, y: 0 })
  // viền đen hẹp hơn bảng nút thì để giữa, kẻo mở ra che mất hình
  expect(barPlace(st({ w: 1320, h: 2868 }), 1100, 1080, 190)).toEqual({ x: 455, y: 0 })
  // màn lớn thì bảng nút phóng to theo, viền đen cũng phải rộng hơn
  expect([1280, 1920, 2560, 3840, 7680].map(overlayScale)).toEqual([1, 1, 1.33, 2, 2])
  expect(barPlace(st({ w: 1320, h: 2868 }), 1800, 1080, 190, 2).y).toBe(0)
  expect(barPlace(null, 1000, 600, 200)).toEqual({ x: 400, y: 0 })
})

describe('cập nhật', () => {
  const make = (o: { canInstall?: boolean; busy?: boolean; allow?: boolean; auto?: boolean } = {}) => {
    const on: Record<string, (x: never) => void> = {}; const calls: string[] = []; const env = { busy: o.busy ?? false, allow: o.allow ?? true, auto: o.auto ?? false }
    const feed = { autoDownload: true, autoInstallOnAppQuit: true, on: (e: string, f: (x: never) => void) => { on[e] = f }, checkForUpdates: async () => { calls.push('check'); return {} }, downloadUpdate: async () => { calls.push('download') } } as unknown as Feed
    const u = new Updater({ feed, canInstall: o.canInstall ?? true, busy: () => env.busy, auto: () => env.auto && !env.busy, changed: () => {}, log: () => {}, run: async (f) => { calls.push(`run ${f}`); return env.allow }, quit: () => calls.push('quit') })
    return { u, calls, env, feed, emit: (e: string, x: unknown) => on[e]!(x as never) }
  }
  it('tải ngầm rồi đợi người dùng bấm, không tự cài lúc thoát', async () => {
    const m = make(); m.u.check(); m.emit('update-available', { version: '9.0.0' }); m.emit('update-downloaded', { version: '9.0.0', downloadedFile: 'x.exe' })
    expect(m.u.state).toMatchObject({ phase: 'ready', version: '9.0.0' }); expect(m.feed.autoInstallOnAppQuit).toBe(false); expect(m.calls).toEqual(['check', 'download'])
    await m.u.install(); expect(m.calls).toEqual(['check', 'download', 'run x.exe', 'quit'])
  })
  it('đang chiếu thì đợi chiếu xong mới tải', () => {
    const m = make({ busy: true }); m.u.check(); m.emit('update-available', { version: '9.0.0' }); expect(m.calls).toEqual(['check'])
    m.env.busy = false; m.u.resume(); expect(m.calls).toEqual(['check', 'download'])
  })
  it('đang chiếu mà bấm Cập nhật thì tải ngay, xong là cài', async () => {
    const m = make({ busy: true }); m.u.check(); m.emit('update-available', { version: '9.0.0' }); void m.u.now(); expect(m.calls).toEqual(['check', 'download'])
    m.emit('update-downloaded', { version: '9.0.0', downloadedFile: 'x.exe' }); await Promise.resolve(); await Promise.resolve()
    expect(m.calls).toEqual(['check', 'download', 'run x.exe', 'quit'])
  })
  it('tự cập nhật: đợi chiếu xong mới cài, bị từ chối thì không hỏi lại', async () => {
    vi.useFakeTimers()
    const m = make({ auto: true, allow: false, busy: true }); m.emit('update-downloaded', { version: '9.0.0', downloadedFile: 'x.exe' })
    await vi.advanceTimersByTimeAsync(60000); expect(m.calls).toEqual([])
    m.env.busy = false; m.u.resume(); m.env.busy = true; await vi.advanceTimersByTimeAsync(60000); expect(m.calls).toEqual([])
    m.env.busy = false; m.u.resume(); await vi.advanceTimersByTimeAsync(10000); expect(m.calls).toEqual(['run x.exe'])
    m.u.resume(); await vi.advanceTimersByTimeAsync(60000); expect(m.calls).toEqual(['run x.exe']); expect(m.u.state.phase).toBe('ready')
    vi.useRealTimers()
  })
  it('báo mới nhất rồi vẫn kiểm tra lại được', () => { const m = make(); m.u.check(true); m.emit('update-not-available', { version: '1' }); m.u.check(true); expect(m.calls).toEqual(['check', 'check']) })
  it('không cho quyền thì app vẫn mở và bấm lại được', async () => {
    const m = make({ allow: false }); m.emit('update-downloaded', { version: '9.0.0', downloadedFile: 'x.exe' })
    await m.u.install(); expect(m.calls).not.toContain('quit'); expect(m.u.state.phase).toBe('ready')
  })
  it('tự kiểm tra mà lỗi thì im lặng, bấm tay thì báo', () => {
    const m = make(); m.u.check(); m.emit('error', new Error('mạng')); expect(m.u.state.phase).toBe('none')
    m.u.check(true); m.emit('error', new Error('mạng')); expect(m.u.state.phase).toBe('failed')
  })
  it('bản zip chỉ báo, không tải', () => { const m = make({ canInstall: false }); m.u.check(); m.emit('update-available', { version: '9.0.0' }); expect(m.calls).toEqual(['check']); expect(m.u.state.phase).toBe('available') })
})

describe('chuyển dữ liệu từ tên cũ', () => {
  const box = (): string => mkdtempSync(join(tmpdir(), 'brimcast-'))
  it('giữ cài đặt, đổi tên nhật ký, không còn thư mục cũ', () => {
    const d = box(); mkdirSync(join(d, 'KinMan')); writeFileSync(join(d, 'KinMan/settings.json'), 'cũ'); writeFileSync(join(d, 'KinMan/kinman.log'), 'log')
    const n = dataDir(d); expect(n).toBe(join(d, 'Brimcast'))
    expect(readFileSync(join(n, 'settings.json'), 'utf8')).toBe('cũ'); expect(existsSync(join(n, 'brimcast.log'))).toBe(true); expect(existsSync(join(d, 'KinMan'))).toBe(false)
  })
  it('đã có dữ liệu mới thì không đụng tới', () => {
    const d = box(); mkdirSync(join(d, 'KinMan')); writeFileSync(join(d, 'KinMan/settings.json'), 'cũ'); mkdirSync(join(d, 'Brimcast')); writeFileSync(join(d, 'Brimcast/settings.json'), 'mới')
    expect(readFileSync(join(dataDir(d), 'settings.json'), 'utf8')).toBe('mới')
  })
  it('bản Store chép cài đặt bản GitHub một lần, không đụng tới thư mục của bản đó', () => {
    const d = box(); mkdirSync(join(d, 'Brimcast')); writeFileSync(join(d, 'Brimcast/settings.json'), 'a')
    const s = storeDir(d); expect(s).toBe(join(d, 'Brimcast-Store')); expect(readFileSync(join(s, 'settings.json'), 'utf8')).toBe('a')
    writeFileSync(join(d, 'Brimcast/settings.json'), 'b'); expect(readFileSync(join(storeDir(d), 'settings.json'), 'utf8')).toBe('a')
    expect(storeDir(box())).toMatch(/Brimcast-Store$/)
  })
  it('máy mới thì chỉ trả về đường dẫn', () => { const d = box(); expect(dataDir(d, '-test')).toBe(join(d, 'Brimcast-test')); expect(existsSync(join(d, 'Brimcast-test'))).toBe(false) })
})

describe('chọn cỡ màn và tần số quét', () => {
  const m = { id: 'a', name: '', primary: true, x: 0, y: 0, w: 3840, h: 2160, hz: 144, modes: [[3840, 2160, 144], [3840, 2160, 60], [3840, 2160, 59], [2560, 1440, 120], [2560, 1440, 119], [2560, 1440, 60], [1680, 1050, 60], [1280, 720, 60]] as [number, number, number][] }
  it('mỗi cỡ một dòng, cỡ lạ nằm riêng', () => {
    const s = sizes(m, '')
    expect(s.common.map((x) => x.name)).toEqual(['4K', '2K', 'HD']); expect(s.other.map((x) => x.w)).toEqual([1680])
    expect(sizes(m, '1680x1050@60').other).toEqual([])
  })
  it('Giữ nguyên lấy chế độ đặt trong Windows, không lấy chế độ tạm lúc chiếu', () => {
    const x = { ...m, w: 1280, h: 720, hz: 60, home: [3840, 2160, 144] as [number, number, number] }
    expect(withSize(x, '', 3840, 2160)).toBe('3840x2160@144'); expect(sizeLabel(1920, 1080)).toBe('1920x1080 (Full HD)'); expect(sizeLabel(1920, 1080, false)).toBe('1920x1080 Full HD'); expect(sizeLabel(1680, 1050)).toBe('1680x1050')
  })
  it('bỏ 59 và 119 khi đã có 60 và 120, trừ khi đang chọn', () => { expect(rates(m, 3840, 2160)).toEqual([144, 60]); expect(rates(m, 2560, 1440, 119)).toEqual([120, 119, 60]) })
  it('đổi cỡ giữ tần số nếu được, không thì lấy cao nhất', () => { expect(withSize(m, '3840x2160@60', 2560, 1440)).toBe('2560x1440@60'); expect(withSize(m, '', 2560, 1440)).toBe('2560x1440@120'); expect(withSize(m, '', 1, 1)).toBe('') })
})

it('mức 120 fps của bản thử 0.4.2 về lại 60', () => { expect(merge(defaults('vi'), { preset: 'custom', custom: { height: 1080, fps: 120 } }).custom.fps).toBe(60) })

describe('điều khiển iPhone', () => {
  const make = (script: string) => {
    const d = mkdtempSync(join(tmpdir(), 'control-')); mkdirSync(join(d, 'python/bin'), { recursive: true })
    writeFileSync(join(d, 'helper.py'), ''); writeFileSync(join(d, 'python/bin/python3'), `#!${process.execPath}\n${script}`, { mode: 0o755 })
    const ev: ControlEvent[] = []; const log: string[] = []
    return { ev, log, c: new Control({ dir: d, data: d, onEvent: (e) => ev.push(e), onLog: (l) => log.push(l) }) }
  }
  const until = async (ok: () => boolean) => { for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 20)); expect(ok()).toBe(true) }
  const linux = it.skipIf(process.platform === 'win32')
  it('không có thư mục điều khiển thì ẩn', () => { const d = mkdtempSync(join(tmpdir(), 'none-')); expect(new Control({ dir: d, data: d, onEvent: () => {}, onLog: () => {} }).available).toBe(false) })
  linux('gửi lệnh, nhận trạng thái, thoát êm mà không báo lỗi', async () => {
    const m = make(`let b='';process.stdin.on('data',d=>{b+=d;const l=b.split('\\n');b=l.pop();for(const x of l){const c=JSON.parse(x);if(c.cmd==='quit')process.exit(0);process.stdout.write(JSON.stringify({ev:'state',phase:'idle',step:x})+'\\n')}})`)
    expect(m.c.available).toBe(true)
    m.c.send({ cmd: 'keys', usages: [4] }); expect(m.ev).toEqual([])      // chưa chạy thì phím bị bỏ, không tự bật
    m.c.send({ cmd: 'connect' }); m.c.send({ cmd: 'keys', usages: [4, 5] })
    await until(() => m.ev.length === 2); expect(m.ev[1]).toMatchObject({ step: '{"cmd":"keys","usages":[4,5]}' })
    await m.c.stop(); expect(m.ev).toHaveLength(2); expect(m.log.join()).not.toContain('usages')
  })
  linux('ảnh từ iPhone là một dòng dài nhiều MB', async () => {
    const m = make(`const s='x'.repeat(8e6);process.stdout.write(JSON.stringify({ev:'clipboard',image:s})+'\\n'+JSON.stringify({ev:'paired',name:null})+'\\n');setInterval(()=>{},1e3);process.stdin.on('end',()=>process.exit(0)).resume()`)
    m.c.start(); await until(() => m.ev.length === 2); expect((m.ev[0] as { image: string }).image).toHaveLength(8e6); await m.c.stop(); expect(m.log).toEqual([])
  })
  linux('chết ngang thì báo lỗi và về trạng thái chờ', async () => {
    const m = make('process.exit(3)'); m.c.start(); await until(() => m.ev.length === 2)
    expect(m.ev).toEqual([{ ev: 'failed', code: 'helper', detail: 'exit 3' }, { ev: 'state', phase: 'idle', step: '' }])
  })
})
