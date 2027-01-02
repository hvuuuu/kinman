"""Chạy engine đã đóng gói trên Windows (hoặc Wine), chụp màn hình và đo vùng có hình.
Dùng: python windows_check.py <thư mục engine> <thư mục samples> <thư mục kết quả>
Trên Linux: đặt BRIMCAST_WINE là lệnh gọi wine, và DISPLAY."""
import json, os, pathlib, queue, subprocess, sys, threading, time
from PIL import ImageGrab

eng, samples, out = (pathlib.Path(p).resolve() for p in sys.argv[1:4])
out.mkdir(parents=True, exist_ok=True)
WINE = os.environ.get("BRIMCAST_WINE")
W32 = (lambda p: "Z:" + str(p).replace("/", "\\")) if WINE else str       # đường dẫn kiểu Windows
plug = W32(eng / "lib/gstreamer-1.0")
env = {k: v for k, v in os.environ.items() if not k.upper().startswith(("GST_", "GIO_", "MSYS", "MINGW"))}
if not WINE: win = os.environ["SystemRoot"]; env["PATH"] = rf"{win}\System32;{win}"
env.update(LANG="vi_VN.UTF-8", GST_PLUGIN_PATH=plug, GST_PLUGIN_SYSTEM_PATH=plug, GST_PLUGIN_SCANNER=W32(eng / "bin/gst-plugin-scanner.exe"),
           GST_REGISTRY=W32(out / "registry.bin"), GST_DEBUG="2", GST_DEBUG_NO_COLOR="1")
exe = ([WINE] if WINE else []) + [str(eng / "bin/brimcast-engine.exe")]
NOWIN = {} if WINE else {"creationflags": 0x08000000}
fails = []
def check(ok, msg):
    print(("  dat  " if ok else "  LOI  ") + msg, flush=True)
    if not ok: fails.append(msg)

class Run:
    def __init__(self, name, *args):
        self.log = open(out / f"{name}.log", "w", encoding="utf-8"); self.ev = []; self.q = queue.Queue()
        self.p = subprocess.Popen([*exe, "-km", "-n", "Brimcast thử", "-nh", "-vs", "d3d11videosink", "-FPSdata", *args], stdin=subprocess.PIPE,
                                  stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env, cwd=eng / "bin", **NOWIN)
        threading.Thread(target=self.read, daemon=True).start()
    def read(self):
        for b in self.p.stdout:
            l = b.decode("utf-8", "replace").rstrip(); self.log.write(l + "\n"); self.log.flush()
            if l.startswith("@KM "): self.ev.append(json.loads(l[4:]))
    def send(self, l): self.p.stdin.write((l + "\n").encode()); self.p.stdin.flush()
    def last(self, ev): return next((e for e in reversed(self.ev) if e["ev"] == ev), None)
    def wait(self, f, t):
        end = time.time() + t
        while time.time() < end and self.p.poll() is None:
            if f(self): return True
            time.sleep(.1)
        return bool(f(self))
    def quit(self):
        t = time.time(); self.send("quit")
        try: rc = self.p.wait(8)
        except subprocess.TimeoutExpired: self.p.kill(); rc = "treo"
        return rc, time.time() - t

def bright_box(im):
    """Khung chữ nhật chứa mọi điểm không đen, theo tỉ lệ màn."""
    b = im.convert("L").point(lambda v: 255 if v > 40 else 0).getbbox()
    w, h = im.size
    return (0, 0, 0, 0) if not b else (b[0] / w, b[1] / h, b[2] / w, b[3] / h)
def soon(f, t=20):
    """Máy CI giải mã 4K H.265 bằng CPU nên chừng một giây mới lên một khung: đợi tới khi đúng, tối đa t giây."""
    end = time.time() + t
    while True:
        v = f()
        if v or time.time() > end: return v
        time.sleep(.5)
def shot(name):
    im = ImageGrab.grab(xdisplay=os.environ.get("DISPLAY")); im.save(out / f"{name}.png"); return im

# ---------- chuột và phím giả, để thử chế độ điều khiển iPhone ----------
if not WINE:
    import ctypes
    u32 = ctypes.windll.user32
    u32.SetProcessDpiAwarenessContext.argtypes = [ctypes.c_void_p]; u32.SetProcessDpiAwarenessContext(-4)
