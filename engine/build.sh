#!/usr/bin/env bash
# Biên dịch chéo engine cho Windows x64 trên Linux (Ubuntu 24.04 trở lên).
# Cần: gcc-mingw-w64-x86-64-posix g++-mingw-w64-x86-64-posix mingw-w64-tools cmake ninja-build pkgconf git python3-pip
#      libgstreamer1.0-dev libgstreamer-plugins-base1.0-dev libssl-dev (chỉ lấy file .h)
# GStreamer dùng bản Windows chính thức trên PyPI. Kết quả nằm ở ../dist-engine.
set -euo pipefail
cd "$(dirname "$0")"; HERE=$PWD
UXPLAY=026f9ba0a59d41002958e32f594c50d4be12c687     # 1.74
PLIST=2.6.0
GST=1.28.10
OUT="$HERE/../dist-engine"; W="$HERE/.work"; mkdir -p "$W"
T=x86_64-w64-mingw32; CC=$T-gcc-posix; CXX=$T-g++-posix

# ---------- GStreamer cho Windows ----------
if [ ! -d "$W/gst" ]; then
  for p in libs plugins plugins_libs plugins_restricted ext_runtime; do
    python3 -m pip download -q --no-deps --only-binary=:all: --platform win_amd64 --python-version 3.12 "gstreamer_$p==$GST" -d "$W/whl"
  done
  mkdir -p "$W/unzip" "$W/gst"
  for w in "$W"/whl/*.whl; do python3 -I -m zipfile -e "$w" "$W/unzip"; done
  for d in "$W"/unzip/*.data/*/gstreamer_*/; do cp -r "$d". "$W/gst/"; done
fi

# ---------- thư viện nối (.dll.a) sinh từ chính các DLL ----------
if [ ! -d "$W/lib" ]; then
  mkdir -p "$W/lib.tmp"; cd "$W/lib.tmp"
  for m in gstreamer-1.0:gstreamer-1.0-0 gstapp-1.0:gstapp-1.0-0 gstvideo-1.0:gstvideo-1.0-0 gstbase-1.0:gstbase-1.0-0 gstsdp-1.0:gstsdp-1.0-0 \
           glib-2.0:glib-2.0-0 gobject-2.0:gobject-2.0-0 gio-2.0:gio-2.0-0 crypto:libcrypto-3-x64; do
    gendef - "$W/gst/bin/${m#*:}.dll" > "${m%%:*}.def" 2>/dev/null
    $T-dlltool -d "${m%%:*}.def" -D "${m#*:}.dll" -l "lib${m%%:*}.dll.a"
  done
  cd "$HERE"; mv "$W/lib.tmp" "$W/lib"
fi

# ---------- header: lấy của Linux, thay phần phụ thuộc hệ điều hành ----------
rm -rf "$W/inc"; mkdir -p "$W/inc"
MA=$(gcc -print-multiarch)
cp -r /usr/include/gstreamer-1.0 /usr/include/glib-2.0 /usr/include/openssl "$W/inc/"
cp /usr/include/$MA/openssl/*.h "$W/inc/openssl/"
sed -i 's/^# *define SIXTY_FOUR_BIT_LONG.*/#undef SIXTY_FOUR_BIT_LONG/; s/^# *undef SIXTY_FOUR_BIT$/#define SIXTY_FOUR_BIT 1/' "$W/inc/openssl/configuration.h"
cp "$HERE/glibconfig-win64.h" "$W/inc/glib-2.0/glibconfig.h"
# header chỉ có ở bản Windows của GLib; engine không dùng hàm nào trong đó
printf '#ifndef __G_WIN32_H__\n#define __G_WIN32_H__\n#include <glib/gtypes.h>\n#ifndef MAXPATHLEN\n#define MAXPATHLEN 1024\n#endif\n#endif\n' > "$W/inc/glib-2.0/glib/gwin32.h"

