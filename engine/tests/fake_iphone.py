#!/usr/bin/env python3
"""iPhone giả: tìm máy qua mDNS, bắt tay mã hoá rồi phát một file .kmv đúng giao thức AirPlay mirroring.
Dùng: fake_iphone.py <file.kmv> [--host IP --port N] [--name "Brimcast"] [--seconds 10] --playfair <libplayfair.so>
Chỉ để test engine. libplayfair.so dịch từ lib/playfair của UxPlay: gcc -shared -fPIC -O2 -o libplayfair.so lib/playfair/*.c."""
import argparse, ctypes, hashlib, os, pathlib, plistlib, socket, struct, sys, threading, time
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey, Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from cryptography.hazmat.primitives.ciphers import Cipher, algorithms, modes

pub = lambda k: k.public_key().public_bytes(Encoding.Raw, PublicFormat.Raw)
ctr = lambda k, iv: Cipher(algorithms.AES(k), modes.CTR(iv)).encryptor()
sha = lambda *p: hashlib.sha512(b"".join(p)).digest()
def step(s): print("  dat  " + s, flush=True)

# ---------- mDNS ----------
def dns_name(b, o):
    out, jumped = [], None
    while True:
        n = b[o]
        if n & 0xC0 == 0xC0:
            jumped = jumped or o + 2; o = (n & 0x3F) << 8 | b[o + 1]; continue
        o += 1
        if not n: return ".".join(out), jumped or o
        out.append(b[o:o + n].decode("utf-8", "replace")); o += n
def discover(want, timeout=8):
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); s.setsockopt(socket.IPPROTO_IP, socket.IP_MULTICAST_TTL, 255); s.settimeout(1)
    q = lambda name, t: struct.pack(">6H", 0, 0, 1, 0, 0, 0) + b"".join(bytes([len(x)]) + x for x in name) + b"\0" + struct.pack(">HH", t, 0x8001)
    end = time.time() + timeout; found = {}
    while time.time() < end:
        s.sendto(q([b"_airplay", b"_tcp", b"local"], 12), ("224.0.0.251", 5353))
        try:
            while True:
                b, addr = s.recvfrom(9000); qd, an, ns, ar = struct.unpack(">4H", b[4:12]); o = 12
                for _ in range(qd): o = dns_name(b, o)[1] + 4
                for _ in range(an + ns + ar):
                    name, o = dns_name(b, o); t, _c, _ttl, ln = struct.unpack(">HHIH", b[o:o + 10]); o += 10
                    if t == 33: found[name] = (addr[0], struct.unpack(">H", b[o + 4:o + 6])[0])
                    o += ln
        except socket.timeout: pass
        for n, a in found.items():
            if n.startswith(want) and "_airplay" in n: return n, a
    raise SystemExit(f"khong thay may nao ten {want!r}; thay {list(found)}")

class Rtsp:
    def __init__(self, host, port): self.s = socket.create_connection((host, port), 10); self.n = 0; self.lock = threading.Lock(); self.buf = b""
    def __call__(self, method, path, body=b"", ctype="application/octet-stream"):
        with self.lock:
            self.n += 1
            h = f"{method} {path} RTSP/1.0\r\nCSeq: {self.n}\r\nUser-Agent: AirPlay/860.7.1\r\nDACP-ID: 1234567890ABCDEF\r\nActive-Remote: 123456\r\n"
            h += f"Content-Length: {len(body)}\r\n" + (f"Content-Type: {ctype}\r\n" if body else "") + "\r\n"
            self.s.sendall(h.encode() + body)
            while b"\r\n\r\n" not in self.buf: self.more()
            head, self.buf = self.buf.split(b"\r\n\r\n", 1)
            ln = next((int(x.split(b":")[1]) for x in head.split(b"\r\n") if x.lower().startswith(b"content-length")), 0)
            while len(self.buf) < ln: self.more()
            r, self.buf = self.buf[:ln], self.buf[ln:]
            if b" 200 " not in head.split(b"\r\n")[0] + b" ": raise SystemExit(f"LOI {method} {path}: {head[:80]!r}")
            return r
    def more(self):
        d = self.s.recv(65536)
        if not d: raise SystemExit("LOI: may nhan ngat ket noi")
        self.buf += d