def mouse(flags, data=0): u32.mouse_event(flags, 0, 0, data & 0xFFFFFFFF, 0); time.sleep(.06)
def move(x, y): u32.SetCursorPos(int(x), int(y)); time.sleep(.06)
def press(scan, up=None, ext=False):
    for f in ((0, 2) if up is None else (2 if up else 0,)): u32.keybd_event(u32.MapVirtualKeyW(scan | (0xE000 if ext else 0), 3), scan, f | (1 if ext else 0), 0); time.sleep(.06)
def since(r, n, *kinds): time.sleep(.25); return [e for e in r.ev[n:] if e["ev"] in kinds]
def control_points(r, name, mode, box, frame, content):
    """Bấm vào những chỗ nhìn thấy trên ảnh chụp, iPhone phải nhận đúng chỗ đó trên khung của nó.
    box: vùng có hình trên màn (đo từ ảnh); content: vùng có hình trong khung iPhone."""
    l, t, rr, b = r.last("stats")["crop"]; w, h = frame
    seen = (max(content[0], l / w), max(content[1], t / h), min(content[2], 1 - rr / w), min(content[3], 1 - b / h))
    sw, sh = u32.GetSystemMetrics(0), u32.GetSystemMetrics(1); bad = []
    for fx, fy in ((.1, .1), (.5, .5), (.9, .2), (.25, .85)):
        move((box[0] + (box[2] - box[0]) * fx) * sw, (box[1] + (box[3] - box[1]) * fy) * sh); n = len(r.ev); mouse(2); mouse(4)
        got = since(r, n, "touch"); want = (seen[0] + (seen[2] - seen[0]) * fx, seen[1] + (seen[3] - seen[1]) * fy)
        if [e["t"] for e in got] != ["down", "up"] or any(abs(e["x"] / 65535 - want[0]) > .012 or abs(e["y"] / 65535 - want[1]) > .012 or (e["w"], e["h"]) != frame for e in got): bad.append((want, got))
    check(not bad, f"{name}/{mode}: bam dung cho tren iPhone {bad[:2]}")

m = subprocess.run([*exe, "-km-monitors"], env=env, capture_output=True, cwd=eng / "bin", timeout=60)
print(m.stdout.decode("utf-8", "replace")[:600], m.stderr.decode("utf-8", "replace")[:600], "rc", m.returncode)
mons = json.loads(next(l for l in m.stdout.decode("utf-8").splitlines() if l.startswith("@KM "))[4:])["list"]
check(m.returncode == 0 and len(mons) > 0 and mons[0]["w"] > 0, f"liet ke man hinh: {[(x['id'], x['w'], x['h'], x['hz'], len(x['modes'])) for x in mons]}")
W, H = mons[0]["w"], mons[0]["h"]; da = W / H
# ưu tiên một chế độ 16:9 để thử luôn phần đổi chế độ màn
check(mons[0]["home"] == [mons[0][k] for k in ("w", "h", "hz")], f"che do goc cua man: {mons[0]['home']}")
wide = sorted([x for x in mons[0]["modes"] if abs(x[0] / x[1] - 16 / 9) < .01], key=lambda x: -x[0] * x[1])
want = next((x for x in wide if x[1] == 1080), wide[0] if wide else None)
disp = f"{want[0]}x{want[1]}@{want[2]}" if want else "keep"
if want: da = want[0] / want[1]

def expect(cw, ch):         # hình cw×ch vừa khung màn da
    a = cw / ch; w, h = (1, da / a) if a > da else (a / da, 1)
    return ((1 - w) / 2, (1 - h) / 2, (1 + w) / 2, (1 + h) / 2)
def near(a, b, tol=.012): return all(abs(x - y) <= tol for x, y in zip(a, b))
def fmt(b): return "(" + ", ".join(f"{x:.3f}" for x in b) + ")"

CASES = [("video", ["-s", "1920x1080@60", "-fps", "60"], {"auto": (16, 9), "fit": (1572, 884), "fill": (16, 9)}),
         ("film", ["-s", "1920x1080@60", "-fps", "60"], {"auto": (1572, 658), "fill": (da, 1)}),
         ("full", ["-s", "1920x1080@60", "-fps", "60"], {"auto": (da, 1), "fill": (da, 1), "stretch": (da, 1)}),
         ("portrait", ["-s", "1920x1080@60", "-fps", "60"], {"auto": (498, 1080)}),
         ("video4k", ["-s", "3840x2160@60", "-fps", "60", "-h265"], {"auto": (16, 9)})]
