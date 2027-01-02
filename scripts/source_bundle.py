#!/usr/bin/env python3
"""Gom mã nguồn đúng phiên bản của các thành phần GPL/LGPL đi kèm app thành một file zip, đính vào mỗi bản phát hành.
Phiên bản đọc từ engine/build.sh và control/requirements.txt nên không phải sửa ở hai chỗ.
Dùng: python3 scripts/source_bundle.py <file.zip>"""
import hashlib, io, json, re, sys, time, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
# gói Python theo giấy phép GPL hoặc LGPL; thêm gói mới vào requirements.txt thì xem lại danh sách này
COPYLEFT = ["pymobiledevice3", "opack2", "pmd-net-addr", "pmd-net-proto", "pmd-pytcp", "pylzss"]


def get(url):
    for i in range(4):
        try:
            with urllib.request.urlopen(url, timeout=60) as r: return r.read()
        except OSError:
            if i == 3: raise
            time.sleep(2 ** i)


def main(out):
    build = (ROOT / "engine/build.sh").read_text("utf-8")
    uxplay, plist = re.search(r"^UXPLAY=(\w+)", build, re.M)[1], re.search(r"^PLIST=(\S+)", build, re.M)[1]
    req = dict(re.findall(r"^([\w.-]+)==(\S+)", (ROOT / "control/requirements.txt").read_text("utf-8"), re.M))
    files = {
        f"UxPlay-{uxplay[:7]}.tar.gz": get(f"https://codeload.github.com/FDH2/UxPlay/tar.gz/{uxplay}"),
        f"libplist-{plist}.tar.gz": get(f"https://codeload.github.com/libimobiledevice/libplist/tar.gz/refs/tags/{plist}"),
    }
    for name in COPYLEFT:
        urls = json.loads(get(f"https://pypi.org/pypi/{name}/{req[name]}/json"))["urls"]
        u = next(u for u in urls if u["packagetype"] == "sdist")
        data = get(u["url"])
        if hashlib.sha256(data).hexdigest() != u["digests"]["sha256"]: sys.exit(f"sai mã kiểm tra: {u['filename']}")
        files[u["filename"]] = data
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        z.write(ROOT / "THIRD-PARTY.md", "THIRD-PARTY.md")
        for n, d in files.items(): z.writestr(n, d)
    print(out, f"{Path(out).stat().st_size / 1e6:.1f} MB", *files, sep="\n  ")


if __name__ == "__main__": main(sys.argv[1])
