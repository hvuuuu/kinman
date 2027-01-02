# Bundled software

| Component | License | Source |
|---|---|---|
| UxPlay 1.74 (commit `026f9ba`), modified by `engine/uxplay.patch` and `engine/km/` | GPL-3.0 | https://github.com/FDH2/UxPlay |
| GStreamer 1.28.10 and plugins, official Windows build | LGPL-2.1-or-later | https://gstreamer.freedesktop.org, https://pypi.org/project/gstreamer-libs/ |
| FFmpeg (included in the GStreamer build above) | LGPL-2.1-or-later | https://ffmpeg.org |
| libplist 2.6.0, statically linked into the engine | LGPL-2.1-or-later | https://github.com/libimobiledevice/libplist |
| GLib, OpenSSL and other libraries | see each project | listed in `resources/engine/LIBRARIES.txt`, build recipes at https://gitlab.freedesktop.org/gstreamer/cerbero |
| pymobiledevice3 11.85.1, used by `control/helper.py` | GPL-3.0-or-later | https://pypi.org/project/pymobiledevice3/11.85.1/ |
| opack2, pmd-net-addr, pmd-net-proto, pmd-pytcp (used by pymobiledevice3) | GPL | https://pypi.org |
| pylzss (used by pymobiledevice3) | LGPL-3.0 | https://pypi.org |
| Python 3.13 and the packages in `control/requirements.txt` | PSF-2.0, others see each package | https://www.python.org, https://pypi.org |
| Electron, React | MIT | https://electronjs.org, https://react.dev |
| Be Vietnam Pro | OFL-1.1 | https://github.com/bettergui/BeVietnamPro |

## Source code

Brimcast's own source, including its changes to UxPlay and every build script, is in this repository at the tag of each release: https://github.com/hvuuuu/Brimcast.

Each release from 0.6.0 on also has `Brimcast-third-party-source.zip` next to the installer on the [releases page](https://github.com/hvuuuu/Brimcast/releases). It holds the exact sources of UxPlay, libplist and the GPL and LGPL Python packages listed above, at no charge. The app ships the Python packages as compiled `.pyc` files, unmodified, and these archives are what they were compiled from. Exact versions are in `control/requirements.txt`.

## Using your own version of a library

- **libplist**: change `PLIST` in `engine/build.sh`, or point the script at your own copy, and run it. It rebuilds libplist and links the engine against it. Then replace `resources/engine/bin/brimcast-engine.exe`.
- **GStreamer, FFmpeg, GLib**: these are separate DLLs in `resources/engine`. Replace them with compatible builds.
- **Python packages**: replace the files in `resources/control/python/Lib/site-packages`. Plain `.py` files work too.

The license texts are in `LICENSE.txt` (GPL-3.0) and `LGPL-2.1.txt` next to this file. Each Python package keeps its own in its `.dist-info` folder.

Brimcast is not affiliated with Apple. AirPlay and iPhone are trademarks of Apple Inc.