# khung iPhone gửi, và phần có hình nằm giữa khung đó
FRAME = {"video": ((1920, 884), (1572, 884)), "film": ((1920, 884), (1572, 658)), "full": ((1920, 884), (1920, 884)), "portrait": ((498, 1080), (498, 1080))}
CASES += [CASES[-1]] * 2          # bộ giải mã H.265 từng kẹt hẳn, chừng hai lần thì một: chạy lại cho chắc
for name, args, modes in CASES:
    print(f"== {name}", flush=True)
    r = Run(name, *args, "-as", "0", "-kmo", "display", disp, "-kmo", "demo", W32(samples / f"{name}.kmv"))
    check(r.wait(lambda r: (r.last("stats") or {}).get("shown", 0) > 0, 40), "co hinh len man")
    if r.last("stats") is None or r.p.poll() is not None:
        print(f"   engine: {r.p.poll()}; log:\n" + "\n".join("   | " + l[:300] for l in (out / f"{name}.log").read_text("utf-8", "replace").splitlines()[-60:]), flush=True)
        if r.p.poll() is None: r.p.kill()
        continue
    r.wait(lambda r: any(e["ev"] == "crop" for e in r.ev), 6)
    for mode, size in modes.items():
        r.send(f"mode {mode}"); time.sleep(2.5)
        exp = expect(*size)
        if name in ("video", "film") and mode == "fit": exp = expect(1920, 884); x = (1920 - 1572) / 2 / 1920; w = exp[2] - exp[0]; exp = (exp[0] + x * w, exp[1], exp[2] - x * w, exp[3])
        def look(): global im, b; im = shot(f"{name}-{mode}"); b = bright_box(im); return near(b, exp)
        check(soon(look), f"{name}/{mode}: hinh o {fmt(b)}, can {fmt(exp)}, anh {im.size}")
        if not WINE and name in FRAME:
            (fw, fh), (cw, ch) = FRAME[name]; r.send("control 1"); time.sleep(.2)
            control_points(r, name, mode, b, (fw, fh), ((1 - cw / fw) / 2, (1 - ch / fh) / 2, (1 + cw / fw) / 2, (1 + ch / fh) / 2)); r.send("control 0")
    if name == "full":
        r.send("mode auto"); ok = soon(lambda: r.last("stats")["mode"] == "auto" and r.last("stats")["stretch"] and r.last("stats")["crop"] == [0, 0, 0, 0]); check(ok, f"game khong bi cat mep: {r.last('stats')['crop']}")
    scene = {"full": "game", "portrait": "portrait"}.get(name, "video")
    ok = soon(lambda: r.last("stats")["scene"] == scene); s = r.last("stats"); check(ok, f"nhan ra tinh huong {s['scene']}, can {scene}")
    r.send("mode auto"); other = "video" if scene == "game" else "game"      # kiểu hình của tình huống khác không được ảnh hưởng
    r.send(f"mode-{other} stretch"); time.sleep(1.5); s = r.last("stats"); check(s["mode"] == "auto", f"kieu hinh lan sang tinh huong khac: {s['mode']}")
    r.send(f"mode-{scene} fit"); ok = soon(lambda: r.last("stats")["mode"] == "fit" and r.last("stats")["crop"] == [0, 0, 0, 0]); s = r.last("stats"); check(ok, f"kieu hinh rieng cho {scene}: {s['mode']} {s['crop']}")
    if not ok: print("  ", r.last("video"), "\n   moi giay (giai ma, hien, cho):", [(e["decoded"], round(e["shown"]), e["waiting"]) for e in r.ev if e["ev"] == "stats"], "\n" + "\n".join("   | " + l[:250] for l in (out / f"{name}.log").read_text("utf-8", "replace").splitlines() if not l.startswith("@KM"))[-6000:], flush=True)
    s = r.last("stats"); print("  ", s, r.last("window"))
    check(r.p.poll() is None, "engine van song")
    last = [e["decoded"] for e in r.ev if e["ev"] == "stats"][-3:]; check(any(last), f"bo giai ma con chay: {last}")
    rc, dt = r.quit(); check(rc == 0, f"thoat {rc} sau {dt:.1f}s"); time.sleep(1.2)
    now = shot("restored").size; check(now == (W, H), f"tra lai che do man: {now}")

