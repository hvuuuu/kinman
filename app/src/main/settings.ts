import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { NAME, OLD_NAME } from '../shared/brand'
import type { Lang, Mode, Settings } from '../shared/types'

export function defaults(lang: Lang): Settings {
  return {
    lang, theme: 'system', name: NAME, modes: { video: 'auto', game: 'auto', portrait: 'auto' }, preset: 'auto', autoTier: 0,
    custom: { height: 1080, fps: 60, lowLatency: false },
    monitor: '', display: '', fullscreen: true, onTop: false, hud: false, keys: true, pin: false, pinEvery: false, pinId: '', autoUpdate: false, control: false, clipboard: false, barTip: true
  }
}

/** Chỉ nhận trường đúng kiểu, để file hỏng hay bản cũ không làm app chết. */
export function merge(base: Settings, raw: unknown): Settings {
  if (!raw || typeof raw !== 'object') return base
  const r = raw as Record<string, unknown>
  const out = { ...base, custom: { ...base.custom }, modes: { ...base.modes } }
  const oneOf = <T>(v: unknown, list: readonly T[], d: T): T => (list.includes(v as T) ? (v as T) : d)
  out.lang = oneOf(r.lang, ['vi', 'en'] as const, base.lang)
  out.theme = oneOf(r.theme, ['system', 'light', 'dark'] as const, base.theme)
  const MODES: readonly Mode[] = ['auto', 'fit', 'fill', 'stretch']
  // bản 0.3.0 trở về trước chỉ có một kiểu hình chung
  const own = (r.modes && typeof r.modes === 'object' ? r.modes : { video: r.mode, game: r.mode, portrait: r.mode }) as Record<string, unknown>
  for (const k of ['video', 'game', 'portrait'] as const) out.modes[k] = oneOf(own[k], MODES, base.modes[k])
  out.preset = oneOf(r.preset, ['auto', 'smooth', 'sharp', 'max', 'custom'] as const, base.preset)
  out.autoTier = oneOf(r.autoTier, [0, 1, 2] as const, base.autoTier as 0)
  if (typeof r.name === 'string') out.name = r.name.slice(0, 60)
  // người dùng không tự đặt tên thì đổi theo tên mới
  if (out.name === OLD_NAME || out.name.startsWith(`${OLD_NAME} (`)) out.name = NAME + out.name.slice(OLD_NAME.length)
  if (typeof r.monitor === 'string' && /^(\\\\\.\\DISPLAY\d+)?$/.test(r.monitor)) out.monitor = r.monitor
  if (typeof r.display === 'string' && /^(\d{3,5}x\d{3,5}@\d{2,3})?$/.test(r.display)) out.display = r.display
  for (const k of ['fullscreen', 'onTop', 'hud', 'keys', 'pin', 'pinEvery', 'autoUpdate', 'control', 'clipboard', 'barTip'] as const) if (typeof r[k] === 'boolean') out[k] = r[k] as boolean
  if (typeof r.pinId === 'string' && /^([0-9A-F]{2}:){5}[0-9A-F]{2}$/.test(r.pinId)) out.pinId = r.pinId
  if (r.custom && typeof r.custom === 'object') {
    const c = r.custom as Record<string, unknown>
    out.custom.height = oneOf(c.height, [720, 1080, 1440, 2160] as const, base.custom.height)
    out.custom.fps = oneOf(c.fps, [30, 60] as const, base.custom.fps)
    if (typeof c.lowLatency === 'boolean') out.custom.lowLatency = c.lowLatency
  }
  return out
}

export function load(file: string, lang: Lang): Settings {
  try { return merge(defaults(lang), existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null) } catch { return defaults(lang) }
}
export function save(file: string, s: Settings): void {
  try { writeFileSync(file + '.tmp', JSON.stringify(s, null, 2)); renameSync(file + '.tmp', file) } catch (e) { console.error('save settings', e) }
}
