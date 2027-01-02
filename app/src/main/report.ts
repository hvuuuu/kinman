import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'

/**
 * Nhật ký ghi có xoay vòng: đầy thì đẩy sang file .prev, nên phần mới nhất (lúc lỗi) luôn còn.
 * Giữ thêm vài lần mở app trước, vì hay phải mở lại app, thử lại vài lần rồi mới báo lỗi được.
 */
const KEEP = 5
export function rotate(file: string, header: string): void {
  for (let n = KEEP; n > 1; n--) try { if (existsSync(prevOf(file, n - 1))) renameSync(prevOf(file, n - 1), prevOf(file, n)) } catch { /* mất một phần cũ thì thôi */ }
  try { if (existsSync(file)) renameSync(file, prevOf(file)) } catch { /* đang bị chương trình khác mở: ghi đè luôn */ }
  try { writeFileSync(file, `${header}\n`) } catch { /* đĩa đầy: bỏ qua */ }
}
/** n = 1: lần ngay trước */
export const prevOf = (file: string, n = 1): string => file.replace(/\.log$/, n > 1 ? `.prev${n}.log` : '.prev.log')

/** Bỏ những thứ nhận ra được người dùng, vì trang báo lỗi là công khai. */
export function redact(text: string, names: string[] = []): string {
  const found = [...text.matchAll(/"ev":"client","name":"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1]!)
  const plain = found.map((n) => { try { return JSON.parse(`"${n}"`) as string } catch { return n } })
  const all = [...new Set([...names, ...found, ...plain])].filter((n) => n.trim().length > 1).sort((a, b) => b.length - a.length)
  let t = text
  for (const n of all) t = t.replace(new RegExp(`(?<![\\p{L}\\p{N}])${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}])`, 'gu'), '<tên>')
  return t
    .replace(/(ENTER PIN = )"\d+"/g, '$1"<mã>"')
    .replace(/([\\/]+(?:Users|home)[\\/]+)[^\\/\r\n"']+/gi, '$1<tên>')
    .replace(/\b([a-z]+):\/\/([^\s/"'<>]+)[^\s"'<>]*/gi, '$1://$2/…')
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}\b/g, '<ip>')
    .replace(/(?<![\w:])[0-9a-f]{1,4}(?::[0-9a-f]{0,4}){3,7}(?![\w:])/gi, '<địa chỉ>')
    .replace(/(\bdevice_?id\s*=\s*)(?:<[^>\n]*>|[^\s,]+)/gi, '$1<mã>')
    .replace(/(?<![A-Za-z0-9+/])[A-Za-z0-9+/]{43}=/g, '<mã>')
    .replace(/\b[0-9a-f]{24,}\b/gi, '<mã>')
    // phần điều khiển: mã máy iPhone (UDID), mã phiên, số ECID, số máy, và tên iPhone trong mạng nội bộ
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{16}\b/gi, '<mã>')
    .replace(/\b[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\b/gi, '<mã>')
    .replace(/((?:ecid|serial_?number|unique_?(?:device_?id|chip_?id)|udid|identifier|imei|phone_?number)["']?\s*[=:]\s*["']?)[^\s,"'})\]]+/gi, '$1<mã>')
    .replace(/\b\d{13,}\b/g, '<mã>')
    .replace(/(?<![\p{L}\p{N}_-])[\p{L}\p{N}_-]+(?=\.local\b)/giu, '<tên>')
}

/** extra: nhật ký của phần khác (điều khiển iPhone), cũ trước mới sau; chưa dùng tới thì không có file. */
export function buildReport(logFile: string, info: string[], names: string[], extra: string[] = []): string {
  const read = (f: string): string => { try { return readFileSync(f, 'utf8') } catch { return '' } }
  const older = Array.from({ length: KEEP - 1 }, (_, i) => KEEP - i).flatMap((n) => { const t = read(prevOf(logFile, n)); return t ? [`===== Trước đó ${n} lần / ${n} runs ago =====`, t] : [] })
  // tên iPhone chỉ được ghi một lần lúc kết nối, nên lọc cả hai phần cùng lúc
  const more = extra.map(read).filter((t) => t.trim()).join('')
  return redact([...info, '', ...older, '===== Lần trước / Previous =====', read(prevOf(logFile)), '===== Lần này / Current =====', read(logFile), ...(more ? ['===== Điều khiển / Control =====', more] : [])].join('\r\n'), names)
}
