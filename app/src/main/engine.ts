import { type ChildProcessWithoutNullStreams, execFile, spawn } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Monitor } from '../shared/types'
import { type EngineEvent, LineReader } from './protocol'

export interface EngineOptions { dir: string; registry: string; lang: string; onEvent(e: EngineEvent): void; onLog(l: string): void; onExit(code: number | null, expected: boolean): void }

export class Engine {
  private child: ChildProcessWithoutNullStreams | null = null
  private stopping = new WeakSet<ChildProcessWithoutNullStreams>()
  private queue: Promise<void> = Promise.resolve()

  constructor(private o: EngineOptions) {}

  get exe(): string { return join(this.o.dir, 'bin', process.platform === 'win32' ? 'brimcast-engine.exe' : 'brimcast-engine') }
  get installed(): boolean { return existsSync(this.exe) }

  private env(): NodeJS.ProcessEnv {
    const plugins = join(this.o.dir, 'lib', 'gstreamer-1.0')
    const env: NodeJS.ProcessEnv = { ...process.env, LANG: this.o.lang === 'vi' ? 'vi_VN.UTF-8' : 'en_US.UTF-8', GST_REGISTRY: this.o.registry }
    delete env.LANGUAGE; delete env.LC_ALL; delete env.LC_MESSAGES; delete env.UXPLAYRC
    if (existsSync(plugins)) {
      // chỉ dùng GStreamer đi kèm, không lẫn với bản khác trong máy
      env.GST_PLUGIN_PATH = plugins; env.GST_PLUGIN_SYSTEM_PATH = plugins
      env.GST_PLUGIN_PATH_1_0 = plugins; env.GST_PLUGIN_SYSTEM_PATH_1_0 = plugins
      env.GST_PLUGIN_SCANNER = join(this.o.dir, 'bin', 'gst-plugin-scanner.exe')
      env.GST_PLUGIN_SCANNER_1_0 = env.GST_PLUGIN_SCANNER
    }
    return env
  }

  monitors(): Promise<Monitor[]> {
    return new Promise((done) => {
      execFile(this.exe, ['-km-monitors'], { env: this.env(), windowsHide: true, timeout: 15000 }, (_e, out) => {
        let list: Monitor[] = []
        new LineReader((e) => { if (e.ev === 'monitors') list = e.list }, () => {}).push(`${out ?? ''}\n`)
        done(list)
      })
    })
  }

  /** Khởi động lại theo thứ tự: bản cũ thoát hẳn rồi bản mới mới chạy, tránh hai tên trùng nhau trên iPhone. */
  start(args: string[], live: [string, string][]): Promise<void> {
    return (this.queue = this.queue.then(async () => {
      await this.stopNow()
      // mã riêng của lần chạy này, nằm trong tiền tố của mỗi sự kiện
      const token = randomBytes(8).toString('hex')
      const all = ['-km', '-vs', process.platform === 'win32' ? 'd3d11videosink' : 'ximagesink', '-kmo', 'token', token, ...args]
      for (const [k, v] of live) if (v !== '') all.push('-kmo', k, v)
      this.o.onLog(`> ${all.join(' ').replace(token, '…')}`)
      const c = spawn(this.exe, all, { env: this.env(), windowsHide: true, cwd: join(this.o.dir, 'bin') })
      this.child = c
      c.stdout.setEncoding('utf8'); c.stderr.setEncoding('utf8')
      const r = new LineReader((e) => { if (this.child === c) this.o.onEvent(e) }, this.o.onLog, `@KM${token} `)
      c.stdout.on('data', (d: string) => r.push(d))
      c.stderr.on('data', (d: string) => { for (const l of d.split(/\r?\n/)) if (l.trim()) this.o.onLog(l) })
      c.stdin.on('error', () => {})
      let ended = false
      const end = (code: number | null) => {
        if (ended) return
        ended = true
        if (this.child === c) this.child = null
        this.o.onExit(code, this.stopping.has(c))
      }
      c.on('error', (e) => { this.o.onLog(String(e)); end(-1) })
      c.on('exit', end)
    }))
  }

  send(cmd: string, arg = ''): void { this.child?.stdin.write(`${cmd} ${arg}\n`) }

  /** Tắt ngang; onExit sẽ coi là lỗi và app khởi động lại. */
  kill(): void {
    const pid = this.child?.pid
    // trên Windows phải tắt cả tiến trình con (bộ quét plugin), nếu không nó treo lại mãi
    if (pid && process.platform === 'win32') execFile('taskkill', ['/pid', String(pid), '/T', '/F'], { windowsHide: true }, () => this.child?.pid === pid && this.child.kill('SIGKILL'))
    else this.child?.kill('SIGKILL')
  }

  stop(): Promise<void> { return (this.queue = this.queue.then(() => this.stopNow())) }

  private stopNow(): Promise<void> {
    const c = this.child
    if (!c || c.exitCode !== null) return Promise.resolve()
    this.stopping.add(c)
    return new Promise((done) => {
      const kill = setTimeout(() => c.kill('SIGKILL'), 3000)
      c.once('exit', () => { clearTimeout(kill); done() })
      c.stdin.end('quit\n')
    })
  }
}