print("== cua so, tieng, mang", flush=True)
r = Run("idle", "-s", "1920x1080@60")           # như lúc chờ iPhone thật, có bật tiếng
check(r.wait(lambda r: r.last("ready"), 30), "san sang nhan iPhone"); port = (r.last("ready") or {}).get("port")
import urllib.request, socket
try:
    c = socket.create_connection(("127.0.0.1", port), 5)
    c.sendall(b"GET /info RTSP/1.0\r\nCSeq: 1\r\nContent-Length: 0\r\nUser-Agent: AirPlay/935\r\n\r\n"); c.settimeout(5)
    a = c.recv(4096); check(b"200 OK" in a, f"tra loi /info: {a[:60]!r}")
except Exception as e: check(False, f"ket noi AirPlay: {e}")
rc, dt = r.quit(); check(rc == 0, f"thoat {rc} sau {dt:.1f}s")

# mở lại app mà đổi cổng thì iPhone còn nhớ cổng cũ, lần nối đầu sẽ lỗi
again = Run("port-again", "-s", "1920x1080@60", "-as", "0"); again.wait(lambda r: r.last("ready"), 30)
check((again.last("ready") or {}).get("port") == port, f"mo lai van giu cong {port}: {again.last('ready')}")
busy = Run("port-busy", "-s", "1920x1080@60", "-as", "0"); busy.wait(lambda r: r.last("ready"), 30); other = (busy.last("ready") or {}).get("port")
try: socket.create_connection(("127.0.0.1", other), 5).close(); ok = other != port
except Exception: ok = False
check(ok, f"cong {port} ban thi lay cong khac: {other}"); busy.quit(); again.quit()

# iPhone nối được mà màn đen mãi: gói đầu không có giờ, trả lời giờ chậm, hay giờ gói mã lệch gói hình
print("== hinh dau tien", flush=True)
lib = os.environ.get("BRIMCAST_PLAYFAIR")
if not lib: check(WINE is not None, "thieu BRIMCAST_PLAYFAIR, khong thu duoc iPhone gia")
else:
    from fake_iphone import Phone as Fake
    for name, kw in (("first", {}), ("first-report", {"report_first": .9, "ntp_after": .5}), ("first-skew", {"skew": 5})):
        r = Run(name, "-s", "1920x1080@60", "-h265", "-as", "0"); p = None
        try:
            r.wait(lambda r: r.last("ready"), 30)
            p = Fake("127.0.0.1", r.last("ready")["port"], lib, **kw); p.mirror(str(samples / "portrait.kmv"))
            r.wait(lambda r: r.last("picture"), 15); check(bool(r.last("picture")), f"{name}: {r.last('picture') or r.last('blank') or r.last('stats')}")
            time.sleep(2); s = r.last("stats") or {}; check(s.get("shown", 0) > 5 and s.get("waiting", 99) < 30, f"{name}: hinh chay tiep {s}")
            p.end_mirror(); p.close()
        except (Exception, SystemExit) as e: check(False, f"{name}: {e!r}")
        r.quit()

print("== ma PIN", flush=True)
from pin_check import MAC, check_again, check_pin
reg = out / "mã pin" / "pin.txt"; reg.parent.mkdir(exist_ok=True); reg.write_bytes(b"")     # app cũng tạo sẵn file rỗng
pin_args = ("-s", "1920x1080@60", "-hls", "-as", "0", "-m", MAC, "-pin", "-reg", W32(reg)); p = None
for name in ("pin", "pin-again"):
    r = Run(name, *pin_args); check(r.wait(lambda r: r.last("ready"), 30), "san sang, co ma PIN"); port = (r.last("ready") or {}).get("port")
    try:
        if p: check_again(p, port, check)
        else: p = check_pin(port, lambda: (r.last("pin") or {}).get("code"), reg, lambda: r.p.poll() is None, check)
    except Exception as e: check(False, f"ma PIN: {e!r}")
    rc, dt = r.quit(); check(rc == 0, f"thoat {rc} sau {dt:.1f}s")

