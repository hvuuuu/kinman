"""Chép các DLL phụ thuộc vào bin/, và báo lỗi nếu thiếu cái nào không phải của Windows."""
import pathlib, re, shutil, subprocess, sys
out, src, objdump = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2]), sys.argv[3]
have = {p.name.lower(): p for p in src.glob("*.dll")}
# nạp động nên không có trong bảng import
extra = []
SYSTEM = re.compile(r"^(api-ms-win|ext-ms-)|^(kernel32|user32|gdi32|advapi32|shell32|shlwapi|ole32|oleaut32|ws2_32|wsock32|iphlpapi|msvcrt|winmm|d3d11|d3d12|d3d9|dxgi|"
                    r"d3dcompiler_47|dwmapi|dcomp|crypt32|bcrypt|bcryptprimitives|ncrypt|secur32|setupapi|dnsapi|usp10|dwrite|d2d1|windowscodecs|mfplat|mf|mfuuid|mfreadwrite|"
                    r"ntdll|rpcrt4|userenv|version|imm32|comctl32|comdlg32|winhttp|wldap32|normaliz|psapi|dbghelp|dsound|avrt|mmdevapi|cfgmgr32|powrprof|msimg32|opengl32|"
                    r"avicap32|vfw32|avifil32|msvfw32|runtimeobject|combase|uxtheme|propsys|wtsapi32|hid|winspool\.drv|ucrtbase|mswsock|gdiplus|synchronization)(\.dll|\.drv)?$", re.I)
todo = [p for p in out.rglob("*") if p.suffix.lower() in (".dll", ".exe")] 
for e in extra:
    if e in have: todo.append(pathlib.Path(shutil.copy(have[e], out / "bin")))
done, missing = {p.name.lower() for p in todo}, {}
while todo:
    p = todo.pop()
    for d in re.findall(r"DLL Name: (\S+)", subprocess.run([objdump, "-p", str(p)], capture_output=True, text=True).stdout):
        k = d.lower()
        if k in done: continue
        if k in have: done.add(k); todo.append(pathlib.Path(shutil.copy(have[k], out / "bin")))
        elif not SYSTEM.search(k): missing.setdefault(d, set()).add(p.name)
for d, by in sorted(missing.items()): print("THIẾU", d, "cần bởi", ", ".join(sorted(by)))
sys.exit(1 if missing else 0)
