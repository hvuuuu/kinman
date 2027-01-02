"""Phần điều khiển iPhone của Brimcast. GPL-3.0-or-later.

App gửi lệnh qua stdin, mỗi dòng một JSON; chương trình này trả lời qua stdout cũng vậy.
Hình vẫn do AirPlay lo. Ở đây chỉ mở cổng dành cho lập trình viên của iOS (iOS 27 trở lên)
qua pymobiledevice3 để gửi chạm và phím. Lần đầu cần cáp để ghép nối, sau đó đi qua wifi.

Lệnh:  setup | connect | disconnect | quit, và các việc trên cửa sổ hình: touch | wheel | keys | action
       clipboard {on}: copy dán chung với iPhone; copy {text | image}: đặt vào bộ nhớ tạm của iPhone (image là PNG, base64)
Báo lại: {"ev":"state","phase":"idle|setup|connecting|on","step":..}, {"ev":"paired","name":..}, {"ev":"failed","code":..,"detail":..},
          {"ev":"clipboard","text":..} hoặc {"ev":"clipboard","image":..} khi iPhone vừa copy
"""
import argparse
import asyncio
import base64
import contextlib
import json
import logging
import logging.handlers
import os
import socket
import sys
import threading
import time
from pathlib import Path

FULL = 65535
log = logging.getLogger("brimcast")


class Problem(Exception):
    """Lỗi đã biết; app có sẵn lời hướng dẫn cho từng mã."""

    def __init__(self, code: str, detail: str = "") -> None:
        super().__init__(code)
        self.code, self.detail = code, detail


def classify(exc: BaseException) -> Problem:
    if isinstance(exc, Problem):
        return exc
    from pymobiledevice3 import exceptions as e
    from pymobiledevice3.remote.core_device.display_service import is_media_in_use_error

    detail = f"{type(exc).__name__}: {exc}"
    if is_media_in_use_error(exc) or "camera or microphone is in use" in str(exc):
        return Problem("media-in-use", detail)
    table = (
        (e.ConnectionFailedToUsbmuxdError, "no-driver"),
        (e.UserDeniedPairingError, "denied"),
        (e.PasswordRequiredError, "locked"),
        (e.PairingError, "trust"),
        (e.NoDeviceConnectedError, "no-cable"),
        (e.DeviceVersionNotSupportedError, "old-ios"),
        (e.DeviceNotFoundError, "not-found"),
        (e.UserspaceTunnelUnavailableError, "not-paired"),
        (e.ConnectionTerminatedError, "lost"),
        ((asyncio.TimeoutError, TimeoutError), "timeout"),
    )
    return Problem(next((code for kind, code in table if isinstance(exc, kind)), "unknown"), detail)


# Lỗi thoáng qua, tự thử lại được. Các lỗi khác cần người dùng làm gì đó trước.
RETRY = {"lost", "timeout", "not-found", "unknown"}
RETRY_WAIT = 2


def to_panel(rotation: int, x: int, y: int) -> tuple[int, int]:
    """Điểm trên hình đang nhìn thấy -> điểm trên tấm cảm ứng, vốn luôn tính theo chiều cầm dọc."""
    rotation %= 360
    if rotation == 90:
        return y, FULL - x
    if rotation == 180:
        return FULL - x, FULL - y
    if rotation == 270:
        return FULL - y, x
    return x, y