def clock(): return time.monotonic() + 1000.0
def q32(t, base=0): return int((t + base) * (1 << 32)) & (1 << 64) - 1
def ntp_server(sock, seen, after=0):
    ready = time.time() + after
    while True:
        try: d, a = sock.recvfrom(256)
        except OSError: return
        if len(d) < 32 or time.time() < ready: continue
        n = struct.pack(">Q", q32(clock(), 2208988800)); seen.append(1)
        sock.sendto(b"\x80\xd3\x00\x07\0\0\0\0" + d[24:32] + n + n, a)

def nals(au):
    i, out = 0, []
    while True:
        j = au.find(b"\0\0\1", i)
        if j < 0: break
        k = au.find(b"\0\0\1", j + 3); e = len(au) if k < 0 else (k - 1 if au[k - 1] == 0 else k)
        out.append(au[j + 3:e]); i = e if k >= 0 else len(au)
    return out

class Phone:
    """Một phiên AirPlay: phản chiếu, và chuyển sang phát thẳng kiểu YouTube rồi quay lại."""
    U, B = "rtsp://x/1", "application/x-apple-binary-plist"
    def __init__(self, host, port, playfair, ntp_after=0, report_first=0, skew=0):
        """ntp_after: bao lâu mới trả lời giờ; report_first: gửi báo cáo không có giờ rồi chờ chừng đó mới có hình; skew: giờ gói mã lệch gói hình"""
        self.host, self.port, self.report_first, self.skew = host, port, report_first, skew
        r = self.r = Rtsp(host, port)
        self.info = plistlib.loads(r("GET", "/info"))
        # pair-setup / pair-verify
        ed, ec = Ed25519PrivateKey.generate(), X25519PrivateKey.generate()
        server_ed = r("POST", "/pair-setup", pub(ed)); assert len(server_ed) == 32
        x = r("POST", "/pair-verify", b"\1\0\0\0" + pub(ec) + pub(ed)); server_ec, enc = x[:32], x[32:]
        secret = ec.exchange(X25519PublicKey.from_public_bytes(server_ec))
        c = ctr(sha(b"Pair-Verify-AES-Key", secret)[:16], sha(b"Pair-Verify-AES-IV", secret)[:16])
        Ed25519PublicKey.from_public_bytes(server_ed).verify(c.update(enc), server_ec + pub(ec))
        r("POST", "/pair-verify", b"\0\0\0\0" + c.update(ed.sign(pub(ec) + server_ec)))
        # FairPlay
        assert len(r("POST", "/fp-setup", b"FPLY\3\1\1\0\0\0\0\4\2\0\0\xbb")) == 142
        msg3 = b"FPLY\3\1\3\0\0\0\0\x98" + b"\0\x8f\x1a\x9c" + os.urandom(148)
        assert r("POST", "/fp-setup", msg3)[12:] == msg3[144:]; ekey = os.urandom(72)
        pf = ctypes.CDLL(os.path.abspath(playfair)); key = ctypes.create_string_buffer(16)
        pf.playfair_decrypt(ctypes.create_string_buffer(msg3, 164), ctypes.create_string_buffer(ekey, 72), key)
        self.key = sha(key.raw, secret)[:16]
        ntp = socket.socket(socket.AF_INET, socket.SOCK_DGRAM); ntp.bind(("0.0.0.0", 0)); self.seen = []
        threading.Thread(target=ntp_server, args=(ntp, self.seen, ntp_after), daemon=True).start()
        r("SETUP", self.U, bp({"deviceID": "AA:BB:CC:DD:EE:FF", "model": "iPhone17,2", "name": "iPhone của Huy", "ekey": ekey, "eiv": os.urandom(16),
                               "timingProtocol": "NTP", "timingPort": ntp.getsockname()[1], "isScreenMirroringSession": True}), self.B)
        self.th = None; self.sent = 0; self.alive = True
        threading.Thread(target=self.feedback, daemon=True).start()
    def feedback(self):
        while self.alive:
            time.sleep(2)
            try: self.r("POST", "/feedback")
            except (OSError, SystemExit): return
    def audio(self):
        return plistlib.loads(self.r("SETUP", self.U, bp({"streams": [{"type": 96, "ct": 8, "spf": 480, "audioFormat": 0x1000000, "controlPort": 50000, "isMedia": True, "usingScreen": True, "sr": 44100}]}), self.B))["streams"][0]["dataPort"]
    def mirror(self, file):
        sid = int.from_bytes(os.urandom(8), "big") >> 1
        port = plistlib.loads(self.r("SETUP", self.U, bp({"streams": [{"type": 110, "streamConnectionID": sid}]}), self.B))["streams"][0]["dataPort"]
        self.stop = threading.Event(); self.broken = None
        self.th = threading.Thread(target=self.stream, args=(port, sid, file, self.stop), daemon=True); self.th.start()
        return port
    def end_mirror(self, teardown=True):
        self.stop.set(); self.th.join()
        if teardown: self.r("TEARDOWN", self.U, bp({"streams": [{"type": 110}]}), self.B)
    def stream(self, port, sid, file, stop):
        v = socket.create_connection((self.host, port), 10); v.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        enc = ctr(sha(b"AirPlayStreamKey%d" % sid, self.key)[:16], sha(b"AirPlayStreamIV%d" % sid, self.key)[:16])
        b = open(file, "rb").read(); hevc, fps, W, H = struct.unpack("<BBHH", b[4:10]); aus, o = [], 10
        while o + 4 <= len(b): n = struct.unpack("<I", b[o:o + 4])[0]; aus.append(nals(b[o + 4:o + 4 + n])); o += 4 + n
        def send(kind, opt, ts, body, extra=b""):
            head = struct.pack("<I", len(body)) + bytes(kind) + bytes(opt) + struct.pack("<Q", ts) + extra
            v.sendall(head.ljust(128, b"\0") + body)
        typ = (lambda n: n[0] >> 1 & 63) if hevc else (lambda n: n[0] & 31)
        PS = (32, 33, 34) if hevc else (7, 8); DROP = PS + ((35, 39, 40) if hevc else (9, 6))
        try:
            if self.report_first: send((5, 0), (0, 0), 0, bp({"SentFPS": 0.0})); time.sleep(self.report_first)
            t0, i = clock(), 0
            while not stop.is_set():
                fr = aus[i % len(aus)]; ts = q32(t0 + i / fps)
                ps = {typ(n): n for n in fr if typ(n) in PS}
                if len(ps) == len(PS):
                    if hevc: body = b"\0\0\0\0hvc1" + bytes(0x75 - 8) + b"".join(bytes([0xA0 + k, 0, 1]) + struct.pack(">H", len(ps[t])) + ps[t] for k, t in enumerate(PS))
                    else: body = b"\1" + ps[7][1:4] + b"\xff\xe1" + struct.pack(">H", len(ps[7])) + ps[7] + b"\1" + struct.pack(">H", len(ps[8])) + ps[8]
                    f = struct.pack("<2f", W, H); send((1, 0), (0x1e if hevc else 0x16, 1), ts - self.skew, body, f + bytes(16) + f + bytes(8) + f)
                vcl = b"".join(struct.pack(">I", len(n)) + n for n in fr if typ(n) not in DROP)
                send((0, 0x10 if i % len(aus) == 0 else 0), (0, 0), ts, enc.update(vcl)); self.sent += 1; i += 1
                if i % fps == 0: send((5, 0), (0, 0), 0, bp({"SentFPS": float(fps), "bitrate": 12345, "name": "x"}))     # báo cáo mỗi giây như iPhone thật
                w = t0 + i / fps - clock()
                if w > 0: time.sleep(w)
        except OSError as e: self.broken = e
        v.close()
    def close(self):
        self.alive = False; self.r("TEARDOWN", self.U, bp({}), self.B); self.r.s.close()

