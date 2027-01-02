import { coverage, cropFor, place, SAMPLES } from '../shared/geometry'
import type { Mode, Sample, State } from '../shared/types'
import type { Text } from './i18n'

/** Màn hình vẽ đúng tỉ lệ, bên trong là khung iPhone và phần có hình. */
export function Stage({ s, t, sample, mode, da, small }: { s: State; t: Text; sample: Sample; mode: Mode; da: number; small: boolean }) {
  const live = s.phase === 'streaming' && s.stats && s.stats.w > 0 && !s.demo ? s.stats : null
  const d = SAMPLES[sample]
  const w = live ? live.w : d.w
  const h = live ? live.h : d.h
  const { crop, stretch } = live ?? cropFor(mode, d.w, d.h, d.bars, da)
  // khi đang chiếu thật, engine chỉ cho biết phần đã cắt
  const bars = live ? live.crop : d.bars
  const p = place(stretch, w, h, crop, da)
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`
  const cover = Math.round(coverage(stretch, w, h, crop, bars, da) * 100)
  return (
    <figure className={`stage${small ? ' small' : ''}`}>
      <div className="monitor" style={{ aspectRatio: String(da) }} role="img" aria-label={t.covered(cover)}>
        <div className="phone" style={{ left: pct(p.x), top: pct(p.y), width: pct(p.w), height: pct(p.h) }}>
          <div className="picture" style={{ left: pct(bars[0] / w), top: pct(bars[1] / h), right: pct(bars[2] / w), bottom: pct(bars[3] / h) }}>
            <i /><i /><i /><i /><i /><i /><i /><b />
          </div>
        </div>
      </div>
      <div className="stand" />
      <figcaption>{t.covered(cover)}</figcaption>
    </figure>
  )
}