class Hands:
    """Biến việc trên cửa sổ hình thành chạm, phím và nút, gửi lần lượt tới iPhone.

    `send(path, body)` gửi một việc; `rotation()` là góc xoay hiện tại của màn iPhone.
    Khi wifi chậm, các điểm giữa đường vuốt được gộp lại cho khỏi dồn trễ; điểm đặt tay và nhấc tay luôn được giữ.
    """

    HOME_GAP = 0.12  # khoảng nghỉ giữa hai lần bấm Home để iOS hiểu là bấm đúp
    WHEEL_HOLD = 0.14  # giữ yên trước khi nhấc để trang không trôi tiếp

    def __init__(self, send, rotation) -> None:
        self.send, self.rotation = send, rotation
        self.queue: list[list] = []
        self.ready = asyncio.Event()
        self.turn = 0  # góc xoay chốt lúc đặt tay
        self.sideways = 270  # chiều ngang dùng lần trước
        self.down = False
        self.pressed: tuple[int, int] | None = None  # iPhone đang thấy ngón tay ở đây
        self.keys: list[int] = []
        self.sending = False
        self.wheel: dict | None = None
        self.gesture: asyncio.Task | None = None

    # ----- hàng chờ -----
    def put(self, path: str, body: dict, move: bool = False) -> None:
        if move and self.queue and self.queue[-1][2]:
            self.queue[-1][1] = body
        else:
            self.queue.append([path, body, move])
        self.ready.set()

    async def run(self) -> None:
        while True:
            await self.ready.wait()
            self.ready.clear()
            while self.queue:
                path, body, _ = self.queue.pop(0)
                self.sending = True
                if path == "/wait":
                    await asyncio.sleep(body["seconds"])
                else:
                    await self.send(path, body)
                self.sending = False

    def contact(self, kind: str, x: float, y: float, move: bool = False) -> None:
        if kind == "release" and not self.pressed:
            return
        px, py = to_panel(self.turn, min(FULL, max(0, round(x))), min(FULL, max(0, round(y))))
        self.pressed = (px, py) if kind == "contact" else None
        self.put("/touch", {"type": kind, "x": px, "y": py}, move)

    def aim(self, w: int, h: int) -> None:
        """Chốt góc xoay. Khung hình AirPlay cho biết dọc hay ngang, iPhone cho biết ngang về phía nào."""
        turn = self.rotation() % 360
        if turn in (90, 270):
            self.sideways = turn
        if w > h:
            self.turn = self.sideways
        else:
            self.turn = 180 if turn == 180 else 0

    # ----- việc từ cửa sổ hình -----
    def handle(self, m: dict) -> None:
        kind = m.get("cmd")
        if kind == "touch":
            self.touch(m["t"], int(m["x"]), int(m["y"]), int(m["w"]), int(m["h"]))
        elif kind == "wheel":
            self.scroll(m)
        elif kind == "keys":
            self.keys = [int(u) for u in m["usages"]]
            self.put("/key", {"usages": self.keys})
        elif kind == "action":
            self.action(m["name"])

    def busy(self) -> bool:
        return self.gesture is not None and not self.gesture.done()

    def touch(self, t: str, x: int, y: int, w: int, h: int) -> None:
        if t == "down":
            if self.busy():
                return
            self.end_wheel()
            self.aim(w, h)
            self.down, self.size = True, (w, h)
            self.contact("contact", x, y)
        elif self.down and t == "move":
            self.contact("contact", x, y, True)
        elif self.down and t == "up":
            self.down = False
            self.contact("release", x, y)

    def scroll(self, m: dict) -> None:
        """Lăn chuột = kéo ngón tay."""
        if self.down or self.busy():
            return
        w, h = int(m["w"]), int(m["h"])
        if w <= 0 or h <= 0:
            return
        step = 0.1 * max(w, h) / 120  # một nấc lăn kéo đi một phần mười cạnh dài
        dx, dy = -m["dx"] * step / w * FULL, m["dy"] * step / h * FULL
        if not dx and not dy:
            return
        low, high = 0.05 * FULL, 0.95 * FULL
        now = self.wheel
        # Hết chỗ kéo hoặc hình vừa xoay thì nhấc tay, đặt lại từ phía đối diện
        if now and (now["size"] != (w, h) or not low <= now["x"] + dx <= high or not low <= now["y"] + dy <= high):
            self.end_wheel()
            now = None
        if not now:
            self.aim(w, h)
            x, y = (min(0.88 * FULL, max(0.12 * FULL, v)) for v in (m["x"], m["y"]))
            if abs(dx) > abs(dy):
                x = min(x, FULL / 2) if dx > 0 else max(x, FULL / 2)
            else:
                y = min(y, FULL / 2) if dy > 0 else max(y, FULL / 2)
            now = self.wheel = {"x": x, "y": y, "size": (w, h), "timer": None}
            self.contact("contact", x, y)
        now["x"] = min(high, max(low, now["x"] + dx))
        now["y"] = min(high, max(low, now["y"] + dy))
        self.contact("contact", now["x"], now["y"], True)
        if now["timer"]:
            now["timer"].cancel()
        now["timer"] = asyncio.get_running_loop().call_later(self.WHEEL_HOLD, self.end_wheel)

    def end_wheel(self) -> None:
        if not self.wheel:
            return
        if self.wheel["timer"]:
            self.wheel["timer"].cancel()
        self.contact("release", self.wheel["x"], self.wheel["y"])
        self.wheel = None

    def action(self, name: str) -> None:
        if self.down or self.busy():
            return
        if name == "home":
            self.end_wheel()
            self.put("/button", {"name": "home", "state": "press"})
        elif name == "recents":
            # iOS không nhận cú vuốt giả từ mép dưới là cử chỉ hệ thống, nên bấm đúp Home
            self.end_wheel()
            self.put("/button", {"name": "home", "state": "press"})
            self.put("/wait", {"seconds": self.HOME_GAP})
            self.put("/button", {"name": "home", "state": "press"})
        elif name == "back":
            self.end_wheel()
            turn = self.rotation() % 360
            if turn in (90, 270):
                self.sideways = turn
            self.turn = turn
            self.gesture = asyncio.create_task(self.drag((0.002, 0.5), (0.7, 0.5), 0.18))

    async def drag(self, start, end, seconds: float) -> None:
        steps = max(4, round(seconds / 0.016))
        x = y = 0.0
        try:
            for i in range(steps + 1):
                x, y = (FULL * (a + (b - a) * i / steps) for a, b in zip(start, end))
                self.contact("contact", x, y, i > 0)
                await asyncio.sleep(0.016)
        finally:
            self.contact("release", x, y)

    def release(self) -> None:
        """Nhả hết trước khi ngắt, để iPhone không kẹt ngón tay hay phím."""
        if self.busy():
            self.gesture.cancel()
        self.end_wheel()
        self.down = False
        if self.pressed:
            x, y = self.pressed
            self.pressed = None
            self.put("/touch", {"type": "release", "x": x, "y": y})
        if self.keys:
            self.keys = []
            self.put("/key", {"usages": []})


