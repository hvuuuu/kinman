import type { Mode, Sample, Scene, State } from './types'

export interface Rect { x: number; y: number; w: number; h: number }
type Crop = [l: number, t: number, r: number, b: number]

/** Khung iPhone 16 Pro Max và phần có hình bên trong, cho hình minh hoạ lúc chưa kết nối. */
export const SAMPLES: Record<Sample, { w: number; h: number; bars: Crop }> = {
  video: { w: 2868, h: 1320, bars: [261, 0, 261, 0] },
  film: { w: 2868, h: 1320, bars: [261, 169, 261, 169] },
  full: { w: 2868, h: 1320, bars: [0, 0, 0, 0] },
  portrait: { w: 1320, h: 2868, bars: [0, 0, 0, 0] }
}

export const SCENE_OF: Record<Sample, Scene> = { video: 'video', film: 'video', full: 'game', portrait: 'portrait' }

/** iPhone xoay ngang trên màn 16:9 cần kéo 1,22 */
const GAME_STRETCH = 1.25
const EDGE = 0.06

/** Cùng quy tắc với km_crop_for trong engine; khung xoay ngang không có viền là game hoặc app. */
export function cropFor(mode: Mode, w: number, h: number, bars: Crop, da: number): { crop: Crop; stretch: boolean } {
  if (mode === 'fit') return { crop: [0, 0, 0, 0], stretch: false }
  let [l, t, r, b] = bars
  const stretch = mode === 'stretch'
  const cw = w - l - r
  const ch = h - t - b
  const a = cw / ch
  const same = a < 1 === da < 1
  const over = a > da ? a / da : da / a
  const keep = 1 - 2 * EDGE
  const game = w > h && bars.every((v) => v === 0)
  if (same && mode === 'auto' && game) return { crop: [0, 0, 0, 0], stretch: over <= GAME_STRETCH }
  if (same && (mode === 'fill' || (mode === 'auto' && over * keep <= 1))) {
    if (a > da) { const x = (cw - ch * da) / 2; l += x; r += x }
    else { const x = (ch - cw / da) / 2; t += x; b += x }
  }
  return { crop: [l, t, r, b], stretch }
}

/** Vị trí cả khung iPhone (kể cả phần bị cắt) trên màn, tính theo tỉ lệ 0..1 của màn. */
export function place(stretch: boolean, w: number, h: number, crop: Crop, da: number): Rect {
  const [l, t, r, b] = crop
  const vw = w - l - r
  const vh = h - t - b
  const a = vw / vh
  let W = 1
  let H = 1
  if (!stretch) { if (a > da) H = da / a; else W = a / da }
  const sx = W / vw
  const sy = H / vh
  return { x: (1 - W) / 2 - l * sx, y: (1 - H) / 2 - t * sy, w: w * sx, h: h * sy }
}

/** Đang dùng điều khiển: thanh Menu luôn hiện trên hình, phím chữ không được đổi gì trong app */
export const controlInUse = (s: State): boolean => s.phase === 'streaming' && !s.demo && s.control.available && s.settings.control && s.control.phone !== null

/** Thanh nhỏ nằm trong viền đen bên phải nếu đủ chỗ, không thì giữa mép trên. Kết quả theo cỡ cửa sổ hình. */
export function barPlace(s: State['stats'], W: number, H: number, w: number, scale = 1): { x: number; y: number } {
  const side = s?.w && s.h ? W * place(s.stretch, s.w, s.h, s.crop, W / H).x : 0
  return side >= 356 * scale ? { x: Math.round(W - w - 16), y: 16 } : { x: Math.round((W - w) / 2), y: 0 }
}

/** Phần màn hình có hình, 0..1 */
export function coverage(stretch: boolean, w: number, h: number, crop: Crop, bars: Crop, da: number): number {
  const p = place(stretch, w, h, crop, da)
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const x0 = clamp(p.x + (bars[0] / w) * p.w)
  const x1 = clamp(p.x + p.w - (bars[2] / w) * p.w)
  const y0 = clamp(p.y + (bars[1] / h) * p.h)
  const y1 = clamp(p.y + p.h - (bars[3] / h) * p.h)
  return (x1 - x0) * (y1 - y0)
}

/** Chữ trên hình to theo cửa sổ hình: màn 1920 trở xuống giữ nguyên, lớn hơn thì phóng dần, tối đa gấp đôi. */
export const overlayScale = (W: number): number => Math.round(Math.min(2, Math.max(1, W / 1920)) * 100) / 100