class YouTube:
    """Phát thẳng: hai kết nối HTTP, một để ra lệnh, một để máy nhận hỏi ngược lại từng playlist."""
    def __init__(self, phone, folder, web, start=0.0, rate=1.0, on_open=lambda: None):
        self.sid = "%08X-0000-4000-8000-000000000000" % int.from_bytes(os.urandom(4), "big"); self.uuid = "U" + self.sid
        self.folder, self.web = pathlib.Path(folder), web
        self.c = socket.create_connection((phone.host, phone.port), 10); self.e = socket.create_connection((phone.host, phone.port), 10)
        self.lock = threading.Lock()
        self.cmd("GET", "/server-info"); on_open()          # iPhone tắt phản chiếu ngay sau bước này
        self.req(self.e, "POST", "/reverse", extra="Upgrade: PTTH/1.0\r\nConnection: Upgrade\r\nX-Apple-Purpose: event\r\n")
        self.rate(rate)                       # iPhone thật gửi tốc độ trước cả khi mở video
        threading.Thread(target=self.events, daemon=True).start()
        self.cmd("POST", "/play", bp({"uuid": self.uuid, "Content-Location": "mlhls://localhost/x/master.m3u8", "Start-Position-Seconds": start, "clientProcName": "YouTube"}))
    def req(self, s, method, path, body=b"", extra=""):
        s.sendall(f"{method} {path} HTTP/1.1\r\nX-Apple-Session-ID: {self.sid}\r\n{extra}Content-Length: {len(body)}\r\n".encode() + (b"Content-Type: application/x-apple-binary-plist\r\n" if body else b"") + b"\r\n" + body)
        return self.read(s)
    def read(self, s):
        b = b""
        while b"\r\n\r\n" not in b:
            d = s.recv(1)
            if not d: raise OSError("dong")
            b += d
        ln = next((int(x.split(b":")[1]) for x in b.split(b"\r\n") if x.lower().startswith(b"content-length")), 0); body = b""
        while len(body) < ln: body += s.recv(ln - len(body))
        return b, body
    def cmd(self, *a):
        with self.lock: return self.req(self.c, *a)
    def rate(self, r): self.cmd("POST", f"/rate?value={r:.6f}")
    def scrub(self, t): self.cmd("POST", f"/scrub?position={t:.6f}")
    def info(self): return plistlib.loads(self.cmd("GET", "/playback-info")[1] or b"<plist><dict/></plist>")
    def playlist(self, url):
        if url.endswith("master.m3u8"):
            return ('#EXTM3U\n#EXT-X-MEDIA:URI="mlhls://localhost/x/a/a.m3u8",TYPE=AUDIO,GROUP-ID="a",NAME="Default",DEFAULT=YES,AUTOSELECT=YES\n'
                    '#EXT-X-STREAM-INF:BANDWIDTH=2000000,CODECS="avc1.4d401f,mp4a.40.2",RESOLUTION=1280x720,FRAME-RATE=30,AUDIO="a"\nmlhls://localhost/x/v/v.m3u8\n')
        n = "a" if "/a/" in url else "v"
        return "".join(f"{self.web}/{l}\n" if l.endswith(".ts") else l + "\n" for l in (self.folder / f"{n}.m3u8").read_text().splitlines())
    def events(self):
        try:
            while True:
                q = plistlib.loads(self.read(self.e)[1]); self.e.sendall(b"HTTP/1.1 200 OK\r\nContent-Length: 0\r\n\r\n")
                u, i = q["request"]["FCUP_Response_URL"], q["request"]["FCUP_Response_RequestID"]
                self.cmd("POST", "/action", bp({"type": "unhandledURLResponse", "params": {"FCUP_Response_StatusCode": 0, "FCUP_Response_RequestID": i, "FCUP_Response_URL": u,
                                                                                       "FCUP_Response_Data": self.playlist(u).encode()}}))
        except (OSError, plistlib.InvalidFileException, Exception) as x: self.why = x
    def leave(self):
        self.rate(0); self.cmd("POST", "/action", bp({"type": "playlistRemove", "params": {"item": {"uuid": self.uuid}}})); self.cmd("POST", "/stop")
        self.c.close(); self.e.close()

bp = lambda o: plistlib.dumps(o, fmt=plistlib.FMT_BINARY)

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("file"); ap.add_argument("--host"); ap.add_argument("--port", type=int); ap.add_argument("--name", default="Brimcast")
    ap.add_argument("--seconds", type=float, default=10); ap.add_argument("--playfair", required=True); a = ap.parse_args()
    if not a.port:
        n, (a.host, a.port) = discover(a.name); step(f"mDNS thay {n!r} o {a.host}:{a.port}")
    p = Phone(a.host, a.port, a.playfair); d = p.info["displays"][0]
    step(f"bat tay xong; {p.info.get('name')!r} xin {d['widthPixels']}x{d['heightPixels']}, toi da {d['maxFPS']} fps")
    v, au = p.mirror(a.file), p.audio(); p.r("RECORD", p.U); step(f"SETUP hinh cong {v}, tieng cong {au}")
    time.sleep(a.seconds)
    if p.broken: raise SystemExit(f"LOI duong hinh: {p.broken}")
    p.end_mirror(); step(f"da gui {p.sent} khung, NTP hoi {len(p.seen)} lan"); assert p.seen
    p.close(); step("ngat ket noi")

if __name__ == "__main__": main()