class Board:
    """Bộ nhớ tạm dùng chung với iPhone. Không ghi nội dung vào nhật ký."""

    LIMIT = 16 * 1024 * 1024

    def __init__(self, rsd, emit) -> None:
        from pymobiledevice3.remote.core_device.pasteboard_service import PasteboardMonitor

        self.emit = emit
        self.monitor = PasteboardMonitor(rsd, self.changed)
        self.next: dict | None = None
        self.sending: asyncio.Task | None = None

    async def start(self) -> None:
        await self.monitor.start()

    def changed(self, content) -> None:
        if content.text:
            if len(content.text) <= self.LIMIT:
                self.emit({"ev": "clipboard", "text": content.text})
        elif content.image and content.image_uti in ("public.png", "public.jpeg"):
            if len(content.image) <= self.LIMIT:
                self.emit({"ev": "clipboard", "image": base64.b64encode(content.image).decode()})
        else:
            log.info("clipboard: %s not supported", content.image_uti)

    def copy(self, m: dict) -> None:
        """Copy liền mấy lần thì chỉ gửi lần cuối."""
        self.next = m
        if not self.sending or self.sending.done():
            self.sending = asyncio.create_task(self.flush())

    async def flush(self) -> None:
        while self.next:
            m, self.next = self.next, None
            try:
                if m.get("text"):
                    await self.monitor.set_text(m["text"])
                elif m.get("image"):
                    await self.monitor.set_image(base64.b64decode(m["image"]), timeout=15)
            except Exception as exc:
                log.warning("clipboard: send failed: %s", type(exc).__name__)

    async def stop(self) -> None:
        if self.sending:
            self.sending.cancel()
            with contextlib.suppress(asyncio.CancelledError):
                await self.sending
        await self.monitor.stop()


_server_class = None


