import { NAME } from '../shared/brand'
import { randomBytes } from 'node:crypto'
import type { Monitor, Settings } from '../shared/types'

export interface Quality { height: number; fps: number; lowLatency: boolean }

export const TIERS: Quality[] = [
  { height: 2160, fps: 60, lowLatency: false },
  { height: 1080, fps: 60, lowLatency: false },
  { height: 1080, fps: 30, lowLatency: false }
]

/** Độ cao lớn nhất mà màn đang chọn hiện được. */
export function maxHeight(m: Monitor | undefined): number {
  if (!m) return 2160
  return Math.max(m.h, ...m.modes.map((x) => x[1]))
}

/** Bậc thấp nhất của "Tự động" có ích cho màn này: màn 1080p thì khỏi xin 4K. */
export function effectiveTier(s: Settings, m: Monitor | undefined): number {
  const floor = maxHeight(m) >= 1440 ? 0 : 1
  return Math.min(TIERS.length - 1, Math.max(floor, s.autoTier))
}

/** Mỗi lần mở app, "Tự động" thử lên lại một bậc: wifi yếu một lần không được giữ mức thấp mãi. */
export const climb = (tier: number): number => Math.max(0, tier - 1)

export function qualityFor(s: Settings, m: Monitor | undefined): Quality {
  switch (s.preset) {
    case 'smooth': return { height: 1080, fps: 60, lowLatency: true }
    case 'sharp': return { height: 2160, fps: 30, lowLatency: false }
    case 'max': return { height: 2160, fps: 60, lowLatency: false }
    case 'custom': return s.custom
    default: return TIERS[effectiveTier(s, m)]!
  }
}

/** Địa chỉ giả cho lúc bật mã PIN. iPhone nhớ máy đã ghép theo địa chỉ, nên địa chỉ mới là bị hỏi mã lại từ đầu. */
export function newPinId(): string {
  const b = randomBytes(6)
  b[0] = (b[0]! & 0xfc) | 2      // địa chỉ tự đặt, không phải của nhà sản xuất nào
  return [...b].map((x) => x.toString(16).padStart(2, '0').toUpperCase()).join(':')
}

/** Tham số cần khởi động lại engine mới đổi được. pinFile: danh sách iPhone đã nhập đúng mã. */
export function sessionArgs(s: Settings, m: Monitor | undefined, pinFile = ''): string[] {
  const q = qualityFor(s, m)
  const width = Math.round((q.height * 16) / 9)
  // iPhone không gửi quá 60 fps qua AirPlay dù xin 120: đã đo với iPhone 16 Pro Max, iOS 27, màn 240 Hz
  const a = ['-n', cleanName(s.name), '-nh', '-s', `${width}x${q.height}@60`, '-fps', String(q.fps), '-FPSdata', '-nofreeze']
  // iPhone chỉ gửi trên 1080p bằng H.265
  if (q.height > 1080) a.push('-h265')
  if (q.lowLatency) a.push('-vsync', 'no')
  // thiếu -reg thì UxPlay cho qua cả máy chưa từng nhập mã
  if (s.pin && s.pinId && pinFile) a.push('-m', s.pinId, '-pin', '-reg', pinFile)
  return a
}

/** Tham số đổi được ngay khi đang chiếu. */
export function liveOptions(s: Settings): [string, string][] {
  return [
    ['mode-video', s.modes.video],
    ['mode-game', s.modes.game],
    ['mode-portrait', s.modes.portrait],
    ['monitor', s.monitor],
    ['display', s.display || 'keep'],
    ['ontop', s.onTop ? '1' : '0'],
    ['fullscreen', s.fullscreen ? '1' : '0']
  ]
}

export function cleanName(n: string): string {
  // tên không được bắt đầu bằng "-" (engine tưởng là tham số) và tối đa 63 byte trong mDNS
  let v = n.replace(/[\u0000-\u001f"]/g, '').replace(/^[-\s]+/, '').trim()
  while (new TextEncoder().encode(v).length > 50) v = v.slice(0, -1)
  return v || NAME
}
