import type { Mode, Monitor, Scene, Stats } from '../shared/types'

export type EngineEvent =
  | { ev: 'ready'; port: number }
  | { ev: 'monitors'; list: Monitor[] }
  | { ev: 'client'; name: string; model: string }
  | { ev: 'connections'; n: number }
  | { ev: 'pin'; code: string }
  /** iPhone chỉ gửi tiếng, không phản chiếu màn hình */
  | { ev: 'audio' }
  | { ev: 'stream'; on: boolean }
  /** nối được mà mấy giây rồi chưa khung nào lên màn; picture: khung đầu đã lên */
  | { ev: 'blank'; rx: number; decoded: number; waiting: number; dropped: number; states: string }
  | { ev: 'picture'; after: number }
  | { ev: 'video'; w: number; h: number; codec: string }
  | ({ ev: 'stats' } & Stats)
  | { ev: 'crop'; l: number; t: number; r: number; b: number }
  | { ev: 'mode'; scene: Scene; mode: Mode }
  | { ev: 'window'; visible: boolean; fullscreen: boolean; x: number; y: number; w: number; h: number }
  | { ev: 'key'; key: 'close' | 'stats' | 'keys' | 'lower' | 'control' }
  // việc trên cửa sổ hình khi đang điều khiển; x, y: 0..65535 trên khung iPhone w × h
  | { ev: 'touch'; t: 'down' | 'move' | 'up'; x: number; y: number; w: number; h: number }
  | { ev: 'wheel'; dx: number; dy: number; x: number; y: number; w: number; h: number }
  | { ev: 'keys'; usages: number[] }
  | { ev: 'action'; name: 'home' | 'back' | 'recents' }
  | { ev: 'focus'; on: boolean }
  | { ev: 'report'; data: Record<string, number> }
  | { ev: 'error'; code: string; detail: string }
  | { ev: 'demo-done'; frames: number }

/** Tách dòng từ stdout; sự kiện của engine có tiền tố `tag`, dòng khác là log. */
export class LineReader {
  private rest = ''
  constructor(
    private onEvent: (e: EngineEvent) => void,
    private onLog: (line: string) => void,
    private tag = '@KM ',
  ) {}

  push(chunk: string): void {
    const lines = (this.rest + chunk).split(/\r?\n/)
    this.rest = lines.pop() ?? ''
    for (const line of lines) {
      if (!line.startsWith(this.tag)) { if (line.trim()) this.onLog(line); continue }
      let e: EngineEvent
      try { e = JSON.parse(line.slice(this.tag.length)) as EngineEvent } catch { this.onLog(line); continue }
      this.onEvent(e)
    }
  }
}