def server_class():
    """Phần giữ luồng hình và gửi chạm của pymobiledevice3, không mở cho trình duyệt nào xem.

    iOS chỉ nhận chạm khi luồng hình dành cho lập trình viên đang chạy, nên phải giữ nó dù không dùng hình.
    """
    global _server_class
    if _server_class:
        return _server_class
    from pymobiledevice3.remote.core_device import screen_stream as ss
    from pymobiledevice3.remote.core_device.device_info import display_rotation

    class Mute:
        """Tiếng đã đi qua AirPlay. Vẫn phải nhận gói tiếng, không thì iPhone ngắt phiên sau 20 giây, nhưng khỏi giải mã nên khỏi kèm FFmpeg."""

        def __init__(self, *_): ...

        def decode(self, _au) -> bytes:
            return b""

    ss.AACELDDecoder = Mute

    class Server(ss.ScreenStreamServer):
        rotation = 0
        touches = 0  # số lần đặt tay đã gửi, để đọc nhật ký biết chạm có đi tới iPhone không

        def _refuse_request(self, headers):
            return b"HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"

        def _apply_display(self, display) -> bool:
            native = display_rotation({"currentOrientation": display.get("nativeOrientation", "rot0")})
            self.rotation = (native + display_rotation(display)) % 360
            return super()._apply_display(display)

        async def act(self, path: str, body: dict) -> None:
            handler = {"/touch": self._handle_touch, "/key": self._handle_key, "/button": self._handle_button}[path]
            data = json.dumps(body).encode()
            for last in (False, True):
                # Đang mở lại luồng hình thì đợi: mở cổng chạm trước khi luồng mới chạy thì iPhone lặng lẽ bỏ mọi cú chạm,
                # trong khi nút Home (cổng khác) vẫn ăn
                async with self._stream_lock:
                    pass
                try:
                    code, answer = await asyncio.wait_for(handler(data), 5)
                    if code != 200:
                        log.warning("%s -> %d %s", path, code, answer.decode("utf-8", "replace"))
                    elif path == "/touch" and body.get("type") == "release":
                        self.touches += 1
                    return
                except Exception:
                    log.warning("%s failed", path, exc_info=True)
                    if last:
                        return
                    await self._stop_hid()  # cổng cũ hỏng: lần sau tự mở cổng mới

        async def refresh(self) -> None:
            """Mở lại luồng hình và cổng chạm, khi người dùng thấy bấm không ăn."""
            log.info("refresh, touches sent: %d", self.touches)
            try:
                await asyncio.wait_for(self._ensure_fresh_stream(force=True), 10)
            except Exception:
                log.warning("refresh failed", exc_info=True)

        def stuck(self) -> bool:
            """Đã tự mở lại luồng hình hết số lần cho phép mà iPhone vẫn im."""
            return self._device_silent and self._consecutive_restarts >= ss._MAX_STALL_RESTARTS

    _server_class = Server
    return Server