r = Run("window", "-as", "0", "-kmo", "fullscreen", "0", "-kmo", "demo", W32(samples / "video.kmv"))
r.wait(lambda r: any(e["ev"] == "crop" for e in r.ev), 30); time.sleep(1); shot("windowed")
w = r.last("window"); check(bool(w) and not w["fullscreen"] and w["w"] < W, f"che do cua so: {w}")
r.send("fullscreen 1"); time.sleep(1.5); w = r.last("window"); check(w["fullscreen"] and w["w"] == W and w["h"] == H, f"bat toan man hinh: {w}")
if not WINE:
    print("== dieu khien iPhone", flush=True)
    vx, vy = W // 2, H // 2; move(vx, vy)
    n = len(r.ev); mouse(2); mouse(4); press(0x32); press(0x42)
    got = [(e["ev"], e.get("key")) for e in since(r, n, "touch", "keys", "mode", "key")]; check(got == [("mode", None), ("key", "control")], f"chua bat: phim M, F8 van cua Brimcast: {got}")
    r.send("mode auto"); r.send("control 1"); time.sleep(.3)
    n = len(r.ev); mouse(2)
    for i in range(1, 11): move(vx, vy - i * 20)
    mouse(4); got = since(r, n, "touch"); ys = [e["y"] for e in got]
    check(len(got) > 5 and got[0]["t"] == "down" and got[-1]["t"] == "up" and all(e["t"] == "move" for e in got[1:-1]) and ys == sorted(ys, reverse=True), f"keo chuot: {[(e['t'], e['y']) for e in got]}")
    n = len(r.ev); mouse(2); mouse(4); mouse(2); mouse(4); got = [e["t"] for e in since(r, n, "touch", "window")]; check(got == ["down", "up"] * 2, f"bam hai lan la hai lan cham: {got}")
    n = len(r.ev); mouse(8); mouse(16); mouse(32); mouse(64); mouse(128, 1); mouse(256, 1); got = [e["name"] for e in since(r, n, "action")]; check(got == ["home", "recents", "back"], f"nut chuot: {got}")
    n = len(r.ev); mouse(0x800, -120); mouse(0x1000, 120); got = [(e["dx"], e["dy"]) for e in since(r, n, "wheel")]; check(got == [(0, -120), (120, 0)], f"lan chuot: {got}")
    n = len(r.ev); press(0x1D, False); press(0x2E); press(0x1D, True); press(0x48, ext=True); press(0x32); press(0x01); press(0x38, False); press(0x1E); press(0x38, True)
    got = [e["usages"] for e in since(r, n, "keys", "mode")]; check(got == [[227], [6, 227], [227], [], [82], [], [16], [], [41], [], [226], [4, 226], [226], []], f"phim: {got}")
    check(r.last("window")["fullscreen"], "Esc gui sang iPhone, khong thu nho hinh")
    n = len(r.ev); press(0x1E, False); mouse(2); r.send("control 0"); got = [e.get("t", e.get("usages")) for e in since(r, n, "keys", "touch")]; check(got == [[4], "down", "up", []], f"tat giua chung thi nha het: {got}"); mouse(4); press(0x1E, True)
    r.send("control 1"); time.sleep(.3); n = len(r.ev); press(0x42); press(0x57); time.sleep(1); got = [e["key"] for e in since(r, n, "key")]; check(got == ["control"] and not r.last("window")["fullscreen"], f"F8, F11 van cua Brimcast: {got}")
    press(0x57); time.sleep(1); check(r.last("window")["fullscreen"], "F11 bat lai toan man hinh")
    for st, name in (("1", "iPhone"), ("2", "Windows")):     # phím của app phải làm cùng một việc ở cả hai chế độ
        r.send(f"control {st}"); time.sleep(.3); n = len(r.ev)
        for k in (0x3B, 0x3C, 0x3F, 0x42, 0x3D): press(k)
        got = [e.get("key", e["ev"]) for e in since(r, n, "key", "mode", "keys", "touch")]; check(got == ["keys", "stats", "lower", "control", "mode"], f"F1 F2 F5 F8 F3 khi chuot phim o {name}: {got}")
    n = len(r.ev); [press(k) for k in (0x1F, 0x23, 0x32, 0x21, 0x13, 0x01)]; mouse(2); mouse(4); mouse(2); mouse(4); got = [e["ev"] for e in since(r, n, "key", "mode", "keys", "touch", "window")]; check(not got, f"chuot phim o Windows: phim chu, Esc, bam dup khong doi gi: {got}")
    r.send("mode auto")
# app chết đột ngột: engine phải tự thoát theo
r.p.stdin.close()
try: check(r.p.wait(8) == 0, "tu thoat khi app dong")
except subprocess.TimeoutExpired: r.p.kill(); check(False, "engine con chay sau khi app dong")

print(f"\n{len(fails)} loi"); [print(" -", f) for f in fails]
sys.exit(bool(fails))