# ---------- libplist, liên kết tĩnh ----------
if [ ! -f "$W/lib/libplist-2.0.a" ]; then
  rm -rf "$W/plist"; git clone -q --depth 1 -b $PLIST https://github.com/libimobiledevice/libplist.git "$W/plist"
  mkdir -p "$W/plist/o"
  for f in "$W"/plist/src/*.c "$W"/plist/libcnary/node.c "$W"/plist/libcnary/node_list.c; do
    $CC -O2 -w -c "$f" -o "$W/plist/o/$(basename "$f" .c).o" -I"$W/plist/include" -I"$W/plist/src" -I"$W/plist/libcnary/include" \
      -DLIBPLIST_STATIC -DHAVE_STDINT_H -DPACKAGE_VERSION='"'$PLIST'"' -D__LITTLE_ENDIAN__=1
  done
  $T-ar rcs "$W/lib/libplist-2.0.a" "$W"/plist/o/*.o
fi
cp -r "$W/plist/include/plist" "$W/inc/"
for h in Windows Wincrypt Winsock2 Iphlpapi Ws2tcpip; do echo "#include <${h,,}.h>" > "$W/inc/$h.h"; done   # Linux phân biệt chữ hoa

# ---------- pkg-config cho CMake của UxPlay ----------
mkdir -p "$W/pc"
pc() { printf 'Name: %s\nDescription: %s\nVersion: %s\nCflags: %s\nLibs: -L%s %s\n' "$1" "$1" "$2" "$3" "$W/lib" "$4" > "$W/pc/$1.pc"; }
G="-I$W/inc/glib-2.0"; S="$G -I$W/inc/gstreamer-1.0"
pc glib-2.0 2.80.0 "$G" "-lglib-2.0"; pc gstreamer-1.0 1.24.0 "$S" "-lgstreamer-1.0 -lgstbase-1.0 -lgobject-2.0 -lglib-2.0"
pc gstreamer-sdp-1.0 1.24.0 "$S" "-lgstsdp-1.0"; pc gstreamer-video-1.0 1.24.0 "$S" "-lgstvideo-1.0"; pc gstreamer-app-1.0 1.24.0 "$S" "-lgstapp-1.0"
pc libplist-2.0 $PLIST "-I$W/inc -DLIBPLIST_STATIC" "-lplist-2.0"
pc openssl 3.0.0 "-I$W/inc" "-lcrypto"; pc libcrypto 3.0.0 "-I$W/inc" "-lcrypto"
cat > "$W/toolchain.cmake" <<X
set(CMAKE_SYSTEM_NAME Windows)
set(CMAKE_SYSTEM_PROCESSOR AMD64)
set(CMAKE_C_COMPILER $CC)
set(CMAKE_CXX_COMPILER $CXX)
set(CMAKE_RC_COMPILER $T-windres)
set(CMAKE_FIND_ROOT_PATH_MODE_PROGRAM NEVER)
set(OPENSSL_ROOT_DIR $W)
set(OPENSSL_INCLUDE_DIR $W/inc)
set(OPENSSL_CRYPTO_LIBRARY $W/lib/libcrypto.dll.a)
include_directories(BEFORE $W/inc)
add_compile_definitions(LIBPLIST_STATIC)
set(CMAKE_EXE_LINKER_FLAGS_INIT "-static -static-libgcc -static-libstdc++")
X

# ---------- UxPlay + phần của Brimcast ----------
SRC="$W/uxplay"
if [ ! -d "$SRC/.git" ]; then git init -q "$SRC"; git -C "$SRC" remote add origin https://github.com/FDH2/UxPlay.git; git -C "$SRC" fetch -q --depth 1 origin $UXPLAY; fi
git -C "$SRC" checkout -q -f $UXPLAY; git -C "$SRC" clean -qfd -e build
git -C "$SRC" apply --whitespace=nowarn "$HERE/uxplay.patch"
mkdir -p "$SRC/km"; cp km/*.[ch] engine.rc engine.manifest "$SRC/km/"; cp ../app/build/icon.ico "$SRC/km/app.ico"
# NO_MARCH_NATIVE: nếu không, engine được tối ưu riêng cho CPU của máy build và chết ngay trên CPU khác
PKG_CONFIG_LIBDIR="$W/pc" PKG_CONFIG_PATH= cmake -DNO_MARCH_NATIVE=ON -S "$SRC" -B "$SRC/build" -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_TOOLCHAIN_FILE="$W/toolchain.cmake" -DLIBPLIST="$W/lib/libplist-2.0.a"
ninja -C "$SRC/build"

# ---------- đóng gói ----------
rm -rf "$OUT"; mkdir -p "$OUT/bin" "$OUT/lib/gstreamer-1.0"
$T-strip -o "$OUT/bin/brimcast-engine.exe" "$SRC/build/uxplay.exe"
if $T-objdump -d "$OUT/bin/brimcast-engine.exe" | grep -qE '%[yz]mm|\s(andn|shlx|shrx|sarx|mulx|rorx|bzhi) '; then echo "engine có lệnh chỉ CPU mới chạy được"; exit 1; fi
cp "$W/gst/libexec/gstreamer-1.0/gst-plugin-scanner.exe" "$OUT/bin/"
# nhận hình, giải mã, hiện hình, tiếng
for n in coreelements app typefindfunctions playback videoparsersbad videoconvertscale videocrop videorate d3d11 libav \
         audioparsers audioconvert audioresample audiofx volume level autodetect wasapi2 wasapi directsound jpeg; do
  cp "$W/gst/lib/gstreamer-1.0/gst$n.dll" "$OUT/lib/gstreamer-1.0/" 2>/dev/null || echo "THIẾU plugin $n"
done
python3 "$HERE/collect_dlls.py" "$OUT" "$W/gst/bin" $T-objdump
{ echo "GStreamer $GST (official Windows build, https://pypi.org/project/gstreamer-libs/)"; echo "UxPlay $UXPLAY + engine/uxplay.patch + engine/km"; echo "libplist $PLIST (static)"; echo; ls "$OUT/bin" "$OUT/lib/gstreamer-1.0"; } > "$OUT/LIBRARIES.txt"
du -sh "$OUT"