def free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class Helper:
    def __init__(self, data: Path, emit) -> None:
        self.data, self.emit = data, emit
        self.saved = self.load()
        self.task: asyncio.Task | None = None
        self.hands: Hands | None = None
        self.refresh = None  # mở lại luồng hình của phiên đang chạy
        self.refreshing: asyncio.Task | None = None
        self.phase = "idle"
        self.share = False  # copy dán chung
        self.board: Board | None = None

    def load(self) -> dict:
        # bản thử đầu tiên lưu ở chỗ khác; dùng lại để khỏi cắm cáp lần nữa
        old = Path(os.environ.get("LOCALAPPDATA") or Path.home()) / "BrimcastControl" / "iphone.json"
        for f in (self.data / "iphone.json", old):
            with contextlib.suppress(OSError, ValueError):
                value = json.loads(f.read_text(encoding="utf-8"))
                if isinstance(value, dict) and value.get("udid"):
                    return value
        return {}

    def hello(self) -> None:
        self.emit({"ev": "paired", "name": self.saved.get("name", "") if self.saved else None})
        self.say("idle")

    def say(self, phase: str, step: str = "") -> None:
        self.phase = phase
        log.info("%s %s", phase, step)
        self.emit({"ev": "state", "phase": phase, "step": step})

    async def handle(self, m: dict) -> None:
        cmd = m.get("cmd")
        if cmd in ("touch", "wheel", "keys", "action"):
            if self.hands:
                self.hands.handle(m)
        elif cmd == "refresh":
            if self.hands and self.refresh:
                self.refreshing = asyncio.create_task(self.refresh())
        elif cmd == "clipboard":
            self.share = bool(m.get("on"))
        elif cmd == "copy":
            if self.board and self.share:
                self.board.copy(m)
        elif cmd == "setup":
            await self.begin("setup", self.setup)
        elif cmd == "connect":
            if not self.task or self.task.done():
                await self.begin("connecting", self.connect)
        elif cmd == "disconnect":
            await self.stop()

    async def begin(self, phase: str, job) -> None:
        await self.stop()
        self.say(phase, "start")
        self.task = asyncio.create_task(self.run(job))

    async def run(self, job) -> None:
        try:
            await job()
        except asyncio.CancelledError:
            pass
        except Exception as exc:
            log.warning("job failed", exc_info=True)
            p = classify(exc)
            udid = self.saved.get("udid") or "\0"
            self.emit({"ev": "failed", "code": p.code, "detail": p.detail.replace(udid, "<udid>")[:400]})
        finally:
            self.hands = None
            self.say("idle")

    async def stop(self) -> None:
        if self.task and not self.task.done():
            if self.hands:
                self.hands.release()
            self.task.cancel()
            await asyncio.wait({self.task}, timeout=20)

    # ----- lần đầu, qua cáp -----
    async def setup(self) -> None:
        from pymobiledevice3.exceptions import AlreadyMountedError, RemotePairingCompletedError
        from pymobiledevice3.lockdown import create_using_usbmux
        from pymobiledevice3.remote.tunnel_service import RemotePairingLockdownService
        from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
        from pymobiledevice3.services.amfi import AmfiService
        from pymobiledevice3.services.mobile_image_mounter import auto_mount
        from pymobiledevice3.usbmux import list_devices

        self.say("setup", "find")
        async with asyncio.timeout(15):
            phones = [d for d in await list_devices() if d.is_usb]
        if not phones:
            raise Problem("no-cable")
        if len(phones) > 1:
            raise Problem("many-phones")
        self.say("setup", "trust")
        phone = await create_using_usbmux(serial=phones[0].serial, connection_type="USB", autopair=True, pair_timeout=60)
        async with phone:
            log.info("iOS %s, %s", phone.product_version, phone.product_type)
            if int(phone.product_version.split(".")[0]) < 27:
                raise Problem("old-ios", phone.product_version)
            if not await phone.get_developer_mode_status():
                with contextlib.suppress(Exception):
                    await AmfiService(phone).reveal_developer_mode_option_in_ui()
                raise Problem("developer-mode")
            self.say("setup", "tools")
            async with UserspaceRsdTunnel(serial=phone.udid) as rsd:
                with contextlib.suppress(AlreadyMountedError):
                    await auto_mount(rsd)
            self.say("setup", "pair")
            with contextlib.suppress(Exception):
                await phone.set_enable_wifi_connections(True)
            service = await RemotePairingLockdownService.create(phone)
            try:
                with contextlib.suppress(RemotePairingCompletedError):
                    await service.connect(autopair=True)
            finally:
                await service.close()
            self.saved = {"udid": phone.udid, "name": phone.all_values.get("DeviceName", "iPhone")}
            (self.data / "iphone.json").write_text(json.dumps(self.saved, ensure_ascii=False), encoding="utf-8")
        self.emit({"ev": "paired", "name": self.saved["name"]})

    # ----- mỗi lần dùng, qua wifi -----
    async def connect(self) -> None:
        if not self.saved.get("udid"):
            raise Problem("not-paired")
        tries = 0
        while True:
            try:
                await self.session()
            except Exception as exc:
                p = classify(exc)
                tries = 1 if self.phase == "on" else tries + 1
                self.hands = None
                if p.code not in RETRY or tries >= 3:
                    raise
                log.warning("will retry (%d): %s %s", tries, p.code, p.detail)
                self.say("connecting", "again")
                await asyncio.sleep(RETRY_WAIT * tries)

    async def session(self) -> None:
        from pymobiledevice3.exceptions import AlreadyMountedError
        from pymobiledevice3.remote.core_device.display_service import DisplayService
        from pymobiledevice3.remote.userspace_tunnel import UserspaceRsdTunnel
        from pymobiledevice3.services.mobile_image_mounter import auto_mount

        tunnel = UserspaceRsdTunnel(serial=self.saved["udid"], autopair=False, remotepairing=True)
        try:
            async with asyncio.timeout(45):
                rsd = await tunnel.aopen()
            # Công cụ này mất mỗi lần iPhone khởi động lại
            if DisplayService.SERVICE_NAME not in (rsd.peer_info or {}).get("Services", {}):
                self.say("connecting", "tools")
                with contextlib.suppress(AlreadyMountedError):
                    await auto_mount(rsd)
                await tunnel.aclose()
                async with asyncio.timeout(45):
                    rsd = await tunnel.aopen()
            self.say("connecting", "open")
            await self.control(rsd)
        finally:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(tunnel.aclose(), 8)

    async def sync_board(self, rsd) -> None:
        if self.share and not self.board:
            self.board = Board(rsd, self.emit)
            await self.board.start()
        elif not self.share:
            await self.drop_board()

    async def drop_board(self) -> None:
        board, self.board = self.board, None
        if board:
            with contextlib.suppress(Exception):
                await asyncio.wait_for(board.stop(), 3)

    async def control(self, rsd) -> None:
        server = server_class()(rsd, bind="127.0.0.1", http_port=free_port(), audio_default_on=False)
        serving = asyncio.create_task(server.serve())
        hands = Hands(server.act, lambda: server.rotation)
        sending = asyncio.create_task(hands.run())
        self.refresh = getattr(server, "refresh", None)
        began = time.monotonic()
        try:
            while True:
                done, _ = await asyncio.wait({serving, sending}, timeout=0.25, return_when=asyncio.FIRST_COMPLETED)
                if done:
                    await done.pop()
                    raise Problem("lost")
                if self.phase != "on":
                    if server._stream_started_t and server._last_packet_t > server._stream_started_t:
                        self.hands = hands
                        await self.sync_board(rsd)
                        self.say("on")
                    elif time.monotonic() - began > 40:
                        raise Problem("timeout", "no stream")
                elif server.stuck():
                    raise Problem("lost", "stream silent")
                else:
                    await self.sync_board(rsd)
        finally:
            self.hands = None
            log.info("touches sent: %s, last packet %.1f s ago", getattr(server, "touches", "?"), time.monotonic() - server._last_packet_t)
            hands.release()
            self.refresh = None
            if self.refreshing:
                self.refreshing.cancel()
                self.refreshing = None
            await self.drop_board()
            with contextlib.suppress(Exception):  # gửi nốt lệnh nhả tay
                async with asyncio.timeout(1):
                    while (hands.queue or hands.sending) and not sending.done():
                        await asyncio.sleep(0.02)
            for task in (sending, serving):
                task.cancel()
                with contextlib.suppress(asyncio.CancelledError, Exception):
                    await task


