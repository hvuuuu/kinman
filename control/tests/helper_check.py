"""Kiểm tra phần điều khiển mà không cần iPhone: chỗ chạm, thứ tự, cử chỉ, và cách nói chuyện với app.

Chạy: python control/tests/helper_check.py
"""
import asyncio
import json
import logging
import os
import subprocess
import sys
import tempfile
import types
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
import helper as h  # noqa: E402

FULL = h.FULL
TALL, WIDE = (1320, 2868), (2868, 1320)


def check(name, ok, got="") -> None:
    print(("ok  " if ok else "FAIL"), name, "" if ok else got, flush=True)
    if not ok:
        raise SystemExit(1)


def near(p, fx, fy) -> bool:
    return abs(p["x"] / FULL - fx) < 0.01 and abs(p["y"] / FULL - fy) < 0.01


async def gestures() -> None:
    sent: list[tuple[str, dict]] = []
    angle = [0]
    slow = [0.0]

    async def send(path, body):
        sent.append((path, dict(body)))
        if slow[0]:
            await asyncio.sleep(slow[0])

    hands = h.Hands(send, lambda: angle[0])
    worker = asyncio.create_task(hands.run())

    async def take(wait=0.03):
        await asyncio.sleep(wait)
        out = [b for _, b in sent]
        sent.clear()
        return out

    def touch(t, fx, fy, size=TALL):
        hands.handle({"cmd": "touch", "t": t, "x": round(fx * FULL), "y": round(fy * FULL), "w": size[0], "h": size[1]})

    def balanced(got) -> bool:
        """Mỗi lần đặt tay có đúng một lần nhấc."""
        down = False
        for g in got:
            if g["type"] == "release" and not down:
                return False
            down = g["type"] == "contact"
        return not down

    # Cùng một chỗ trên hình, mọi chiều cầm. Theo tài liệu thư viện: rot270, điểm (x, y) gửi thành (1 - y, x)
    for deg, size, want in ((0, TALL, (0.25, 0.1)), (270, WIDE, (0.9, 0.25)), (90, WIDE, (0.1, 0.75)), (180, TALL, (0.75, 0.9))):
        angle[0] = deg
        touch("down", 0.25, 0.1, size)
        touch("up", 0.25, 0.1, size)
        got = await take()
        check(f"bấm khi xoay {deg}", [g["type"] for g in got] == ["contact", "release"] and near(got[0], *want) and near(got[1], *want), got)
    angle[0] = 0
    touch("down", 0.25, 0.1, WIDE)
    touch("up", 0.25, 0.1, WIDE)
    check("iPhone báo xoay chậm hơn hình: dùng chiều ngang lần trước", near((await take())[0], 0.1, 0.75))

    slow[0] = 0.01
    touch("down", 0.5, 0.8)
    for i in range(100):
        touch("move", 0.5, 0.8 - 0.006 * i)
    touch("up", 0.5, 0.2)
    got = await take(0.2)
    ys = [g["y"] for g in got]
    check("wifi chậm: vuốt được gộp, giữ điểm đầu và cuối", len(got) < 10 and near(got[0], 0.5, 0.8) and near(got[-1], 0.5, 0.2) and ys == sorted(ys, reverse=True) and balanced(got), got)
    slow[0] = 0

    def wheel(dx, dy, size=TALL):
        hands.handle({"cmd": "wheel", "dx": dx, "dy": dy, "x": FULL // 2, "y": FULL // 2, "w": size[0], "h": size[1]})

    for _ in range(12):
        wheel(0, -120)
        await asyncio.sleep(0.005)
    got = await take(0.3)
    check("lăn xuống thì kéo lên, hết chỗ thì đặt lại tay", got[0]["y"] > got[1]["y"] and sum(g["type"] == "release" for g in got) >= 2 and balanced(got), got)
    angle[0] = 270
    wheel(0, 120, WIDE)
    got = await take(0.3)
    check("lăn lên khi cầm ngang thì kéo xuống", got[1]["x"] < got[0]["x"] and abs(got[1]["y"] - got[0]["y"]) < 5 and balanced(got), got)
    angle[0] = 0
    wheel(120, 0)
    got = await take(0.3)
    check("lăn sang phải thì kéo sang trái", got[1]["x"] < got[0]["x"] and balanced(got), got)

    hands.handle({"cmd": "action", "name": "home"})
    check("Home", await take() == [{"name": "home", "state": "press"}])
    hands.handle({"cmd": "action", "name": "back"})
    await asyncio.sleep(0.05)
    touch("down", 0.5, 0.5)  # bấm trong lúc cử chỉ đang chạy thì bỏ qua
    touch("up", 0.5, 0.5)
    got = await take(0.5)
    check("quay lại: vuốt từ mép trái", near(got[0], 0.002, 0.5) and near(got[-1], 0.7, 0.5) and balanced(got), got)
    hands.handle({"cmd": "action", "name": "recents"})
    home = {"name": "home", "state": "press"}
    first = await take(0.06)
    check("đa nhiệm: bấm đúp Home, có nghỉ ở giữa", first == [home] and await take(0.3) == [home], first)
    angle[0] = 270
    hands.handle({"cmd": "action", "name": "back"})
    got = await take(0.5)
    check("quay lại khi cầm ngang: từ mép trái của hình", near(got[0], 0.5, 0.002) and balanced(got), got)
    angle[0] = 0

    hands.handle({"cmd": "keys", "usages": [0xE3, 6]})
    touch("down", 0.3, 0.3)
    await take()
    hands.release()
    got = await take()
    check("ngắt giữa chừng thì nhả tay và phím", got[0]["type"] == "release" and near(got[0], 0.3, 0.3) and got[1] == {"usages": []}, got)
    hands.handle({"cmd": "action", "name": "back"})
    await asyncio.sleep(0.1)
    hands.release()
    check("ngắt giữa cử chỉ cũng nhả tay", balanced(await take(0.1)))
    worker.cancel()


async def server() -> None:
    """Lớp của thư viện vẫn có những thứ mình dựa vào, và cổng web nội bộ không cho ai vào."""
    rsd = types.SimpleNamespace(service=types.SimpleNamespace(address=("::1", 0)))
    port = h.free_port()
    s = h.server_class()(rsd, bind="127.0.0.1", http_port=port, audio_default_on=False)
    s._apply_display({"displayId": 1, "uniqueId": "a", "currentOrientation": "rot270", "nativeOrientation": "rot0"})
    check("đọc chiều xoay của iPhone", s.rotation == 270, s.rotation)
    sent, closed = [], []

    class Uhs:
        def __init__(self, broken=False):
            self.broken = broken

        async def send_touchscreen(self, state, x, y, service_id):
            if self.broken:
                raise ConnectionError("cũ")
            sent.append((x, y, service_id))

        async def send_keyboard(self, service, usages):
            sent.append(usages)

        async def close(self):
            closed.append(1)

    async def ensure():
        if s._uhs is None:
            s._uhs, s._touch_service_id, s._kb_service_id = Uhs(), 7, 8

    s._ensure_hid = ensure
    s._uhs, s._touch_service_id = Uhs(broken=True), 7
    await s.act("/touch", {"type": "contact", "x": 5, "y": 6})
    check("cổng cũ hỏng thì mở cổng mới và gửi lại", sent == [(5, 6, 7)] and closed == [1], (sent, closed))
    await s.act("/key", {"usages": [4]})
    check("gửi phím", sent[-1] == [4], sent)
    check("chưa kẹt", not s.stuck())
    sent.clear()
    async with s._stream_lock:  # thư viện đang mở lại luồng hình
        s._uhs = None
        early = asyncio.create_task(s.act("/touch", {"type": "contact", "x": 1, "y": 2}))
        await asyncio.sleep(0.05)
        check("đang mở lại luồng thì chưa mở cổng chạm", s._uhs is None and not sent, sent)
    await early
    check("luồng mới chạy rồi mới mở cổng và gửi", sent == [(1, 2, 7)], sent)
    forced = []

    async def fresh(force=False):
        forced.append(force)

    s._ensure_fresh_stream = fresh
    await s.refresh()
    check("bật lại điều khiển thì mở lại luồng", forced == [True], forced)

    class Packets:
        """Hai gói tiếng rồi đóng cổng."""
        left = [bytes([0x80, 97, 0, n]) + bytes(8) + b"aac" for n in (1, 2)]

        async def recv(self, _size):
            if not self.left:
                raise OSError
            return self.left.pop(0)

    await s._audio_udp_recv(Packets())
    check("vẫn đếm gói tiếng, không thì iPhone ngắt sau 20 giây", s._audio_rtp_packets_received == 2, s._audio_rtp_packets_received)

    http = await asyncio.start_server(s._handle_http, "127.0.0.1", port)
    for path in ("/", "/codec", "/clipboard"):
        r, w = await asyncio.open_connection("127.0.0.1", port)
        w.write(f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{port}\r\n\r\n".encode())
        head = await asyncio.wait_for(r.read(40), 5)
        w.close()
        check(f"không cho vào {path}", b"403" in head, head)
    http.close()


async def session() -> None:
    """Nối, mất kết nối giữa chừng thì tự nối lại, ngắt thì nhả phím rồi mới dừng."""
    events, acts, servers = [], [], []

    class Fake:
        rotation = 0

        def __init__(self, rsd, **_):
            self._stream_started_t, self._last_packet_t, self.dead, self.ended = 0.0, 0.0, asyncio.Event(), False
            servers.append(self)

        async def serve(self):
            await asyncio.sleep(0.1)
            self._stream_started_t, self._last_packet_t = 1.0, 2.0
            try:
                await self.dead.wait()
            finally:
                self.ended = True
            from pymobiledevice3.exceptions import ConnectionTerminatedError

            raise ConnectionTerminatedError("gone")

        async def act(self, path, body):
            await asyncio.sleep(0.05)
            acts.append((path, body))

        def stuck(self):
            return False

    async def wait(ok):
        for _ in range(400):
            if ok():
                return
            await asyncio.sleep(0.02)
        check("đợi quá lâu", False, events)

    with tempfile.TemporaryDirectory() as d:
        helper = h.Helper(Path(d), events.append)
        helper.saved = {"udid": "U-1", "name": "x"}
        helper.session = lambda: helper.control(None)
        old, h.server_class = h.server_class, lambda: Fake
        phases = lambda: [e["phase"] for e in events if e["ev"] == "state"]
        await helper.handle({"cmd": "connect"})
        await wait(lambda: helper.phase == "on")
        servers[0].dead.set()
        await wait(lambda: len(servers) == 2 and helper.phase == "on")
        check("mất kết nối thì tự nối lại", phases() == ["connecting", "on", "connecting", "on"], events)
        await helper.handle({"cmd": "keys", "usages": [4]})
        await helper.handle({"cmd": "disconnect"})
        check("ngắt: nhả phím rồi dừng", acts == [("/key", {"usages": [4]}), ("/key", {"usages": []})] and servers[1].ended and phases()[-1] == "idle", (acts, events))
        check("không coi việc ngắt là lỗi", not [e for e in events if e["ev"] == "failed"], events)

        async def broken():
            raise OSError("U-1 hỏng")

        helper.session, events[:] = broken, []
        h.RETRY_WAIT = 0
        await helper.handle({"cmd": "connect"})
        await wait(lambda: helper.phase == "idle")
        bad = [e for e in events if e["ev"] == "failed"]
        check("thử ba lần rồi báo lỗi, không lộ mã máy", len(bad) == 1 and bad[0]["code"] == "unknown" and "U-1" not in bad[0]["detail"], events)
        h.server_class = old


async def board() -> None:
    """Copy dán chung: chỉ chạy khi bật, gửi thứ mới nhất, không lộ nội dung ra nhật ký."""
    from pymobiledevice3.remote.core_device import pasteboard_service as ps

    events, sent, boards, logged = [], [], [], []
    slow = [0.0]

    class Monitor:
        def __init__(self, _rsd, on_change):
            self.on_change, self.running = on_change, False
            boards.append(self)

        async def start(self):
            self.running = True

        async def stop(self):
            self.running = False

        async def set_text(self, text, timeout=5.0):
            await asyncio.sleep(slow[0])
            if text == "hỏng":
                raise ConnectionError("nội dung hỏng")
            sent.append(text)

        async def set_image(self, data, uti="public.png", timeout=5.0):
            sent.append((data, uti))

    class Fake:
        rotation = 0

        def __init__(self, _rsd, **_):
            self._stream_started_t, self._last_packet_t = 1.0, 2.0

        async def serve(self):
            await asyncio.Event().wait()

        async def act(self, path, body): ...

        def stuck(self):
            return False

    class Keep(logging.Handler):
        def emit(self, record):
            logged.append(record.getMessage())

    keep = Keep()
    h.log.addHandler(keep)
    logging.disable(logging.NOTSET)
    old, h.server_class, was, ps.PasteboardMonitor = h.server_class, lambda: Fake, ps.PasteboardMonitor, Monitor
    try:
        with tempfile.TemporaryDirectory() as d:
            helper = h.Helper(Path(d), events.append)
            helper.saved = {"udid": "U-1", "name": "x"}
            helper.session = lambda: helper.control(None)
            clips = lambda: [e for e in events if e["ev"] == "clipboard"]
            await helper.handle({"cmd": "connect"})
            await asyncio.sleep(0.6)
            await helper.handle({"cmd": "copy", "text": "bí mật"})
            check("chưa bật thì không đụng tới bộ nhớ tạm", helper.phase == "on" and not boards and not sent, (boards, sent))
            await helper.handle({"cmd": "clipboard", "on": True})
            await asyncio.sleep(0.6)
            check("bật lúc đang điều khiển", len(boards) == 1 and boards[0].running)
            boards[0].on_change(ps.PasteboardContent(text="từ iPhone"))
            boards[0].on_change(ps.PasteboardContent(image=b"ab", image_uti="public.jpeg"))
            boards[0].on_change(ps.PasteboardContent(image=b"ab", image_uti="public.heic"))
            check("iPhone copy thì báo cho app", clips() == [{"ev": "clipboard", "text": "từ iPhone"}, {"ev": "clipboard", "image": "YWI="}], clips())
            slow[0] = 0.05
            for t in ("một", "hai", "ba"):
                await helper.handle({"cmd": "copy", "text": t})
                await asyncio.sleep(0.01)
            await asyncio.sleep(0.2)
            check("copy liền mấy lần thì gửi lần cuối", sent == ["một", "ba"], sent)
            await helper.handle({"cmd": "copy", "text": "hỏng"})
            await asyncio.sleep(0.1)
            await helper.handle({"cmd": "copy", "image": "YWI="})
            await asyncio.sleep(0.1)
            check("gửi hỏng thì lần sau vẫn gửi được, ảnh đi dạng PNG", sent[2:] == [(b"ab", "public.png")], sent)
            await helper.handle({"cmd": "clipboard", "on": False})
            await asyncio.sleep(0.6)
            check("tắt thì thôi, vẫn điều khiển tiếp", not boards[0].running and helper.phase == "on")
            await helper.handle({"cmd": "clipboard", "on": True})
            await asyncio.sleep(0.6)
            await helper.handle({"cmd": "disconnect"})
            check("ngắt điều khiển thì dừng theo", len(boards) == 2 and not boards[1].running)
            text = " ".join(logged)
            check("nhật ký không có nội dung copy", "send failed: ConnectionError" in text and not any(w in text for w in ("bí mật", "từ iPhone", "nội dung", "hai")), logged)
    finally:
        h.server_class, ps.PasteboardMonitor = old, was
        h.log.removeHandler(keep)
        logging.disable(logging.CRITICAL)


def talk() -> None:
    """Chạy như app chạy: một tiến trình, nói qua stdin và stdout."""
    with tempfile.TemporaryDirectory() as d:
        env = {**os.environ, "LOCALAPPDATA": d, "HOME": d}
        p = subprocess.Popen([sys.executable, "-X", "utf8", str(HERE / "helper.py"), "--data", str(Path(d) / "c")], stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)

        def read():
            return json.loads(p.stdout.readline())

        def send(raw: str) -> None:
            p.stdin.write(raw.encode() + b"\n")
            p.stdin.flush()

        check("chào: chưa ghép", read() == {"ev": "paired", "name": None} and read()["phase"] == "idle")
        send("hỏng")
        send('{"cmd":"touch","t":"down","x":1,"y":1,"w":1,"h":2}')  # chưa nối thì bỏ qua
        send('{"cmd":"connect"}')
        got = [read() for _ in range(3)]
        check("nối khi chưa ghép", [g.get("phase") or g.get("code") for g in got] == ["connecting", "not-paired", "idle"], got)
        send('{"cmd":"setup"}')
        got = [read()]
        while got[-1].get("phase") != "idle":
            got.append(read())
        codes = [g["code"] for g in got if g["ev"] == "failed"]
        check("thiết lập khi không có iPhone", codes in (["no-driver"], ["no-cable"]), got)
        p.stdin.close()
        check("app đóng thì tự thoát", p.wait(20) == 0, p.returncode)


if __name__ == "__main__":
    logging.disable(logging.CRITICAL)
    talk()
    asyncio.run(gestures())
    asyncio.run(server())
    asyncio.run(session())
    asyncio.run(board())
    print("xong")