def take_stdin():
    """Giữ ống lệnh cho riêng mình và để NUL vào chỗ cũ.

    Trên Windows, một luồng đang chờ đọc stdin làm treo mọi thư viện đụng tới cùng handle đó lúc nạp.
    """
    pipe = os.fdopen(os.dup(0), "rb")
    nul = os.open(os.devnull, os.O_RDONLY)
    os.dup2(nul, 0)
    os.close(nul)
    return pipe


async def main(data: Path, pipe) -> None:
    loop = asyncio.get_running_loop()
    lines: asyncio.Queue = asyncio.Queue()
    out = sys.stdout.buffer

    def emit(m: dict) -> None:
        with contextlib.suppress(OSError):
            out.write(json.dumps(m, ensure_ascii=False).encode() + b"\n")
            out.flush()

    def read() -> None:
        with contextlib.suppress(OSError, ValueError, RuntimeError):
            for line in pipe:
                loop.call_soon_threadsafe(lines.put_nowait, line)
        with contextlib.suppress(RuntimeError):
            loop.call_soon_threadsafe(lines.put_nowait, None)  # app đã đóng

    helper = Helper(data, emit)
    helper.hello()
    threading.Thread(target=read, daemon=True).start()
    while (line := await lines.get()) is not None:
        try:
            m = json.loads(line)
            if m.get("cmd") == "quit":
                break
            await helper.handle(m)
        except Exception:
            log.warning("bad command", exc_info=True)
    await helper.stop()


def selftest() -> None:
    """Nạp mọi phần cần dùng mà không cần iPhone."""
    import pymobiledevice3.lockdown  # noqa: F401
    import pymobiledevice3.remote.tunnel_service  # noqa: F401
    import pymobiledevice3.remote.userspace_tunnel  # noqa: F401
    import pymobiledevice3.services.amfi  # noqa: F401
    import pymobiledevice3.services.cryptexd  # noqa: F401
    import pymobiledevice3.services.mobile_image_mounter  # noqa: F401
    import pymobiledevice3.usbmux  # noqa: F401
    import pymobiledevice3.remote.core_device.display_service  # noqa: F401
    from pymobiledevice3.remote.core_device import screen_stream as ss

    if sys.platform == "win32":
        import pymobiledevice3.osu.win_util  # noqa: F401
    server_class()
    assert isinstance(ss._MAX_STALL_RESTARTS, int)
    print("selftest ok", sys.version.split()[0])


if __name__ == "__main__":
    args = argparse.ArgumentParser()
    args.add_argument("--data", type=Path, default=Path("."))
    args.add_argument("--selftest", action="store_true")
    a = args.parse_args()
    if a.selftest:
        selftest()
        sys.exit()
    a.data.mkdir(parents=True, exist_ok=True)
    handler = logging.handlers.RotatingFileHandler(a.data / "control.log", maxBytes=1_000_000, backupCount=1, encoding="utf-8")
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s", handlers=[handler])
    pipe = take_stdin()
    try:
        asyncio.run(main(a.data, pipe))
    except Exception:
        log.exception("fatal")
        raise
    finally:
        logging.shutdown()
    os._exit(0)  # luồng đọc stdin có thể còn đang chờ
